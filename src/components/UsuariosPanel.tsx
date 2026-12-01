import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { usePerfil } from '../context/PerfilContext'
import { useToast } from './Toast'
import { mensajeError } from '../lib/db'
import { fechaCorta } from '../utils/format'
import type { Perfil, Rol } from '../types'

/** Administración de roles del equipo (requiere migración v5). */
export default function UsuariosPanel() {
  const { user } = useAuth()
  const { esAdmin, refrescar } = usePerfil()
  const { toast } = useToast()
  const [perfiles, setPerfiles] = useState<Perfil[]>([])
  const [cargando, setCargando] = useState(true)
  const [cambiando, setCambiando] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    setCargando(true)
    const { data, error } = await supabase.from('perfiles').select('*').order('created_at')
    if (error) toast(mensajeError(error), 'error')
    else setPerfiles((data as Perfil[]) ?? [])
    setCargando(false)
  }, [toast])

  useEffect(() => { void cargar() }, [cargar])

  const admins = perfiles.filter((p) => p.rol === 'admin').length

  const cambiarRol = async (p: Perfil, rol: Rol) => {
    if (p.rol === rol || cambiando) return
    if (p.user_id === user?.id && rol === 'cajero' &&
        !confirm('Vas a quitarte el rol de administrador. ¿Continuar?')) return
    setCambiando(p.user_id)
    const { error } = await supabase.rpc('cambiar_rol', { p_user_id: p.user_id, p_rol: rol })
    setCambiando(null)
    if (error) { toast(mensajeError(error), 'error'); return }
    toast('Rol actualizado', 'ok')
    void cargar()
    if (p.user_id === user?.id) void refrescar()
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <section className="card p-5 sm:p-6 space-y-4">
        <header>
          <h2 className="font-display font-bold text-base text-bone">Equipo y permisos</h2>
          <p className="text-xs text-muted mt-1 leading-relaxed">
            <b className="text-stone">Administrador:</b> todo el sistema. <b className="text-stone">Cajero:</b> vende, abre y cierra su caja,
            registra clientes y devoluciones de sus ventas; no edita productos, precios ni configuración, y su descuento tiene límite.
          </p>
        </header>

        {cargando ? (
          <div className="space-y-2">{[0, 1].map((i) => <div key={i} className="skeleton h-14 rounded-xl" />)}</div>
        ) : (
          <ul className="space-y-2">
            {perfiles.map((p) => (
              <li key={p.user_id} className="flex flex-wrap items-center gap-3 rounded-xl px-4 py-3"
                style={{ background: 'var(--c-surface-sm)' }}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-bone truncate">
                    {p.nombre || p.email || 'Usuario'} {p.user_id === user?.id && <span className="text-muted text-xs">(tú)</span>}
                  </p>
                  <p className="text-[11px] text-muted">{p.email} · desde {fechaCorta(p.created_at)}</p>
                </div>
                <div className="flex gap-0.5 p-1 rounded-lg" style={{ background: 'var(--c-card)', border: '1px solid var(--c-border)' }}>
                  {(['admin', 'cajero'] as Rol[]).map((r) => (
                    <button key={r} type="button"
                      disabled={!esAdmin || cambiando === p.user_id || (r === 'cajero' && p.rol === 'admin' && admins <= 1)}
                      onClick={() => cambiarRol(p, r)}
                      title={r === 'cajero' && p.rol === 'admin' && admins <= 1 ? 'Debe quedar al menos un administrador' : undefined}
                      className={`px-3 py-1 rounded-md text-xs font-bold transition-all disabled:cursor-not-allowed
                        ${p.rol === r ? 'bg-ember text-ink' : 'text-stone hover:text-bone disabled:hover:text-stone'}`}>
                      {r === 'admin' ? 'Administrador' : 'Cajero'}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card p-5 space-y-2">
        <h3 className="font-display font-bold text-sm text-bone">Agregar a una persona del equipo</h3>
        <ol className="text-xs text-stone space-y-1 list-decimal pl-4 leading-relaxed">
          <li>En Supabase abre <b className="text-bone">Authentication → Users → Add user</b>.</li>
          <li>Escribe su correo y una contraseña temporal, y marca <b className="text-bone">Auto Confirm User</b>.</li>
          <li>Aparecerá aquí como <b className="text-bone">Cajero</b>. Cámbialo a Administrador solo si debe gestionar todo.</li>
        </ol>
        <p className="text-[11px] text-muted">Por seguridad, las cuentas no se crean desde la app: requieren la clave privada de Supabase.</p>
      </section>
    </div>
  )
}
