import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useCaja } from '../context/CajaContext'
import { usePerfil } from '../context/PerfilContext'
import { num } from '../lib/db'
import { money, hora, folio } from '../utils/format'

interface VentaMin {
  id: string; correlativo: number; total: number; monto_devuelto?: number
  estado: string; metodo_pago: string; created_at: string
  detalle_ventas: { cantidad: number }[]
}
interface ProdMin { id: string; nombre: string; talla: string; color: string; stock: number; stock_minimo: number; imagen_url: string | null }

const inicioDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const clave = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

export default function Dashboard() {
  const { user } = useAuth()
  const { abierta, caja } = useCaja()
  const { nombre, esAdmin } = usePerfil()
  const [ventas, setVentas] = useState<VentaMin[]>([])
  const [bajoStock, setBajoStock] = useState<ProdMin[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let vivo = true
    const desde = inicioDia(new Date()); desde.setDate(desde.getDate() - 6)
    ;(async () => {
      // Solo las columnas necesarias: menos tráfico hacia Supabase
      const [v, p] = await Promise.all([
        supabase.from('ventas')
          // '*' incluye monto_devuelto cuando la migración v5 existe, sin fallar cuando no
          .select('*, detalle_ventas(cantidad)')
          .gte('created_at', desde.toISOString()).order('created_at', { ascending: false }).limit(1000),
        supabase.from('productos')
          .select('id, nombre, talla, color, stock, stock_minimo, imagen_url')
          .eq('activo', true).lte('stock', 50).order('stock', { ascending: true }).limit(300)
      ])
      if (!vivo) return
      setVentas(((v.data ?? []) as VentaMin[]).filter((x) => x.estado === 'completada'))
      setBajoStock(((p.data ?? []) as ProdMin[]).filter((x) => x.stock <= x.stock_minimo))
      setLoading(false)
    })()
    return () => { vivo = false }
  }, [caja?.num_ventas])

  const r = useMemo(() => {
    const hoy = inicioDia(new Date())
    const ayer = new Date(hoy); ayer.setDate(ayer.getDate() - 1)
    const porDia = new Map<string, number>()
    let hoyTotal = 0, hoyTickets = 0, hoyPrendas = 0, ayerTotal = 0
    for (const v of ventas) {
      const f = new Date(v.created_at)
      const neto = num(v.total) - num(v.monto_devuelto)
      porDia.set(clave(f), (porDia.get(clave(f)) ?? 0) + neto)
      if (f >= hoy) {
        hoyTotal += neto; hoyTickets++
        hoyPrendas += v.detalle_ventas.reduce((s, d) => s + d.cantidad, 0)
      } else if (f >= ayer) ayerTotal += neto
    }
    const semana = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(hoy); d.setDate(d.getDate() - 6 + i)
      return { label: d.toLocaleDateString('es-PE', { weekday: 'short' }).replace('.', ''), v: porDia.get(clave(d)) ?? 0, hoy: i === 6 }
    })
    return {
      hoyTotal, hoyTickets, hoyPrendas, ayerTotal,
      promedio: hoyTickets ? hoyTotal / hoyTickets : 0,
      semana, semanaTotal: semana.reduce((s, d) => s + d.v, 0),
      recientes: ventas.filter((v) => new Date(v.created_at) >= hoy).slice(0, 6)
    }
  }, [ventas])

  const h = new Date().getHours()
  const saludo = h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'
  const quien = nombre || (user?.email ?? '').split('@')[0] || 'equipo'
  const fechaTxt = new Date().toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' })
  const fecha = fechaTxt.charAt(0).toUpperCase() + fechaTxt.slice(1)
  const varAyer = r.ayerTotal > 0 ? ((r.hoyTotal - r.ayerTotal) / r.ayerTotal) * 100 : null

  return (
    <div className="space-y-5 animate-slide-up">
      {/* ── Encabezado ── */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{fecha}</p>
          <h1 className="font-display font-black text-[28px] sm:text-4xl text-bone leading-tight tracking-tight mt-0.5">
            {saludo}, <span className="capitalize">{quien}</span>
          </h1>
        </div>
        <Link to="/pos" className="btn-primary gap-2 !px-5">
          <PlusIcon /> Nueva venta
        </Link>
      </div>

      {/* ── Caja cerrada ── */}
      {!abierta && (
        <div className="card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4 justify-between"
          style={{ background: 'var(--c-banner-bg)', borderColor: 'rgb(var(--ember) / 0.22)' }}>
          <div className="flex items-start gap-3.5">
            <span className="grid place-items-center h-10 w-10 shrink-0 rounded-xl bg-ember/10 text-ember"><LockIcon /></span>
            <div>
              <p className="font-display font-bold text-base text-bone">Tu caja está cerrada</p>
              <p className="text-sm text-stone mt-0.5">Ábrela con el sencillo del día para empezar a registrar ventas.</p>
            </div>
          </div>
          <Link to="/caja" className="btn-primary whitespace-nowrap shrink-0">Abrir caja</Link>
        </div>
      )}

      {/* ── Indicadores ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi titulo="Vendido hoy" valor={money(r.hoyTotal)} destacado cargando={loading}
          pie={varAyer === null ? 'Sin ventas ayer' : `${varAyer >= 0 ? '▲' : '▼'} ${Math.abs(varAyer).toFixed(0)}% vs. ayer`}
          tono={varAyer === null ? undefined : varAyer >= 0 ? 'ok' : 'mal'} />
        <Kpi titulo="Tickets" valor={String(r.hoyTickets)} cargando={loading} pie="ventas de hoy" />
        <Kpi titulo="Ticket promedio" valor={money(r.promedio)} cargando={loading} pie="por venta" />
        <Kpi titulo="Prendas vendidas" valor={String(r.hoyPrendas)} cargando={loading} pie="unidades hoy" />
      </div>

      <div className="grid lg:grid-cols-[1.6fr_1fr] gap-5">
        {/* ── Semana ── */}
        <section className="card p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-base text-bone">Últimos 7 días</h2>
              <p className="text-xs text-muted mt-0.5">{esAdmin ? 'Ventas netas de la tienda' : 'Tus ventas netas'}</p>
            </div>
            <p className="font-mono font-bold text-lg text-bone">{money(r.semanaTotal)}</p>
          </div>
          <Semana datos={r.semana} />
          <Link to="/reportes" className="mt-4 inline-flex text-xs font-semibold text-ember hover:underline">Ver reportes completos →</Link>
        </section>

        {/* ── Accesos rápidos ── */}
        <section className="card p-5">
          <h2 className="font-display font-bold text-base text-bone mb-3">Accesos rápidos</h2>
          <div className="grid grid-cols-2 gap-2">
            <Acceso to="/pos" icon={<BagIcon />} t="Vender" />
            <Acceso to="/inventario" icon={<BoxIcon />} t="Inventario" />
            <Acceso to="/clientes" icon={<UsersIcon />} t="Clientes" />
            <Acceso to="/catalogo" icon={<BookIcon />} t="Catálogo" />
          </div>
        </section>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        {/* ── Últimas ventas ── */}
        <section className="card p-0 overflow-hidden">
          <Cabecera titulo="Ventas de hoy" accion={<Link to="/ventas" className="text-xs font-semibold text-ember hover:underline">Ver todas</Link>} />
          {loading ? <Esqueleto /> : r.recientes.length === 0 ? (
            <Vacio texto="Aún no hay ventas hoy." />
          ) : (
            <ul>
              {r.recientes.map((v) => (
                <li key={v.id} className="flex items-center gap-3 px-5 py-3" style={{ borderTop: '1px solid var(--c-divider)' }}>
                  <span className="font-mono text-[11px] text-muted w-16 shrink-0">#{folio(v.correlativo).slice(-5)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-bone">{v.detalle_ventas.reduce((a, d) => a + d.cantidad, 0)} prenda(s)</p>
                    <p className="text-[11px] text-muted capitalize">{hora(v.created_at)} · {v.metodo_pago}</p>
                  </div>
                  <span className="font-mono font-semibold text-sm text-bone">{money(num(v.total) - num(v.monto_devuelto))}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ── Stock bajo ── */}
        <section className="card p-0 overflow-hidden">
          <Cabecera titulo="Stock por reponer" accion={
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${bajoStock.length ? 'bg-warn/10 text-warn' : 'bg-success/10 text-success'}`}>
              {bajoStock.length ? `${bajoStock.length} prenda${bajoStock.length > 1 ? 's' : ''}` : 'Todo en orden'}
            </span>} />
          {loading ? <Esqueleto /> : bajoStock.length === 0 ? (
            <Vacio texto="Todo el inventario está por encima del mínimo." />
          ) : (
            <ul>
              {bajoStock.slice(0, 6).map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-5 py-2.5" style={{ borderTop: '1px solid var(--c-divider)' }}>
                  <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-coal">
                    {p.imagen_url && <img src={p.imagen_url} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-bone truncate">{p.nombre}</p>
                    <p className="text-[11px] text-muted">T.{p.talla} · {p.color}</p>
                  </div>
                  <span className={`font-mono text-sm font-bold ${p.stock === 0 ? 'text-danger' : 'text-warn'}`}>{p.stock}/{p.stock_minimo}</span>
                </li>
              ))}
            </ul>
          )}
          {bajoStock.length > 6 && (
            <Link to="/inventario" className="block px-5 py-3 text-xs font-semibold text-ember hover:underline" style={{ borderTop: '1px solid var(--c-divider)' }}>
              Ver las {bajoStock.length} prendas →
            </Link>
          )}
        </section>
      </div>
    </div>
  )
}

/* ─── Piezas ─── */
function Kpi({ titulo, valor, pie, destacado, tono, cargando }: {
  titulo: string; valor: string; pie?: string; destacado?: boolean; tono?: 'ok' | 'mal'; cargando?: boolean
}) {
  return (
    <div className="card p-4 sm:p-5">
      <p className="text-xs font-medium text-muted">{titulo}</p>
      {cargando ? <div className="skeleton h-7 w-24 mt-2" /> : (
        <p className={`font-mono font-bold text-xl sm:text-2xl mt-1 tracking-tight ${destacado ? 'text-ember' : 'text-bone'}`}>{valor}</p>
      )}
      {pie && <p className={`text-[11px] mt-1 ${tono === 'ok' ? 'text-success' : tono === 'mal' ? 'text-danger' : 'text-muted'}`}>{pie}</p>}
    </div>
  )
}

function Semana({ datos }: { datos: { label: string; v: number; hoy: boolean }[] }) {
  const max = Math.max(...datos.map((d) => d.v), 1)
  return (
    <div className="mt-4 grid grid-cols-7 gap-2 items-end h-36">
      {datos.map((d) => (
        <div key={d.label + d.hoy} className="flex flex-col items-center gap-1.5 h-full justify-end" title={`${d.label}: ${money(d.v)}`}>
          <div className={`w-full max-w-[36px] rounded-t-[4px] ${d.hoy ? 'bg-ember' : 'bg-ember/35'}`}
            style={{ height: `${d.v > 0 ? Math.max((d.v / max) * 100, 4) : 2}%` }} />
          <span className={`text-[10.5px] capitalize ${d.hoy ? 'text-bone font-semibold' : 'text-muted'}`}>{d.label}</span>
        </div>
      ))}
    </div>
  )
}

function Acceso({ to, icon, t }: { to: string; icon: ReactNode; t: string }) {
  return (
    <Link to={to} className="flex flex-col items-start gap-3 rounded-xl p-3.5 transition-colors hover:bg-bone/[0.04]"
      style={{ border: '1px solid var(--c-border)' }}>
      <span className="grid place-items-center h-9 w-9 rounded-lg bg-ember/10 text-ember">{icon}</span>
      <span className="text-sm font-semibold text-bone">{t}</span>
    </Link>
  )
}

const Cabecera = ({ titulo, accion }: { titulo: string; accion: ReactNode }) => (
  <div className="flex items-center justify-between px-5 py-4">
    <h2 className="font-display font-bold text-base text-bone">{titulo}</h2>{accion}
  </div>
)
const Esqueleto = () => <div className="p-5 space-y-2.5">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-9" />)}</div>
const Vacio = ({ texto }: { texto: string }) => <p className="text-sm text-muted text-center px-5 py-10" style={{ borderTop: '1px solid var(--c-divider)' }}>{texto}</p>

function I({ children }: { children: ReactNode }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
}
const PlusIcon  = () => <I><path d="M12 5v14M5 12h14" /></I>
const LockIcon  = () => <I><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></I>
const BagIcon   = () => <I><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" /><path d="M3 6h18M16 10a4 4 0 0 1-8 0" /></I>
const BoxIcon   = () => <I><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" /><path d="m3.3 7 8.7 5 8.7-5M12 22V12" /></I>
const UsersIcon = () => <I><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></I>
const BookIcon  = () => <I><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" /><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" /></I>
