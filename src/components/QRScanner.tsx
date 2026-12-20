import { useEffect, useRef, useState } from 'react'
import { Html5Qrcode } from 'html5-qrcode'
import { precargarSonidoScan, sonarScan } from '../lib/scanSound'

interface Props {
  onScan: (texto: string) => void
  onClose?: () => void
  cooldown?: number
}

const REGION_ID = 'qr-reader-region'

export default function QRScanner({ onScan, onClose, cooldown = 1500 }: Props) {
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const ultimo     = useRef<{ texto: string; t: number }>({ texto: '', t: 0 })
  // Ref para el callback: el escáner captura esta ref en el closure, pero siempre
  // llama a la versión más reciente sin necesidad de reiniciar el escáner.
  const onScanRef  = useRef(onScan)
  const [error,  setError]  = useState<string | null>(null)
  const [activo, setActivo] = useState(false)

  // Mantiene la ref actualizada sin reiniciar el efecto del escáner
  useEffect(() => { onScanRef.current = onScan }, [onScan])

  useEffect(() => {
    let cancelado = false
    precargarSonidoScan()
    const scanner = new Html5Qrcode(REGION_ID, { verbose: false })
    scannerRef.current = scanner

    const config = {
      fps: 12,
      qrbox: (w: number, h: number) => {
        return {
          width: Math.floor(w * 0.86),
          height: Math.floor(Math.min(h * 0.34, 180))
        }
      },
      aspectRatio: 16 / 10
    }

    const handle = (texto: string) => {
      const ahora = Date.now()
      if (texto === ultimo.current.texto && ahora - ultimo.current.t < cooldown) return
      ultimo.current = { texto, t: ahora }
      sonarScan()
      try { if (navigator.vibrate) navigator.vibrate(40) } catch { /* noop */ }
      onScanRef.current(texto)
    }

    scanner
      .start({ facingMode: 'environment' }, config, handle, () => { /* sin match: ignorar */ })
      .then(() => {
        if (cancelado) return
        const region = document.getElementById(REGION_ID)
        region?.querySelectorAll('video').forEach((video) => {
          video.setAttribute('playsinline', 'true')
          video.setAttribute('webkit-playsinline', 'true')
          video.setAttribute('muted', 'true')
          video.setAttribute('autoplay', 'true')
          ;(video as HTMLVideoElement).playsInline = true
        })
        setActivo(true)
      })
      .catch((e) => {
        if (cancelado) return
        setError(
          e?.toString().includes('NotAllowed')
            ? 'Permiso de cámara denegado. Habilítalo en el navegador.'
            : 'No se pudo iniciar la cámara. Verifica que estés en HTTPS o localhost.'
        )
      })

    return () => {
      cancelado = true
      const s = scannerRef.current
      if (s) s.stop().then(() => s.clear()).catch(() => { /* noop */ })
    }
  // Solo depende de `cooldown` — el callback se accede vía ref y nunca reinicia el escáner
  }, [cooldown])

  return (
    <div className="space-y-3">
      <div className="relative rounded-xl2 overflow-hidden bg-black aspect-[16/10] border border-white/10">
        <div id={REGION_ID} className="w-full h-full [&_video]:object-cover [&_video]:!w-full [&_video]:!h-full" />

        {activo && !error && (
          <div className="scanner-overlay pointer-events-none absolute inset-0 grid place-items-center">
            <div className="scanner-guides relative w-[86%] h-[34%] min-h-24">
              <span className="absolute -top-px -left-px w-8 h-8 border-t-4 border-l-4 border-white/95 rounded-tl-lg" />
              <span className="absolute -top-px -right-px w-8 h-8 border-t-4 border-r-4 border-white/95 rounded-tr-lg" />
              <span className="absolute -bottom-px -left-px w-8 h-8 border-b-4 border-l-4 border-white/95 rounded-bl-lg" />
              <span className="absolute -bottom-px -right-px w-8 h-8 border-b-4 border-r-4 border-white/95 rounded-br-lg" />
              <img
                src="/img/barcode-scanner.svg"
                alt=""
                aria-hidden="true"
                className="absolute inset-0 m-auto h-[82%] w-[82%] object-contain opacity-90"
              />
              <div className="absolute inset-x-[12%] top-[18%] h-0.5 bg-ember shadow-[0_0_12px_3px_rgba(255,125,76,.85)] scanner-scan-line" />
            </div>
          </div>
        )}

        {error && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            <p className="text-sm text-bone/90">{error}</p>
          </div>
        )}
        {!activo && !error && (
          <div className="absolute inset-0 grid place-items-center">
            <p className="text-sm text-stone animate-pulse">Iniciando cámara…</p>
          </div>
        )}
      </div>

      <p className="text-center text-xs text-stone">
        Apunta al código de barras o QR de la prenda. Mantén el código dentro del marco.
      </p>

      {onClose && (
        <button onClick={onClose} className="btn-ghost w-full">Cerrar escáner</button>
      )}
    </div>
  )
}
