import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useToast } from './Toast'
import { generarCatalogoPDF } from '../utils/catalogo'
import type { Producto } from '../types'

/** Generador de catálogo PDF con todos los productos de la tienda. */
export default function CatalogoPanel() {
  const { toast } = useToast()
  const [productos, setProductos] = useState<Producto[]>([])
  const [cargando, setCargando] = useState(true)
  const [titulo, setTitulo] = useState('Catálogo de temporada')
  const [cats, setCats] = useState<string[]>([])
  const [soloStock, setSoloStock] = useState(true)
  const [precios, setPrecios] = useState(true)
  const [agrupar, setAgrupar] = useState(true)
  const [columnas, setColumnas] = useState<2 | 3>(3)
  const [generando, setGenerando] = useState(false)
  const [progreso, setProgreso] = useState('')

  useEffect(() => {
    let vivo = true
    supabase.from('productos').select('*').eq('activo', true).order('nombre').then(({ data, error }) => {
      if (!vivo) return
      if (error) toast(error.message, 'error')
      setProductos((data as Producto[]) ?? [])
      setCargando(false)
    })
    return () => { vivo = false }
  }, [toast])

  const categorias = useMemo(() => [...new Set(productos.map((p) => p.categoria))].sort(), [productos])

  const incluidos = productos.filter((p) => (!soloStock || p.stock > 0) && (cats.length === 0 || cats.includes(p.categoria)))
  const conFoto = incluidos.filter((p) => p.imagen_url).length
  const modelos = agrupar ? new Set(incluidos.map((p) => `${p.categoria}::${p.nombre.trim().toLowerCase()}`)).size : incluidos.length

  const toggleCat = (c: string) => setCats((cs) => cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c])

  const generar = async () => {
    if (generando || incluidos.length === 0) return
    setGenerando(true); setProgreso('Iniciando…')
    try {
      const n = await generarCatalogoPDF(productos, {
        titulo: titulo.trim().slice(0, 60), categorias: cats, soloConStock: soloStock,
        mostrarPrecios: precios, agruparModelos: agrupar, columnas, onProgreso: setProgreso
      })
      toast(n > 0 ? `Catálogo listo: ${n} fichas` : 'No hay productos con esos filtros', n > 0 ? 'ok' : 'info')
    } catch {
      toast('No se pudo generar el catálogo. Inténtalo de nuevo.', 'error')
    } finally {
      setGenerando(false); setProgreso('')
    }
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <section className="card p-5 sm:p-6 space-y-5">
        <header>
          <h2 className="font-display font-bold text-base text-bone">Catálogo de productos</h2>
          <p className="text-xs text-muted mt-1 leading-relaxed">
            Genera un PDF listo para enviar por WhatsApp o imprimir: portada con tu logo, fichas con foto, tallas, colores
            y precio, agrupadas por categoría, y un código QR para hacer pedidos.
          </p>
        </header>

        <div>
          <label className="label" htmlFor="cat-titulo">Título</label>
          <input id="cat-titulo" className="input" maxLength={60} value={titulo} onChange={(e) => setTitulo(e.target.value)} />
        </div>

        <div>
          <p className="label">Categorías {cats.length === 0 && <span className="normal-case tracking-normal font-normal text-muted">· todas</span>}</p>
          {cargando ? <div className="skeleton h-8 rounded-lg" /> : (
            <div className="flex flex-wrap gap-1.5">
              {categorias.map((c) => (
                <button key={c} type="button" onClick={() => toggleCat(c)} aria-pressed={cats.includes(c)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-all ${cats.includes(c) ? 'bg-ember text-ink' : 'text-stone hover:text-bone'}`}
                  style={cats.includes(c) ? {} : { background: 'var(--c-surface-sm)', border: '1px solid var(--c-border)' }}>
                  {c}
                </button>
              ))}
              {categorias.length === 0 && <p className="text-sm text-muted">Aún no hay productos.</p>}
            </div>
          )}
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <Opcion checked={soloStock} onChange={setSoloStock} titulo="Solo con stock" desc="Oculta prendas agotadas." />
          <Opcion checked={precios} onChange={setPrecios} titulo="Mostrar precios" desc="Desactívalo para catálogos mayoristas." />
          <Opcion checked={agrupar} onChange={setAgrupar} titulo="Agrupar tallas y colores" desc="Una ficha por modelo con todas sus tallas." />
          <div className="rounded-xl p-3.5" style={{ background: 'var(--c-surface-sm)' }}>
            <p className="text-sm font-medium text-bone mb-2">Fichas por fila</p>
            <div className="flex gap-1.5">
              {([2, 3] as const).map((n) => (
                <button key={n} type="button" onClick={() => setColumnas(n)}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-bold ${columnas === n ? 'bg-ember text-ink' : 'text-stone'}`}
                  style={columnas === n ? {} : { background: 'var(--c-card)', border: '1px solid var(--c-border)' }}>
                  {n === 2 ? '2 · fotos grandes' : '3 · más productos'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-xl px-4 py-3 text-sm text-stone flex flex-wrap gap-x-5 gap-y-1"
          style={{ background: 'var(--c-surface-sm)', border: '1px solid var(--c-border)' }}>
          <span><b className="text-bone">{modelos}</b> fichas</span>
          <span><b className="text-bone">{conFoto}</b> de {incluidos.length} prendas con foto</span>
          {incluidos.length > 0 && conFoto < incluidos.length && (
            <span className="text-warn">Agrega fotos en Inventario para un catálogo más atractivo.</span>
          )}
        </div>

        <button type="button" onClick={generar} disabled={generando || incluidos.length === 0} className="btn-primary w-full !py-3.5 gap-2">
          {generando ? progreso || 'Generando…' : 'Generar catálogo PDF'}
        </button>
      </section>
    </div>
  )
}

function Opcion({ checked, onChange, titulo, desc }: { checked: boolean; onChange: (v: boolean) => void; titulo: string; desc: string }) {
  return (
    <label className="flex items-start gap-3 rounded-xl p-3.5 cursor-pointer" style={{ background: 'var(--c-surface-sm)' }}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[rgb(var(--ember))]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block text-sm font-medium text-bone">{titulo}</span>
        <span className="block text-xs text-muted mt-0.5">{desc}</span>
      </span>
    </label>
  )
}
