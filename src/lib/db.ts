// Utilidades compartidas para hablar con Supabase de forma segura.

interface ErrLike { code?: string; message?: string }

/** La función RPC aún no existe (falta ejecutar una migración). */
export function faltaFuncion(err: ErrLike | null | undefined): boolean {
  if (!err) return false
  return err.code === 'PGRST202' || err.code === '42883' || /could not find the function/i.test(err.message ?? '')
}

/** La tabla aún no existe (falta ejecutar una migración). */
export function faltaTabla(err: ErrLike | null | undefined): boolean {
  if (!err) return false
  return err.code === '42P01' || err.code === 'PGRST205' || /relation .* does not exist|could not find the table/i.test(err.message ?? '')
}

export const MSG_MIGRACION_V5 =
  'Esta función aún no está activada. Ejecuta la migración v5 en Supabase (ver README).'

/** Mensaje legible para errores de permisos (RLS). */
export function mensajeError(err: ErrLike): string {
  // Falta el permiso básico sobre la tabla (no es un tema de rol): se corrige con la migración v7
  if (/permission denied for (table|sequence|schema|function)/i.test(err.message ?? '')) {
    return 'La base de datos aún no tiene los permisos de la app. Ejecuta la migración v7 en Supabase.'
  }
  if (err.code === '42501' || /row-level security|permission denied/i.test(err.message ?? '')) {
    return 'No tienes permiso para esta acción. Pídeselo a un administrador.'
  }
  return err.message ?? 'Ocurrió un error inesperado'
}

/**
 * Descarga un CSV compatible con Excel (UTF-8 con BOM).
 * Protege contra inyección de fórmulas: celdas de texto que empiezan con = + - @ se prefijan con '.
 */
export function descargarCSV(nombreArchivo: string, encabezados: string[], filas: (string | number | null | undefined)[][]): void {
  const celda = (v: string | number | null | undefined): string => {
    if (v === null || v === undefined) return ''
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : ''
    let s = String(v)
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const contenido = [encabezados, ...filas].map((f) => f.map(celda).join(',')).join('\r\n')
  const blob = new Blob(['﻿' + contenido], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombreArchivo
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Número seguro desde columnas numeric de PostgREST (pueden llegar como string). */
export const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Enlace de WhatsApp para Perú. Devuelve null si el número no es válido. */
export function enlaceWhatsApp(telefono: string | null | undefined, texto?: string): string | null {
  const dig = (telefono ?? '').replace(/\D/g, '')
  if (dig.length < 9) return null
  const full = dig.length === 9 ? '51' + dig : dig
  return `https://wa.me/${full}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`
}

/** Enlace de WhatsApp sin destinatario (el usuario elige el chat). */
export function enlaceWhatsAppLibre(texto: string): string {
  return `https://wa.me/?text=${encodeURIComponent(texto)}`
}
