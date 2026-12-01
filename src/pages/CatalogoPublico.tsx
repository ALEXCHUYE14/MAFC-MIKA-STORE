import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { TIENDA } from '../lib/constants'
import { enlaceWhatsApp } from '../lib/db'
import { money } from '../utils/format'

/* Respuesta compacta de la función catalogo_publico (claves cortas = menos tráfico) */
interface ProdPub { n: string; c: string; t: string; co: string; p: number | null; i: string | null; d: boolean }
interface DatosPub {
  catalogo: { titulo: string; subtitulo: string; portada: string | null; mensaje: string; precios: boolean }
  tienda: { nombre: string; direccion: string; telefono: string; logo: string | null } | null
  productos: ProdPub[]
}
interface Modelo {
  clave: string; nombre: string; categoria: string; imagen: string | null
  tallas: { t: string; d: boolean }[]; colores: string[]; min: number | null; max: number | null; disponible: boolean
}

const CACHE_MIN = 5
const ORDEN = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'U']
const ordTalla = (a: string, b: string) => {
  const ia = ORDEN.indexOf(a), ib = ORDEN.indexOf(b)
  if (ia >= 0 && ib >= 0) return ia - ib
  const na = Number(a), nb = Number(b)
  return Number.isFinite(na) && Number.isFinite(nb) ? na - nb : a.localeCompare(b)
}
const https = (u: string | null | undefined) => (u && /^https:\/\//i.test(u) ? u : null)

function agrupar(ps: ProdPub[]): Modelo[] {
  const m = new Map<string, Modelo>()
  for (const p of ps) {
    const k = `${p.c}::${p.n.trim().toLowerCase()}`
    let x = m.get(k)
    if (!x) {
      x = { clave: k, nombre: p.n.trim(), categoria: p.c, imagen: https(p.i), tallas: [], colores: [], min: p.p, max: p.p, disponible: false }
      m.set(k, x)
    }
    const ex = x.tallas.find((t) => t.t === p.t)
    if (ex) ex.d = ex.d || p.d
    else x.tallas.push({ t: p.t, d: p.d })
    if (p.co && p.co !== '-' && !x.colores.includes(p.co)) x.colores.push(p.co)
    if (p.p !== null) { x.min = x.min === null ? p.p : Math.min(x.min, p.p); x.max = x.max === null ? p.p : Math.max(x.max, p.p) }
    if (!x.imagen) x.imagen = https(p.i)
    x.disponible = x.disponible || p.d
  }
  return [...m.values()].map((x) => ({ ...x, tallas: [...x.tallas].sort((a, b) => ordTalla(a.t, b.t)) }))
}

export default function CatalogoPublico() {
  const { slug = '' } = useParams()
  const [datos, setDatos] = useState<DatosPub | null>(null)
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'no-existe' | 'error'>('cargando')
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const [abierto, setAbierto] = useState<Modelo | null>(null)

  useEffect(() => {
    let vivo = true
    const claveCache = `cat-pub:${slug}`
    try {
      const c = JSON.parse(sessionStorage.getItem(claveCache) ?? 'null') as { t: number; d: DatosPub } | null
      if (c && Date.now() - c.t < CACHE_MIN * 60_000) { setDatos(c.d); setEstado('ok'); return }
    } catch { /* sin caché */ }
    supabase.rpc('catalogo_publico', { p_slug: slug }).then(({ data, error }) => {
      if (!vivo) return
      if (error) { setEstado('error'); return }
      if (!data) { setEstado('no-existe'); return }
      const d = data as DatosPub
      setDatos(d); setEstado('ok')
      try { sessionStorage.setItem(claveCache, JSON.stringify({ t: Date.now(), d })) } catch { /* lleno */ }
    })
    return () => { vivo = false }
  }, [slug])

  const nombreTienda = datos?.tienda?.nombre || TIENDA.nombre
  useEffect(() => {
    if (datos) document.title = `${datos.catalogo.titulo} · ${nombreTienda}`
  }, [datos, nombreTienda])

  const modelos = useMemo(() => agrupar(datos?.productos ?? []), [datos])
  const categorias = useMemo(() => [...new Set(modelos.map((m) => m.categoria))], [modelos])
  const visibles = useMemo(() => {
    const t = q.trim().toLowerCase()
    return modelos.filter((m) => (!cat || m.categoria === cat) && (!t || `${m.nombre} ${m.colores.join(' ')} ${m.categoria}`.toLowerCase().includes(t)))
  }, [modelos, cat, q])

  if (estado === 'cargando') return <Pantalla><div className="w-10 h-10 rounded-full border-2 border-[#F3B6C5] border-t-[#B0161C] animate-spin" /></Pantalla>
  if (estado !== 'ok' || !datos) {
    return (
      <Pantalla>
        <div className="text-center max-w-sm px-6">
          <img src={TIENDA.logo} alt="" className="h-16 w-16 rounded-full mx-auto mb-4" />
          <h1 className="text-xl font-extrabold text-[#1C1A17]" style={{ fontFamily: 'Archivo, sans-serif' }}>
            {estado === 'no-existe' ? 'Este catálogo no está disponible' : 'No pudimos cargar el catálogo'}
          </h1>
          <p className="text-sm text-[#6B675F] mt-2">
            {estado === 'no-existe' ? 'Puede que el enlace haya cambiado o esté en pausa.' : 'Revisa tu conexión e inténtalo de nuevo.'}
          </p>
          {estado === 'error' && <button onClick={() => window.location.reload()} className="mt-5 h-11 px-6 rounded-full bg-[#B0161C] text-white font-semibold">Reintentar</button>}
        </div>
      </Pantalla>
    )
  }

  const { catalogo, tienda } = datos
  const logo = https(tienda?.logo) ?? TIENDA.logo
  const msgBase = catalogo.mensaje.trim() || `Hola ${nombreTienda}, me interesa esta prenda:`
  const waGeneral = enlaceWhatsApp(tienda?.telefono, `Hola ${nombreTienda}, vi su catálogo "${catalogo.titulo}" y quisiera información.`)
  const portada = https(catalogo.portada)

  return (
    <div className="min-h-screen bg-[#FBF7F5] text-[#1C1A17] cat-pub">
      {/* ── Portada ── */}
      <header className="relative">
        <div className={`relative overflow-hidden bg-[#F7D3DC] ${portada ? 'h-[46vh] min-h-[300px] max-h-[520px]' : 'h-[230px] sm:h-[260px]'}`}>
          {portada
            ? <img src={portada} alt="" className="absolute inset-0 w-full h-full object-cover" />
            : <div className="absolute inset-0" style={{ background: 'radial-gradient(120% 90% at 80% 10%, #F9B7C8 0%, #F3D5DC 45%, #FBF7F5 100%)' }} />}
          <div className="absolute inset-0" style={{ background: portada ? 'linear-gradient(180deg, rgba(0,0,0,0.05) 30%, rgba(0,0,0,0.62) 100%)' : 'none' }} />
          <div className="absolute inset-x-0 bottom-0 mx-auto max-w-6xl px-5 sm:px-8 pb-8">
            <div className="flex items-center gap-3 mb-4">
              <img src={logo} alt={nombreTienda} className="h-12 w-12 sm:h-14 sm:w-14 rounded-full object-cover ring-2 ring-white/80 bg-white" />
              <span className={`text-sm font-semibold ${portada ? 'text-white/95' : 'text-[#5C1A22]'}`}>{nombreTienda}</span>
            </div>
            <h1 className={`text-[32px] sm:text-5xl font-black leading-[1.02] tracking-tight ${portada ? 'text-white' : 'text-[#2A0E12]'}`}
              style={{ fontFamily: 'Archivo, sans-serif' }}>
              {catalogo.titulo}
            </h1>
            {catalogo.subtitulo && <p className={`mt-2 text-[15px] sm:text-base max-w-xl ${portada ? 'text-white/90' : 'text-[#5C4A4D]'}`}>{catalogo.subtitulo}</p>}
          </div>
        </div>
      </header>

      {/* ── Filtros ── */}
      <div className="sticky top-0 z-20 bg-[#FBF7F5]/90 backdrop-blur-md border-b border-[#EFE4E1]" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="mx-auto max-w-6xl px-5 sm:px-8 py-3 space-y-3">
          <div className="relative">
            <svg className="absolute left-4 top-1/2 -translate-y-1/2 text-[#9C8F8C]" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar prenda o color"
              className="w-full h-12 rounded-full bg-white pl-11 pr-4 text-[16px] outline-none border border-[#EADCD8] focus:border-[#B0161C] focus:ring-4 focus:ring-[#B0161C]/10" />
          </div>
          {categorias.length > 1 && (
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-5 px-5 sm:mx-0 sm:px-0">
              {['', ...categorias].map((c) => (
                <button key={c || 'todo'} onClick={() => setCat(c)}
                  className={`shrink-0 h-9 px-4 rounded-full text-sm font-semibold transition-colors
                    ${cat === c ? 'bg-[#1C1A17] text-white' : 'bg-white text-[#5C524F] border border-[#EADCD8]'}`}>
                  {c || 'Todo'}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Productos ── */}
      <main className="mx-auto max-w-6xl px-5 sm:px-8 py-6 pb-28">
        <p className="text-sm text-[#7A6F6C] mb-4">{visibles.length} {visibles.length === 1 ? 'prenda' : 'prendas'}</p>
        {visibles.length === 0 ? (
          <p className="py-16 text-center text-[#7A6F6C]">No encontramos prendas con esa búsqueda.</p>
        ) : (
          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-7 sm:gap-x-6">
            {visibles.map((m) => (
              <li key={m.clave}>
                <button onClick={() => setAbierto(m)} className="group w-full text-left">
                  <div className="relative aspect-[4/5] rounded-2xl overflow-hidden bg-[#F3E9E6]">
                    {m.imagen
                      ? <img src={m.imagen} alt={m.nombre} loading="lazy" decoding="async"
                          className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
                      : <div className="absolute inset-0 grid place-items-center text-xs text-[#A8988F]">Foto pronto</div>}
                    {!m.disponible && <span className="absolute top-2.5 left-2.5 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white/90 text-[#5C524F]">Agotado</span>}
                  </div>
                  <p className="mt-2.5 text-[14px] font-semibold leading-snug line-clamp-2">{m.nombre}</p>
                  {catalogo.precios && m.min !== null && (
                    <p className="mt-0.5 text-[15px] font-bold text-[#B0161C]">
                      {m.min === m.max ? money(m.min) : `Desde ${money(m.min)}`}
                    </p>
                  )}
                  <p className="mt-1 text-[12px] text-[#8A7F7C] truncate">Tallas {m.tallas.map((t) => t.t).join(' · ')}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>

      {/* ── Pie ── */}
      <footer className="border-t border-[#EFE4E1] bg-white">
        <div className="mx-auto max-w-6xl px-5 sm:px-8 py-8 pb-28 flex flex-col sm:flex-row gap-4 sm:items-center justify-between text-sm text-[#6B5F5C]">
          <div className="flex items-center gap-3">
            <img src={logo} alt="" className="h-10 w-10 rounded-full object-cover" />
            <div>
              <p className="font-semibold text-[#1C1A17]">{nombreTienda}</p>
              {tienda?.direccion && <p>{tienda.direccion}</p>}
            </div>
          </div>
          {tienda?.telefono && <p>WhatsApp: {tienda.telefono}</p>}
        </div>
      </footer>

      {/* ── Botón flotante WhatsApp ── */}
      {waGeneral && (
        <a href={waGeneral} target="_blank" rel="noopener noreferrer" aria-label="Escribir por WhatsApp"
          className="fixed z-30 right-4 sm:right-6 h-14 pl-4 pr-5 rounded-full bg-[#1FAF54] text-white font-semibold shadow-[0_10px_30px_-8px_rgba(31,175,84,0.6)] flex items-center gap-2"
          style={{ bottom: 'calc(16px + env(safe-area-inset-bottom))' }}>
          <WaIcon /> <span className="text-[15px]">Pedir</span>
        </a>
      )}

      {abierto && (
        <Detalle m={abierto} precios={catalogo.precios} telefono={tienda?.telefono ?? ''} mensaje={msgBase}
          onClose={() => setAbierto(null)} />
      )}
    </div>
  )
}

function Detalle({ m, precios, telefono, mensaje, onClose }: { m: Modelo; precios: boolean; telefono: string; mensaje: string; onClose: () => void }) {
  const [talla, setTalla] = useState(m.tallas.find((t) => t.d)?.t ?? '')
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [onClose])

  const texto = `${mensaje} ${m.nombre}${talla ? ` · Talla ${talla}` : ''}${precios && m.min !== null && m.min === m.max ? ` · ${money(m.min)}` : ''}`
  const wa = enlaceWhatsApp(telefono, texto)

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={m.nombre}>
      <div className="absolute inset-0 bg-black/45 animate-fade-in" onClick={onClose} />
      <div className="relative w-full sm:max-w-3xl bg-white rounded-t-[26px] sm:rounded-3xl overflow-hidden animate-slide-up max-h-[92vh] overflow-y-auto sm:grid sm:grid-cols-2">
        <button onClick={onClose} aria-label="Cerrar" className="absolute z-10 top-3 right-3 h-10 w-10 rounded-full bg-white/90 grid place-items-center shadow">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1C1A17" strokeWidth="2.2"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
        <div className="relative aspect-[4/5] sm:aspect-auto sm:min-h-[460px] bg-[#F3E9E6]">
          {m.imagen
            ? <img src={m.imagen} alt={m.nombre} className="absolute inset-0 w-full h-full object-cover" />
            : <div className="absolute inset-0 grid place-items-center text-sm text-[#A8988F]">Foto pronto</div>}
        </div>
        <div className="p-6 sm:p-8 flex flex-col gap-5" style={{ paddingBottom: 'calc(24px + env(safe-area-inset-bottom))' }}>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#B0161C]">{m.categoria}</p>
            <h2 className="mt-1.5 text-2xl font-extrabold leading-tight" style={{ fontFamily: 'Archivo, sans-serif' }}>{m.nombre}</h2>
            {precios && m.min !== null && (
              <p className="mt-2 text-xl font-bold">{m.min === m.max ? money(m.min) : `${money(m.min)} – ${money(m.max ?? m.min)}`}</p>
            )}
          </div>
          <div>
            <p className="text-sm font-semibold mb-2">Talla</p>
            <div className="flex flex-wrap gap-2">
              {m.tallas.map((t) => (
                <button key={t.t} disabled={!t.d} onClick={() => setTalla(t.t)}
                  className={`min-w-[48px] h-11 px-3 rounded-xl text-sm font-semibold border transition-colors
                    ${talla === t.t ? 'bg-[#1C1A17] text-white border-[#1C1A17]' : 'bg-white border-[#E3D6D2] text-[#1C1A17]'}
                    disabled:opacity-35 disabled:line-through`}>
                  {t.t}
                </button>
              ))}
            </div>
          </div>
          {m.colores.length > 0 && (
            <div>
              <p className="text-sm font-semibold mb-1">Colores</p>
              <p className="text-sm text-[#6B5F5C]">{m.colores.join(', ')}</p>
            </div>
          )}
          {wa ? (
            <a href={wa} target="_blank" rel="noopener noreferrer"
              className="mt-auto h-14 rounded-2xl bg-[#1FAF54] text-white font-semibold flex items-center justify-center gap-2 text-[16px]">
              <WaIcon /> Pedir por WhatsApp
            </a>
          ) : (
            <p className="mt-auto text-sm text-[#6B5F5C]">Visítanos en tienda para separar esta prenda.</p>
          )}
        </div>
      </div>
    </div>
  )
}

function Pantalla({ children }: { children: ReactNode }) {
  return <div className="min-h-screen grid place-items-center bg-[#FBF7F5]">{children}</div>
}

function WaIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91C21.96 6.45 17.5 2 12.04 2Zm5.8 14.13c-.24.68-1.42 1.3-1.95 1.34-.5.05-.97.23-3.27-.68-2.77-1.09-4.52-3.92-4.66-4.1-.13-.18-1.11-1.48-1.11-2.82 0-1.34.7-2 .95-2.27.25-.27.54-.34.72-.34l.52.01c.17 0 .39-.06.61.47.24.56.79 1.93.86 2.07.07.14.11.3.02.48-.09.18-.14.3-.27.46-.14.16-.28.36-.4.48-.14.13-.27.28-.12.55.16.27.7 1.15 1.5 1.86 1.03.92 1.9 1.2 2.17 1.34.27.13.43.11.59-.07.16-.18.68-.79.86-1.06.18-.27.36-.23.61-.14.25.09 1.58.74 1.85.88.27.13.45.2.52.31.07.11.07.65-.17 1.33Z" />
    </svg>
  )
}
