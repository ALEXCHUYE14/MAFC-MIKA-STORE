import { useState } from 'react'
import { useTienda } from '../context/TiendaContext'
import { logoDe } from '../lib/tienda'

interface Props {
  size?: number
  variant?: 'dark' | 'light'
  className?: string
}

/**
 * Logo de MIKA STORE. Renderiza el logo configurado en Ajustes (o el de fábrica).
 * Si la imagen aún no existe, cae a una marca tipográfica con las iniciales MS,
 * de modo que la app nunca se ve rota durante el desarrollo.
 */
function iniciales(nombre: string): string {
  const p = nombre.trim().split(/\s+/).filter(Boolean)
  return ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? '')).toUpperCase() || 'MS'
}

export default function Logo({ size = 44, variant = 'light', className = '' }: Props) {
  const { tienda } = useTienda()
  const src = logoDe(tienda)
  // Se guarda la URL que falló: si el logo cambia, se vuelve a intentar
  const [srcFallido, setSrcFallido] = useState<string | null>(null)
  const falló = srcFallido === src
  const fg = variant === 'light' ? 'text-bone' : 'text-ink'

  if (falló) {
    return (
      <div className={`flex items-center gap-2.5 ${className}`}>
        <div
          className="grid place-items-center rounded-xl bg-ember text-ink font-display font-black"
          style={{ width: size, height: size, fontSize: size * 0.42 }}
        >
          {iniciales(tienda.nombre)}
        </div>
        <span className={`font-display font-black tracking-tightest leading-none ${fg}`}
              style={{ fontSize: size * 0.42 }}>
          {tienda.nombre}
        </span>
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={tienda.nombre}
      onError={() => setSrcFallido(src)}
      style={{ height: size, width: 'auto' }}
      className={`object-contain ${className}`}
    />
  )
}
