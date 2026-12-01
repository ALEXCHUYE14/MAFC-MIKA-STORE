// Generación de catálogo de productos y etiquetas con código QR (PDF, en el navegador).
// Todo el texto usa caracteres Latin-1 para que las fuentes estándar de jsPDF los muestren bien.

import jsPDF from 'jspdf'
import QRCode from 'qrcode'
import { getTienda, logoDe } from '../lib/tienda'
import { enlaceWhatsApp } from '../lib/db'
import { money } from './format'
import type { Producto } from '../types'

type RGB = [number, number, number]
const INK: RGB = [20, 19, 18]
const STONE: RGB = [110, 106, 98]
const LINE: RGB = [226, 222, 214]
const ACCENT: RGB = [176, 22, 36]
const SOFT: RGB = [252, 240, 243]

/** Quita caracteres que las fuentes estándar de PDF no pueden mostrar. */
function latin1(s: string): string {
  return s
    .replace(/[‒-―−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/•/g, '·')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')
}

/**
 * Descarga una imagen y la recorta (cover) al tamaño pedido. Devuelve un dataURL o null si falla.
 * Funciona con imágenes del mismo dominio y de Supabase Storage (CORS habilitado).
 */
async function imagenRecortada(url: string, w: number, h: number, formato: 'jpeg' | 'png' = 'jpeg', fondo = '#FFFFFF'): Promise<string | null> {
  if (!url) return null
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 12000)
  try {
    const res = await fetch(url, { signal: ctrl.signal, mode: 'cors', cache: 'force-cache' })
    if (!res.ok) return null
    const blob = await res.blob()
    if (!blob.type.startsWith('image/')) return null
    const bmp = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    if (formato === 'jpeg') { ctx.fillStyle = fondo; ctx.fillRect(0, 0, w, h) }
    const escala = Math.max(w / bmp.width, h / bmp.height)
    const dw = bmp.width * escala, dh = bmp.height * escala
    ctx.drawImage(bmp, (w - dw) / 2, (h - dh) / 2, dw, dh)
    bmp.close()
    return canvas.toDataURL(formato === 'jpeg' ? 'image/jpeg' : 'image/png', 0.85)
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

/** Ejecuta tareas asíncronas con un límite de concurrencia. */
async function enParalelo<T, R>(items: T[], limite: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  const trabajador = async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k) }
  }
  await Promise.all(Array.from({ length: Math.min(limite, items.length) }, trabajador))
  return out
}

const qr = (texto: string) => QRCode.toDataURL(texto, { margin: 0, errorCorrectionLevel: 'M', width: 256 })

/* ════════════════════════════════════════════════════════════════════════
   CATÁLOGO
   ════════════════════════════════════════════════════════════════════════ */

export interface OpcionesCatalogo {
  titulo: string
  categorias: string[]          // vacío = todas
  soloConStock: boolean
  mostrarPrecios: boolean
  agruparModelos: boolean       // une tallas / colores del mismo modelo en una sola ficha
  columnas: 2 | 3
  onProgreso?: (texto: string) => void
}

interface Ficha {
  nombre: string
  categoria: string
  tallas: string[]
  colores: string[]
  precioMin: number
  precioMax: number
  imagen: string | null
  codigo: string
}

const ORDEN_TALLAS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'U']
const ordenarTallas = (a: string, b: string) => {
  const ia = ORDEN_TALLAS.indexOf(a), ib = ORDEN_TALLAS.indexOf(b)
  if (ia >= 0 && ib >= 0) return ia - ib
  const na = Number(a), nb = Number(b)
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb
  return a.localeCompare(b)
}

