import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { supabase } from '../lib/supabase'
import { usePerfil } from '../context/PerfilContext'
import { useTienda } from '../context/TiendaContext'
import { useToast } from '../components/Toast'
import Modal from '../components/Modal'
import CatalogoPanel from '../components/CatalogoPanel'
import { enlaceWhatsAppLibre, faltaTabla, mensajeError } from '../lib/db'
import { borrarImagen, comprimirImagen, subirImagen } from '../lib/imagen'

interface CatalogoWeb {
  id: string
  slug: string
  titulo: string
  subtitulo: string
  portada_url: string | null
  mensaje_whatsapp: string
  categorias: string[]
  mostrar_precios: boolean
  solo_con_stock: boolean
  activo: boolean
  updated_at: string
}

type Borrador = Omit<CatalogoWeb, 'id' | 'updated_at'> & { id?: string }

const VACIO: Borrador = {
  slug: '', titulo: '', subtitulo: '', portada_url: null, mensaje_whatsapp: '',
  categorias: [], mostrar_precios: true, solo_con_stock: true, activo: true
}

/** "Nueva Colección Verano" → "nueva-coleccion-verano" */
const aSlug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
const SLUG_OK = /^[a-z0-9]+(-[a-z0-9]+)*$/

export const enlaceCatalogo = (slug: string) => `${window.location.origin}/c/${slug}`

