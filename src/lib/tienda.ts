// Configuración editable de la tienda (nombre, logo, dirección, ticket…).
// La fuente de verdad es la tabla `configuracion_tienda` en Supabase.
// Se guarda una copia en localStorage para que la marca aparezca al instante
// (incluso sin conexión) y para que el código no-React (PDF, impresión)
// pueda leerla de forma síncrona con getTienda().

import { TIENDA } from './constants'

export interface TiendaConfig {
  nombre: string
  eslogan: string
  direccion: string
  telefono: string
  email: string
  ruc: string
  logo_url: string | null
  ticket_mensaje: string
  ticket_politica: string
  /** % máximo de descuento que puede aplicar un cajero (requiere migración v5) */
  descuento_max_cajero: number
}

export const TIENDA_DEFAULT: TiendaConfig = {
  nombre: TIENDA.nombre,
  eslogan: 'Moda que se siente tuya.',
  direccion: TIENDA.direccion,
  telefono: '',
  email: '',
  ruc: '',
  logo_url: null,
  ticket_mensaje: '¡Gracias por tu compra!',
  ticket_politica: 'Cambios dentro de 7 días con este ticket.\nSolo aplica para productos sin uso.',
  descuento_max_cajero: 20
}

const CACHE_KEY = 'mika-tienda-config'
const CAMPOS_TEXTO = [
  'nombre', 'eslogan', 'direccion', 'telefono', 'email', 'ruc', 'ticket_mensaje', 'ticket_politica'
] as const

/** Combina datos parciales/desconocidos con los valores por defecto, validando tipos. */
export function normalizarTienda(raw: unknown): TiendaConfig {
  const out: TiendaConfig = { ...TIENDA_DEFAULT }
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Record<string, unknown>
  for (const k of CAMPOS_TEXTO) {
    if (typeof r[k] === 'string') out[k] = r[k] as string
  }
  if (!out.nombre.trim())    out.nombre    = TIENDA_DEFAULT.nombre
  if (!out.direccion.trim()) out.direccion = TIENDA_DEFAULT.direccion
  // Solo URLs https (evita javascript:, data: u otros esquemas en <img>/CSS)
  out.logo_url = typeof r.logo_url === 'string' && /^https:\/\//i.test(r.logo_url.trim()) ? r.logo_url.trim() : null
  const dmax = Number(r.descuento_max_cajero)
  if (r.descuento_max_cajero !== undefined && r.descuento_max_cajero !== null && Number.isFinite(dmax)) {
    out.descuento_max_cajero = Math.min(Math.max(dmax, 0), 99)
  }
  return out
}

function leerCache(): TiendaConfig {
  try {
    const s = localStorage.getItem(CACHE_KEY)
    return s ? normalizarTienda(JSON.parse(s)) : { ...TIENDA_DEFAULT }
  } catch {
    return { ...TIENDA_DEFAULT }
  }
}

let actual: TiendaConfig = leerCache()

/** Lectura síncrona — para PDF, impresión y cualquier código fuera de React. */
export function getTienda(): TiendaConfig {
  return actual
}

export function setTiendaActual(c: TiendaConfig): void {
  actual = c
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)) } catch { /* sin almacenamiento */ }
}

/** URL del logo a mostrar: el subido por el usuario o el de fábrica. */
export function logoDe(c: TiendaConfig): string {
  return c.logo_url || TIENDA.logo
}

/** Escapa texto para insertarlo en HTML generado a mano (ticket de impresión). */
export function escHTML(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