function armarFichas(productos: Producto[], agrupar: boolean): Ficha[] {
  if (!agrupar) {
    return productos.map((p) => ({
      nombre: p.nombre, categoria: p.categoria, tallas: [p.talla], colores: p.color && p.color !== '-' ? [p.color] : [],
      precioMin: Number(p.precio_venta), precioMax: Number(p.precio_venta), imagen: p.imagen_url, codigo: p.codigo_qr
    }))
  }
  const mapa = new Map<string, Ficha>()
  for (const p of productos) {
    const k = `${p.categoria}::${p.nombre.trim().toLowerCase()}`
    const f = mapa.get(k)
    const precio = Number(p.precio_venta)
    if (!f) {
      mapa.set(k, {
        nombre: p.nombre.trim(), categoria: p.categoria, tallas: [p.talla],
        colores: p.color && p.color !== '-' ? [p.color] : [], precioMin: precio, precioMax: precio,
        imagen: p.imagen_url, codigo: p.codigo_qr
      })
    } else {
      if (!f.tallas.includes(p.talla)) f.tallas.push(p.talla)
      if (p.color && p.color !== '-' && !f.colores.includes(p.color)) f.colores.push(p.color)
      f.precioMin = Math.min(f.precioMin, precio)
      f.precioMax = Math.max(f.precioMax, precio)
      if (!f.imagen && p.imagen_url) f.imagen = p.imagen_url
    }
  }
  return [...mapa.values()].map((f) => ({ ...f, tallas: [...f.tallas].sort(ordenarTallas) }))
}

