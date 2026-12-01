import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useCaja } from '../context/CajaContext'
import { useTheme } from '../context/ThemeContext'
import { usePerfil } from '../context/PerfilContext'
import { useTienda } from '../context/TiendaContext'
import { logoDe } from '../lib/tienda'

interface Item { to: string; label: string; icon: ComponentType; end?: boolean }
interface Grupo { titulo: string; items: Item[] }

const GRUPOS: Grupo[] = [
  { titulo: 'Operación', items: [
    { to: '/',     label: 'Inicio', icon: HomeIcon, end: true },
    { to: '/pos',  label: 'Vender', icon: BagIcon },
    { to: '/caja', label: 'Caja',   icon: CashIcon }
  ] },
  { titulo: 'Gestión', items: [
    { to: '/inventario', label: 'Inventario', icon: BoxIcon },
    { to: '/ventas',     label: 'Ventas',     icon: ReceiptIcon },
    { to: '/clientes',   label: 'Clientes',   icon: UsersIcon }
  ] },
  { titulo: 'Crecimiento', items: [
    { to: '/reportes', label: 'Reportes', icon: ChartIcon },
    { to: '/catalogo', label: 'Catálogo', icon: BookIcon }
  ] },
  { titulo: 'Sistema', items: [
    { to: '/ajustes', label: 'Ajustes', icon: SettingsIcon }
  ] }
]
const TODOS = GRUPOS.flatMap((g) => g.items)
// Barra inferior del celular: lo más usado en el mostrador
const TAB_MOVIL = ['/', '/pos', '/caja', '/inventario']

