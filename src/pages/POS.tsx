import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useCaja } from '../context/CajaContext'
import { useAuth } from '../context/AuthContext'
import { usePerfil } from '../context/PerfilContext'
import { useTienda } from '../context/TiendaContext'
import { faltaFuncion, mensajeError, num } from '../lib/db'
import { useToast } from '../components/Toast'
import Modal from '../components/Modal'
import QRScanner from '../components/QRScanner'
import TicketModal from '../components/TicketModal'
import { money } from '../utils/format'
import { IGV_RATE, METODOS_PAGO } from '../lib/constants'
import type { ItemCarrito, MetodoPago, Producto, ResultadoVenta, TicketData } from '../types'

interface ClienteMinimo { id: string; nombre: string; telefono: string | null }

export default function POS() {
  const { abierta, caja, cargando: cajaCargando, refrescar } = useCaja()
  const { user } = useAuth()
  const { esAdmin, v5 } = usePerfil()
  const { tienda } = useTienda()
  const { toast } = useToast()
  const busquedaRef = useRef<HTMLInputElement>(null)
  // Límite de descuento: solo aplica a cajeros cuando la migración v5 está activa
  const descuentoMax = v5 && !esAdmin ? tienda.descuento_max_cajero : 99

  const [productos, setProductos]       = useState<Producto[]>([])
  const [busqueda, setBusqueda]         = useState('')
  const [filtroCat, setFiltroCat]       = useState('')
  const [carrito, setCarrito]           = useState<ItemCarrito[]>([])
  const [escaner, setEscaner]           = useState(false)
  const [cobroAbierto, setCobroAbierto] = useState(false)
  const [metodo, setMetodo]             = useState<MetodoPago>('efectivo')
  const [recibido, setRecibido]         = useState('')
  const [descuento, setDescuento]       = useState('')
  const [clienteId, setClienteId]       = useState('')
  const [clientes, setClientes]         = useState<ClienteMinimo[]>([])
  const [procesando, setProcesando]     = useState(false)
  const [ticket, setTicket]             = useState<TicketData | null>(null)

  const cargar = async () => {
    const { data } = await supabase
      .from('productos').select('*')
      .eq('activo', true).gt('stock', 0).order('nombre')
    setProductos((data as Producto[]) ?? [])
  }
  useEffect(() => { void cargar() }, [])

  // Cargar clientes cuando se abre el modal de cobro
  useEffect(() => {
    if (!cobroAbierto) return
    let cancelado = false
    supabase.from('clientes').select('id,nombre,telefono').order('nombre')
      .then(({ data }) => { if (!cancelado && data) setClientes(data as ClienteMinimo[]) })
    return () => { cancelado = true }
  }, [cobroAbierto])

  // Categorías únicas derivadas del catálogo cargado
  const categorias = useMemo(
    () => [...new Set(productos.map(p => p.categoria))].sort(),
    [productos]
  )

  // Si la categoría activa ya no existe en el catálogo (ej: post-venta sin stock), limpiarla
  useEffect(() => {
    if (filtroCat && categorias.length > 0 && !categorias.includes(filtroCat)) {
      setFiltroCat('')
    }
  }, [categorias, filtroCat])

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    let r = q
      ? productos.filter(p =>
          [p.nombre, p.codigo_qr, p.color, p.talla].join(' ').toLowerCase().includes(q)
        )
      : productos
    if (filtroCat) r = r.filter(p => p.categoria === filtroCat)
    return (q || filtroCat) ? r : r.slice(0, 18)
  }, [productos, busqueda, filtroCat])

  const total = useMemo(
    () => carrito.reduce((s, i) => s + i.producto.precio_venta * i.cantidad, 0),
    [carrito]
  )
  const base          = total / (1 + IGV_RATE)
  const igv           = total - base
  const descuentoPedido = Math.max(parseFloat(descuento) || 0, 0)
  const descuentoExcede = descuentoPedido > descuentoMax
  const descuentoPct  = Math.min(descuentoPedido, descuentoMax, 99)
  const descuentoMonto = descuentoPct > 0
    ? Math.round(total * descuentoPct) / 100
    : 0
  const totalConDescuento = total - descuentoMonto
  const vuelto = recibido ? Number(recibido) - totalConDescuento : 0

  const agregar = (p: Producto) => {
    setCarrito((cs) => {
      const ex = cs.find((i) => i.producto.id === p.id)
      if (ex) {
        if (ex.cantidad >= p.stock) { toast(`Solo hay ${p.stock} en stock`, 'error'); return cs }
        return cs.map((i) => i.producto.id === p.id ? { ...i, cantidad: i.cantidad + 1 } : i)
      }
      return [...cs, { producto: p, cantidad: 1 }]
    })
  }

  const cambiarCantidad = (id: string, delta: number) => {
    setCarrito((cs) =>
      cs.flatMap((i) => {
        if (i.producto.id !== id) return [i]
        const nueva = i.cantidad + delta
        if (nueva <= 0) return []
        if (nueva > i.producto.stock) { toast(`Solo hay ${i.producto.stock} en stock`, 'error'); return [i] }
        return [{ ...i, cantidad: nueva }]
      })
    )
  }

  const manejarScan = async (codigo: string) => {
    const limpio = codigo.trim()
    const enCatalogo = productos.find((p) => p.codigo_qr === limpio)
    if (enCatalogo) { agregar(enCatalogo); toast(`+ ${enCatalogo.nombre}`, 'ok'); return }
    const { data, error } = await supabase.from('productos').select('*').eq('codigo_qr', limpio).maybeSingle()
    if (error) { toast('Error de red al buscar producto', 'error'); return }
    if (data && (data as Producto).stock > 0) {
      agregar(data as Producto); toast(`+ ${(data as Producto).nombre}`, 'ok')
    } else if (data) {
      toast('Sin stock disponible', 'error')
    } else {
      toast('Código no registrado. Agrégalo en Inventario.', 'error')
    }
  }

  const abrirCobro = () => {
    setCobroAbierto(true)
    setRecibido('')
    setDescuento('')
    setClienteId('')
  }

  const procesarVenta = async () => {
    if (!caja || carrito.length === 0 || procesando) return
    if (descuentoExcede) {
      toast(`El descuento máximo permitido es ${descuentoMax}%`, 'error'); return
    }
    const montoRecibido = metodo === 'efectivo' && recibido ? Number(recibido) : null
    if (montoRecibido !== null && (!Number.isFinite(montoRecibido) || montoRecibido < totalConDescuento)) {
      toast('El monto recibido es menor al total', 'error'); return
    }
    setProcesando(true)

    const items = carrito.map((i) => ({ producto_id: i.producto.id, cantidad: i.cantidad }))

    // 1) Venta atómica (migración v5): descuento y cliente en una sola transacción
    const v2 = await supabase.rpc('procesar_venta_v2', {
      p_caja_id:        caja.id,
      p_items:          items,
      p_metodo_pago:    metodo,
      p_monto_recibido: montoRecibido,
      p_descuento_pct:  descuentoPct,
      p_cliente_id:     clienteId || null
    })

    if (!v2.error) {
      const r = v2.data as ResultadoVenta & { descuento_pct: number; descuento_monto: number }
      finalizarVenta({
        correlativo: r.correlativo, subtotal: num(r.subtotal), igv: num(r.igv), total: num(r.total),
        vuelto: r.vuelto === null || r.vuelto === undefined ? null : num(r.vuelto),
        descPct: num(r.descuento_pct), descMonto: num(r.descuento_monto), recibido: montoRecibido
      })
      return
    }
    if (!faltaFuncion(v2.error)) {
      setProcesando(false); toast(mensajeError(v2.error), 'error')
      // Otro dispositivo vendió la prenda: refresca el catálogo para mostrar el stock real
      if (/stock|disponible/i.test(v2.error.message ?? '')) void cargar()
      return
    }

    // 2) Compatibilidad sin migración v5.
    //    Con descuento no se envía el monto recibido: la función original lo compara
    //    contra el total SIN descuento y rechazaría el pago. El vuelto se calcula aquí.
    const { data, error } = await supabase.rpc('procesar_venta', {
      p_caja_id:        caja.id,
      p_items:          items,
      p_metodo_pago:    metodo,
      p_monto_recibido: descuentoPct > 0 ? null : montoRecibido
    })

    if (error) { setProcesando(false); toast(mensajeError(error), 'error'); return }

    const res = data as ResultadoVenta
    let finalSubtotal    = num(res.subtotal)
    let finalIgv         = num(res.igv)
    let finalTotal       = num(res.total)
    let finalVuelto: number | null = res.vuelto === null || res.vuelto === undefined ? null : num(res.vuelto)
    let finalDescPct     = 0
    let finalDescMonto   = 0

    // Aplicar descuento si corresponde (función SQL separada, no modifica procesar_venta)
    if (descuentoPct > 0) {
      const { data: dr, error: de } = await supabase.rpc('aplicar_descuento', {
        p_venta_id:      res.venta_id,
        p_descuento_pct: descuentoPct
      })
      if (de) {
        toast('Venta registrada, pero el descuento no se aplicó: ' + de.message, 'error')
      } else if (dr) {
        const d = dr as { total: number; subtotal: number; igv: number; descuento_monto: number; vuelto: number | null }
        finalSubtotal  = num(d.subtotal)
        finalIgv       = num(d.igv)
        finalTotal     = num(d.total)
        finalDescPct   = descuentoPct
        finalDescMonto = num(d.descuento_monto)
      }
    }
    if (montoRecibido !== null) finalVuelto = Math.max(Math.round((montoRecibido - finalTotal) * 100) / 100, 0)

    // Vincular cliente si fue seleccionado (fallo no bloquea — la venta ya está registrada)
    if (clienteId) {
      const { error: ce } = await supabase
        .from('ventas').update({ cliente_id: clienteId }).eq('id', res.venta_id)
      if (ce) toast('Venta registrada. No se pudo vincular el cliente.', 'info')
    }

    finalizarVenta({
      correlativo: res.correlativo, subtotal: finalSubtotal, igv: finalIgv, total: finalTotal,
      vuelto: finalVuelto, descPct: finalDescPct, descMonto: finalDescMonto, recibido: montoRecibido
    })
  }

  function finalizarVenta(r: {
    correlativo: number; subtotal: number; igv: number; total: number; vuelto: number | null
    descPct: number; descMonto: number; recibido: number | null
  }) {
    setProcesando(false)
    setTicket({
      correlativo:     r.correlativo,
      fecha:           new Date().toISOString(),
      items:           carrito,
      subtotal:        r.subtotal,
      igv:             r.igv,
      total:           r.total,
      descuento_pct:   r.descPct > 0 ? r.descPct : undefined,
      descuento_monto: r.descMonto > 0 ? r.descMonto : undefined,
      metodo_pago:     metodo,
      monto_recibido:  r.recibido,
      vuelto:          r.vuelto,
      cajero:          user?.email,
      cliente_telefono: clientes.find((c) => c.id === clienteId)?.telefono ?? null
    })
    // Actualiza el stock localmente en vez de volver a descargar todo el catálogo (ahorra Egress).
    // La base de datos ya validó y descontó el stock real dentro de la transacción.
    const vendidos = new Map(carrito.map((i) => [i.producto.id, i.cantidad]))
    setProductos((ps) => ps
      .map((p) => vendidos.has(p.id) ? { ...p, stock: p.stock - (vendidos.get(p.id) ?? 0) } : p)
      .filter((p) => p.stock > 0))
    setCarrito([])
    setRecibido('')
    setDescuento('')
    setClienteId('')
    setCobroAbierto(false)
    void refrescar()
  }

  // ── Atajos de teclado ──────────────────────────────────────────────────
  //  F2 buscar · F4 escáner · F9 cobrar · Enter en "Cobrar venta" confirma
  const atajos = useCallback((e: KeyboardEvent) => {
    if (!abierta) return
    if (e.key === 'F2') { e.preventDefault(); busquedaRef.current?.focus(); busquedaRef.current?.select() }
    else if (e.key === 'F4') { e.preventDefault(); if (!cobroAbierto) setEscaner(true) }
    else if (e.key === 'F9') {
      e.preventDefault()
      if (!cobroAbierto && !escaner && !ticket && carrito.length > 0) abrirCobro()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierta, cobroAbierto, escaner, ticket, carrito.length])

  useEffect(() => {
    window.addEventListener('keydown', atajos)
    return () => window.removeEventListener('keydown', atajos)
  }, [atajos])

  // Lectora de códigos USB/Bluetooth: escribe el código y pulsa Enter en el buscador
  const onBusquedaKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    const q = busqueda.trim()
    if (!q) return
    e.preventDefault()
    const exacto = productos.find((p) => p.codigo_qr.toLowerCase() === q.toLowerCase())
    if (exacto) { agregar(exacto); toast(`+ ${exacto.nombre}`, 'ok'); setBusqueda(''); return }
    if (filtrados.length === 1) { agregar(filtrados[0]); toast(`+ ${filtrados[0].nombre}`, 'ok'); setBusqueda(''); return }
    void manejarScan(q).then(() => setBusqueda(''))
  }

  // ── Gate: sin caja abierta ──────────────────────────────────────────────
  if (cajaCargando) {
    return <div className="py-20 text-center text-muted text-sm">Verificando caja…</div>
  }
  if (!abierta) {
    return (
      <div className="max-w-sm mx-auto mt-12">
        <div className="card p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-warn/10 grid place-items-center mx-auto">
            <LockIcon />
          </div>
          <div>
            <h2 className="font-display font-extrabold text-xl text-bone">Caja cerrada</h2>
            <p className="text-stone text-sm mt-1.5">
              Debes abrir la caja del turno antes de registrar ventas.
            </p>
          </div>
          <Link to="/caja" className="btn-primary w-full">Abrir caja</Link>
        </div>
      </div>
    )
  }

  const numItems = carrito.reduce((s, i) => s + i.cantidad, 0)

  return (
    <div className="grid lg:grid-cols-[1fr_360px] gap-5 max-w-6xl">

      {/* ── Catálogo ─────────────────────────────────────────── */}
      <div className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Punto de venta</p>
            <h1 className="font-display font-black text-3xl tracking-tight text-bone">Vender</h1>
          </div>
          <button onClick={() => setEscaner(true)} className="btn-primary !py-2.5 gap-2" title="Escanear (F4)">
            <QrIcon /> Escanear
          </button>
        </div>

        {/* Búsqueda */}
        <div className="relative">
          <svg className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
            width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
          </svg>
          <input ref={busquedaRef} className="input pl-10 pr-14" placeholder="Buscar o escanear código y pulsar Enter…"
            value={busqueda} onChange={(e) => setBusqueda(e.target.value)} onKeyDown={onBusquedaKey}
            aria-label="Buscar prenda (atajo F2)" />
          <kbd className="hidden sm:block absolute right-3 top-1/2 -translate-y-1/2 kbd">F2</kbd>
        </div>

        {/* Filtro por categoría */}
        {categorias.length > 1 && (
          <div className="flex gap-1.5 flex-wrap">
            <button
              onClick={() => setFiltroCat('')}
              className={`px-3 py-1 rounded-full text-xs font-semibold border transition-all
                ${!filtroCat
                  ? 'bg-ember text-ink border-transparent'
                  : 'text-stone border-bone/[0.12] hover:text-bone hover:border-bone/20'
                }`}
              style={!filtroCat ? {} : { background: 'var(--c-surface-sm)' }}
            >
              Todo
            </button>
            {categorias.map(cat => (
              <button
                key={cat}
                onClick={() => setFiltroCat(filtroCat === cat ? '' : cat)}
                className={`px-3 py-1 rounded-full text-xs font-semibold border transition-all
                  ${filtroCat === cat
                    ? 'bg-ember text-ink border-transparent'
                    : 'text-stone border-bone/[0.12] hover:text-bone hover:border-bone/20'
                  }`}
                style={filtroCat === cat ? {} : { background: 'var(--c-surface-sm)' }}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {/* Grid de productos */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {filtrados.map((p) => (
            <button key={p.id} onClick={() => agregar(p)}
              className="card-interactive p-0 overflow-hidden text-left active:scale-[.97]">
              <div className="h-24 bg-coal relative overflow-hidden">
                {p.imagen_url ? (
                  <img src={p.imagen_url} alt={p.nombre}
                    className="w-full h-full object-cover" loading="lazy" />
                ) : (
                  <div className="w-full h-full grid place-items-center">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
                      stroke="rgba(168,162,150,0.2)" strokeWidth="1.5">
                      <rect x="3" y="3" width="18" height="18" rx="2" />
                      <circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" />
                    </svg>
                  </div>
                )}
                {p.stock <= 3 && (
                  <div className="absolute bottom-0 inset-x-0 bg-warn/85 text-ink text-[9px]
                                  font-bold text-center py-0.5">
                    {p.stock} en stock
                  </div>
                )}
              </div>
              <div className="p-2.5">
                <p className="font-semibold text-xs leading-tight line-clamp-2 text-bone">{p.nombre}</p>
                <p className="text-[10px] text-muted mt-0.5">{p.talla} · {p.color}</p>
                <p className="font-mono font-bold text-ember text-sm mt-1.5">{money(p.precio_venta)}</p>
              </div>
            </button>
          ))}
          {filtrados.length === 0 && (
            <p className="col-span-full text-center text-muted py-12 text-sm">
              {busqueda || filtroCat
                ? 'Sin resultados. Prueba ajustando el filtro o búsqueda.'
                : 'Sin productos con stock disponible.'}
            </p>
          )}
        </div>
      </div>

      {/* ── Carrito ──────────────────────────────────────────── */}
      <div className="lg:sticky lg:top-16 h-fit">
        <div className="card overflow-hidden">
          {/* Encabezado carrito */}
          <div className="px-4 py-3 flex items-center justify-between"
            style={{ borderBottom: '1px solid var(--c-divider)' }}>
            <div className="flex items-center gap-2">
              <h2 className="font-display font-extrabold text-base text-bone">Carrito</h2>
              {numItems > 0 && <span className="badge bg-ember text-ink">{numItems}</span>}
            </div>
            {carrito.length > 0 && (
              <button onClick={() => setCarrito([])}
                className="text-xs text-muted hover:text-danger transition-colors">
                Vaciar
              </button>
            )}
          </div>

          {/* Items */}
          <div className="max-h-[38vh] lg:max-h-[44vh] overflow-y-auto divide-y"
            style={{ borderColor: 'var(--c-divider)' }}>
            {carrito.length === 0 ? (
              <div className="py-12 px-4 text-center">
                <p className="text-muted text-sm">
                  Escanea o toca una prenda para agregar al carrito.
                </p>
              </div>
            ) : carrito.map(({ producto, cantidad }) => (
              <div key={producto.id} className="flex items-center gap-3 p-3 animate-pop">
                <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-coal">
                  {producto.imagen_url
                    ? <img src={producto.imagen_url} alt="" className="w-full h-full object-cover" />
                    : <div className="w-full h-full grid place-items-center">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                          stroke="rgba(168,162,150,0.3)" strokeWidth="1.5">
                          <rect x="3" y="3" width="18" height="18" rx="2" />
                          <circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" />
                        </svg>
                      </div>
                  }
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate text-bone">{producto.nombre}</p>
                  <p className="text-[10.5px] text-muted">{producto.talla} · {money(producto.precio_venta)}</p>
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => cambiarCantidad(producto.id, -1)}
                    className="btn-ghost !p-1 !rounded-lg !w-7 !h-7">
                    <MinusIcon />
                  </button>
                  <span className="w-6 text-center font-mono font-bold text-sm text-bone">
                    {cantidad}
                  </span>
                  <button onClick={() => cambiarCantidad(producto.id, +1)}
                    className="btn-ghost !p-1 !rounded-lg !w-7 !h-7">
                    <PlusIcon />
                  </button>
                </div>
                <span className="w-[4.5rem] text-right font-mono text-sm font-semibold text-bone shrink-0">
                  {money(producto.precio_venta * cantidad)}
                </span>
              </div>
            ))}
          </div>

          {/* Totales */}
          <div className="p-4 space-y-2"
            style={{ borderTop: '1px solid var(--c-border)', background: 'var(--c-surface-xs)' }}>
            <div className="flex justify-between text-xs text-muted">
              <span>Op. gravada</span><span className="font-mono">{money(base)}</span>
            </div>
            <div className="flex justify-between text-xs text-muted">
              <span>IGV (18%)</span><span className="font-mono">{money(igv)}</span>
            </div>
            <div className="flex items-center justify-between pt-1.5"
              style={{ borderTop: '1px solid var(--c-border)' }}>
              <span className="font-display font-extrabold text-lg text-bone">Total</span>
              <span className="font-mono font-black text-2xl text-ember">{money(total)}</span>
            </div>
            <button
              onClick={abrirCobro}
              disabled={carrito.length === 0}
              className="btn-primary w-full !py-3.5 mt-1 text-base font-black tracking-tight gap-2"
            >
              Cobrar {money(total)}
              <kbd className="hidden sm:inline kbd kbd-on-accent">F9</kbd>
            </button>
          </div>
        </div>
      </div>

      {/* Escáner */}
      <Modal open={escaner} onClose={() => setEscaner(false)} title="Escanear prenda" maxW="max-w-md">
        {escaner && <QRScanner onScan={manejarScan} onClose={() => setEscaner(false)} />}
      </Modal>

      {/* Modal de cobro */}
      <Modal open={cobroAbierto} onClose={() => { if (!procesando) setCobroAbierto(false) }} title="Cobrar venta" maxW="max-w-sm">
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void procesarVenta() }}>
          {/* Total con descuento */}
          <div className="text-center py-2">
            <p className="text-muted text-xs uppercase tracking-widest font-bold">Total a cobrar</p>
            {descuentoPct > 0 && (
              <p className="font-mono text-muted line-through text-xl mt-1">{money(total)}</p>
            )}
            <p className="font-mono font-black text-5xl text-ember mt-1">{money(totalConDescuento)}</p>
            {descuentoPct > 0 && (
              <p className="text-xs text-success mt-0.5">
                Descuento {descuentoPct}% · ahorraste {money(descuentoMonto)}
              </p>
            )}
          </div>

          {/* Método de pago */}
          <div>
            <label className="label">Método de pago</label>
            <div className="grid grid-cols-3 gap-2">
              {METODOS_PAGO.map((m) => (
                <button key={m.id} type="button"
                  onClick={() => setMetodo(m.id as MetodoPago)}
                  className={`btn !py-2.5 text-sm font-semibold border transition-all
                    ${metodo === m.id
                      ? 'bg-ember text-ink border-transparent shadow-ember-sm'
                      : 'bg-bone/[0.04] text-bone border-bone/10 hover:bg-bone/[0.08]'}`}>
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Descuento */}
          <div>
            <label className="label">
              Descuento (%){descuentoMax < 99 && <span className="normal-case tracking-normal font-normal text-muted"> · máx. {descuentoMax}%</span>}
            </label>
            <div className="relative">
              <input
                className="input font-mono text-center pr-9"
                type="number"
                min="0" max={descuentoMax} step="1"
                aria-invalid={descuentoExcede}
                value={descuento}
                onChange={(e) => setDescuento(e.target.value)}
                placeholder="0"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted text-sm font-mono">
                %
              </span>
            </div>
            {descuentoExcede ? (
              <p className="mt-1.5 px-0.5 text-xs text-danger font-semibold" role="alert">
                Supera el máximo permitido ({descuentoMax}%). Pide autorización a un administrador.
              </p>
            ) : descuentoPct > 0 && (
              <div className="flex justify-between mt-1.5 px-0.5 text-xs text-warn font-mono font-semibold">
                <span>Descuento aplicado</span>
                <span>- {money(descuentoMonto)}</span>
              </div>
            )}
          </div>

          {/* Cliente (opcional, solo si hay clientes registrados) */}
          {clientes.length > 0 && (
            <div>
              <label className="label">Cliente (opcional)</label>
              <select className="input" value={clienteId}
                onChange={(e) => setClienteId(e.target.value)}>
                <option value="">Consumidor final</option>
                {clientes.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}{c.telefono ? ` · ${c.telefono}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Monto recibido (solo efectivo) */}
          {metodo === 'efectivo' && (
            <div>
              <label className="label">Monto recibido (S/)</label>
              <input className="input font-mono text-xl text-center" type="number" min={0} step="0.10"
                value={recibido} onChange={(e) => setRecibido(e.target.value)}
                placeholder={totalConDescuento.toFixed(2)} autoFocus />
              <div className="grid grid-cols-4 gap-1.5 mt-2">
                {[
                  { l: 'Exacto', v: Math.round(totalConDescuento * 100) / 100 },
                  ...[20, 50, 100, 200].filter((b) => b > totalConDescuento).slice(0, 3).map((b) => ({ l: `S/ ${b}`, v: b }))
                ].map((b) => (
                  <button key={b.l} type="button" onClick={() => setRecibido(b.v.toFixed(2))}
                    className="btn-ghost !py-1.5 !px-1 !text-[11px] font-mono">
                    {b.l}
                  </button>
                ))}
              </div>
              {recibido !== '' && (
                <div className={`flex justify-between mt-2 px-1 font-mono text-sm font-bold
                  ${vuelto < 0 ? 'text-danger' : 'text-success'}`}>
                  <span>Vuelto</span>
                  <span>{money(Math.max(vuelto, 0))}</span>
                </div>
              )}
            </div>
          )}

          <button type="submit" disabled={procesando || descuentoExcede}
            className="btn-primary w-full !py-3.5 gap-2">
            {procesando ? 'Procesando…' : `Cobrar ${money(totalConDescuento)}`}
            {!procesando && <kbd className="hidden sm:inline kbd kbd-on-accent">Enter</kbd>}
          </button>
        </form>
      </Modal>

      {/* Ticket */}
      <TicketModal open={!!ticket} onClose={() => setTicket(null)} ticket={ticket} />
    </div>
  )
}

function QrIcon()    { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM21 14v.01M14 21v.01M21 21v.01" /></svg> }
function PlusIcon()  { return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 5v14M5 12h14" /></svg> }
function MinusIcon() { return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12h14" /></svg> }
function LockIcon()  { return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#C98A2B" strokeWidth="2"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg> }
