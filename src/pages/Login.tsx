import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { TIENDA } from '../lib/constants'
import { useTienda } from '../context/TiendaContext'
import { logoDe } from '../lib/tienda'

const MODULOS = [
  { n: '01', t: 'Venta',    d: 'Escáner QR, lector físico o cámara' },
  { n: '02', t: 'Caja',     d: 'Apertura y cierre por turno' },
  { n: '03', t: 'Reportes', d: 'Tickets 80 mm e informes PDF' }
] as const

export default function Login() {
  const { signIn } = useAuth()
  const { tienda } = useTienda()
  const logo = logoDe(tienda)
  const navigate = useNavigate()

  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [error,    setError]    = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [verPass,  setVerPass]  = useState(false)
  const [mayus,    setMayus]    = useState(false)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (cargando) return
    setError(null)
    setCargando(true)
    try {
      const { error } = await signIn(email.trim(), password)
      if (error) {
        setError(error)
        setCargando(false)
      } else {
        navigate('/')
      }
    } catch {
      setError('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.')
      setCargando(false)
    }
  }

  const detectarMayus = (e: KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') setMayus(e.getModifierState('CapsLock'))
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.08fr_1fr] bg-ink">

      {/* ═══════════ Panel de marca (siempre oscuro) ═══════════ */}
      <aside className="login-brand hidden lg:flex flex-col justify-between relative overflow-hidden px-14 py-12">
        <div className="login-bg"    aria-hidden="true"
          style={tienda.logo_url ? { backgroundImage: `url("${tienda.logo_url}")` } : undefined} />
        <div className="login-shade" aria-hidden="true" />
        <div className="login-grain" aria-hidden="true" />

        {/* Cabecera */}
        <header className="relative z-10 flex items-center justify-between login-rise" style={{ animationDelay: '40ms' }}>
          <div className="flex items-center gap-3.5">
            <img src={logo} alt="" className="h-11 w-11 rounded-full object-cover"
              style={{ boxShadow: '0 0 0 1px rgba(244,241,234,0.12)' }} />
            <div className="leading-tight">
              <p className="font-display font-extrabold text-[15px] tracking-[0.02em] text-[#F4F1EA]">{tienda.nombre}</p>
              <p className="text-[12px] text-[#8C877D]">Sistema de gestión · POS</p>
            </div>
          </div>
          <Reloj />
        </header>

        {/* Módulos + pie */}
        <div className="relative z-10 login-rise" style={{ animationDelay: '200ms' }}>
          <ul className="grid grid-cols-3 border-t border-white/10">
            {MODULOS.map((m, i) => (
              <li key={m.n} className={`pt-5 pr-5 ${i > 0 ? 'pl-5 border-l border-white/10' : ''}`}>
                <p className="font-mono text-[11px] text-[#F3A1B5]">{m.n}</p>
                <p className="mt-2 font-display font-bold text-[15px] text-[#F4F1EA]">{m.t}</p>
                <p className="mt-1 text-[13px] leading-snug text-[#8C877D]">{m.d}</p>
              </li>
            ))}
          </ul>
          <div className="mt-10 flex items-center justify-between text-[11.5px] text-[#6B675F]">
            <span>{tienda.direccion}</span>
            <span>© {new Date().getFullYear()} {tienda.nombre}</span>
          </div>
        </div>
      </aside>

      {/* ═══════════ Panel de acceso ═══════════ */}
      <main className="relative flex flex-col min-h-screen px-6 sm:px-12 py-8">

        {/* Barra superior */}
        <div className="flex items-center lg:hidden">
          <div className="flex items-center gap-3">
            <img src={logo} alt="" className="h-9 w-9 rounded-full object-cover" />
            <span className="font-display font-extrabold text-sm tracking-[0.02em] text-bone">{tienda.nombre}</span>
          </div>
        </div>

        {/* Formulario */}
        <div className="flex-1 flex items-center justify-center py-10">
          <div className="w-full max-w-[380px]">

            <div className="login-rise" style={{ animationDelay: '80ms' }}>
              <h2 className="font-display font-extrabold text-[2rem] leading-[1.1] tracking-[-0.025em] text-bone">
                Inicia sesión
              </h2>
              <p className="mt-2.5 text-[15px] leading-relaxed text-stone">
                Ingresa con tu cuenta del equipo para abrir caja y empezar a vender.
              </p>
            </div>

            <form onSubmit={onSubmit} className="mt-9 space-y-5 login-rise" style={{ animationDelay: '160ms' }}>
              <div>
                <label htmlFor="email" className="block text-[13px] font-semibold text-bone mb-2">
                  Correo electrónico
                </label>
                <div className="login-field">
                  <span className="login-field-icon" aria-hidden="true"><IconMail /></span>
                  <input
                    id="email" name="email" type="email" inputMode="email"
                    autoComplete="email" autoCapitalize="none" spellCheck={false}
                    required autoFocus disabled={cargando}
                    className="login-input" placeholder="tucorreo@ejemplo.com"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); if (error) setError(null) }}
                    aria-invalid={!!error}
                    aria-describedby={error ? 'login-error' : undefined}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="block text-[13px] font-semibold text-bone mb-2">
                  Contraseña
                </label>
                <div className="login-field">
                  <span className="login-field-icon" aria-hidden="true"><IconLock /></span>
                  <input
                    id="password" name="password" type={verPass ? 'text' : 'password'}
                    autoComplete="current-password" required disabled={cargando}
                    className="login-input !pr-12" placeholder="Tu contraseña"
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); if (error) setError(null) }}
                    onKeyDown={detectarMayus}
                    onKeyUp={detectarMayus}
                    onBlur={() => setMayus(false)}
                    aria-invalid={!!error}
                    aria-describedby={error ? 'login-error' : mayus ? 'login-mayus' : undefined}
                  />
                  <button
                    type="button"
                    onClick={() => setVerPass((v) => !v)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 grid place-items-center rounded-lg
                               text-muted hover:text-bone transition-colors focus-visible:outline-none
                               focus-visible:ring-2 focus-visible:ring-ember/40"
                    aria-label={verPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    aria-pressed={verPass}
                  >
                    {verPass ? <IconEyeOff /> : <IconEye />}
                  </button>
                </div>
                {mayus && (
                  <p id="login-mayus" className="mt-2 flex items-center gap-1.5 text-[12.5px] text-warn animate-fade-in">
                    <IconAlert size={14} /> Bloq Mayús está activado
                  </p>
                )}
              </div>

              <div aria-live="assertive" className="empty:hidden">
                {error && (
                  <div id="login-error" role="alert"
                    className="flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-[13.5px] leading-snug text-danger animate-slide-up"
                    style={{ background: 'rgb(var(--danger) / 0.08)', boxShadow: 'inset 0 0 0 1px rgb(var(--danger) / 0.22)' }}>
                    <span className="mt-px shrink-0"><IconAlert size={16} /></span>
                    <span>{error}</span>
                  </div>
                )}
              </div>

              <button type="submit" disabled={cargando} className="login-submit group" aria-busy={cargando}>
                {cargando ? (
                  <>
                    <Spinner />
                    <span>Verificando…</span>
                  </>
                ) : (
                  <>
                    <span>Ingresar</span>
                    <span className="transition-transform duration-200 group-hover:translate-x-0.5"><IconArrow /></span>
                  </>
                )}
              </button>
            </form>

            <div className="mt-8 pt-6 border-t login-rise" style={{ borderColor: 'var(--c-divider)', animationDelay: '240ms' }}>
              <p className="text-[13.5px] leading-relaxed text-stone">
                ¿Olvidaste tu contraseña o necesitas una cuenta?{' '}
                <a
                  href={TIENDA.whatsappSoporte}
                  target="_blank" rel="noopener noreferrer"
                  className="font-semibold text-bone underline decoration-ember/60 decoration-2 underline-offset-[5px]
                             hover:decoration-ember transition-colors"
                >
                  Escríbenos por WhatsApp
                </a>
              </p>
            </div>
          </div>
        </div>

        {/* Pie */}
        <p className="flex items-center justify-center lg:justify-start gap-2 text-[12px] text-muted">
          <IconShield /> Acceso exclusivo para personal autorizado
        </p>
      </main>
    </div>
  )
}

