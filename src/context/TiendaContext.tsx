import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { getTienda, normalizarTienda, setTiendaActual, type TiendaConfig } from '../lib/tienda'
import { comprimirImagen, subirImagen } from '../lib/imagen'

const TABLA  = 'configuracion_tienda'
const LOGO_MAX_BYTES = 2 * 1024 * 1024
const LOGO_TIPOS = ['image/png', 'image/jpeg', 'image/webp']

/**
 * Estado de la tabla en Supabase:
 *  - 'cargando'   → aún no se sabe
 *  - 'ok'         → tabla disponible, se puede guardar
 *  - 'sin-tabla'  → falta ejecutar la migración v4 (se usan valores locales)
 */
export type EstadoConfig = 'cargando' | 'ok' | 'sin-tabla'

interface TiendaCtx {
  tienda: TiendaConfig
  estado: EstadoConfig
  guardar: (cambios: Partial<TiendaConfig>) => Promise<{ error: string | null }>
  subirLogo: (file: File) => Promise<{ url: string | null; error: string | null }>
  recargar: () => Promise<void>
}

const Ctx = createContext<TiendaCtx | undefined>(undefined)

function esTablaFaltante(err: { code?: string; message?: string }): boolean {
  return err.code === '42P01' || err.code === 'PGRST205' || /relation .* does not exist|could not find the table/i.test(err.message ?? '')
}

export function TiendaProvider({ children }: { children: ReactNode }) {
  const [tienda, setTienda] = useState<TiendaConfig>(() => getTienda())
  const [estado, setEstado] = useState<EstadoConfig>('cargando')

  const aplicar = useCallback((c: TiendaConfig) => {
    setTiendaActual(c)
    setTienda(c)
  }, [])

  const recargar = useCallback(async () => {
    try {
      const { data, error } = await supabase.from(TABLA).select('*').eq('id', 1).maybeSingle()
      if (error) {
        setEstado(esTablaFaltante(error) ? 'sin-tabla' : 'ok')
        return
      }
      setEstado('ok')
      if (data) aplicar(normalizarTienda(data))
    } catch {
      // Sin conexión: se mantiene la copia local
    }
  }, [aplicar])

  // El catálogo público ya trae los datos de la tienda en su única consulta:
  // no se hace una segunda petición por cada visitante.
  const esPublico = typeof window !== 'undefined' && window.location.pathname.startsWith('/c/')
  useEffect(() => { if (!esPublico) void recargar() }, [recargar, esPublico])

  // Título de la pestaña con el nombre de la tienda
  useEffect(() => {
    if (esPublico) return
    document.title = `${tienda.nombre} · POS`
  }, [tienda.nombre, esPublico])

  const guardar = useCallback(async (cambios: Partial<TiendaConfig>) => {
    const nuevo = normalizarTienda({ ...tienda, ...cambios })
    const fila = (c: Partial<TiendaConfig>) => ({ id: 1, ...c, updated_at: new Date().toISOString() })
    let { data, error } = await supabase.from(TABLA).upsert(fila(nuevo)).select('*').single()
    // Base con migración v4 pero sin v5: la columna descuento_max_cajero aún no existe
    if (error && (error.code === 'PGRST204' || /descuento_max_cajero/.test(error.message ?? ''))) {
      const sinDescuento: Partial<TiendaConfig> = { ...nuevo }
      delete sinDescuento.descuento_max_cajero
      ;({ data, error } = await supabase.from(TABLA).upsert(fila(sinDescuento)).select('*').single())
    }
    if (error) {
      if (esTablaFaltante(error)) {
        setEstado('sin-tabla')
        return { error: 'Falta la tabla de configuración. Ejecuta la migración v5 (Ajustes → BD / Storage).' }
      }
      if (error.code === '42501' || /row-level security/i.test(error.message ?? '')) {
        return { error: 'Solo un administrador puede cambiar la configuración.' }
      }
      return { error: error.message }
    }
    setEstado('ok')
    aplicar(normalizarTienda(data))
    return { error: null }
  }, [tienda, aplicar])

  const subirLogo = useCallback(async (file: File) => {
    if (!LOGO_TIPOS.includes(file.type)) {
      return { url: null, error: 'Formato no válido. Usa PNG, JPG o WEBP.' }
    }
    if (file.size > LOGO_MAX_BYTES) {
      return { url: null, error: 'La imagen supera 2 MB. Reduce su tamaño e inténtalo de nuevo.' }
    }
    try {
      // El logo se muestra pequeño: 600 px bastan y ahorran tráfico
      return await subirImagen(await comprimirImagen(file, 600, 0.9), 'branding')
    } catch (e) {
      return { url: null, error: (e as Error).message || 'No se pudo procesar el logo' }
    }
  }, [])

  return (
    <Ctx.Provider value={{ tienda, estado, guardar, subirLogo, recargar }}>
      {children}
    </Ctx.Provider>
  )
}

export function useTienda() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useTienda debe usarse dentro de <TiendaProvider>')
  return c
}