export async function generarCatalogoPDF(todos: Producto[], o: OpcionesCatalogo): Promise<number> {
  const tienda = getTienda()
  const productos = todos.filter((p) =>
    p.activo !== false &&
    (!o.soloConStock || p.stock > 0) &&
    (o.categorias.length === 0 || o.categorias.includes(p.categoria))
  )
  const fichas = armarFichas(productos, o.agruparModelos)
    .sort((a, b) => a.categoria.localeCompare(b.categoria) || a.nombre.localeCompare(b.nombre))
  if (fichas.length === 0) return 0

  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 14

  // ── Imágenes (en paralelo, recortadas al formato de la ficha) ──
  o.onProgreso?.('Preparando imágenes…')
  let hechas = 0
  const imagenes = await enParalelo(fichas, 4, async (f) => {
    const img = f.imagen ? await imagenRecortada(f.imagen, 600, 720) : null
    hechas++
    o.onProgreso?.(`Imágenes ${hechas}/${fichas.length}`)
    return img
  })
  const logo = await imagenRecortada(logoDe(tienda), 400, 400, 'png')
  const wa = enlaceWhatsApp(tienda.telefono, `Hola ${tienda.nombre}, vi su catálogo y quisiera información.`)
  const qrWa = wa ? await qr(wa) : null

  o.onProgreso?.('Armando el PDF…')

  // ── Portada ──
  doc.setFillColor(...INK)
  doc.rect(0, 0, W, H, 'F')
  doc.setFillColor(...ACCENT)
  doc.rect(0, H - 6, W, 6, 'F')
  if (logo) doc.addImage(logo, 'PNG', W / 2 - 35, 62, 70, 70)
  doc.setTextColor(244, 241, 234)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(30)
  doc.text(latin1(tienda.nombre), W / 2, 152, { align: 'center' })
  doc.setFont('helvetica', 'normal'); doc.setFontSize(13)
  doc.setTextColor(243, 161, 181)
  doc.text(latin1(o.titulo || 'Catálogo'), W / 2, 162, { align: 'center' })
  doc.setFontSize(10); doc.setTextColor(168, 162, 150)
  const fechaTxt = new Date().toLocaleDateString('es-PE', { month: 'long', year: 'numeric' })
  doc.text(latin1(fechaTxt.charAt(0).toUpperCase() + fechaTxt.slice(1)), W / 2, 170, { align: 'center' })
  const contacto = [tienda.direccion, tienda.telefono && `WhatsApp ${tienda.telefono}`].filter(Boolean) as string[]
  contacto.forEach((l, i) => doc.text(latin1(l), W / 2, H - 34 + i * 6, { align: 'center' }))

  // ── Páginas de productos ──
  const cols = o.columnas
  const gap = 6
  const cardW = (W - M * 2 - gap * (cols - 1)) / cols
  const imgH = cardW * 1.2
  const cardH = imgH + (o.mostrarPrecios ? 27 : 21)
  const top = 26, bottom = H - 16
  let pagina = 1
  let x = 0, y = 0, col = 0
  let catActual = ''

  const encabezado = (cat: string) => {
    doc.setFillColor(255, 255, 255); doc.rect(0, 0, W, H, 'F')
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...INK)
    doc.text(latin1(tienda.nombre), M, 13)
    doc.setFont('helvetica', 'normal'); doc.setTextColor(...STONE)
    doc.text(latin1(cat), W - M, 13, { align: 'right' })
    doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, 17, W - M, 17)
    pagina++
    doc.setFontSize(8)
    doc.text(String(pagina), W / 2, H - 8, { align: 'center' })
    if (tienda.telefono) doc.text(latin1(`Pedidos por WhatsApp: ${tienda.telefono}`), M, H - 8)
  }

  const nuevaPagina = (cat: string) => {
    doc.addPage(); encabezado(cat)
    x = M; y = top; col = 0
  }

  fichas.forEach((f, i) => {
    if (f.categoria !== catActual) {
      // Cada categoría empieza en página nueva con su título
      catActual = f.categoria
      nuevaPagina(catActual)
      doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(...INK)
      doc.text(latin1(catActual), M, top + 4)
      doc.setFillColor(...ACCENT); doc.rect(M, top + 7, 14, 1.2, 'F')
      y = top + 14
    } else if (col === 0 && y + cardH > bottom) {
      nuevaPagina(catActual)
    }

    x = M + col * (cardW + gap)

    // Imagen
    const img = imagenes[i]
    if (img) {
      doc.addImage(img, 'JPEG', x, y, cardW, imgH, undefined, 'FAST')
    } else {
      doc.setFillColor(...SOFT); doc.rect(x, y, cardW, imgH, 'F')
      doc.setFontSize(8); doc.setTextColor(...STONE)
      doc.text('Foto próximamente', x + cardW / 2, y + imgH / 2, { align: 'center' })
    }

    // Textos
    let ty = y + imgH + 5.5
    doc.setFont('helvetica', 'bold'); doc.setFontSize(cols === 3 ? 9 : 10.5); doc.setTextColor(...INK)
    const nombre = doc.splitTextToSize(latin1(f.nombre), cardW) as string[]
    doc.text(nombre.slice(0, 2), x, ty)
    ty += nombre.length > 1 ? 8 : 4.5
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...STONE)
    const tallas = `Tallas: ${f.tallas.join(' · ')}`
    doc.text(doc.splitTextToSize(latin1(tallas), cardW)[0] as string, x, ty)
    if (f.colores.length) {
      ty += 3.8
      doc.text(doc.splitTextToSize(latin1(`Colores: ${f.colores.join(', ')}`), cardW)[0] as string, x, ty)
    }
    if (o.mostrarPrecios) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(cols === 3 ? 11 : 12.5); doc.setTextColor(...ACCENT)
      const precio = f.precioMin === f.precioMax ? money(f.precioMin) : `${money(f.precioMin)} - ${money(f.precioMax)}`
      doc.text(latin1(precio), x, y + cardH - 2)
    }

    col++
    if (col >= cols) { col = 0; y += cardH + 8 }
  })

  // ── Contraportada de contacto ──
  doc.addPage()
  doc.setFillColor(...INK); doc.rect(0, 0, W, H, 'F')
  doc.setTextColor(244, 241, 234)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(22)
  doc.text('¿Te gustó algo?', W / 2, 80, { align: 'center' })
  doc.setFont('helvetica', 'normal'); doc.setFontSize(12); doc.setTextColor(168, 162, 150)
  doc.text(latin1(qrWa ? 'Escanea el código y escríbenos por WhatsApp' : 'Visítanos en tienda'), W / 2, 90, { align: 'center' })
  if (qrWa) {
    doc.setFillColor(255, 255, 255); doc.roundedRect(W / 2 - 30, 102, 60, 60, 3, 3, 'F')
    doc.addImage(qrWa, 'PNG', W / 2 - 25, 107, 50, 50)
  }
  doc.setTextColor(244, 241, 234); doc.setFontSize(11)
  contacto.forEach((l, i) => doc.text(latin1(l), W / 2, 182 + i * 7, { align: 'center' }))
  doc.setFillColor(...ACCENT); doc.rect(0, H - 6, W, 6, 'F')

  const slug = tienda.nombre.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tienda'
  doc.save(`catalogo-${slug}-${new Date().toISOString().slice(0, 10)}.pdf`)
  return fichas.length
}

