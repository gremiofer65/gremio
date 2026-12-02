import React, { useEffect, useRef, useState } from 'react'
import { Clock } from 'lucide-react'

// Cierre automático de sesión por inactividad.
// La última actividad se comparte entre pestañas (localStorage): si se usa el sistema en una
// pestaña, las otras no cierran la sesión. También se controla al volver a abrir la página:
// si pasó más tiempo que el límite desde la última actividad, se cierra la sesión enseguida.
const STORAGE_KEY = 'ultima_actividad_v1'
const EVENTOS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'scroll', 'touchstart']

const leerUltima = () => Number(localStorage.getItem(STORAGE_KEY)) || 0
export const marcarActividad = () => localStorage.setItem(STORAGE_KEY, String(Date.now()))

export default function CierrePorInactividad({ activo, minutos = 10, avisoSegundos = 60, onCerrar }) {
  const [restante, setRestante] = useState(null) // segundos para el cierre, mientras se muestra el aviso
  const ultimoGuardadoRef = useRef(0)
  const onCerrarRef = useRef(onCerrar)
  useEffect(() => {
    onCerrarRef.current = onCerrar
  }, [onCerrar])

  useEffect(() => {
    if (!activo) {
      setRestante(null)
      return
    }
    const limiteMs = minutos * 60 * 1000

    // Sesión restaurada después de mucho tiempo sin uso (ej. se cerró el navegador ayer)
    const ultima = leerUltima()
    if (ultima && Date.now() - ultima > limiteMs) {
      sessionStorage.setItem('cierre_por_inactividad', '1')
      onCerrarRef.current()
      return
    }
    marcarActividad()

    const registrar = () => {
      const ahora = Date.now()
      // Se guarda como máximo cada 5 segundos para no escribir en cada movimiento del mouse
      if (ahora - ultimoGuardadoRef.current > 5000) {
        ultimoGuardadoRef.current = ahora
        marcarActividad()
      }
    }

    const controlar = () => {
      const inactivoMs = Date.now() - leerUltima()
      if (inactivoMs >= limiteMs) {
        setRestante(null)
        sessionStorage.setItem('cierre_por_inactividad', '1')
        onCerrarRef.current()
      } else if (inactivoMs >= limiteMs - avisoSegundos * 1000) {
        setRestante(Math.ceil((limiteMs - inactivoMs) / 1000))
      } else {
        setRestante(null)
      }
    }

    EVENTOS.forEach((ev) => window.addEventListener(ev, registrar, { passive: true }))
    // Al volver a la pestaña o despertar la PC se controla enseguida (los timers se frenan en segundo plano)
    document.addEventListener('visibilitychange', controlar)
    window.addEventListener('focus', controlar)
    const intervalo = setInterval(controlar, 1000)

    return () => {
      EVENTOS.forEach((ev) => window.removeEventListener(ev, registrar))
      document.removeEventListener('visibilitychange', controlar)
      window.removeEventListener('focus', controlar)
      clearInterval(intervalo)
    }
  }, [activo, minutos, avisoSegundos])

  if (!activo || restante === null) return null

  return (
    <div className="fixed inset-0 z-[110] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 print:hidden">
      <div className="w-full max-w-sm bg-slate-900 border border-amber-500/40 rounded-3xl p-6 shadow-2xl text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
          <Clock className="w-6 h-6 text-amber-400" />
        </div>
        <div>
          <h2 className="text-base font-bold text-white">¿Sigue ahí?</h2>
          <p className="text-sm text-slate-400 mt-1">
            Por inactividad, la sesión se cerrará en <strong className="text-amber-300">{restante}</strong> segundos.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            marcarActividad()
            setRestante(null)
          }}
          className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold cursor-pointer"
        >
          Seguir conectado
        </button>
      </div>
    </div>
  )
}
