import React, { useState, useRef, useEffect, useCallback } from 'react'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'

// ============================================================================
// Asistente por pasos para modales largos.
// Todos los pasos quedan montados (solo se ocultan), así no se pierde nada de lo
// cargado al ir y volver. Cada paso se valida al avanzar; al guardar se validan
// todos y, si falta algo, se vuelve al paso que corresponde.
// ============================================================================

const CAMPOS = 'input, select, textarea'

// Devuelve el primer campo inválido entre los pasos [desde, hasta], o null
const buscarCampoInvalido = (contenedor, desde, hasta) => {
  if (!contenedor) return null
  for (let i = desde; i <= hasta; i++) {
    const campos = contenedor.querySelectorAll(`[data-paso="${i}"] ${CAMPOS.split(', ').join(`, [data-paso="${i}"] `)}`)
    for (const el of campos) {
      if (!el.disabled && typeof el.checkValidity === 'function' && !el.checkValidity()) {
        return { paso: i, el }
      }
    }
  }
  return null
}

// opciones.validar(paso) => texto del problema o null: validaciones propias además de los campos del form
export function usePasos(total, opciones = {}) {
  const [paso, setPaso] = useState(0)
  const contenedorRef = useRef(null) // el <form> o el contenedor con scroll del modal
  const ultimo = Math.max(0, total - 1)
  const pasoActual = Math.min(paso, ultimo)

  // Momento en que se llegó al último paso (para ignorar un envío accidental justo al llegar)
  const llegadaUltimoRef = useRef(0)

  // Al cambiar de paso, volver arriba del modal
  useEffect(() => {
    if (contenedorRef.current) contenedorRef.current.scrollTop = 0
    if (pasoActual === ultimo) llegadaUltimoRef.current = Date.now()
  }, [pasoActual, ultimo])

  const mostrarError = (err) => {
    setPaso(err.paso)
    setTimeout(() => err.el.reportValidity(), 40)
  }

  const irA = (destino) => {
    const d = Math.max(0, Math.min(destino, ultimo))
    if (d <= pasoActual) {
      setPaso(d)
      return
    }
    const err = buscarCampoInvalido(contenedorRef.current, pasoActual, d - 1)
    if (err) {
      mostrarError(err)
      return
    }
    if (opciones.validar) {
      for (let i = pasoActual; i < d; i++) {
        const problema = opciones.validar(i)
        if (problema) {
          setPaso(i)
          window.alert(problema)
          return
        }
      }
    }
    setPaso(d)
  }

  const reiniciar = useCallback(() => setPaso(0), [])

  // Envoltorio para el onSubmit del form: Enter en un paso intermedio avanza; en el último valida todo y guarda.
  // El form debe llevar noValidate (la validación la hacemos acá, porque los pasos ocultos no se pueden enfocar).
  const onSubmitPasos = (handler) => (e) => {
    e.preventDefault()
    if (pasoActual < ultimo) {
      irA(pasoActual + 1)
      return
    }
    // Recién se llegó al último paso: no guardar todavía, hay que poder ver y completar ese paso
    if (Date.now() - llegadaUltimoRef.current < 700) return
    const err = buscarCampoInvalido(contenedorRef.current, 0, ultimo)
    if (err) {
      mostrarError(err)
      return
    }
    handler(e)
  }

  return {
    paso: pasoActual,
    total,
    contenedorRef,
    irA,
    siguiente: () => irA(pasoActual + 1),
    anterior: () => irA(pasoActual - 1),
    reiniciar,
    onSubmitPasos,
    esPrimero: pasoActual === 0,
    esUltimo: pasoActual === ultimo
  }
}

// Contenedor de un paso: visible solo cuando es el paso actual
export function Paso({ n, paso, className = 'space-y-4', children }) {
  return (
    <div data-paso={n} className={n === paso ? className : 'hidden'}>
      {children}
    </div>
  )
}

// Barra superior con los pasos numerados. Se puede volver a cualquier paso; para avanzar se valida.
export function IndicadorPasos({ pasos, paso, onIr, className = '' }) {
  return (
    <div className={`flex items-center gap-1.5 sm:gap-2 ${className}`}>
      {pasos.map((titulo, i) => {
        const hecho = i < paso
        const actual = i === paso
        return (
          <React.Fragment key={titulo}>
            {i > 0 && <div className={`h-px flex-1 min-w-3 ${i <= paso ? 'bg-blue-500/60' : 'bg-slate-700'}`} />}
            <button
              type="button"
              onClick={() => onIr(i)}
              className={`flex items-center gap-1.5 shrink-0 rounded-full pl-1 pr-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                actual
                  ? 'bg-blue-600/20 text-blue-200 border border-blue-500/50'
                  : hecho
                    ? 'text-emerald-300 hover:bg-slate-800 border border-transparent'
                    : 'text-slate-500 hover:bg-slate-800 border border-transparent'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black ${
                  actual ? 'bg-blue-600 text-white' : hecho ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-400'
                }`}
              >
                {hecho ? <Check className="w-3 h-3" /> : i + 1}
              </span>
              <span className={actual ? '' : 'hidden sm:inline'}>{titulo}</span>
            </button>
          </React.Fragment>
        )
      })}
    </div>
  )
}

// Botones Anterior / Siguiente. En el último paso muestra `botonFinal` (por ejemplo el submit de Guardar).
export function BotonesPasos({ pasos, botonFinal = null, textoSiguiente = 'Siguiente' }) {
  return (
    <>
      {!pasos.esPrimero && (
        <button
          key="paso-anterior"
          type="button"
          onClick={pasos.anterior}
          className="flex items-center gap-1 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Anterior
        </button>
      )}
      {/* Las keys distintas obligan a React a crear botones nuevos: si reutilizara el mismo botón
          cambiándole type="button" por type="submit", el clic en "Siguiente" guardaría el formulario
          al llegar al último paso (salteando, por ejemplo, el paso de Pago). */}
      {!pasos.esUltimo ? (
        <button
          key="paso-siguiente"
          type="button"
          onClick={(e) => {
            e.preventDefault()
            pasos.siguiente()
          }}
          className="flex items-center gap-1 px-4 sm:px-5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 transition cursor-pointer"
        >
          {textoSiguiente}
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      ) : (
        <React.Fragment key="paso-final">{botonFinal}</React.Fragment>
      )}
    </>
  )
}