/* ════════════════════════════════════════════════════════════════════════
   ETIQUETAS QR (hoja A4 de 3 × 8 = 24 etiquetas de 70 × 37 mm)
   ════════════════════════════════════════════════════════════════════════ */

export interface OpcionesEtiquetas {
  copias: Record<string, number>   // producto_id → cantidad de etiquetas
  mostrarPrecio: boolean
}

export async function generarEtiquetasPDF(productos: Producto[], o: OpcionesEtiquetas): Promise<number> {
  const tienda = getTienda()
  const lista: Producto[] = []
  for (const p of productos) {
    const n = Math.min(Math.max(Math.floor(o.copias[p.id] ?? 0), 0), 200)
    for (let i = 0; i < n; i++) lista.push(p)
  }
  if (lista.length === 0) return 0

  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const COLS = 3, ROWS = 8, LW = 70, LH = 37
  const offX = (doc.internal.pageSize.getWidth() - COLS * LW) / 2
  const offY = (doc.internal.pageSize.getHeight() - ROWS * LH) / 2
  const cacheQR = new Map<string, string>()

  for (let i = 0; i < lista.length; i++) {
    const p = lista[i]
    const pos = i % (COLS * ROWS)
    if (i > 0 && pos === 0) doc.addPage()
    const x = offX + (pos % COLS) * LW
    const y = offY + Math.floor(pos / COLS) * LH

    // Guía de corte
    doc.setDrawColor(...LINE); doc.setLineWidth(0.15)
    doc.rect(x, y, LW, LH)

    let dataQR = cacheQR.get(p.codigo_qr)
    if (!dataQR) { dataQR = await qr(p.codigo_qr); cacheQR.set(p.codigo_qr, dataQR) }
    // Margen interior de 5 mm: muchas impresoras no imprimen los bordes de la hoja
    doc.addImage(dataQR, 'PNG', x + 5, y + 5, 22, 22)
    doc.setFont('courier', 'normal'); doc.setFontSize(6); doc.setTextColor(...STONE)
    doc.text(latin1(p.codigo_qr).slice(0, 20), x + 16, y + 31.5, { align: 'center' })

    const tx = x + 30, tw = LW - 35
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6); doc.setTextColor(...STONE)
    doc.text(latin1(tienda.nombre).slice(0, 28), tx, y + 7)
    doc.setFontSize(8.5); doc.setTextColor(...INK)
    const nombre = doc.splitTextToSize(latin1(p.nombre), tw) as string[]
    doc.text(nombre.slice(0, 2), tx, y + 12)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...STONE)
    doc.text(latin1(`Talla ${p.talla}${p.color && p.color !== '-' ? ` · ${p.color}` : ''}`).slice(0, 34), tx, y + (nombre.length > 1 ? 21 : 17.5))
    if (o.mostrarPrecio) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...INK)
      doc.text(latin1(money(Number(p.precio_venta))), tx, y + 31)
    }
  }

  doc.save(`etiquetas-${new Date().toISOString().slice(0, 10)}.pdf`)
  return lista.length
}
