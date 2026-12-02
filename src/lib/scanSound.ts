// Sonido de confirmación al escanear un código con la cámara.
//
// Usa Web Audio API porque en móviles (sobre todo iOS) un <audio> creado
// fuera de un toque del usuario suele bloquearse. El AudioContext se
// "desbloquea" una sola vez con el primer toque/tecla en la página y desde
// entonces puede sonar en cualquier momento (por ejemplo, al detectar un código).
//
// Todo está envuelto en try/catch: si el navegador no soporta audio, el
// archivo no carga o el usuario no ha tocado la pantalla aún, simplemente
// no suena — nunca rompe el escaneo.

const SRC = '/audio/scanner.mp3'

type AC = typeof AudioContext
let ctx: AudioContext | null = null
let buffer: AudioBuffer | null = null
let cargando: Promise<void> | null = null
let fallback: HTMLAudioElement | null = null

function getCtx(): AudioContext | null {
  if (ctx) return ctx
  try {
    const Ctor: AC | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: AC }).webkitAudioContext
    if (!Ctor) return null
    ctx = new Ctor()
  } catch {
    ctx = null
  }
  return ctx
}

function cargar(): Promise<void> {
  if (buffer) return Promise.resolve()
  if (cargando) return cargando
  const c = getCtx()
  if (!c) return Promise.resolve()
  cargando = fetch(SRC)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('audio no disponible'))))
    // Forma con callbacks: compatible con Safari antiguos
    .then((ab) => new Promise<AudioBuffer>((ok, ko) => c.decodeAudioData(ab, ok, ko)))
    .then((b) => { buffer = b })
    .catch(() => { cargando = null }) // permite reintentar más tarde
  return cargando
}

/** Desbloquea el audio en el primer gesto del usuario (requisito de móviles). */
function desbloquear() {
  const c = getCtx()
  if (c && c.state === 'suspended') c.resume().catch(() => { /* noop */ })
  void cargar()
}

if (typeof window !== 'undefined') {
  // Se mantienen activos (pasivos y baratos): si el móvil vuelve a suspender
  // el audio (app en segundo plano), el siguiente toque lo reactiva.
  const opts: AddEventListenerOptions = { capture: true, passive: true }
  const alTocar = () => { try { desbloquear() } catch { /* noop */ } }
  window.addEventListener('pointerdown', alTocar, opts)
  window.addEventListener('touchend', alTocar, opts)
  window.addEventListener('keydown', alTocar, opts)
}

/** Precarga el sonido (llamar al abrir el escáner). */
export function precargarSonidoScan(): void {
  try { void cargar() } catch { /* noop */ }
}

/** Reproduce el sonido de escaneo. Nunca lanza errores. */
export function sonarScan(): void {
  try {
    const c = getCtx()
    if (c && buffer) {
      if (c.state === 'suspended') c.resume().catch(() => { /* noop */ })
      const src = c.createBufferSource()
      src.buffer = buffer
      src.connect(c.destination)
      src.start(0)
      return
    }
    // Respaldo: el buffer aún no está listo o no hay Web Audio
    if (!fallback) {
      fallback = new Audio(SRC)
      fallback.preload = 'auto'
    }
    fallback.currentTime = 0
    const p = fallback.play()
    if (p && typeof p.catch === 'function') p.catch(() => { /* autoplay bloqueado: ignorar */ })
  } catch {
    /* sin audio: el escaneo sigue funcionando */
  }
}
