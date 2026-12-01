import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useCaja } from '../context/CajaContext'
import { useAuth } from '../context/AuthContext'
import { usePerfil } from '../context/PerfilContext'
import { useToast } from '../components/Toast'
import Modal from '../components/Modal'
import { money, fechaLarga, hora } from '../utils/format'
import { generarReporteDiarioPDF } from '../utils/pdf'
import { faltaFuncion, faltaTabla, mensajeError, MSG_MIGRACION_V5, num } from '../lib/db'
import type { Caja as CajaT, MovimientoCaja, VentaConDetalle } from '../types'

// Billetes y monedas en circulación en Perú
const DENOMINACIONES = [200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1] as const

const esperadoDe = (c: CajaT) =>
  num(c.monto_inicial) + num(c.total_efectivo) + num(c.total_ingresos) - num(c.total_egresos) - num(c.devoluciones_efectivo)

export default function Caja() {
  const { caja, abierta, cargando, abrirCaja, cerrarCaja, refrescar } = useCaja()
  const { user } = useAuth()
  const { v5 } = usePerfil()
  const { toast } = useToast()

  const [montoInicial,    setMontoInicial]    = useState('')
  const [confirmarCierre, setConfirmarCierre] = useState(false)
  const [trabajando,      setTrabajando]      = useState(false)

  // Arqueo
  const [conteo, setConteo]     = useState<Record<string, string>>({})
  const [montoManual, setMontoManual] = useState('')
  const [usarConteo, setUsarConteo]   = useState(true)
  const [nota, setNota]         = useState('')

  // Movimientos
  const [movs, setMovs]         = useState<MovimientoCaja[]>([])
  const [movModal, setMovModal] = useState<null | 'ingreso' | 'egreso'>(null)
  const [movMonto, setMovMonto] = useState('')
  const [movConcepto, setMovConcepto] = useState('')

  // Historial
  const [historial, setHistorial] = useState<CajaT[]>([])

  const cargarMovs = useCallback(async () => {
    if (!caja) { setMovs([]); return }
    const { data, error } = await supabase.from('movimientos_caja').select('*')
      .eq('caja_id', caja.id).order('created_at', { ascending: false })
    if (!error) setMovs((data as MovimientoCaja[]) ?? [])
    else if (!faltaTabla(error)) toast(mensajeError(error), 'error')
  }, [caja, toast])

  const cargarHistorial = useCallback(async () => {
    const { data } = await supabase.from('cajas').select('*')
      .eq('estado', 'cerrada').order('cerrada_en', { ascending: false }).limit(10)
    setHistorial((data as CajaT[]) ?? [])
  }, [])

  useEffect(() => { void cargarMovs() }, [cargarMovs])
  useEffect(() => { void cargarHistorial() }, [cargarHistorial, abierta])

  const totalConteo = useMemo(
    () => DENOMINACIONES.reduce((s, d) => s + d * (parseInt(conteo[String(d)] || '0', 10) || 0), 0),
    [conteo]
  )
  // null = no se hizo arqueo (se registra el efectivo esperado, como antes)
  const montoContado = usarConteo
    ? (totalConteo > 0 ? Math.round(totalConteo * 100) / 100 : null)
    : (montoManual === '' ? null : Number(montoManual))

  const abrir = async () => {
    const monto = Number(montoInicial) || 0
    if (monto < 0) { toast('El monto inicial no puede ser negativo', 'error'); return }
    setTrabajando(true)
    const { error } = await abrirCaja(monto)
    setTrabajando(false)
    if (error) toast(error, 'error')
    else { toast('¡Caja abierta! A vender.', 'ok'); setMontoInicial('') }
  }

  const descargarVentas = async (): Promise<VentaConDetalle[]> => {
    if (!caja) return []
    const { data, error } = await supabase
      .from('ventas').select('*, detalle_ventas(*)')
      .eq('caja_id', caja.id).order('created_at', { ascending: true })
    if (error) { toast(error.message, 'error'); return [] }
    return (data as VentaConDetalle[]) ?? []
  }

  const abrirCierre = () => {
    setConteo({}); setMontoManual(''); setNota(''); setUsarConteo(true)
    void refrescar()
    setConfirmarCierre(true)
  }

  const cerrar = async () => {
    if (!caja || trabajando) return
    if (montoContado !== null && (!Number.isFinite(montoContado) || montoContado < 0)) {
      toast('Monto contado inválido', 'error'); return
    }
    setTrabajando(true)
    const ventas = await descargarVentas()
    const { error } = await cerrarCaja(montoContado ?? undefined, nota)
    setTrabajando(false)
    if (error) { toast(error, 'error'); return }
    generarReporteDiarioPDF(
      { ...caja, monto_final: montoContado, nota_cierre: nota.trim() || null, cerrada_en: new Date().toISOString() },
      ventas, user?.email ?? '—'
    )
    setConfirmarCierre(false)
    toast('Caja cerrada y reporte descargado', 'ok')
  }

  const soloReporte = async () => {
    const ventas = await descargarVentas()
    if (caja) generarReporteDiarioPDF(caja, ventas, user?.email ?? '—')
  }

  const guardarMovimiento = async () => {
    if (!caja || !movModal || trabajando) return
    const monto = Number(movMonto)
    if (!Number.isFinite(monto) || monto <= 0) { toast('Ingresa un monto válido', 'error'); return }
    if (!movConcepto.trim()) { toast('Indica el concepto', 'error'); return }
    if (movModal === 'egreso' && monto > esperadoDe(caja) + 0.001) {
      toast('El egreso supera el efectivo disponible en caja', 'error'); return
    }
    setTrabajando(true)
    const { error } = await supabase.rpc('registrar_movimiento_caja', {
      p_caja_id: caja.id, p_tipo: movModal, p_monto: monto, p_concepto: movConcepto.trim()
    })
    setTrabajando(false)
    if (error) { toast(faltaFuncion(error) ? MSG_MIGRACION_V5 : mensajeError(error), 'error'); return }
    toast(movModal === 'ingreso' ? 'Ingreso registrado' : 'Egreso registrado', 'ok')
    setMovModal(null); setMovMonto(''); setMovConcepto('')
    void refrescar(); void cargarMovs()
  }

  if (cargando) return <div className="py-20 text-center text-muted text-sm">Cargando caja…</div>

  return (
    <div className="max-w-5xl space-y-5">
      <div>
        <p className="eyebrow">Control de efectivo</p>
        <h1 className="font-display font-black text-3xl tracking-tight text-bone">Caja</h1>
      </div>

      {!abierta ? (
        <div className="card p-6 space-y-5 max-w-lg">
          <div className="flex items-center gap-3">
            <span className="status-dot-off" />
            <p className="font-semibold text-bone">Sin turno activo</p>
          </div>
          <p className="text-sm text-muted">Ingresa el efectivo con el que abres el turno (sencillo para vueltos).</p>
          <div>
            <label className="label" htmlFor="monto-inicial">Monto inicial (S/)</label>
            <input id="monto-inicial" className="input font-mono text-xl text-center" type="number"
              min={0} step="0.10" value={montoInicial}
              onChange={(e) => setMontoInicial(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void abrir() }}
              placeholder="0.00" />
          </div>
          <button onClick={abrir} disabled={trabajando} className="btn-primary w-full !py-3.5">
            {trabajando ? 'Abriendo…' : 'Abrir caja'}
          </button>
        </div>
      ) : caja && (
        <div className="grid lg:grid-cols-[1fr_300px] gap-5">
          <div className="card p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="status-dot-ok" />
                <p className="font-semibold text-success">Caja abierta</p>
              </div>
              <span className="text-xs text-muted">Desde {fechaLarga(caja.abierta_en)}</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <BoxMetric label="Ventas del turno"  value={money(caja.total_ventas)} destacado />
              <BoxMetric label="N° de ventas"       value={String(caja.num_ventas)} />
              <BoxMetric label="Monto inicial"      value={money(caja.monto_inicial)} />
              <BoxMetric label="Efectivo esperado"  value={money(esperadoDe(caja))} />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <MiniMetric label="Efectivo" value={money(caja.total_efectivo)} />
              <MiniMetric label="Tarjeta"  value={money(caja.total_tarjeta)} />
              <MiniMetric label="Yape"     value={money(caja.total_yape)} />
            </div>

            {(num(caja.total_ingresos) > 0 || num(caja.total_egresos) > 0 || num(caja.total_devoluciones) > 0) && (
              <div className="grid grid-cols-3 gap-2">
                <MiniMetric label="Ingresos"     value={money(caja.total_ingresos)} />
                <MiniMetric label="Egresos"      value={money(caja.total_egresos)} />
                <MiniMetric label="Devoluciones" value={money(caja.total_devoluciones)} />
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              <button onClick={() => setMovModal('ingreso')} disabled={!v5} className="btn-ghost !text-xs gap-1.5"
                title={v5 ? 'Registrar entrada de efectivo' : MSG_MIGRACION_V5}>+ Ingreso</button>
              <button onClick={() => setMovModal('egreso')} disabled={!v5} className="btn-ghost !text-xs gap-1.5"
                title={v5 ? 'Registrar salida de efectivo' : MSG_MIGRACION_V5}>− Egreso</button>
              <button onClick={soloReporte} className="btn-ghost !text-xs gap-1.5"><PdfIcon /> Reporte</button>
              <button onClick={abrirCierre} className="btn-danger !text-xs gap-1.5"><LockIcon /> Cerrar caja</button>
            </div>
          </div>

          {/* Movimientos */}
          <div className="card p-0 overflow-hidden h-fit">
            <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--c-divider)' }}>
              <h2 className="font-display font-bold text-sm text-bone">Movimientos del turno</h2>
            </div>
            {movs.length === 0 ? (
              <p className="text-xs text-muted px-4 py-8 text-center leading-relaxed">
                {v5 ? 'Sin ingresos, egresos ni devoluciones.' : 'Disponible con la migración v5.'}
              </p>
            ) : (
              <ul className="max-h-80 overflow-y-auto">
                {movs.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 px-4 py-2.5" style={{ borderBottom: '1px solid var(--c-divider)' }}>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-bone truncate">{m.concepto}</p>
                      <p className="text-[11px] text-muted capitalize">{m.tipo} · {m.metodo} · {hora(m.created_at)}</p>
                    </div>
                    <span className={`font-mono text-sm font-bold ${m.tipo === 'ingreso' ? 'text-success' : 'text-danger'}`}>
                      {m.tipo === 'ingreso' ? '+' : '−'}{money(m.monto)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Historial de cierres */}
      {historial.length > 0 && (
        <div className="card p-0 overflow-hidden">
          <div className="px-5 py-4" style={{ borderBottom: '1px solid var(--c-divider)' }}>
            <h2 className="font-display font-bold text-base text-bone">Últimos cierres</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10.5px] uppercase tracking-wider text-muted">
                  <th className="px-5 py-2.5 font-semibold">Cierre</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Ventas</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Esperado</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Contado</th>
                  <th className="px-5 py-2.5 font-semibold text-right">Diferencia</th>
                </tr>
              </thead>
              <tbody>
                {historial.map((c) => {
                  const esp = c.monto_esperado !== null && c.monto_esperado !== undefined ? num(c.monto_esperado) : esperadoDe(c)
                  const dif = c.diferencia !== null && c.diferencia !== undefined ? num(c.diferencia)
                    : c.monto_final !== null ? num(c.monto_final) - esp : 0
                  return (
                    <tr key={c.id} style={{ borderTop: '1px solid var(--c-divider)' }}>
                      <td className="px-5 py-2.5 text-stone whitespace-nowrap">{c.cerrada_en ? fechaLarga(c.cerrada_en) : '—'}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-bone">{money(c.total_ventas)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-stone">{money(esp)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-stone">{c.monto_final !== null ? money(c.monto_final) : '—'}</td>
                      <td className={`px-5 py-2.5 text-right font-mono font-bold ${Math.abs(dif) < 0.005 ? 'text-success' : dif > 0 ? 'text-warn' : 'text-danger'}`}>
                        {Math.abs(dif) < 0.005 ? 'OK' : `${dif > 0 ? '+' : '−'}${money(Math.abs(dif))}`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Modal de cierre con arqueo ── */}
      <Modal open={confirmarCierre} onClose={() => { if (!trabajando) setConfirmarCierre(false) }} title="Cerrar caja · Arqueo" maxW="max-w-md">
        {caja && (
          <div className="space-y-4">
            <div className="rounded-xl p-4 space-y-2"
              style={{ background: 'var(--c-surface-sm)', border: '1px solid var(--c-border)' }}>
              <LineResumen label="Monto inicial" value={money(caja.monto_inicial)} />
              <LineResumen label="Ventas en efectivo" value={money(caja.total_efectivo)} />
              {num(caja.total_ingresos) > 0 && <LineResumen label="Ingresos" value={'+ ' + money(caja.total_ingresos)} />}
              {num(caja.total_egresos) > 0 && <LineResumen label="Egresos" value={'− ' + money(caja.total_egresos)} />}
              {num(caja.devoluciones_efectivo) > 0 && <LineResumen label="Devoluciones en efectivo" value={'− ' + money(caja.devoluciones_efectivo)} />}
              <div className="pt-2" style={{ borderTop: '1px solid var(--c-border)' }}>
                <LineResumen label="Efectivo esperado" value={money(esperadoDe(caja))} fuerte />
              </div>
            </div>

            <div className="flex gap-1 p-1 rounded-xl" style={{ background: 'var(--c-surface-sm)', border: '1px solid var(--c-divider)' }}>
              {[{ v: true, l: 'Contar billetes y monedas' }, { v: false, l: 'Ingresar total' }].map((o) => (
                <button key={o.l} type="button" onClick={() => setUsarConteo(o.v)}
                  className={`flex-1 px-3 py-2 rounded-lg text-xs font-bold transition-all ${usarConteo === o.v ? 'bg-ember text-ink' : 'text-stone hover:text-bone'}`}>
                  {o.l}
                </button>
              ))}
            </div>

            {usarConteo ? (
              <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                {DENOMINACIONES.map((d) => (
                  <label key={d} className="flex items-center gap-2">
                    <span className="w-16 shrink-0 text-xs font-mono text-stone text-right">
                      {d >= 1 ? `S/ ${d}` : `${Math.round(d * 100)} cént.`}
                    </span>
                    <input type="number" min={0} step={1} inputMode="numeric"
                      className="input !py-1.5 !px-2 font-mono text-center"
                      value={conteo[String(d)] ?? ''} placeholder="0"
                      onChange={(e) => setConteo((c) => ({ ...c, [String(d)]: e.target.value.replace(/[^\d]/g, '') }))} />
                  </label>
                ))}
              </div>
            ) : (
              <div>
                <label className="label" htmlFor="monto-contado">Efectivo contado (S/)</label>
                <input id="monto-contado" className="input font-mono text-xl text-center" type="number"
                  min={0} step="0.10" value={montoManual} onChange={(e) => setMontoManual(e.target.value)} placeholder="0.00" />
              </div>
            )}

            {montoContado !== null && (usarConteo ? totalConteo > 0 : montoManual !== '') && (
              <div className="rounded-xl px-4 py-3" style={{ background: 'var(--c-surface-sm)' }}>
                <LineResumen label="Contado" value={money(montoContado)} fuerte />
                <DiferenciaLine esperado={esperadoDe(caja)} contado={montoContado} />
              </div>
            )}

            <div>
              <label className="label" htmlFor="nota-cierre">Nota (opcional)</label>
              <input id="nota-cierre" className="input" maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)}
                placeholder="Ej.: faltante por vuelto mal entregado" />
            </div>

            <p className="text-xs text-muted">Al confirmar se cierra el turno y se descarga el reporte PDF.</p>

            <div className="flex gap-3">
              <button onClick={() => setConfirmarCierre(false)} disabled={trabajando} className="btn-ghost flex-1">Cancelar</button>
              <button onClick={cerrar} disabled={trabajando} className="btn-danger flex-1">
                {trabajando ? 'Cerrando…' : 'Confirmar cierre'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ── Modal de ingreso / egreso ── */}
      <Modal open={!!movModal} onClose={() => { if (!trabajando) setMovModal(null) }}
        title={movModal === 'ingreso' ? 'Ingreso de efectivo' : 'Egreso de efectivo'} maxW="max-w-sm">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void guardarMovimiento() }}>
          <div>
            <label className="label" htmlFor="mov-monto">Monto (S/)</label>
            <input id="mov-monto" autoFocus className="input font-mono text-xl text-center" type="number" min={0.1} step="0.10"
              value={movMonto} onChange={(e) => setMovMonto(e.target.value)} placeholder="0.00" />
          </div>
          <div>
            <label className="label" htmlFor="mov-concepto">Concepto</label>
            <input id="mov-concepto" className="input" maxLength={120} value={movConcepto}
              onChange={(e) => setMovConcepto(e.target.value)}
              placeholder={movModal === 'ingreso' ? 'Ej.: sencillo adicional' : 'Ej.: pago de delivery, bolsas'} />
          </div>
          <button type="submit" disabled={trabajando} className="btn-primary w-full">
            {trabajando ? 'Guardando…' : 'Registrar'}
          </button>
        </form>
      </Modal>
    </div>
  )
}

function BoxMetric({ label, value, destacado }: { label: string; value: string; destacado?: boolean }) {
  return (
    <div className="rounded-xl p-4" style={{ background: 'var(--c-surface-sm)', border: '1px solid var(--c-border)' }}>
      <p className="text-[10px] uppercase tracking-wider text-muted">{label}</p>
      <p className={`font-mono font-bold text-lg mt-0.5 ${destacado ? 'text-ember' : 'text-bone'}`}>{value}</p>
    </div>
  )
}
function MiniMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg px-3 py-2.5 text-center" style={{ background: 'var(--c-surface-sm)', border: '1px solid var(--c-border)' }}>
      <p className="text-[9.5px] uppercase tracking-wide text-muted">{label}</p>
      <p className="font-mono text-sm font-semibold text-bone mt-0.5">{value}</p>
    </div>
  )
}
function LineResumen({ label, value, fuerte }: { label: string; value: string; fuerte?: boolean }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-muted">{label}</span>
      <span className={`font-mono ${fuerte ? 'font-bold text-bone' : 'text-stone'}`}>{value}</span>
    </div>
  )
}
function DiferenciaLine({ esperado, contado }: { esperado: number; contado: number }) {
  const dif = contado - esperado
  const ok  = Math.abs(dif) < 0.005
  return (
    <div className={`flex justify-between mt-1.5 font-mono text-sm font-bold
      ${ok ? 'text-success' : dif > 0 ? 'text-warn' : 'text-danger'}`}>
      <span>{ok ? 'Cuadra exacto' : dif > 0 ? 'Sobrante' : 'Faltante'}</span>
      <span>{money(Math.abs(dif))}</span>
    </div>
  )
}
function PdfIcon() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></svg> }
function LockIcon(){ return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg> }