export default function Layout({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth()
  const { abierta } = useCaja()
  const { theme, toggleTheme } = useTheme()
  const { esAdmin, v5, nombre } = usePerfil()
  const { tienda } = useTienda()
  const navigate = useNavigate()
  const location = useLocation()
  const [masAbierto, setMasAbierto] = useState(false)

  // Cierra el menú "Más" al navegar
  useEffect(() => { setMasAbierto(false) }, [location.pathname])

  // Bloquea el scroll del fondo con el menú móvil abierto
  useEffect(() => {
    if (!masAbierto) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMasAbierto(false) }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [masAbierto])

  const salir = async () => {
    await signOut()
    navigate('/login')
  }

  const email = user?.email ?? ''
  const visible = nombre || email.split('@')[0] || 'Usuario'
  const iniciales = visible.slice(0, 2).toUpperCase()
  const rolTxt = !v5 ? 'Administrador' : esAdmin ? 'Administrador' : 'Cajero'
  const actual = TODOS.find((i) => i.end ? location.pathname === i.to : location.pathname.startsWith(i.to))
  const enMas = !!actual && !TAB_MOVIL.includes(actual.to)

  return (
    <div className="min-h-screen bg-ink md:flex">

      {/* ═════════ Barra lateral (tablet: íconos · PC: completa) ═════════ */}
      <aside className="hidden md:flex sticky top-0 h-screen supports-[height:100dvh]:h-[100dvh] shrink-0 flex-col w-[76px] lg:w-[248px] app-sidebar">
        <Link to="/" className="flex items-center gap-3 h-16 px-[18px] lg:px-5 shrink-0" title={tienda.nombre}>
          <img src={logoDe(tienda)} alt="" className="h-9 w-9 rounded-full object-cover shrink-0"
            style={{ boxShadow: '0 0 0 1px var(--c-border-lg)' }} />
          <span className="hidden lg:block min-w-0">
            <span className="block font-display font-extrabold text-[15px] leading-tight text-bone truncate">{tienda.nombre}</span>
            <span className="block text-[11px] text-muted">Panel de gestión</span>
          </span>
        </Link>

        <nav className="flex-1 overflow-y-auto no-scrollbar px-3 pb-4 space-y-5 pt-2" aria-label="Principal">
          {GRUPOS.map((g) => (
            <div key={g.titulo}>
              <p className="hidden lg:block px-3 mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">{g.titulo}</p>
              <div className="lg:hidden mx-auto mb-2 h-px w-6" style={{ background: 'var(--c-border-lg)' }} />
              <ul className="space-y-0.5">
                {g.items.map((it) => <li key={it.to}><EnlaceLateral item={it} /></li>)}
              </ul>
            </div>
          ))}
        </nav>

        {/* Usuario */}
        <div className="shrink-0 p-3" style={{ borderTop: '1px solid var(--c-divider)' }}>
          <div className="flex items-center gap-3 rounded-xl p-2 lg:p-2.5 justify-center lg:justify-start"
            style={{ background: 'var(--c-surface-xs)' }}>
            <span className="grid place-items-center h-9 w-9 shrink-0 rounded-full bg-ember/10 text-ember text-xs font-bold" title={`${email} · ${rolTxt}`}>
              {iniciales}
            </span>
            <span className="hidden lg:block min-w-0 flex-1">
              <span className="block text-[13px] font-semibold text-bone truncate capitalize">{visible}</span>
              <span className="block text-[11px] text-muted truncate">{rolTxt}</span>
            </span>
          </div>
          <div className="mt-2 flex lg:flex-row flex-col gap-1">
            <button onClick={toggleTheme} className="app-icon-btn flex-1"
              title={theme === 'dark' ? 'Modo claro' : 'Modo oscuro'} aria-label="Cambiar tema">
              {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
              <span className="hidden lg:inline text-xs font-semibold">{theme === 'dark' ? 'Claro' : 'Oscuro'}</span>
            </button>
            <button onClick={salir} className="app-icon-btn flex-1 hover:!text-danger" title="Cerrar sesión" aria-label="Cerrar sesión">
              <LogoutIcon />
              <span className="hidden lg:inline text-xs font-semibold">Salir</span>
            </button>
          </div>
        </div>
      </aside>

      {/* ═════════ Contenido ═════════ */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Barra superior */}
        <header className="sticky top-0 z-30 app-topbar">
          <div className="h-14 md:h-16 px-4 sm:px-6 lg:px-8 flex items-center gap-3">
            <Link to="/" className="md:hidden flex items-center gap-2.5 min-w-0">
              <img src={logoDe(tienda)} alt="" className="h-8 w-8 rounded-full object-cover shrink-0" />
              <span className="font-display font-extrabold text-sm text-bone truncate">{tienda.nombre}</span>
            </Link>
            <div className="ml-auto flex items-center gap-2">
              <Link to="/caja"
                className={`flex items-center gap-2 h-9 px-3 rounded-full text-xs font-semibold transition-colors
                  ${abierta ? 'bg-success/10 text-success' : 'text-muted hover:text-bone'}`}
                style={abierta ? {} : { background: 'var(--c-surface-sm)' }}>
                {abierta ? <span className="status-dot-ok" /> : <span className="status-dot-off" />}
                <span>{abierta ? 'Caja abierta' : 'Caja cerrada'}</span>
              </Link>
              <button onClick={toggleTheme} className="md:hidden app-icon-btn !w-9 !h-9" aria-label="Cambiar tema">
                {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 pt-5 pb-[calc(88px+env(safe-area-inset-bottom))] md:pb-10 overflow-x-clip">
          <div className="mx-auto w-full max-w-[1200px]">{children}</div>
        </main>
      </div>

      {/* ═════════ Barra inferior móvil ═════════ */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 app-tabbar" aria-label="Navegación móvil">
        <div className="grid grid-cols-5 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {TAB_MOVIL.map((to) => {
            const it = TODOS.find((x) => x.to === to)!
            const Icon = it.icon
            return (
              <NavLink key={to} to={to} end={it.end}
                className={({ isActive }) => `app-tab ${isActive ? 'app-tab-activo' : ''}`}>
                <span className="app-tab-ico"><Icon /></span>
                <span>{it.label}</span>
              </NavLink>
            )
          })}
          <button type="button" onClick={() => setMasAbierto(true)} className={`app-tab ${enMas || masAbierto ? 'app-tab-activo' : ''}`}
            aria-haspopup="dialog" aria-expanded={masAbierto}>
            <span className="app-tab-ico"><GridIcon /></span>
            <span>Más</span>
          </button>
        </div>
      </nav>

      {/* Hoja "Más" (móvil) */}
      {masAbierto && (
        <div className="md:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Más opciones">
          <div className="absolute inset-0 animate-fade-in" style={{ background: 'rgba(12,11,10,0.5)', backdropFilter: 'blur(4px)' }}
            onClick={() => setMasAbierto(false)} />
          <div className="absolute inset-x-0 bottom-0 rounded-t-[22px] animate-slide-up pb-[max(1rem,env(safe-area-inset-bottom))]"
            style={{ background: 'var(--c-card)', boxShadow: '0 -12px 40px -12px rgba(0,0,0,0.35)' }}>
            <div className="mx-auto mt-2.5 mb-3 h-1 w-10 rounded-full" style={{ background: 'var(--c-border-lg)' }} />
            <div className="px-5 pb-3 flex items-center gap-3">
              <span className="grid place-items-center h-10 w-10 rounded-full bg-ember/10 text-ember text-sm font-bold">{iniciales}</span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-bone truncate capitalize">{visible}</p>
                <p className="text-xs text-muted truncate">{email} · {rolTxt}</p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 px-4">
              {TODOS.filter((it) => !TAB_MOVIL.includes(it.to)).map((it) => {
                const Icon = it.icon
                return (
                  <NavLink key={it.to} to={it.to}
                    className={({ isActive }) => `flex flex-col items-center gap-1.5 rounded-2xl py-4 text-xs font-semibold transition-colors
                      ${isActive ? 'bg-ember/10 text-ember' : 'text-stone active:bg-bone/[0.06]'}`}
                    style={{ border: '1px solid var(--c-border)' }}>
                    <Icon /> {it.label}
                  </NavLink>
                )
              })}
            </div>
            <div className="px-4 mt-3 grid grid-cols-2 gap-2">
              <button onClick={toggleTheme} className="btn-ghost !text-xs gap-2">
                {theme === 'dark' ? <SunIcon /> : <MoonIcon />} {theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}
              </button>
              <button onClick={salir} className="btn-ghost !text-xs gap-2 !text-danger"><LogoutIcon /> Cerrar sesión</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function EnlaceLateral({ item }: { item: Item }) {
  const Icon = item.icon
  return (
    <NavLink to={item.to} end={item.end} title={item.label}
      className={({ isActive }) => `app-nav ${isActive ? 'app-nav-activo' : ''}`}>
      <Icon />
      <span className="hidden lg:inline">{item.label}</span>
    </NavLink>
  )
}

/* ─── Iconos (20×20, trazo 1.8) ─── */
function Ic({ children }: { children: ReactNode }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  )
}
function HomeIcon()     { return <Ic><path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2z" /></Ic> }
function BagIcon()      { return <Ic><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" /><path d="M3 6h18M16 10a4 4 0 0 1-8 0" /></Ic> }
function BoxIcon()      { return <Ic><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" /><path d="m3.3 7 8.7 5 8.7-5M12 22V12" /></Ic> }
function ReceiptIcon()  { return <Ic><path d="M4 2v20l3-2 3 2 2-2 2 2 3-2 3 2V2l-3 2-3-2-2 2-2-2-3 2z" /><path d="M8 8h8M8 12h8M8 16h5" /></Ic> }
function CashIcon()     { return <Ic><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6 12h.01M18 12h.01" /></Ic> }
function ChartIcon()    { return <Ic><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 5-6" /></Ic> }
function BookIcon()     { return <Ic><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" /><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" /></Ic> }
function SettingsIcon() { return <Ic><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></Ic> }
function UsersIcon()    { return <Ic><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></Ic> }
function GridIcon()     { return <Ic><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></Ic> }
function LogoutIcon()   { return <Ic><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></Ic> }
function MoonIcon()     { return <Ic><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></Ic> }
function SunIcon()      { return <Ic><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></Ic> }
