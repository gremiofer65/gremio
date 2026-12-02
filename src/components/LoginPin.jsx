import React, { useState, useRef, useEffect } from 'react'
import { USUARIOS_LOGIN } from '../config/usuariosLogin'
import { marcarActividad } from './CierrePorInactividad'
import { ShieldCheck, AlertCircle, Loader2, LogIn, KeyRound, User, X, ArrowLeft, UserPlus } from 'lucide-react'

// Usuarios que ya ingresaron en ESTA PC (nombre + email). Se guardan solo en el navegador,
// así la lista de emails no viaja dentro de la página pública.
const STORAGE_KEY = 'login_usuarios_v1'

export const leerUsuariosGuardados = () => {
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    return Array.isArray(list) ? list.filter((u) => u && u.email) : []
  } catch {
    return []
  }
}

export const recordarUsuario = (nombre, email) => {
  if (!email) return
  const resto = leerUsuariosGuardados().filter((u) => u.email.toLowerCase() !== email.toLowerCase())
  const list = [...resto, { nombre: nombre || email.split('@')[0].toUpperCase(), email }].sort((a, b) =>
    a.nombre.localeCompare(b.nombre, 'es')
  )
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
}

const olvidarUsuario = (email) => {
  const list = leerUsuariosGuardados().filter((u) => u.email.toLowerCase() !== email.toLowerCase())
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  return list
}

const esUsuarioFijo = (email) =>
  USUARIOS_LOGIN.some((u) => u.email.toLowerCase() === String(email || '').toLowerCase())

