import { useEffect, useMemo, useState } from 'react'
import Modal from './Modal'
import { supabase } from '../lib/supabase'
import { useTienda } from '../context/TiendaContext'
import { enlaceWhatsApp, num } from '../lib/db'
import { money, fechaCorta, folio } from '../utils/format'
import type { Cliente, VentaConDetalle } from '../types'

export default function ClienteDetalleModal({ cliente, onClose }: { cliente: Cliente | null; onClose: () => void }) {
  const { tienda } = useTienda()
  const [ventas, setVentas] = useState<VentaConDetalle[]>([])
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!cliente) return
    let vivo = true
    setCargando(true); setError(null); setVentas([])
    supabase.from('ventas').select('*, detalle_ventas(*)')
      .eq('cliente_id', cliente.id).eq('estado', 'completada')
      .order('created_at', { ascending: false }).limit(200)
      .then(({ data, error }) => {
        if (!vivo) return
        if (error) setError(error.message)
        else setVentas((data as VentaConDetalle[]) ?? [])
        setCargando(false)
      })
    return () => { vivo = false }
  }, [cliente])

  const stats = useMemo(() => {
    const total = ventas.reduce((s, v) => s + num(v.total) - num(v.monto_devuelto), 0)
    const prendas = new Map<string, number>()
    const tallas = new Map<string, number>()
    ventas.forEach((v) => v.detalle_ventas.forEach((d) => {
      const n = d.cantidad - (d.cantidad_devuelta ?? 0)
      if (n <= 0) return
      prendas.set(d.nombre, (prendas.get(d.nombre) ?? 0) + n)
      if (d.talla) tallas.set(d.talla, (tallas.get(d.talla) ?? 0) + n)
    }))
    const top = (m: Map<string, number>, k: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k)
    return {
      total, compras: ventas.length,
      promedio: ventas.length ? total / ventas.length : 0,
      ultima: ventas[0]?.created_at ?? null,
      favoritas: top(prendas, 3), tallas: top(tallas, 3)
    }
  }, [ventas])

  const wa = cliente ? enlaceWhatsApp(cliente.telefono, `Hola ${cliente.nombre.split(' ')[0]}, te saluda ${tienda.nombre}.`) : null

  return (
    <Modal open={!!cliente} onClose={onClose} title={cliente?.nombre ?? ''} maxW="max-w-lg">
      {cliente && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-sm text-stone">
            {cliente.telefono && <span>{cliente.telefono}</span>}
            {cliente.email && <span>· {cliente.email}</span>}
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-ghost !py-1.5 !text-xs ml-auto">
                Escribir por WhatsApp
              </a>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Kpi label="Compras" value={String(stats.compras)} />
            <Kpi label="Total gastado" value={money(stats.total)} destacado />
            <Kpi label="Ticket prom." value={money(stats.promedio)} />
            <Kpi label="Última visita" value={stats.ultima ? fechaCorta(stats.ultima) : '—'} />
          </div>

          {(stats.favoritas.length > 0 || stats.tallas.length > 0) && (
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="rounded-xl p-3.5" style={{ background: 'var(--c-surface-sm)' }}>
                <p className="text-[10.5px] uppercase tracking-wider text-muted mb-2">Prendas favoritas</p>
                {stats.favoritas.map(([n, c]) => <p key={n} className="text-sm text-bone truncate">{c}× {n}</p>)}
              </div>
              <div className="rounded-xl p-3.5" style={{ background: 'var(--c-surface-sm)' }}>
                <p className="text-[10.5px] uppercase tracking-wider text-muted mb-2">Tallas que compra</p>
                <p className="text-sm text-bone">{stats.tallas.map(([t]) => t).join(' · ') || '—'}</p>
              </div>
            </div>
          )}

          <div>
            <p className="text-[10.5px] uppercase tracking-wider text-muted mb-2">Historial</p>
            {cargando ? (
              <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-12 rounded-xl" />)}</div>
            ) : error ? (
              <p className="text-sm text-danger">{error}</p>
            ) : ventas.length === 0 ? (
              <p className="text-sm text-muted py-4 text-center">Aún no tiene compras registradas.</p>
            ) : (
              <ul className="max-h-64 overflow-y-auto space-y-1.5">
                {ventas.map((v) => (
                  <li key={v.id} className="rounded-xl px-3 py-2.5" style={{ background: 'var(--c-surface-sm)' }}>
                    <div className="flex justify-between text-sm">
                      <span className="text-bone font-medium">#{folio(v.correlativo)} · {fechaCorta(v.created_at)}</span>
                      <span className="font-mono font-bold text-bone">{money(num(v.total) - num(v.monto_devuelto))}</span>
                    </div>
                    <p className="text-[11px] text-muted truncate">
                      {v.detalle_ventas.map((d) => `${d.cantidad}× ${d.nombre} (${d.talla})`).join(', ')}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}

function Kpi({ label, value, destacado }: { label: string; value: string; destacado?: boolean }) {
  return (
    <div className="rounded-xl p-3" style={{ background: 'var(--c-surface-sm)', border: '1px solid var(--c-border)' }}>
      <p className="text-[9.5px] uppercase tracking-wider text-muted">{label}</p>
      <p className={`font-mono font-bold text-sm mt-0.5 ${destacado ? 'text-ember' : 'text-bone'}`}>{value}</p>
    </div>
  )
}
