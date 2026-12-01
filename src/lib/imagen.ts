// Utilidades de imágenes para ahorrar almacenamiento y tráfico en Supabase.
import { supabase } from './supabase'

export const BUCKET_IMAGENES = 'products'
const TIPOS_OK = ['image/jpeg', 'image/png', 'image/webp']
const MAX_ORIGINAL = 15 * 1024 * 1024

/**
 * Reduce la imagen a `maxLado` px y la recodifica (WebP si el navegador lo soporta, si no JPEG).
 * Además elimina metadatos EXIF (ubicación GPS de fotos tomadas con el celular).
 * Si no se puede procesar, devuelve el archivo original cuando su formato es válido.
 */
export async function comprimirImagen(file: File, maxLado = 1200, calidad = 0.8): Promise<File> {
  if (file.size > MAX_ORIGINAL) throw new Error('La imagen supera 15 MB.')
  if (!file.type.startsWith('image/')) throw new Error('El archivo no es una imagen.')
  try {
    const bmp = await createImageBitmap(file)
    const escala = Math.min(1, maxLado / Math.max(bmp.width, bmp.height))
    const w = Math.max(1, Math.round(bmp.width * escala))
    const h = Math.max(1, Math.round(bmp.height * escala))
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas')
    const conTransparencia = file.type === 'image/png' || file.type === 'image/webp'
    if (!conTransparencia) { ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, w, h) }
    ctx.drawImage(bmp, 0, 0, w, h)
    bmp.close()
    const aBlob = (tipo: string) => new Promise<Blob | null>((res) => canvas.toBlob(res, tipo, calidad))
    let blob = await aBlob('image/webp')
    if (!blob || blob.type !== 'image/webp') {
      if (conTransparencia) { blob = await aBlob('image/png') }
      else { blob = await aBlob('image/jpeg') }
    }
    if (!blob) throw new Error('encode')
    // Si la "comprimida" pesa más que la original (ya estaba optimizada), conserva la original
    if (blob.size >= file.size && TIPOS_OK.includes(file.type) && escala === 1) return file
    const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg'
    return new File([blob], `imagen.${ext}`, { type: blob.type })
  } catch {
    if (TIPOS_OK.includes(file.type)) return file
    throw new Error('Formato no soportado. Usa JPG, PNG o WEBP.')
  }
}

export const extension = (f: File) =>
  f.type === 'image/webp' ? 'webp' : f.type === 'image/png' ? 'png' : 'jpg'

/** Sube una imagen ya comprimida y devuelve su URL pública. Caché de 1 año (nombre único). */
export async function subirImagen(file: File, carpeta: string): Promise<{ url: string | null; error: string | null }> {
  const seguro = carpeta.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'otros'
  const path = `${seguro}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${extension(file)}`
  const { data, error } = await supabase.storage
    .from(BUCKET_IMAGENES)
    .upload(path, file, { upsert: false, contentType: file.type, cacheControl: '31536000' })
  if (error) {
    return {
      url: null,
      error: error.message.includes('Bucket not found')
        ? 'Falta el almacenamiento de imágenes: ejecuta la migración v5.'
        : /row-level security|unauthorized|403/i.test(error.message)
          ? 'Solo un administrador puede subir imágenes.'
          : error.message
    }
  }
  return { url: supabase.storage.from(BUCKET_IMAGENES).getPublicUrl(data.path).data.publicUrl, error: null }
}

/**
 * Borra del almacenamiento una imagen que ya no se usa (al reemplazarla).
 * Solo actúa sobre archivos de nuestro bucket; los errores se ignoran (no bloquea al usuario).
 */
export async function borrarImagen(url: string | null | undefined): Promise<void> {
  if (!url) return
  const marca = `/storage/v1/object/public/${BUCKET_IMAGENES}/`
  const i = url.indexOf(marca)
  if (i < 0) return
  const path = decodeURIComponent(url.slice(i + marca.length).split('?')[0])
  if (!path || path.includes('..')) return
  try { await supabase.storage.from(BUCKET_IMAGENES).remove([path]) } catch { /* ignorar */ }
}