// Usuarios fijos de la configuración + los que ya ingresaron en esta PC (sin repetir)
const listaUsuarios = () => {
  const extra = leerUsuariosGuardados().filter((u) => !esUsuarioFijo(u.email))
  return [...USUARIOS_LOGIN, ...extra].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

export const nombreDeUsuario = (user) => {
  const fijo = USUARIOS_LOGIN.find((u) => u.email.toLowerCase() === String(user?.email || '').toLowerCase())
  return (
    user?.user_metadata?.nombre ||
    fijo?.nombre ||
    (user?.email ? user.email.split('@')[0].toUpperCase() : 'Usuario')
  )
}

const traducirError = (error) => {
  if (!error) return ''
  if (error.message === 'Invalid login credentials') return 'PIN incorrecto. Vuelva a intentarlo.'
  if (/rate limit|too many/i.test(error.message)) return 'Demasiados intentos. Espere unos minutos y vuelva a probar.'
  return error.message
}

export default function LoginPin({ supabase }) {
  const [usuarios, setUsuarios] = useState(listaUsuarios)
  const [seleccionado, setSeleccionado] = useState(null) // { nombre, email }
  const [modoNuevo, setModoNuevo] = useState(() => listaUsuarios().length === 0)
  const [email, setEmail] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)
  const [avisoInactividad] = useState(() => {
    const v = sessionStorage.getItem('cierre_por_inactividad') === '1'
    sessionStorage.removeItem('cierre_por_inactividad')
    return v
  })
  const pinRef = useRef(null)

  useEffect(() => {
    if (seleccionado || modoNuevo) pinRef.current?.focus()
  }, [seleccionado, modoNuevo])

  const volver = () => {
    setSeleccionado(null)
    setModoNuevo(false)
    setPin('')
    setEmail('')
    setError('')
  }

  const ingresar = async (e) => {
    e.preventDefault()
    const mail = (seleccionado ? seleccionado.email : email).trim()
    if (!mail || !pin) return
    setError('')
    setCargando(true)
    // Cuenta como actividad: evita que un registro viejo de inactividad cierre la sesión recién abierta
    marcarActividad()
    try {
      const { data, error: err } = await supabase.auth.signInWithPassword({ email: mail, password: pin })
      if (err) {
        setError(traducirError(err))
        setPin('')
        pinRef.current?.focus()
      } else if (data?.user) {
        recordarUsuario(nombreDeUsuario(data.user), data.user.email)
        // El cambio de sesión lo toma App a través de onAuthStateChange
      }
    } catch {
      setError('Ocurrió un error al intentar ingresar. Inténtelo de nuevo.')
    } finally {
      setCargando(false)
    }
  }

  const quitar = (u) => {
    if (!window.confirm(`¿Quitar a ${u.nombre} de la lista de esta PC?\n\nPodrá volver a agregarse con "Otro usuario".`)) return
    olvidarUsuario(u.email)
    const list = listaUsuarios()
    setUsuarios(list)
    if (list.length === 0) setModoNuevo(true)
  }

  const inputClass =
    'w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 transition font-medium'

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-500 mx-auto flex items-center justify-center shadow-xl shadow-blue-600/30 mb-4 border border-blue-400/30">
            <ShieldCheck className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-2xl font-black tracking-tight text-white">Sistema de Gestión</h1>
          <p className="text-sm text-slate-400 mt-1">Acceso Administrativo y Contabilidad</p>
        </div>

        <div className="bg-slate-900/90 backdrop-blur-xl border border-slate-800 rounded-3xl p-8 shadow-2xl space-y-6">
          {avisoInactividad && !error && (
            <div className="bg-amber-500/10 border border-amber-500/30 text-amber-300 px-4 py-2.5 rounded-xl text-xs">
              La sesión se cerró por 10 minutos de inactividad. Vuelva a ingresar.
            </div>
          )}

          {error && (
            <div className="bg-rose-500/15 border border-rose-500/30 text-rose-300 px-4 py-2.5 rounded-xl text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {/* 1. Lista de usuarios de esta PC */}
          {!seleccionado && !modoNuevo && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-white">¿Quién ingresa?</h2>
                <p className="text-xs text-slate-400">Elija su nombre</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {usuarios.map((u) => (
                  <div key={u.email} className="relative group">
                    <button
                      type="button"
                      onClick={() => {
                        setSeleccionado(u)
                        setError('')
                      }}
                      className="w-full flex flex-col items-center gap-2 p-4 rounded-2xl bg-slate-950/70 border border-slate-800 hover:border-blue-500/60 hover:bg-slate-800/60 transition cursor-pointer"
                    >
                      <span className="w-12 h-12 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-300 font-black text-lg">
                        {u.nombre.charAt(0)}
                      </span>
                      <span className="text-sm font-bold text-white text-center leading-tight">{u.nombre}</span>
                    </button>
                    {!esUsuarioFijo(u.email) && (
                    <button
                      type="button"
                      onClick={() => quitar(u)}
                      title="Quitar de esta PC"
                      className="absolute top-1.5 right-1.5 p-1 rounded-md text-slate-600 hover:text-rose-400 hover:bg-slate-800 opacity-0 group-hover:opacity-100 transition cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                    )}
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setModoNuevo(true)
                  setError('')
                }}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed border-slate-700 text-xs font-semibold text-slate-400 hover:text-white hover:border-slate-500 transition cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                Otro usuario
              </button>
            </div>
          )}

          {/* 2. PIN del usuario elegido, o email + PIN para un usuario nuevo en esta PC */}
          {(seleccionado || modoNuevo) && (
            <form onSubmit={ingresar} className="space-y-4">
              <div className="flex items-center gap-3">
                {usuarios.length > 0 && (
                  <button
                    type="button"
                    onClick={volver}
                    title="Volver"
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <div>
                  <h2 className="text-base font-bold text-white">
                    {seleccionado ? `Hola, ${seleccionado.nombre}` : 'Ingresar por primera vez en esta PC'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {seleccionado
                      ? 'Ingrese su PIN'
                      : 'Escriba su email y su PIN (o su contraseña actual). La próxima vez solo tendrá que elegir su nombre.'}
                  </p>
                </div>
              </div>

              {modoNuevo && (
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3 pointer-events-none" />
                  <input
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email"
                    className={inputClass}
                  />
                </div>
              )}

              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3 pointer-events-none" />
                <input
                  ref={pinRef}
                  type="password"
                  required
                  inputMode={seleccionado ? 'numeric' : undefined}
                  autoComplete="current-password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder={seleccionado ? '••••••' : 'PIN o contraseña'}
                  className={`${inputClass} ${seleccionado ? 'tracking-[0.4em] text-lg' : ''}`}
                />
              </div>

              <button
                type="submit"
                disabled={cargando}
                className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold py-3 px-4 rounded-xl text-sm shadow-lg shadow-blue-600/30 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {cargando ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verificando...</span>
                  </>
                ) : (
                  <>
                    <LogIn className="w-4 h-4" />
                    <span>Ingresar</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}

// Ventana para crear o cambiar el PIN (y el nombre que se ve en la lista) del usuario logueado
export function CambiarPinModal({ supabase, user, obligatorio = false, onClose }) {
  const [nombre, setNombre] = useState(nombreDeUsuario(user))
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)

  const guardar = async (e) => {
    e.preventDefault()
    setError('')
    if (!nombre.trim()) return setError('Escriba su nombre.')
    if (!/^\d{6}$/.test(pin)) return setError('El PIN debe tener exactamente 6 números.')
    if (/^(\d)\1{5}$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin))
      return setError('Elija un PIN menos obvio (no repetido ni consecutivo).')
    if (pin !== pin2) return setError('Los dos PIN no coinciden.')

    setCargando(true)
    const { data, error: err } = await supabase.auth.updateUser({
      password: pin,
      data: { nombre: nombre.trim().toUpperCase(), pin_configurado: true }
    })
    setCargando(false)
    if (err) {
      setError(
        /different from the old/i.test(err.message)
          ? 'El PIN nuevo tiene que ser distinto al actual.'
          : /weak|characters/i.test(err.message)
            ? 'Supabase rechazó el PIN por las reglas de contraseña del proyecto. Hay que permitir contraseñas solo numéricas de 6 dígitos (Authentication → Providers → Email).'
            : err.message
      )
      return
    }
    recordarUsuario(nombreDeUsuario(data.user), data.user.email)
    onClose(data.user)
  }

  const inputClass =
    'w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 transition font-medium'

  return (
    <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={guardar}
        className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4"
      >
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-400" />
            {obligatorio ? 'Cree su PIN de acceso' : 'Cambiar PIN'}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {obligatorio
              ? 'Desde ahora va a ingresar eligiendo su nombre y escribiendo este PIN de 6 números.'
              : 'Elija un PIN nuevo de 6 números.'}
          </p>
        </div>

        {error && (
          <div className="bg-rose-500/15 border border-rose-500/30 text-rose-300 px-3 py-2 rounded-xl text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label className="text-xs font-semibold text-slate-300 block mb-1.5">Nombre que se muestra</label>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} className={inputClass} placeholder="Ej: FEDE" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-1.5">PIN (6 números)</label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              autoComplete="new-password"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              className={`${inputClass} tracking-[0.3em]`}
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-1.5">Repetir PIN</label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              autoComplete="new-password"
              value={pin2}
              onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))}
              className={`${inputClass} tracking-[0.3em]`}
            />
          </div>
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => onClose(null)}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold border border-slate-700 cursor-pointer"
          >
            {obligatorio ? 'Más tarde' : 'Cancelar'}
          </button>
          <button
            type="submit"
            disabled={cargando}
            className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {cargando && <Loader2 className="w-4 h-4 animate-spin" />}
            Guardar PIN
          </button>
        </div>
      </form>
    </div>
  )
}
