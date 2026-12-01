import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { usePerfil } from '../context/PerfilContext'
import { useToast } from '../components/Toast'
import { descargarCSV, faltaTabla, num } from '../lib/db'
import { money } from '../utils/format'
import type { VentaConDetalle } from '../types'

/* ─── Rangos de fecha ─────────────────────────────────────────────────── */
type Preset = 'hoy' | 'ayer' | '7d' | '30d' | 'mes' | 'mes_ant' | 'custom'
const PRESETS: { id: Preset; label: string }[] = [
  { id: 'hoy', label: 'Hoy' }, { id: 'ayer', label: 'Ayer' }, { id: '7d', label: '7 días' },
  { id: '30d', label: '30 días' }, { id: 'mes', label: 'Este mes' }, { id: 'mes_ant', label: 'Mes anterior' },
  { id: 'custom', label: 'Personalizado' }
]

const inicioDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const sumarDias = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const aInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const deInput = (s: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

function rango(p: Preset, desdeTxt: string, hastaTxt: string): { desde: Date; hasta: Date } {
  const hoy = inicioDia(new Date())
  switch (p) {
    case 'hoy':     return { desde: hoy, hasta: sumarDias(hoy, 1) }
    case 'ayer':    return { desde: sumarDias(hoy, -1), hasta: hoy }
    case '7d':      return { desde: sumarDias(hoy, -6), hasta: sumarDias(hoy, 1) }
    case '30d':     return { desde: sumarDias(hoy, -29), hasta: sumarDias(hoy, 1) }
    case 'mes':     return { desde: new Date(hoy.getFullYear(), hoy.getMonth(), 1), hasta: sumarDias(hoy, 1) }
    case 'mes_ant': return { desde: new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1), hasta: new Date(hoy.getFullYear(), hoy.getMonth(), 1) }
    case 'custom': {
      const d = deInput(desdeTxt) ?? hoy
      const h = deInput(hastaTxt) ?? hoy
      return d <= h ? { desde: d, hasta: sumarDias(h, 1) } : { desde: h, hasta: sumarDias(d, 1) }
    }
  }
}

/** Trae ventas paginando de 1000 en 1000 (límite por consulta de Supabase). */
async function traerVentas<T = VentaConDetalle>(desde: Date, hasta: Date, columnas = '*, detalle_ventas(*)'): Promise<{ data: T[]; error: string | null; truncado: boolean }> {
  const out: T[] = []
  const PAG = 1000, MAX_PAG = 20
  for (let i = 0; i < MAX_PAG; i++) {
    const { data, error } = await supabase.from('ventas').select(columnas)
      .gte('created_at', desde.toISOString()).lt('created_at', hasta.toISOString())
      .order('created_at', { ascending: true }).range(i * PAG, i * PAG + PAG - 1)
    if (error) return { data: out, error: error.message, truncado: false }
    out.push(...((data as unknown as T[]) ?? []))
    if (!data || data.length < PAG) return { data: out, error: null, truncado: false }
  }
  return { data: out, error: null, truncado: true }
}

interface ProdInfo { categoria: string; costo: number }

