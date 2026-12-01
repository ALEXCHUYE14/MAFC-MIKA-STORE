import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom'
import { lazy, Suspense, type ReactNode } from 'react'
import { ThemeProvider } from './context/ThemeContext'
import { TiendaProvider } from './context/TiendaContext'
import { AuthProvider, useAuth } from './context/AuthContext'
import { CajaProvider } from './context/CajaContext'
import { PerfilProvider } from './context/PerfilContext'
import { ToastProvider } from './components/Toast'
import Layout from './components/Layout'
import Login from './pages/Login'

// Cada pantalla se descarga solo cuando se abre (carga inicial más rápida en celulares)
const Dashboard       = lazy(() => import('./pages/Dashboard'))
const POS             = lazy(() => import('./pages/POS'))
const Inventario      = lazy(() => import('./pages/Inventario'))
const Ventas          = lazy(() => import('./pages/Ventas'))
const Caja            = lazy(() => import('./pages/Caja'))
const Clientes        = lazy(() => import('./pages/Clientes'))
const Reportes        = lazy(() => import('./pages/Reportes'))
const Catalogo        = lazy(() => import('./pages/Catalogo'))
const Ajustes         = lazy(() => import('./pages/Ajustes'))
const CatalogoPublico = lazy(() => import('./pages/CatalogoPublico'))

function Splash() {
  return (
    <div className="min-h-screen grid place-items-center bg-ink">
      <div className="text-center">
        <img src="/img/logo-mika.png" alt="" className="block mx-auto h-24 w-24 animate-pop" />
        <p className="mt-4 text-stone text-xs font-bold tracking-[0.22em] uppercase animate-fade-in">MIKA STORE</p>
      </div>
    </div>
  )
}

/** Indicador discreto mientras se descarga una pantalla dentro del panel */
function CargandoVista() {
  return (
    <div className="space-y-4 animate-fade-in" aria-busy="true" aria-label="Cargando">
      <div className="skeleton h-9 w-56" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-24 rounded-xl2" />)}
      </div>
      <div className="skeleton h-64 rounded-xl2" />
    </div>
  )
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth()
  if (loading) return <Splash />
  if (session) return <Navigate to="/" replace />
  return <>{children}</>
}

function PrivateShell() {
  const { session, loading } = useAuth()
  const location = useLocation()

  if (loading) return <Splash />
  if (!session) return <Navigate to="/login" replace state={{ from: location }} />

  return (
    <PerfilProvider>
      <CajaProvider>
        <Layout>
          <Suspense fallback={<CargandoVista />}>
            <Outlet />
          </Suspense>
        </Layout>
      </CajaProvider>
    </PerfilProvider>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
      <TiendaProvider>
        <AuthProvider>
          <ToastProvider>
          <Routes>
            <Route
              path="/login"
              element={
                <PublicOnly>
                  <Login />
                </PublicOnly>
              }
            />

            {/* Catálogo web público: no requiere sesión */}
            <Route path="/c/:slug" element={<Suspense fallback={<div className="min-h-screen bg-[#FBF7F5]" />}><CatalogoPublico /></Suspense>} />

            <Route element={<PrivateShell />}>
              <Route path="/"           element={<Dashboard />} />
              <Route path="/pos"        element={<POS />} />
              <Route path="/inventario" element={<Inventario />} />
              <Route path="/ventas"     element={<Ventas />} />
              <Route path="/caja"       element={<Caja />} />
              <Route path="/clientes"   element={<Clientes />} />
              <Route path="/reportes"   element={<Reportes />} />
              <Route path="/catalogo"   element={<Catalogo />} />
              <Route path="/ajustes"    element={<Ajustes />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </ToastProvider>
        </AuthProvider>
      </TiendaProvider>
      </ThemeProvider>
    </BrowserRouter>
  )
}
