import { useState, type ReactNode } from 'react'
import { useAuth } from '../context/AuthContext'
import { usePerfil } from '../context/PerfilContext'
import { useToast } from '../components/Toast'
import TicketModal from '../components/TicketModal'
import ConfigTienda from '../components/ConfigTienda'
import UsuariosPanel from '../components/UsuariosPanel'
import { supabase } from '../lib/supabase'
import type { TicketData } from '../types'

/* ── Ticket de prueba estático ── */
const TICKET_PRUEBA: TicketData = {
  correlativo: 0,
  fecha: new Date().toISOString(),
  items: [
    {
      producto: {
        id: 'test-1', codigo_qr: 'MK-VEST-001', nombre: 'Vestido Midi Rosa', categoria: 'Vestidos',
        talla: 'M', color: 'Rosa', precio_venta: 99.90, precio_compra: 45.00, stock: 12, stock_minimo: 3,
        imagen_url: null, activo: true, created_at: '', updated_at: ''
      },
      cantidad: 1
    },
    {
      producto: {
        id: 'test-2', codigo_qr: 'MK-BLUS-014', nombre: 'Blusa Satinada', categoria: 'Blusas',
        talla: 'S', color: 'Blanco', precio_venta: 49.90, precio_compra: 18.00, stock: 25, stock_minimo: 5,
        imagen_url: null, activo: true, created_at: '', updated_at: ''
      },
      cantidad: 2
    }
  ],
  subtotal: 169.32,
  igv: 30.48,
  total: 199.70,
  metodo_pago: 'efectivo',
  monto_recibido: 200.00,
  vuelto: 0.30,
  cajero: 'test@ejemplo.com'
}

type Tab = 'tienda' | 'usuarios' | 'impresion' | 'cuenta'