export default function Reportes() {
  const { esAdmin, v5 } = usePerfil()
  const { toast } = useToast()
  const [preset, setPreset] = useState<Preset>('7d')
  const hoy = inicioDia(new Date())
  const [desdeTxt, setDesdeTxt] = useState(aInput(sumarDias(hoy, -6)))
  const [hastaTxt, setHastaTxt] = useState(aInput(hoy))
  const [ventas, setVentas] = useState<VentaConDetalle[]>([])
  const [previo, setPrevio] = useState<{ neto: number; tickets: number } | null>(null)
  const [prods, setProds] = useState<Map<string, ProdInfo>>(new Map())
  const [usuarios, setUsuarios] = useState<Map<string, string>>(new Map())
  const [cargando, setCargando] = useState(true)
  const [truncado, setTruncado] = useState(false)

  const { desde, hasta } = useMemo(() => rango(preset, desdeTxt, hastaTxt), [preset, desdeTxt, hastaTxt])
  const dias = Math.max(Math.round((hasta.getTime() - desde.getTime()) / 86400000), 1)

  const cargar = useCallback(async () => {
    setCargando(true)
    const prevDesde = sumarDias(desde, -dias)
    // Sin migración v5 la columna monto_devuelto no existe: se pide '*' para no fallar
    const [act, prev, pr] = await Promise.all([
      traerVentas(desde, hasta),
      traerVentas<{ total: number; monto_devuelto?: number; estado: string }>(prevDesde, desde, '*'),
      supabase.from('productos').select('id, categoria, precio_compra').range(0, 9999)
    ])
    if (act.error) toast(act.error, 'error')
    setVentas(act.data)
    setTruncado(act.truncado)
    if (!prev.error) {
      // monto_devuelto no existe sin la migración v5 → num() lo trata como 0
      const ok = prev.data.filter((v) => v.estado === 'completada')
      setPrevio({ neto: ok.reduce((s, v) => s + num(v.total) - num(v.monto_devuelto), 0), tickets: ok.length })
    } else setPrevio(null)
    const m = new Map<string, ProdInfo>()
    ;((pr.data ?? []) as { id: string; categoria: string; precio_compra: number }[])
      .forEach((p) => m.set(p.id, { categoria: p.categoria, costo: num(p.precio_compra) }))
    setProds(m)
    setCargando(false)
  }, [desde, hasta, dias, toast])

  useEffect(() => { void cargar() }, [cargar])

  // Correos de los vendedores (solo admin con migración v5)
  useEffect(() => {
    if (!v5 || !esAdmin) return
    supabase.from('perfiles').select('user_id, email, nombre').then(({ data, error }) => {
      if (error && !faltaTabla(error)) return
      const m = new Map<string, string>()
      ;((data ?? []) as { user_id: string; email: string | null; nombre: string | null }[])
        .forEach((u) => m.set(u.user_id, u.nombre || u.email || 'Usuario'))
      setUsuarios(m)
    })
  }, [v5, esAdmin])

  /* ─── Cálculos ─────────────────────────────────────────────────────── */
  const r = useMemo(() => {
    const ok = ventas.filter((v) => v.estado === 'completada')
    const anuladas = ventas.length - ok.length
    let bruto = 0, neto = 0, descuentos = 0, devoluciones = 0, costo = 0, unidades = 0
    const porDia = new Map<string, number>()
    const porHora = new Array(24).fill(0) as number[]
    const porMetodo = new Map<string, number>()
    const porCat = new Map<string, number>()
    const porTalla = new Map<string, number>()
    const porProd = new Map<string, { nombre: string; unidades: number; ingreso: number; ganancia: number }>()
    const porVendedor = new Map<string, number>()

    for (const v of ok) {
      const total = num(v.total), dev = num(v.monto_devuelto)
      const netoV = total - dev
      bruto += total + num(v.descuento_monto); neto += netoV
      descuentos += num(v.descuento_monto); devoluciones += dev
      const f = new Date(v.created_at)
      const kDia = aInput(f)
      porDia.set(kDia, (porDia.get(kDia) ?? 0) + netoV)
      porHora[f.getHours()] += netoV
      const met = v.metodo_pago === 'yape' ? 'Yape / Plin' : v.metodo_pago === 'tarjeta' ? 'Tarjeta' : v.metodo_pago === 'efectivo' ? 'Efectivo' : 'Transferencia'
      porMetodo.set(met, (porMetodo.get(met) ?? 0) + netoV)
      porVendedor.set(v.usuario_id, (porVendedor.get(v.usuario_id) ?? 0) + netoV)

      const factor = 1 - num(v.descuento_pct) / 100
      for (const d of v.detalle_ventas) {
        const netas = d.cantidad - (d.cantidad_devuelta ?? 0)
        if (netas <= 0) continue
        const ingreso = num(d.precio_unitario) * netas * factor
        const info = d.producto_id ? prods.get(d.producto_id) : undefined
        const c = (d.costo_unitario !== null && d.costo_unitario !== undefined ? num(d.costo_unitario) : info?.costo ?? 0) * netas
        costo += c; unidades += netas
        const cat = info?.categoria ?? 'Sin categoría'
        porCat.set(cat, (porCat.get(cat) ?? 0) + ingreso)
        if (d.talla) porTalla.set(d.talla, (porTalla.get(d.talla) ?? 0) + netas)
        const k = d.producto_id ?? d.nombre
        const pp = porProd.get(k) ?? { nombre: `${d.nombre}${d.talla ? ` (${d.talla})` : ''}`, unidades: 0, ingreso: 0, ganancia: 0 }
        pp.unidades += netas; pp.ingreso += ingreso; pp.ganancia += ingreso - c
        porProd.set(k, pp)
      }
    }

    // Serie diaria completa (incluye días sin ventas)
    const serie: { k: string; label: string; v: number }[] = []
    if (dias === 1) {
      porHora.forEach((v, h) => { if (h >= 8 && h <= 22) serie.push({ k: String(h), label: `${h}:00`, v }) })
    } else if (dias > 62) {
      // Rangos largos: agrupado por mes
      const porMes = new Map<string, number>()
      porDia.forEach((v, k) => porMes.set(k.slice(0, 7), (porMes.get(k.slice(0, 7)) ?? 0) + v))
      for (let d = new Date(desde.getFullYear(), desde.getMonth(), 1); d < hasta; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
        const k = aInput(d).slice(0, 7)
        serie.push({ k, label: d.toLocaleDateString('es-PE', { month: 'short', year: '2-digit' }), v: porMes.get(k) ?? 0 })
      }
    } else {
      for (let i = 0; i < dias; i++) {
        const d = sumarDias(desde, i)
        const k = aInput(d)
        serie.push({ k, label: d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' }), v: porDia.get(k) ?? 0 })
      }
    }
    const horaPico = porHora.indexOf(Math.max(...porHora))
    const ordenar = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])
    const ganancia = neto - costo
    return {
      neto, bruto, descuentos, devoluciones, ganancia, unidades, tickets: ok.length, anuladas,
      margen: neto > 0 ? (ganancia / neto) * 100 : 0,
      promedio: ok.length ? neto / ok.length : 0,
      serie, horaPico: neto > 0 ? horaPico : null,
      metodos: ordenar(porMetodo), categorias: ordenar(porCat), tallas: ordenar(porTalla),
      vendedores: ordenar(porVendedor),
      productos: [...porProd.values()].sort((a, b) => b.ingreso - a.ingreso)
    }
  }, [ventas, prods, dias, desde, hasta])

  const delta = (actual: number, antes: number | undefined) =>
    antes === undefined || antes === 0 ? null : ((actual - antes) / antes) * 100

  const exportar = () => {
    if (r.productos.length === 0) { toast('No hay datos en este rango', 'info'); return }
    descargarCSV(`reporte-productos-${aInput(desde)}_${aInput(sumarDias(hasta, -1))}.csv`,
      ['Producto', 'Unidades', 'Ingreso S/', ...(esAdmin ? ['Ganancia S/'] : [])],
      r.productos.map((p) => [p.nombre, p.unidades, Math.round(p.ingreso * 100) / 100,
        ...(esAdmin ? [Math.round(p.ganancia * 100) / 100] : [])]))
  }

  return (
    <div className="max-w-6xl space-y-5">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <p className="eyebrow">Análisis</p>
          <h1 className="font-display font-black text-3xl tracking-tight text-bone">Reportes</h1>
          <p className="text-xs text-muted mt-1">
            {esAdmin ? 'Ventas de todo el equipo.' : 'Tus ventas.'} Montos netos de descuentos y devoluciones.
          </p>
        </div>
        <button onClick={exportar} className="btn-ghost !py-2 !text-xs">Descargar Excel</button>
      </div>

      {/* Filtros en una sola fila */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-0.5 p-1 rounded-xl" style={{ background: 'var(--c-surface-sm)', border: '1px solid var(--c-border)' }}>
          {PRESETS.map((p) => (
            <button key={p.id} onClick={() => setPreset(p.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${preset === p.id ? 'bg-ember text-ink' : 'text-muted hover:text-bone'}`}>
              {p.label}
            </button>
          ))}
        </div>
        {preset === 'custom' && (
          <div className="flex items-center gap-2">
            <input type="date" className="input !py-1.5 !text-xs !w-auto" value={desdeTxt} max={aInput(hoy)} onChange={(e) => setDesdeTxt(e.target.value)} aria-label="Desde" />
            <span className="text-muted text-xs">a</span>
            <input type="date" className="input !py-1.5 !text-xs !w-auto" value={hastaTxt} max={aInput(hoy)} onChange={(e) => setHastaTxt(e.target.value)} aria-label="Hasta" />
          </div>
        )}
      </div>

      {truncado && <p className="text-xs text-warn">Rango muy amplio: se muestran las primeras 20 000 ventas.</p>}

      {cargando ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-24 rounded-xl" />)}</div>
      ) : (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="Ventas netas" valor={money(r.neto)} delta={delta(r.neto, previo?.neto)} destacado />
            <Kpi label="Tickets" valor={String(r.tickets)} delta={delta(r.tickets, previo?.tickets)}
              sub={r.anuladas ? `${r.anuladas} anulada(s)` : undefined} />
            <Kpi label="Ticket promedio" valor={money(r.promedio)} sub={`${r.unidades} prendas`} />
            {esAdmin
              ? <Kpi label="Ganancia bruta" valor={money(r.ganancia)} sub={`Margen ${r.margen.toFixed(1)}%`} />
              : <Kpi label="Hora pico" valor={r.horaPico === null ? '—' : `${r.horaPico}:00`} />}
          </div>
          {(r.descuentos > 0 || r.devoluciones > 0) && (
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-stone px-1">
              <span>Descuentos otorgados: <b className="text-bone font-mono">{money(r.descuentos)}</b></span>
              <span>Devoluciones: <b className="text-bone font-mono">{money(r.devoluciones)}</b></span>
              {esAdmin && r.horaPico !== null && <span>Hora pico: <b className="text-bone">{r.horaPico}:00</b></span>}
            </div>
          )}

          {/* Serie temporal */}
          <section className="card p-5">
            <h2 className="font-display font-bold text-base text-bone">{dias === 1 ? 'Ventas por hora' : dias > 62 ? 'Ventas por mes' : 'Ventas por día'}</h2>
            <p className="text-xs text-muted mb-4">Ventas netas en soles</p>
            {r.neto === 0 ? <Vacio /> : <Columnas datos={r.serie} />}
          </section>

          <div className="grid lg:grid-cols-2 gap-5">
            <section className="card p-5">
              <h2 className="font-display font-bold text-base text-bone mb-4">Por método de pago</h2>
              {r.metodos.length === 0 ? <Vacio /> : <Barras datos={r.metodos} formato={money} />}
            </section>
            <section className="card p-5">
              <h2 className="font-display font-bold text-base text-bone mb-4">Por categoría</h2>
              {r.categorias.length === 0 ? <Vacio /> : <Barras datos={r.categorias.slice(0, 8)} formato={money} />}
            </section>
            <section className="card p-5">
              <h2 className="font-display font-bold text-base text-bone mb-4">Tallas más vendidas</h2>
              {r.tallas.length === 0 ? <Vacio /> : <Barras datos={r.tallas.slice(0, 8)} formato={(n) => `${n} uds`} />}
            </section>
            {esAdmin && v5 && r.vendedores.length > 0 ? (
              <section className="card p-5">
                <h2 className="font-display font-bold text-base text-bone mb-4">Por vendedor</h2>
                <Barras datos={r.vendedores.map(([id, v]) => [usuarios.get(id) ?? 'Usuario', v] as [string, number])} formato={money} />
              </section>
            ) : (
              <section className="card p-5">
                <h2 className="font-display font-bold text-base text-bone mb-4">Resumen</h2>
                <dl className="space-y-2 text-sm">
                  <Fila k="Venta bruta (antes de descuentos)" v={money(r.bruto)} />
                  <Fila k="Descuentos" v={`- ${money(r.descuentos)}`} />
                  <Fila k="Devoluciones" v={`- ${money(r.devoluciones)}`} />
                  <Fila k="Venta neta" v={money(r.neto)} fuerte />
                </dl>
              </section>
            )}
          </div>

          {/* Top productos (tabla) */}
          <section className="card p-0 overflow-hidden">
            <div className="px-5 py-4" style={{ borderBottom: '1px solid var(--c-divider)' }}>
              <h2 className="font-display font-bold text-base text-bone">Productos más vendidos</h2>
            </div>
            {r.productos.length === 0 ? <div className="p-5"><Vacio /></div> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[10.5px] uppercase tracking-wider text-muted">
                      <th className="px-5 py-2.5 font-semibold">#</th>
                      <th className="px-3 py-2.5 font-semibold">Producto</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Unidades</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Ingreso</th>
                      {esAdmin && <th className="px-5 py-2.5 font-semibold text-right">Ganancia</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {r.productos.slice(0, 15).map((p, i) => (
                      <tr key={p.nombre + i} style={{ borderTop: '1px solid var(--c-divider)' }}>
                        <td className="px-5 py-2.5 font-mono text-muted">{i + 1}</td>
                        <td className="px-3 py-2.5 text-bone">{p.nombre}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-stone">{p.unidades}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-bone">{money(p.ingreso)}</td>
                        {esAdmin && <td className="px-5 py-2.5 text-right font-mono text-stone">{money(p.ganancia)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {esAdmin && (
            <p className="text-[11px] text-muted px-1">
              La ganancia usa el costo registrado al momento de la venta (o el costo actual de la prenda en ventas anteriores a la migración v5).
            </p>
          )}
        </>
      )}
    </div>
  )
}

/* ─── Piezas ─────────────────────────────────────────────────────────── */
function Kpi({ label, valor, delta, sub, destacado }: { label: string; valor: string; delta?: number | null; sub?: string; destacado?: boolean }) {
  return (
    <div className="card p-4">
      <p className="text-[10.5px] uppercase tracking-wider text-muted">{label}</p>
      <p className={`font-mono font-black text-2xl mt-0.5 ${destacado ? 'text-ember' : 'text-bone'}`}>{valor}</p>
      <div className="mt-1 flex items-center gap-2 text-[11px]">
        {delta !== null && delta !== undefined && (
          <span className={`font-semibold ${delta >= 0 ? 'text-success' : 'text-danger'}`}>
            {delta >= 0 ? '▲' : '▼'} {Math.abs(delta).toFixed(0)}%
            <span className="text-muted font-normal"> vs. período anterior</span>
          </span>
        )}
        {sub && <span className="text-muted">{sub}</span>}
      </div>
    </div>
  )
}

function Fila({ k, v, fuerte }: { k: string; v: string; fuerte?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-stone">{k}</dt>
      <dd className={`font-mono ${fuerte ? 'font-bold text-bone' : 'text-stone'}`}>{v}</dd>
    </div>
  )
}

const Vacio = () => <p className="text-sm text-muted py-8 text-center">Sin ventas en este rango.</p>

/** Barras horizontales de una sola serie, con el valor como texto al lado. */
function Barras({ datos, formato }: { datos: [string, number][]; formato: (n: number) => string }) {
  const max = Math.max(...datos.map(([, v]) => v), 1)
  return (
    <ul className="space-y-2.5">
      {datos.map(([k, v]) => (
        <li key={k} className="grid grid-cols-[96px_1fr_auto] items-center gap-3" title={`${k}: ${formato(v)}`}>
          <span className="text-sm text-stone truncate">{k}</span>
          <div className="h-2.5 rounded-full" style={{ background: 'var(--c-surface-md)' }}>
            <div className="h-full rounded-full bg-ember transition-[width] duration-500" style={{ width: `${Math.max((v / max) * 100, 1.5)}%` }} />
          </div>
          <span className="font-mono text-sm font-semibold text-bone tabular-nums">{formato(v)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Columnas verticales (serie temporal) con tooltip al pasar el cursor o tocar. */
function Columnas({ datos }: { datos: { k: string; label: string; v: number }[] }) {
  const [activo, setActivo] = useState<number | null>(null)
  const max = Math.max(...datos.map((d) => d.v), 1)
  const H = 180
  const cada = Math.ceil(datos.length / 10)
  return (
    <div className="relative">
      <div className="flex items-end gap-[2px] h-[180px] border-b" style={{ borderColor: 'var(--c-border-lg)' }}
        onMouseLeave={() => setActivo(null)}>
        {datos.map((d, i) => (
          <button key={d.k} type="button"
            className="relative flex-1 h-full flex items-end group focus:outline-none"
            onMouseEnter={() => setActivo(i)} onFocus={() => setActivo(i)} onClick={() => setActivo(i)}
            aria-label={`${d.label}: ${money(d.v)}`}>
            <span className={`w-full rounded-t-[4px] transition-opacity ${activo === null || activo === i ? 'bg-ember' : 'bg-ember opacity-40'}`}
              style={{ height: `${d.v > 0 ? Math.max((d.v / max) * H, 3) : 0}px` }} />
          </button>
        ))}
      </div>
      <div className="flex gap-[2px] mt-1.5">
        {datos.map((d, i) => (
          <span key={d.k} className="flex-1 text-center text-[9.5px] text-muted truncate">{i % cada === 0 ? d.label : ''}</span>
        ))}
      </div>
      {activo !== null && datos[activo] && (
        <div className="absolute -top-2 pointer-events-none rounded-lg px-2.5 py-1.5 text-xs shadow-card-hover"
          style={{
            left: `${((activo + 0.5) / datos.length) * 100}%`, transform: 'translate(-50%, -100%)',
            background: 'var(--c-card)', border: '1px solid var(--c-border-lg)'
          }}>
          <p className="text-muted whitespace-nowrap">{datos[activo].label}</p>
          <p className="font-mono font-bold text-bone whitespace-nowrap">{money(datos[activo].v)}</p>
        </div>
      )}
    </div>
  )
}
