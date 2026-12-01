import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Modal from './Modal'
import { useToast } from './Toast'
import { supabase } from '../lib/supabase'
import { useCaja } from '../context/CajaContext'
import { faltaFuncion, mensajeError, MSG_MIGRACION_V5, num } from '../lib/db'
import { money, folio } from '../utils/format'
import type { VentaConDetalle } from '../types'

const MOTIVOS = ['Talla incorrecta', 'Defecto de fábrica', 'No le gustó', 'Cambio por otra prenda', 'Otro'] as const

interface Props {
  venta: VentaConDetalle | null
  onClose: () => void
  onHecho: () => void
}

export default function DevolucionModal({ venta, onClose, onHecho }: Props) {
  const { abierta, refrescar } = useCaja()
  const { toast } = useToast()
  const [cant, setCant] = useState<Record<string, number>>({})
  const [motivo, setMotivo] = useState<string>(MOTIVOS[0])
  const [detalleMotivo, setDetalleMotivo] = useState('')
  const [reponer, setReponer] = useState(true)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    setCant({}); setMotivo(MOTIVOS[0]); setDetalleMotivo(''); setReponer(true)
  }, [venta?.id])

  // Una prenda con defecto normalmente no vuelve a la venta
  useEffect(() => { setReponer(motivo !== 'Defecto de fábrica') }, [motivo])

  const lineas = useMemo(() => (venta?.detalle_ventas ?? []).map((d) => ({
    ...d,
    disponible: Math.max(d.cantidad - (d.cantidad_devuelta ?? 0), 0)
  })), [venta])

  const factor = 1 - num(venta?.descuento_pct) / 100
  const monto = lineas.reduce((s, d) => s + num(d.precio_unitario) * (cant[d.id] ?? 0) * factor, 0)
  const totalUnidades = Object.values(cant).reduce((s, n) => s + n, 0)
  const restante = num(venta?.total) - num(venta?.monto_devuelto)

  const ajustar = (id: string, delta: number, max: number) =>
    setCant((c) => ({ ...c, [id]: Math.min(Math.max((c[id] ?? 0) + delta, 0), max) }))

  const confirmar = async () => {
    if (!venta || totalUnidades === 0 || enviando) return
    setEnviando(true)
    const items = Object.entries(cant).filter(([, n]) => n > 0).map(([detalle_id, cantidad]) => ({ detalle_id, cantidad }))
    const textoMotivo = motivo === 'Otro' ? detalleMotivo.trim() || 'Otro' : motivo + (detalleMotivo.trim() ? ` — ${detalleMotivo.trim()}` : '')
    const { data, error } = await supabase.rpc('registrar_devolucion', {
      p_venta_id: venta.id, p_items: items, p_motivo: textoMotivo, p_reponer_stock: reponer
    })
    setEnviando(false)
    if (error) {
      toast(faltaFuncion(error) ? MSG_MIGRACION_V5 : mensajeError(error), 'error')
      return
    }
    const r = data as { monto: number; metodo: string }
    toast(`Devolución registrada: entregar ${money(num(r.monto))} (${r.metodo})`, 'ok')
    void refrescar()
    onHecho()
  }

  return (
    <Modal open={!!venta} onClose={() => { if (!enviando) onClose() }} title={venta ? `Devolución · Ticket ${folio(venta.correlativo)}` : ''} maxW="max-w-md">
      {venta && (
        <div className="space-y-5">
          {!abierta && (
            <div className="rounded-xl p-3.5 text-sm text-bone flex items-center justify-between gap-3"
              style={{ background: 'rgb(var(--warn) / 0.08)', boxShadow: 'inset 0 0 0 1px rgb(var(--warn) / 0.25)' }}>
              <span>Abre tu caja para devolver el dinero.</span>
              <Link to="/caja" className="btn-ghost !py-1.5 !text-xs shrink-0" onClick={onClose}>Ir a Caja</Link>
            </div>
          )}

          <div>
            <p className="label">Prendas a devolver</p>
            <ul className="space-y-1.5">
              {lineas.map((d) => (
                <li key={d.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5"
                  style={{ background: 'var(--c-surface-sm)', opacity: d.disponible === 0 ? 0.5 : 1 }}>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-bone truncate">{d.nombre}</p>
                    <p className="text-[11px] text-muted">
                      {d.talla}/{d.color} · {money(d.precio_unitario)} c/u
                      {d.disponible < d.cantidad && ` · ${d.cantidad - d.disponible} ya devuelta(s)`}
                    </p>
                  </div>
                  {d.disponible > 0 ? (
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => ajustar(d.id, -1, d.disponible)} className="btn-ghost !p-1 !w-7 !h-7 !rounded-lg" aria-label="Quitar una">−</button>
                      <span className="w-10 text-center font-mono text-sm font-bold text-bone">{cant[d.id] ?? 0}/{d.disponible}</span>
                      <button type="button" onClick={() => ajustar(d.id, 1, d.disponible)} className="btn-ghost !p-1 !w-7 !h-7 !rounded-lg" aria-label="Agregar una">+</button>
                    </div>
                  ) : <span className="text-[11px] text-muted">Devuelta</span>}
                </li>
              ))}
            </ul>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 sm:col-span-1">
              <label className="label" htmlFor="dev-motivo">Motivo</label>
              <select id="dev-motivo" className="input" value={motivo} onChange={(e) => setMotivo(e.target.value)}>
                {MOTIVOS.map((m) => <option key={m}>{m}</option>)}
              </select>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="label" htmlFor="dev-det">Detalle (opcional)</label>
              <input id="dev-det" className="input" maxLength={120} value={detalleMotivo} onChange={(e) => setDetalleMotivo(e.target.value)} />
            </div>
          </div>

          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[rgb(var(--ember))]" checked={reponer} onChange={(e) => setReponer(e.target.checked)} />
            <span className="text-sm text-stone">
              <span className="text-bone font-medium">Regresar al stock</span><br />
              Desmárcalo si la prenda está dañada y no se puede volver a vender.
            </span>
          </label>

          <div className="rounded-xl p-4 flex items-center justify-between"
            style={{ background: 'var(--c-surface-sm)', border: '1px solid var(--c-border)' }}>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted">A devolver ({venta.metodo_pago})</p>
              <p className="font-mono font-black text-2xl text-ember">{money(Math.min(monto, restante))}</p>
            </div>
            {num(venta.descuento_pct) > 0 && <p className="text-[11px] text-muted text-right">Incluye el descuento<br />de {num(venta.descuento_pct)}%</p>}
          </div>

          <div className="flex gap-3">
            <button type="button" onClick={onClose} disabled={enviando} className="btn-ghost flex-1">Cancelar</button>
            <button type="button" onClick={confirmar} disabled={!abierta || totalUnidades === 0 || enviando} className="btn-primary flex-1">
              {enviando ? 'Registrando…' : 'Registrar devolución'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