export default function Ajustes() {
  const { user } = useAuth()
  const { esAdmin, v5 } = usePerfil()
  const { toast } = useToast()
  const [tab, setTab] = useState<Tab>('tienda')
  const [ticketPrueba, setTicketPrueba] = useState<TicketData | null>(null)
  const [enviandoReset, setEnviandoReset] = useState(false)

  const lanzarPrueba = () => {
    setTicketPrueba({ ...TICKET_PRUEBA, fecha: new Date().toISOString(), cajero: user?.email ?? 'test@ejemplo.com' })
    toast('Vista previa lista — usa "Imprimir 80mm" para probar tu impresora', 'info')
  }

  const enviarReset = async () => {
    if (!user?.email || enviandoReset) return
    setEnviandoReset(true)
    const { error } = await supabase.auth.resetPasswordForEmail(user.email, { redirectTo: window.location.origin })
    setEnviandoReset(false)
    if (error) toast(error.message, 'error')
    else toast('Enlace enviado. Revisa tu correo.', 'ok')
  }

  const tabs: { id: Tab; label: string; icon: ReactNode; visible: boolean }[] = [
    { id: 'tienda',     label: 'Tienda',     icon: <StoreIcon />,    visible: true },
    { id: 'usuarios',   label: 'Usuarios',   icon: <UsersIcon />,    visible: v5 && esAdmin },
    { id: 'impresion',  label: 'Impresión',  icon: <PrinterIcon />,  visible: true },
    { id: 'cuenta',     label: 'Cuenta',     icon: <UserIcon />,     visible: true }
  ]

  return (
    <div className="max-w-3xl space-y-6 animate-slide-up">
      <div>
        <p className="eyebrow">Configuración</p>
        <h1 className="font-display font-black text-3xl tracking-tight text-bone">Ajustes</h1>
      </div>

      {/* ── Tabs ── */}
      <div role="tablist" className="flex gap-1 p-1 rounded-xl overflow-x-auto no-scrollbar"
        style={{ background: 'var(--c-surface-sm)', border: '1px solid var(--c-divider)' }}>
        {tabs.filter((t) => t.visible).map((t) => (
          <button
            key={t.id} role="tab" aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-2 flex-1 justify-center whitespace-nowrap px-3 py-2.5 rounded-lg text-xs font-bold transition-all
              ${tab === t.id ? 'bg-ember text-ink shadow-ember-sm' : 'text-stone hover:text-bone'}`}
          >
            {t.icon}
            <span className="hidden sm:inline">{t.label}</span>
          </button>
        ))}
      </div>

      {tab === 'tienda' && (
        <div className="space-y-4">
          <ConfigTienda />
          <Section title="Parámetros fiscales" subtitle="Configuración de impuestos vigente.">
            <div className="rounded-xl p-4 space-y-2"
              style={{ background: 'var(--c-surface-xs)', border: '1px solid var(--c-border)' }}>
              <InfoRow label="IGV" value="18% (incluido en el precio de venta)" />
              <InfoRow label="Moneda" value="Soles peruanos (PEN)" />
              <InfoRow label="Formato de fecha" value="es-PE (DD/MM/AAAA HH:MM)" />
            </div>
          </Section>
        </div>
      )}

      {tab === 'usuarios' && v5 && esAdmin && <UsuariosPanel />}

      {tab === 'impresion' && (
        <div className="space-y-4 animate-fade-in">
          <Section
            title="Prueba de impresión"
            subtitle="Genera un ticket de muestra para verificar la configuración de tu impresora térmica 80mm."
          >
            <div className="space-y-4">
              <div className="rounded-xl p-4 space-y-2"
                style={{ background: 'var(--c-surface-xs)', border: '1px solid var(--c-border)' }}>
                <InfoRow label="Ancho de papel" value="80 mm (térmico)" />
                <InfoRow label="Tamaño de página" value="80mm × auto (longitud variable)" />
                <InfoRow label="Márgenes" value="0 mm (configurados vía @page CSS)" />
                <InfoRow label="Orientación" value="Vertical / Portrait" />
              </div>
              <button onClick={lanzarPrueba} className="btn-primary w-full !py-3.5 gap-2.5">
                <PrinterIcon /> Realizar prueba de impresión
              </button>
              <div className="rounded-xl p-4 space-y-2"
                style={{ background: 'rgb(var(--warn) / 0.08)', border: '1px solid rgb(var(--warn) / 0.2)' }}>
                <p className="text-xs font-bold text-warn">Consejos para impresora térmica</p>
                <ul className="text-xs text-stone space-y-1 pl-1">
                  <li>• Selecciona tu impresora térmica en el diálogo de impresión.</li>
                  <li>• Configura el tamaño de papel como <span className="text-bone">80mm × Auto</span>.</li>
                  <li>• Desactiva encabezados/pies de página en las opciones de impresión.</li>
                  <li>• Escala: 100% (sin "ajustar a la página").</li>
                </ul>
              </div>
            </div>
          </Section>

          <Section title="Atajos de teclado" subtitle="Disponibles en la pantalla Vender.">
            <div className="rounded-xl p-4 space-y-2"
              style={{ background: 'var(--c-surface-xs)', border: '1px solid var(--c-border)' }}>
              <InfoRow label="Buscar / escanear con lectora USB" value="F2 (luego Enter)" />
              <InfoRow label="Escanear con cámara" value="F4" />
              <InfoRow label="Cobrar" value="F9" />
              <InfoRow label="Confirmar cobro" value="Enter" />
              <InfoRow label="Cerrar ventana" value="Esc" />
            </div>
          </Section>
        </div>
      )}

      {tab === 'cuenta' && (
        <div className="space-y-4 animate-fade-in">
          <Section title="Sesión activa" subtitle="Datos de la cuenta con la que iniciaste sesión.">
            <div className="rounded-xl p-4 space-y-3"
              style={{ background: 'var(--c-surface-xs)', border: '1px solid var(--c-border)' }}>
              <InfoRow label="Email" value={user?.email ?? '—'} />
              <InfoRow label="Rol" value={v5 ? (esAdmin ? 'Administrador' : 'Cajero') : 'Administrador (sin roles activos)'} />
              <InfoRow label="Proveedor" value="Email + Contraseña (Supabase Auth)" />
            </div>
          </Section>

          <Section title="Cambiar contraseña" subtitle="Envía un enlace de restablecimiento a tu correo.">
            <button onClick={enviarReset} disabled={enviandoReset} className="btn-ghost w-full gap-2">
              <MailIcon /> {enviandoReset ? 'Enviando…' : 'Enviar enlace de restablecimiento'}
            </button>
          </Section>
        </div>
      )}

      <TicketModal open={!!ticketPrueba} onClose={() => setTicketPrueba(null)} ticket={ticketPrueba} />
    </div>
  )
}

/* ─── Sub-componentes ─── */
function Section({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="card p-5 space-y-4">
      <div>
        <h2 className="font-display font-bold text-base text-bone">{title}</h2>
        <p className="text-xs text-muted mt-0.5 leading-relaxed">{subtitle}</p>
      </div>
      {children}
    </div>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-xs text-stone shrink-0">{label}</span>
      <span className="text-xs text-bone font-medium text-right break-all">{value}</span>
    </div>
  )
}

/* ─── Iconos ─── */
function Ic({ children }: { children: ReactNode }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  )
}
function PrinterIcon()  { return <Ic><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z" /></Ic> }
function StoreIcon()    { return <Ic><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></Ic> }
function UserIcon()     { return <Ic><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></Ic> }
function UsersIcon()    { return <Ic><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></Ic> }
function MailIcon()     { return <Ic><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></Ic> }
