import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { faltaTabla } from '../lib/db'
import { useAuth } from './AuthContext'
import type { Rol } from '../types'

interface PerfilCtx {
  rol: Rol
  esAdmin: boolean
  nombre: string | null
  /** true cuando la migración v5 (roles, devoluciones, arqueo…) está aplicada */
  v5: boolean
  cargando: boolean
  refrescar: () => Promise<void>
}

const Ctx = createContext<PerfilCtx | undefined>(undefined)

/**
 * Rol del usuario actual.
 * - Sin migración v5: todos operan como administradores (comportamiento anterior).
 * - Con migración v5: el rol viene de la tabla `perfiles` y la base de datos lo hace cumplir.
 *   La interfaz solo oculta lo que el rol no puede hacer; la seguridad real está en RLS.
 */
export function PerfilProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [rol, setRol] = useState<Rol>('cajero')
  const [nombre, setNombre] = useState<string | null>(null)
  const [v5, setV5] = useState(false)
  const [cargando, setCargando] = useState(true)

  const refrescar = useCallback(async () => {
    if (!user) { setCargando(false); return }
    try {
      const { data, error } = await supabase
        .from('perfiles').select('rol, nombre').eq('user_id', user.id).maybeSingle()
      if (error) {
        if (faltaTabla(error)) { setV5(false); setRol('admin') }
        // Otro error (red): se conserva el último estado conocido
      } else {
        setV5(true)
        setRol(data?.rol === 'admin' ? 'admin' : 'cajero')
        setNombre((data?.nombre as string | null) ?? null)
      }
    } catch {
      /* sin conexión */
    } finally {
      setCargando(false)
    }
  }, [user])

  useEffect(() => { void refrescar() }, [refrescar])

  return (
    <Ctx.Provider value={{ rol, esAdmin: rol === 'admin', nombre, v5, cargando, refrescar }}>
      {children}
    </Ctx.Provider>
  )
}

export function usePerfil() {
  const c = useContext(Ctx)
  if (!c) throw new Error('usePerfil debe usarse dentro de <PerfilProvider>')
  return c
}
