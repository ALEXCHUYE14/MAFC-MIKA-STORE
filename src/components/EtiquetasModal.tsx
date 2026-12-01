import { useEffect, useMemo, useState } from 'react'
import Modal from './Modal'
import { useToast } from './Toast'
import { generarEtiquetasPDF } from '../utils/catalogo'
import { money } from '../utils/format'
import type { Producto } from '../types'

interface Props {
  open: boolean
  onClose: () => void
  productos: Producto[]
}

export default function EtiquetasModal({ open, onClose, productos }: Props) {
  const { toast } = useToast()
  const [copias, setCopias] = useState<Record<string, number>>({})
  const [busqueda, setBusqueda] = useState('')
  const [mostrarPrecio, setMostrarPrecio] = useState(true)
  const [generando, setGenerando] = useState(false)

  useEffect(() => { if (open) { setCopias({}); setBusqueda('') } }, [open])

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return q ? productos.filter((p) => [p.nombre, p.codigo_qr, p.talla, p.color].join(' ').toLowerCase().includes(q)) : productos
  }, [productos, busqueda])

  const total = Object.values(copias).reduce((s, n) => s + n, 0)
  const hojas = Math.ceil(total / 24)

  const set = (id: string, n: number) => setCopias((c) => ({ ...c, [id]: Math.min(Math.max(Math.floor(n) || 0, 0), 200) }))

  const generar = async () => {
    if (total === 0 || generando) return
    setGenerando(true)
    try {
      const n = await generarEtiquetasPDF(productos, { copias, mostrarPrecio })
      toast(`${n} etiquetas generadas`, 'ok')
      onClose()
    } catch {
      toast('No se pudieron generar las etiquetas', 'error')
    } finally {
      setGenerando(false)
    }
  }

  return (
    <Modal open={open} onClose={() => { if (!generando) onClose() }} title="Imprimir etiquetas QR" maxW="max-w-lg">
      <div className="space-y-4">
        <p className="text-sm text-stone">
          Hoja A4 de 24 etiquetas (70 × 37 mm). El código QR se lee con el escáner del punto de venta.
        </p>

        <div className="flex flex-wrap gap-2">
          <input className="input flex-1 min-w-[180px]" placeholder="Buscar prenda…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
          <button type="button" className="btn-ghost !text-xs" onClick={() => setCopias(Object.fromEntries(filtrados.map((p) => [p.id, Math.max(p.stock, 0)])))}>
            Una por unidad en stock
          </button>
          <button type="button" className="btn-ghost !text-xs" onClick={() => setCopias({})}>Limpiar</button>
        </div>

        <ul className="max-h-[42vh] overflow-y-auto space-y-1.5 pr-1">
          {filtrados.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-xl px-3 py-2" style={{ background: 'var(--c-surface-sm)' }}>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-bone font-medium truncate">{p.nombre}</p>
                <p className="text-[11px] text-muted font-mono">{p.codigo_qr} · T.{p.talla} · {money(p.precio_venta)} · stock {p.stock}</p>
              </div>
              <input type="number" min={0} max={200} inputMode="numeric" aria-label={`Etiquetas para ${p.nombre}`}
                className="input !w-20 !py-1.5 font-mono text-center"
                value={copias[p.id] ?? ''} placeholder="0"
                onChange={(e) => set(p.id, Number(e.target.value))} />
            </li>
          ))}
          {filtrados.length === 0 && <li className="text-center text-sm text-muted py-6">Sin resultados.</li>}
        </ul>

        <label className="flex items-center gap-2.5 text-sm text-stone cursor-pointer">
          <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--ember))]" checked={mostrarPrecio} onChange={(e) => setMostrarPrecio(e.target.checked)} />
          Mostrar precio en la etiqueta
        </label>

        <button type="button" onClick={generar} disabled={total === 0 || generando} className="btn-primary w-full">
          {generando ? 'Generando…' : total === 0 ? 'Indica cuántas etiquetas' : `Generar ${total} etiqueta${total === 1 ? '' : 's'} · ${hojas} hoja${hojas === 1 ? '' : 's'}`}
        </button>
      </div>
    </Modal>
  )
}