/* ───────── Reloj de turno (hora de Lima) ───────── */
function Reloj() {
  const [ahora, setAhora] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setAhora(new Date()), 15_000)
    return () => window.clearInterval(id)
  }, [])

  let hora = '', fecha = ''
  try {
    hora  = new Intl.DateTimeFormat('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Lima' }).format(ahora)
    fecha = new Intl.DateTimeFormat('es-PE', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'America/Lima' }).format(ahora)
  } catch {
    hora = ahora.toTimeString().slice(0, 5)
  }

  return (
    <div className="text-right leading-tight">
      <p className="font-mono text-[15px] font-medium text-[#F4F1EA] tabular-nums">{hora}</p>
      <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#A8A296]">{fecha.replace(/\./g, '')}</p>
    </div>
  )
}

/* ───────── Iconos (trazo 1.75, 18px) ───────── */
const sv = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }

function IconMail() {
  return <svg width="18" height="18" viewBox="0 0 24 24" {...sv}><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m4 7 8 6 8-6" /></svg>
}
function IconLock() {
  return <svg width="18" height="18" viewBox="0 0 24 24" {...sv}><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></svg>
}
function IconEye() {
  return <svg width="18" height="18" viewBox="0 0 24 24" {...sv}><path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.75" /></svg>
}
function IconEyeOff() {
  return <svg width="18" height="18" viewBox="0 0 24 24" {...sv}><path d="M10 5.7A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a15.6 15.6 0 0 1-2.4 3.1M6.4 6.9C3.9 8.6 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9.4 9.4 0 0 0 4.3-1M3 3l18 18M9.9 9.9a2.75 2.75 0 0 0 3.9 3.9" /></svg>
}
function IconArrow() {
  return <svg width="18" height="18" viewBox="0 0 24 24" {...sv} strokeWidth={2}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
}
function IconAlert({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" {...sv} strokeWidth={2}><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5M12 16.2v.3" /></svg>
}
function IconShield() {
  return <svg width="14" height="14" viewBox="0 0 24 24" {...sv}><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" /><path d="m9 12 2 2 4-4" /></svg>
}
function Spinner() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" className="animate-spin" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}
