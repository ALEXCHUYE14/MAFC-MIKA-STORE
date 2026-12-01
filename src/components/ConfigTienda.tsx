import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { useTienda } from '../context/TiendaContext'
import { useToast } from './Toast'
import { usePerfil } from '../context/PerfilContext'
import { TIENDA } from '../lib/constants'
import { TIENDA_DEFAULT, type TiendaConfig } from '../lib/tienda'

type Errores = Partial<Record<keyof TiendaConfig, string>>

const LIMITES = {
  nombre: 40, eslogan: 60, direccion: 120, telefono: 20, email: 80, ruc: 11,
  ticket_mensaje: 40, ticket_politica: 200
} as const

function validar(f: TiendaConfig): Errores {
  const e: Errores = {}
  if (!f.nombre.trim()) e.nombre = 'El nombre es obligatorio.'
  if (!f.direccion.trim()) e.direccion = 'La dirección es obligatoria.'
  if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'Correo no válido.'
  if (f.ruc.trim() && !/^\d{11}$/.test(f.ruc.trim())) e.ruc = 'El RUC tiene 11 dígitos.'
  if (f.telefono.trim() && !/^[\d\s+()-]{6,20}$/.test(f.telefono.trim())) e.telefono = 'Teléfono no válido.'
  return e
}

function limpiar(f: TiendaConfig): TiendaConfig {
  return {
    ...f,
    nombre: f.nombre.trim(), eslogan: f.eslogan.trim(), direccion: f.direccion.trim(),
    telefono: f.telefono.trim(), email: f.email.trim(), ruc: f.ruc.trim(),
    ticket_mensaje: f.ticket_mensaje.trim(), ticket_politica: f.ticket_politica.trim()
  }
}