export default function Catalogo() {
  const { esAdmin, v5 } = usePerfil()
  const [vista, setVista] = useState<'web' | 'pdf'>('web')

  return (
    <div className="space-y-5 animate-slide-up">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display font-black text-[28px] sm:text-3xl tracking-tight text-bone">Catálogo</h1>
          <p className="text-sm text-muted mt-0.5">Comparte tus prendas con un enlace o en PDF.</p>
        </div>
        <div role="tablist" className="flex gap-1 p-1 rounded-xl" style={{ background: 'var(--c-surface-sm)', border: '1px solid var(--c-border)' }}>
          {([['web', 'Catálogo web'], ['pdf', 'Catálogo PDF']] as const).map(([id, l]) => (
            <button key={id} role="tab" aria-selected={vista === id} onClick={() => setVista(id)}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${vista === id ? 'bg-ember text-ink' : 'text-stone hover:text-bone'}`}>
              {l}
            </button>
          ))}
        </div>
      </div>

      {vista === 'pdf' ? <CatalogoPanel /> : !esAdmin || !v5 ? (
        <div className="card p-6 text-sm text-stone">
          {!v5
            ? 'El catálogo web necesita las migraciones v5 y v6 en la base de datos.'
            : 'Solo un administrador puede crear y editar catálogos web.'}
        </div>
      ) : <CatalogosWeb />}
    </div>
  )
}

function CatalogosWeb() {
  const { toast } = useToast()
  const [lista, setLista] = useState<CatalogoWeb[]>([])
  const [cargando, setCargando] = useState(true)
  const [sinTabla, setSinTabla] = useState(false)
  const [editando, setEditando] = useState<Borrador | null>(null)
  const [categorias, setCategorias] = useState<string[]>([])

  const cargar = useCallback(async () => {
    setCargando(true)
    const { data, error } = await supabase.from('catalogos').select('*').order('updated_at', { ascending: false })
    if (error) { if (faltaTabla(error)) setSinTabla(true); else toast(mensajeError(error), 'error') }
    else setLista((data as CatalogoWeb[]) ?? [])
    setCargando(false)
  }, [toast])

  useEffect(() => { void cargar() }, [cargar])
  useEffect(() => {
    // Solo la columna categoría (ligero)
    supabase.from('productos').select('categoria').eq('activo', true).limit(5000).then(({ data }) => {
      setCategorias([...new Set(((data ?? []) as { categoria: string }[]).map((p) => p.categoria))].sort())
    })
  }, [])

  const copiar = async (slug: string) => {
    try { await navigator.clipboard.writeText(enlaceCatalogo(slug)); toast('Enlace copiado', 'ok') }
    catch { toast('No se pudo copiar el enlace', 'error') }
  }

  const compartir = async (c: CatalogoWeb) => {
    const url = enlaceCatalogo(c.slug)
    if (navigator.share) {
      try { await navigator.share({ title: c.titulo, url }); return } catch { /* cancelado */ }
    }
    window.open(enlaceWhatsAppLibre(`${c.titulo}\n${url}`), '_blank', 'noopener')
  }

  const alternar = async (c: CatalogoWeb) => {
    const { error } = await supabase.from('catalogos').update({ activo: !c.activo }).eq('id', c.id)
    if (error) toast(mensajeError(error), 'error')
    else { toast(c.activo ? 'Catálogo pausado: el enlace ya no se puede ver' : 'Catálogo publicado', 'ok'); void cargar() }
  }

  const eliminar = async (c: CatalogoWeb) => {
    if (!confirm(`¿Eliminar "${c.titulo}"? El enlace dejará de funcionar.`)) return
    const { error } = await supabase.from('catalogos').delete().eq('id', c.id)
    if (error) { toast(mensajeError(error), 'error'); return }
    void borrarImagen(c.portada_url)
    toast('Catálogo eliminado', 'ok'); void cargar()
  }

  if (sinTabla) {
    return (
      <div className="card p-6 space-y-2">
        <p className="font-display font-bold text-bone">Falta activar el catálogo web</p>
        <p className="text-sm text-stone">Ejecuta la migración <b>v6</b> en Supabase (después de la v5) y recarga esta página.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-stone">{lista.length} catálogo{lista.length === 1 ? '' : 's'}</p>
        <button onClick={() => setEditando({ ...VACIO })} className="btn-primary !py-2.5 gap-2">+ Nuevo catálogo</button>
      </div>

      {cargando ? (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">{[0, 1].map((i) => <div key={i} className="skeleton h-64 rounded-xl2" />)}</div>
      ) : lista.length === 0 ? (
        <div className="card p-10 text-center space-y-3">
          <p className="font-display font-bold text-lg text-bone">Crea tu primer catálogo web</p>
          <p className="text-sm text-stone max-w-md mx-auto">Un enlace que tus clientas abren desde WhatsApp o Instagram, con tus prendas, tallas y precios, y un botón para pedir.</p>
          <button onClick={() => setEditando({ ...VACIO })} className="btn-primary">Crear catálogo</button>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {lista.map((c) => (
            <article key={c.id} className="card p-0 overflow-hidden flex flex-col">
              <div className="relative aspect-[16/9] bg-coal">
                {c.portada_url
                  ? <img src={c.portada_url} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                  : <div className="w-full h-full grid place-items-center text-xs text-muted">Sin portada</div>}
                <span className={`absolute top-3 left-3 text-[11px] font-semibold px-2 py-0.5 rounded-full
                  ${c.activo ? 'bg-success text-white' : 'bg-black/60 text-white'}`}>
                  {c.activo ? 'Publicado' : 'Pausado'}
                </span>
              </div>
              <div className="p-4 flex-1 flex flex-col gap-3">
                <div>
                  <h3 className="font-display font-bold text-bone leading-snug">{c.titulo}</h3>
                  <p className="text-xs text-muted font-mono truncate mt-0.5">/c/{c.slug}</p>
                  <p className="text-xs text-stone mt-1.5">
                    {c.categorias.length ? c.categorias.join(', ') : 'Todas las categorías'} · {c.mostrar_precios ? 'con precios' : 'sin precios'}
                  </p>
                </div>
                <div className="mt-auto grid grid-cols-2 gap-2">
                  <button onClick={() => copiar(c.slug)} className="btn-ghost !py-2 !text-xs" disabled={!c.activo}>Copiar enlace</button>
                  <button onClick={() => compartir(c)} className="btn-ghost !py-2 !text-xs" disabled={!c.activo}>Compartir</button>
                  <a href={`/c/${c.slug}`} target="_blank" rel="noopener noreferrer" className="btn-ghost !py-2 !text-xs">Ver</a>
                  <button onClick={() => setEditando({ ...c })} className="btn-ghost !py-2 !text-xs">Editar</button>
                </div>
                <div className="flex justify-between text-xs">
                  <button onClick={() => alternar(c)} className="font-semibold text-stone hover:text-bone">{c.activo ? 'Pausar' : 'Publicar'}</button>
                  <button onClick={() => eliminar(c)} className="font-semibold text-danger hover:underline">Eliminar</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <EditorCatalogo borrador={editando} categorias={categorias} onClose={() => setEditando(null)}
        onGuardado={() => { setEditando(null); void cargar() }} />
    </div>
  )
}

function EditorCatalogo({ borrador, categorias, onClose, onGuardado }: {
  borrador: Borrador | null; categorias: string[]; onClose: () => void; onGuardado: () => void
}) {
  const { toast } = useToast()
  const { tienda } = useTienda()
  const [f, setF] = useState<Borrador>(VACIO)
  const [slugManual, setSlugManual] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const portadaInicial = useRef<string | null>(null)
  const subidasSinGuardar = useRef<string[]>([])
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!borrador) return
    setF({ ...borrador })
    setSlugManual(!!borrador.id)
    portadaInicial.current = borrador.portada_url
    subidasSinGuardar.current = []
  }, [borrador])

  const set = <K extends keyof Borrador>(k: K, v: Borrador[K]) => setF((p) => ({ ...p, [k]: v }))
  const errorSlug = f.slug && (!SLUG_OK.test(f.slug) || f.slug.length < 3) ? 'Usa al menos 3 letras/números separados por guiones.' : null
  const puedeGuardar = f.titulo.trim().length > 0 && f.slug.length >= 3 && !errorSlug && !subiendo && !guardando
  const vistaMensaje = useMemo(() => f.mensaje_whatsapp.trim() || `Hola ${tienda.nombre}, me interesa esta prenda:`, [f.mensaje_whatsapp, tienda.nombre])

  const cerrar = () => {
    if (guardando || subiendo) return
    // Portadas subidas en esta edición pero no guardadas: se liberan
    subidasSinGuardar.current.forEach((u) => void borrarImagen(u))
    subidasSinGuardar.current = []
    onClose()
  }

  const onPortada = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setSubiendo(true)
    try {
      const { url, error } = await subirImagen(await comprimirImagen(file, 1600, 0.8), 'catalogos')
      if (error || !url) { toast(error ?? 'No se pudo subir la portada', 'error'); return }
      subidasSinGuardar.current.push(url)
      set('portada_url', url)
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setSubiendo(false)
    }
  }

  const guardar = async () => {
    if (!puedeGuardar) return
    setGuardando(true)
    const fila = {
      slug: f.slug, titulo: f.titulo.trim().slice(0, 80), subtitulo: f.subtitulo.trim().slice(0, 200),
      portada_url: f.portada_url, mensaje_whatsapp: f.mensaje_whatsapp.trim().slice(0, 300),
      categorias: f.categorias, mostrar_precios: f.mostrar_precios, solo_con_stock: f.solo_con_stock, activo: f.activo
    }
    const { error } = f.id
      ? await supabase.from('catalogos').update(fila).eq('id', f.id)
      : await supabase.from('catalogos').insert(fila)
    setGuardando(false)
    if (error) {
      toast(error.code === '23505' ? 'Ese enlace ya está en uso. Cambia la dirección del catálogo.' : mensajeError(error), 'error')
      return
    }
    // Libera portadas que ya no se usan (la anterior y las de prueba)
    const usadas = new Set([f.portada_url])
    ;[portadaInicial.current, ...subidasSinGuardar.current].forEach((u) => { if (u && !usadas.has(u)) void borrarImagen(u) })
    subidasSinGuardar.current = []
    toast(f.id ? 'Catálogo actualizado' : 'Catálogo creado', 'ok')
    onGuardado()
  }

  return (
    <Modal open={!!borrador} onClose={cerrar} title={f.id ? 'Editar catálogo' : 'Nuevo catálogo'} maxW="max-w-2xl">
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void guardar() }}>
        {/* Portada */}
        <div>
          <p className="label">Portada</p>
          <button type="button" onClick={() => fileRef.current?.click()} disabled={subiendo}
            className="relative w-full aspect-[16/7] rounded-xl overflow-hidden grid place-items-center text-sm text-stone"
            style={{ background: 'var(--c-surface-sm)', border: '1px dashed var(--c-border-lg)' }}>
            {f.portada_url
              ? <img src={f.portada_url} alt="Portada" className="absolute inset-0 w-full h-full object-cover" />
              : <span>{subiendo ? 'Subiendo…' : 'Toca para subir una foto horizontal (ideal 1600 × 700)'}</span>}
            {f.portada_url && <span className="absolute bottom-2 right-2 text-xs font-semibold px-2.5 py-1 rounded-lg bg-black/60 text-white">{subiendo ? 'Subiendo…' : 'Cambiar'}</span>}
          </button>
          {f.portada_url && (
            <button type="button" className="mt-1.5 text-xs text-danger font-semibold" onClick={() => set('portada_url', null)}>Quitar portada</button>
          )}
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onPortada} />
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="cw-titulo">Título</label>
            <input id="cw-titulo" className="input" maxLength={80} placeholder="Colección Verano" value={f.titulo}
              onChange={(e) => { set('titulo', e.target.value); if (!slugManual) set('slug', aSlug(e.target.value)) }} />
          </div>
          <div>
            <label className="label" htmlFor="cw-slug">Dirección del enlace</label>
            <div className="flex items-center rounded-xl overflow-hidden" style={{ border: '1px solid var(--c-border-lg)' }}>
              <span className="pl-3 text-xs text-muted font-mono whitespace-nowrap">/c/</span>
              <input id="cw-slug" className="input !border-0 !shadow-none font-mono !pl-1" maxLength={60} value={f.slug}
                onChange={(e) => { setSlugManual(true); set('slug', aSlug(e.target.value)) }} aria-invalid={!!errorSlug} />
            </div>
            {errorSlug && <p className="text-xs text-danger mt-1">{errorSlug}</p>}
          </div>
        </div>

        <div>
          <label className="label" htmlFor="cw-sub">Descripción corta</label>
          <input id="cw-sub" className="input" maxLength={200} placeholder="Nuevos ingresos · Envíos a todo Piura" value={f.subtitulo}
            onChange={(e) => set('subtitulo', e.target.value)} />
        </div>

        <div>
          <p className="label">Categorías {f.categorias.length === 0 && <span className="normal-case tracking-normal font-normal text-muted">· todas</span>}</p>
          <div className="flex flex-wrap gap-1.5">
            {categorias.map((c) => {
              const on = f.categorias.includes(c)
              return (
                <button key={c} type="button" aria-pressed={on}
                  onClick={() => set('categorias', on ? f.categorias.filter((x) => x !== c) : [...f.categorias, c])}
                  className={`px-3 py-1 rounded-full text-xs font-semibold ${on ? 'bg-ember text-ink' : 'text-stone'}`}
                  style={on ? {} : { background: 'var(--c-surface-sm)', border: '1px solid var(--c-border)' }}>
                  {c}
                </button>
              )
            })}
            {categorias.length === 0 && <p className="text-sm text-muted">Agrega productos en Inventario.</p>}
          </div>
        </div>

        <div>
          <label className="label" htmlFor="cw-msg">Mensaje de pedido por WhatsApp</label>
          <input id="cw-msg" className="input" maxLength={300} placeholder={`Hola ${tienda.nombre}, me interesa esta prenda:`}
            value={f.mensaje_whatsapp} onChange={(e) => set('mensaje_whatsapp', e.target.value)} />
          <p className="text-[11.5px] text-muted mt-1.5">Se envía así: “{vistaMensaje} Vestido Midi · Talla M”.
            {!tienda.telefono && <span className="text-warn"> Agrega el teléfono en Ajustes → Tienda para activar los pedidos.</span>}
          </p>
        </div>

        <div className="grid sm:grid-cols-3 gap-2">
          <Check on={f.mostrar_precios} set={(v) => set('mostrar_precios', v)} t="Mostrar precios" />
          <Check on={f.solo_con_stock} set={(v) => set('solo_con_stock', v)} t="Ocultar agotados" />
          <Check on={f.activo} set={(v) => set('activo', v)} t="Publicado" />
        </div>

        <div className="flex gap-3 pt-1">
          <button type="button" onClick={cerrar} className="btn-ghost flex-1" disabled={guardando || subiendo}>Cancelar</button>
          <button type="submit" className="btn-primary flex-1" disabled={!puedeGuardar}>
            {guardando ? 'Guardando…' : f.id ? 'Guardar cambios' : 'Crear catálogo'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function Check({ on, set, t }: { on: boolean; set: (v: boolean) => void; t: string }) {
  return (
    <label className="flex items-center gap-2.5 rounded-xl px-3.5 py-3 cursor-pointer text-sm text-bone" style={{ background: 'var(--c-surface-sm)' }}>
      <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--ember))]" checked={on} onChange={(e) => set(e.target.checked)} /> {t}
    </label>
  )
}
