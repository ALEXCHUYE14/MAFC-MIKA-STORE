import { useEffect, useMemo, useState } from 'react'
import Modal from './Modal'
import { useToast } from './Toast'
import { supabase } from '../lib/supabase'
import { faltaFuncion, faltaTabla, mensajeError, MSG_MIGRACION_V5, num } from '../lib/db'
import { money } from '../utils/format'
import type { Producto, Proveedor } from '../types'

interface Linea { producto: Producto; cantidad: string; costo: string }

interface Props {
  open: boolean
  onClose: () => void
  onHecho: () => void
  productos: Producto[]
}

/** Ingreso de mercadería: suma stock, actualiza el costo y registra al proveedor. */
export default function CompraModal({ open, onClose, onHecho, productos }: Props) {
  const { toast } = useToast()
  const [proveedores, setProveedores] = useState<Proveedor[]>([])
  const [proveedorId, setProveedorId] = useState('')
  const [nuevoProv, setNuevoProv] = useState('')
  const [lineas, setLineas] = useState<Linea[]>([])
  const [busqueda, setBusqueda] = useState('')
  const [nota, setNota] = useState('')
  const [actualizarCosto, setActualizarCosto] = useState(true)
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (!open) return
    setLineas([]); setBusqueda(''); setNota(''); setProveedorId(''); setNuevoProv('')
    supabase.from('proveedores').select('*').order('nombre').then(({ data, error }) => {
      if (!error) setProveedores((data as Proveedor[]) ?? [])
      else if (!faltaTabla(error)) toast(mensajeError(error), 'error')
    })
  }, [open, toast])

  const sugerencias = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    if (!q) return []
    return productos.filter((p) => [p.nombre, p.codigo_qr, p.talla, p.color].join(' ').toLowerCase().includes(q)
      && !lineas.some((l) => l.producto.id === p.id)).slice(0, 6)
  }, [busqueda, productos, lineas])

  const agregar = (p: Producto) => {
    setLineas((ls) => [...ls, { producto: p, cantidad: '1', costo: String(num(p.precio_compra) || '') }])
    setBusqueda('')
  }

  const total = lineas.reduce((s, l) => s + (Number(l.cantidad) || 0) * (Number(l.costo) || 0), 0)

  const crearProveedor = async () => {
    const nombre = nuevoProv.trim()
    if (!nombre) return
    const { data, error } = await supabase.from('proveedores').insert({ nombre: nombre.slice(0, 80) }).select('*').single()
    if (error) { toast(faltaTabla(error) ? MSG_MIGRACION_V5 : mensajeError(error), 'error'); return }
    const p = data as Proveedor
    setProveedores((ps) => [...ps, p].sort((a, b) => a.nombre.localeCompare(b.nombre)))
    setProveedorId(p.id); setNuevoProv('')
  }

  const guardar = async () => {
    if (guardando || lineas.length === 0) return
    const items = lineas.map((l) => ({ producto_id: l.producto.id, cantidad: Math.floor(Number(l.cantidad)), costo: Number(l.costo) || 0 }))
    if (items.some((i) => !Number.isFinite(i.cantidad) || i.cantidad <= 0)) { toast('Revisa las cantidades', 'error'); return }
    if (items.some((i) => i.costo < 0)) { toast('El costo no puede ser negativo', 'error'); return }
    setGuardando(true)
    const { error } = await supabase.rpc('registrar_compra', {
      p_proveedor_id: proveedorId || null, p_items: items, p_nota: nota.trim(), p_actualizar_costo: actualizarCosto
    })
    setGuardando(false)
    if (error) { toast(faltaFuncion(error) ? MSG_MIGRACION_V5 : mensajeError(error), 'error'); return }
    toast(`Ingreso registrado: ${items.reduce((s, i) => s + i.cantidad, 0)} unidades`, 'ok')
    onHecho()
  }

  return (
    <Modal open={open} onClose={() => { if (!guardando) onClose() }} title="Ingreso de mercadería" maxW="max-w-xl">
      <div className="space-y-5">
        <div>
          <label className="label" htmlFor="compra-prov">Proveedor</label>
          <div className="flex gap-2">
            <select id="compra-prov" className="input flex-1" value={proveedorId} onChange={(e) => setProveedorId(e.target.value)}>
              <option value="">Sin proveedor</option>
              {proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </div>
          <div className="flex gap-2 mt-2">
            <input className="input flex-1" placeholder="Nuevo proveedor…" value={nuevoProv} maxLength={80}
              onChange={(e) => setNuevoProv(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void crearProveedor() } }} />
            <button type="button" className="btn-ghost !text-xs" onClick={crearProveedor} disabled={!nuevoProv.trim()}>Agregar</button>
          </div>
        </div>

        <div className="relative">
          <label className="label" htmlFor="compra-buscar">Prendas que ingresan</label>
          <input id="compra-buscar" className="input" placeholder="Busca por nombre o código…" value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)} autoComplete="off" />
          {sugerencias.length > 0 && (
            <ul className="absolute z-10 inset-x-0 mt-1 rounded-xl overflow-hidden"
              style={{ background: 'var(--c-card)', boxShadow: '0 0 0 1px var(--c-border-lg), 0 12px 28px -12px rgba(0,0,0,0.35)' }}>
              {sugerencias.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => agregar(p)} className="w-full text-left px-3 py-2 hover:bg-bone/[0.05]">
                    <span className="text-sm text-bone">{p.nombre}</span>
                    <span className="text-[11px] text-muted font-mono"> · {p.codigo_qr} · T.{p.talla} · stock {p.stock}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {lineas.length > 0 && (
          <div className="space-y-1.5">
            <div className="grid grid-cols-[1fr_72px_96px_28px] gap-2 px-1 text-[10.5px] uppercase tracking-wider text-muted">
              <span>Prenda</span><span className="text-center">Cant.</span><span className="text-center">Costo c/u</span><span />
            </div>
            {lineas.map((l, i) => (
              <div key={l.producto.id} className="grid grid-cols-[1fr_72px_96px_28px] gap-2 items-center">
                <p className="text-sm text-bone truncate">{l.producto.nombre} <span className="text-muted text-xs">T.{l.producto.talla}</span></p>
                <input type="number" min={1} className="input !py-1.5 !px-2 font-mono text-center" value={l.cantidad}
                  onChange={(e) => setLineas((ls) => ls.map((x, k) => k === i ? { ...x, cantidad: e.target.value } : x))} />
                <input type="number" min={0} step="0.10" className="input !py-1.5 !px-2 font-mono text-center" value={l.costo}
                  onChange={(e) => setLineas((ls) => ls.map((x, k) => k === i ? { ...x, costo: e.target.value } : x))} />
                <button type="button" aria-label="Quitar" className="text-muted hover:text-danger"
                  onClick={() => setLineas((ls) => ls.filter((_, k) => k !== i))}>×</button>
              </div>
            ))}
          </div>
        )}

        <div>
          <label className="label" htmlFor="compra-nota">Nota (opcional)</label>
          <input id="compra-nota" className="input" maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="N° de guía o factura" />
        </div>

        <label className="flex items-center gap-2.5 text-sm text-stone cursor-pointer">
          <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--ember))]" checked={actualizarCosto} onChange={(e) => setActualizarCosto(e.target.checked)} />
          Actualizar el costo de cada prenda con el de esta compra
        </label>

        <div className="flex items-center justify-between rounded-xl px-4 py-3" style={{ background: 'var(--c-surface-sm)' }}>
          <span className="text-sm text-muted">Total de la compra</span>
          <span className="font-mono font-black text-xl text-bone">{money(total)}</span>
        </div>

        <button type="button" onClick={guardar} disabled={guardando || lineas.length === 0} className="btn-primary w-full">
          {guardando ? 'Registrando…' : 'Registrar ingreso'}
        </button>
      </div>
    </Modal>
  )
}