export default function ConfigTienda() {
  const { tienda, estado, guardar, subirLogo } = useTienda()
  const { esAdmin } = usePerfil()
  const soloLectura = !esAdmin
  const { toast } = useToast()
  const [f, setF] = useState<TiendaConfig>(tienda)
  const [tocado, setTocado] = useState<Partial<Record<keyof TiendaConfig, boolean>>>({})
  const [guardando, setGuardando] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // Si la configuración remota llega después de montar y no hay cambios locales, sincroniza
  const sucio = useMemo(() => JSON.stringify(limpiar(f)) !== JSON.stringify(limpiar(tienda)), [f, tienda])
  const sucioRef = useRef(sucio)
  sucioRef.current = sucio
  useEffect(() => {
    if (!sucioRef.current) setF(tienda)
  }, [tienda])

  // Aviso del navegador si se intenta salir con cambios sin guardar
  useEffect(() => {
    if (!sucio) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [sucio])

  const errores = validar(f)
  const hayErrores = Object.keys(errores).length > 0
  const sinTabla = estado === 'sin-tabla'

  const set = <K extends keyof TiendaConfig>(k: K, v: TiendaConfig[K]) => setF((p) => ({ ...p, [k]: v }))
  const campo = (k: keyof typeof LIMITES) => ({
    value: (f[k] as string) ?? '',
    maxLength: LIMITES[k],
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, e.target.value),
    onBlur: () => setTocado((t) => ({ ...t, [k]: true })),
    'aria-invalid': !!(tocado[k] && errores[k])
  })

  const onLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setSubiendo(true)
    const { url, error } = await subirLogo(file)
    setSubiendo(false)
    if (error || !url) { toast(error ?? 'No se pudo subir el logo.', 'error'); return }
    set('logo_url', url)
    toast('Logo cargado. Pulsa "Guardar cambios" para aplicarlo.', 'info')
  }

  const onGuardar = async () => {
    setTocado({ nombre: true, direccion: true, email: true, ruc: true, telefono: true })
    if (hayErrores) { toast('Revisa los campos marcados.', 'error'); return }
    setGuardando(true)
    const { error } = await guardar(limpiar(f))
    setGuardando(false)
    if (error) toast(error, 'error')
    else { setTocado({}); toast('Configuración guardada', 'ok') }
  }

  const logoVista = f.logo_url || TIENDA.logo

  return (
    <div className="space-y-4 animate-fade-in pb-24">

      {sinTabla && (
        <div className="rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3"
          style={{ background: 'rgb(var(--warn) / 0.08)', boxShadow: 'inset 0 0 0 1px rgb(var(--warn) / 0.25)' }}>
          <div className="flex-1">
            <p className="text-sm font-semibold text-bone">Los cambios aún no se pueden guardar</p>
            <p className="text-xs text-stone mt-1 leading-relaxed">
              Falta completar la instalación del sistema. Mientras tanto se muestran los datos actuales.
            </p>
          </div>
        </div>
      )}

      {soloLectura && (
        <p className="rounded-xl px-4 py-3 text-xs text-stone"
          style={{ background: 'var(--c-surface-sm)', border: '1px solid var(--c-border)' }}>
          Solo un administrador puede modificar los datos de la tienda.
        </p>
      )}

      <fieldset disabled={soloLectura} className="space-y-4 min-w-0">
      {/* ── Identidad ── */}
      <Bloque titulo="Identidad de marca" desc="Logo y nombre que se muestran en el login, el menú, los tickets y los reportes.">
        <div className="flex items-center gap-5">
          <div className="relative shrink-0">
            <img src={logoVista} alt="Logo de la tienda"
              className="h-24 w-24 rounded-full object-cover"
              style={{ boxShadow: '0 0 0 1px var(--c-border-lg), 0 8px 20px -10px rgba(0,0,0,0.35)' }}
              onError={(e) => {
                const img = e.currentTarget as HTMLImageElement
                if (!img.src.endsWith(TIENDA.logo)) img.src = TIENDA.logo
              }} />
            {subiendo && (
              <div className="absolute inset-0 grid place-items-center rounded-full bg-black/45">
                <Spinner />
              </div>
            )}
          </div>
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => fileRef.current?.click()} disabled={subiendo || sinTabla}
                className="btn-ghost !py-2 !text-xs gap-2">
                <UploadIcon /> {subiendo ? 'Subiendo…' : 'Cambiar logo'}
              </button>
              {f.logo_url && (
                <button type="button" onClick={() => set('logo_url', null)} disabled={subiendo}
                  className="btn-ghost !py-2 !text-xs">
                  Usar logo original
                </button>
              )}
            </div>
            <p className="text-[11.5px] text-muted leading-relaxed">
              PNG, JPG o WEBP · máx. 2 MB · cuadrado de 512 × 512 px o más.
            </p>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onLogo} />
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <Campo id="cfg-nombre" label="Nombre comercial" error={tocado.nombre ? errores.nombre : undefined} contador={`${f.nombre.length}/${LIMITES.nombre}`}>
            <input id="cfg-nombre" className="input" placeholder={TIENDA_DEFAULT.nombre} {...campo('nombre')} />
          </Campo>
          <Campo id="cfg-desc" label="Descuento máximo para cajeros" hint="Los administradores no tienen límite.">
            <div className="relative">
              <input id="cfg-desc" className="input font-mono pr-9" type="number" inputMode="decimal" min={0} max={99} step={1}
                value={f.descuento_max_cajero}
                onChange={(e) => {
                  const n = Number(e.target.value)
                  set('descuento_max_cajero', Number.isFinite(n) ? Math.min(Math.max(n, 0), 99) : 0)
                }} />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted text-sm font-mono">%</span>
            </div>
          </Campo>
        </div>
      </Bloque>

      {/* ── Ubicación y contacto ── */}
      <Bloque titulo="Ubicación y contacto" desc="Se imprimen en la cabecera de cada ticket.">
        <Campo id="cfg-direccion" label="Dirección" error={tocado.direccion ? errores.direccion : undefined}>
          <input id="cfg-direccion" className="input" placeholder="Av. Cayetano Heredia 307 (Mercado de Catacaos)" {...campo('direccion')} />
        </Campo>
        <div className="grid sm:grid-cols-3 gap-4">
          <Campo id="cfg-tel" label="Teléfono / WhatsApp" opcional error={tocado.telefono ? errores.telefono : undefined}>
            <input id="cfg-tel" className="input" inputMode="tel" placeholder="987 654 321" {...campo('telefono')} />
          </Campo>
          <Campo id="cfg-email" label="Correo" opcional error={tocado.email ? errores.email : undefined}>
            <input id="cfg-email" className="input" type="email" inputMode="email" placeholder="ventas@tienda.pe" {...campo('email')} />
          </Campo>
          <Campo id="cfg-ruc" label="RUC" opcional error={tocado.ruc ? errores.ruc : undefined}>
            <input id="cfg-ruc" className="input font-mono" inputMode="numeric" placeholder="20123456789" {...campo('ruc')}
              onChange={(e) => set('ruc', e.target.value.replace(/\D/g, ''))} />
          </Campo>
        </div>
      </Bloque>

      {/* ── Ticket ── */}
      <Bloque titulo="Ticket de venta" desc="Textos al pie del ticket impreso y del PDF.">
        <div className="grid md:grid-cols-[1fr_220px] gap-5">
          <div className="space-y-4">
            <Campo id="cfg-msg" label="Mensaje de agradecimiento" opcional contador={`${f.ticket_mensaje.length}/${LIMITES.ticket_mensaje}`}>
              <input id="cfg-msg" className="input" placeholder={TIENDA_DEFAULT.ticket_mensaje} {...campo('ticket_mensaje')} />
            </Campo>
            <Campo id="cfg-pol" label="Política de cambios" opcional contador={`${f.ticket_politica.length}/${LIMITES.ticket_politica}`}>
              <textarea id="cfg-pol" rows={3} className="input resize-none leading-relaxed" {...campo('ticket_politica')} />
            </Campo>
          </div>

          {/* Vista previa en vivo */}
          <div aria-label="Vista previa del ticket" className="hidden md:block">
            <p className="text-[11px] font-semibold text-muted mb-2">Vista previa</p>
            <div className="rounded-lg bg-white text-black px-4 py-4 text-center font-mono"
              style={{ boxShadow: '0 1px 0 var(--c-border), 0 10px 24px -14px rgba(0,0,0,0.35)' }}>
              <img src={logoVista} alt="" className="h-10 w-10 mx-auto rounded-full object-cover grayscale"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden' }} />
              <p className="mt-1.5 font-display font-black text-[13px] tracking-tight break-words">{f.nombre || TIENDA_DEFAULT.nombre}</p>
              <p className="text-[8.5px] text-neutral-600 leading-snug break-words">{f.direccion}</p>
              {(f.ruc || f.telefono) && (
                <p className="text-[8.5px] text-neutral-600">{[f.ruc && `RUC ${f.ruc}`, f.telefono && `Tel. ${f.telefono}`].filter(Boolean).join(' · ')}</p>
              )}
              <div className="my-2.5 border-t border-dashed border-neutral-300" />
              <div className="space-y-1">
                <div className="h-1.5 rounded bg-neutral-200 w-4/5 mx-auto" />
                <div className="h-1.5 rounded bg-neutral-200 w-3/5 mx-auto" />
              </div>
              <div className="my-2.5 border-t border-dashed border-neutral-300" />
              {f.ticket_mensaje && <p className="text-[9.5px] font-bold uppercase break-words">{f.ticket_mensaje}</p>}
              {f.ticket_politica && <p className="mt-1 text-[8px] text-neutral-600 leading-snug whitespace-pre-line break-words">{f.ticket_politica}</p>}
            </div>
          </div>
        </div>
      </Bloque>

      </fieldset>

      {/* ── Barra de guardado ── */}
      {!soloLectura && <div className={`fixed inset-x-0 bottom-0 z-40 transition-all duration-300 pb-[env(safe-area-inset-bottom)]
        ${sucio ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'}`}
        aria-hidden={!sucio}>
        <div className="mx-auto max-w-2xl px-4 pb-20 sm:pb-4">
          <div className="flex items-center gap-3 rounded-2xl px-4 py-3"
            style={{ background: 'var(--c-card)', boxShadow: '0 0 0 1px var(--c-border-lg), 0 18px 40px -14px rgba(0,0,0,0.35)' }}>
            <span className="h-2 w-2 rounded-full bg-ember shrink-0" />
            <p className="flex-1 text-sm text-bone font-medium">Cambios sin guardar</p>
            <button type="button" onClick={() => { setF(tienda); setTocado({}) }} disabled={guardando}
              className="btn-ghost !py-2 !text-xs" tabIndex={sucio ? 0 : -1}>
              Descartar
            </button>
            <button type="button" onClick={onGuardar} disabled={guardando || subiendo || sinTabla}
              className="btn-primary !py-2 !text-xs gap-2" tabIndex={sucio ? 0 : -1}>
              {guardando && <Spinner />} {guardando ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        </div>
      </div>}
    </div>
  )
}

/* ─── Sub-componentes ─── */
function Bloque({ titulo, desc, children }: { titulo: string; desc: string; children: ReactNode }) {
  return (
    <section className="card p-5 sm:p-6 space-y-5">
      <header>
        <h2 className="font-display font-bold text-base text-bone">{titulo}</h2>
        <p className="text-xs text-muted mt-1 leading-relaxed">{desc}</p>
      </header>
      {children}
    </section>
  )
}

function Campo({ id, label, hint, error, opcional, contador, children }: {
  id: string; label: string; hint?: string; error?: string; opcional?: boolean; contador?: string; children: ReactNode
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <label htmlFor={id} className="text-[13px] font-semibold text-bone">
          {label}{opcional && <span className="ml-1.5 text-[11px] font-normal text-muted">Opcional</span>}
        </label>
        {contador && <span className="text-[10.5px] font-mono text-muted tabular-nums">{contador}</span>}
      </div>
      {children}
      {error
        ? <p className="mt-1.5 text-[12px] text-danger" role="alert">{error}</p>
        : hint && <p className="mt-1.5 text-[11.5px] text-muted">{hint}</p>}
    </div>
  )
}

function Spinner() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" className="animate-spin" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}
function UploadIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
    </svg>
  )
}
