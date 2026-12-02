import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { BookOpen, Upload, RefreshCw, FileSpreadsheet, Plus, Trash2, X, AlertTriangle, Printer } from 'lucide-react'
import { formatDateDMY } from '../utils/fechas'
import { leerCajasDesdeSupabase } from '../utils/cajaChunks'
import { asientosDesdeCaja, paginar, parseLibroHistorico, generarExcelLibro, FILAS_POR_HOJA, filasDeAsiento } from '../utils/libroDiario'

const PAGE = 1000
const LOTE = 400

const ordenarPendientes = (a, b) => (a.fecha === b.fecha ? a.orden - b.orden : a.fecha < b.fecha ? -1 : 1)

const lineaVacia = () => ({ cuenta: '', debe: '', haber: '', obs: '' })

export default function LibroDiario({ supabase, fmtMoney }) {
  const [asientos, setAsientos] = useState([])
  const [cargando, setCargando] = useState(true)
  const [faltaTabla, setFaltaTabla] = useState(false)
  const [trabajando, setTrabajando] = useState('')
  const [mensaje, setMensaje] = useState(null)
  const [hojaDesde, setHojaDesde] = useState('')
  const [hojaHasta, setHojaHasta] = useState('')
  const [manualAbierto, setManualAbierto] = useState(false)
  const [manual, setManual] = useState({ fecha: '', lineas: [lineaVacia(), lineaVacia()] })
  const inputArchivoRef = useRef(null)

  const avisar = (tipo, texto) => setMensaje({ tipo, texto })

  const cargar = useCallback(async () => {
    if (!supabase) return
    setCargando(true)
    try {
      let todos = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from('libro_diario')
          .select('id, orden, fecha, origen, clave, lineas, hoja')
          .order('orden', { ascending: true })
          .range(from, from + PAGE - 1)
        if (error) {
          if (error.code === '42P01' || error.code === 'PGRST205' || /libro_diario/.test(error.message || '')) {
            setFaltaTabla(true)
            return
          }
          throw error
        }
        todos = todos.concat(data || [])
        if (!data || data.length < PAGE) break
      }
      setFaltaTabla(false)
      setAsientos(todos)
    } catch (e) {
      avisar('error', `No se pudo leer el Libro Diario: ${e.message}`)
    } finally {
      setCargando(false)
    }
  }, [supabase])

  useEffect(() => {
    cargar()
  }, [cargar])

  const guardarLotes = async (filas) => {
    for (let i = 0; i < filas.length; i += LOTE) {
      const { error } = await supabase.from('libro_diario').upsert(filas.slice(i, i + LOTE), { onConflict: 'clave' })
      if (error) throw error
    }
  }

  // ---------------- Cálculos ----------------
  const impresos = useMemo(() => asientos.filter((a) => a.hoja != null), [asientos])
  const pendientes = useMemo(() => asientos.filter((a) => a.hoja == null).sort(ordenarPendientes), [asientos])
  const ultimaHoja = useMemo(() => impresos.reduce((m, a) => Math.max(m, a.hoja), 0), [impresos])
  const hojasPendientes = useMemo(() => paginar(pendientes, ultimaHoja + 1), [pendientes, ultimaHoja])
  const hojasCompletas = hojasPendientes.filter((h) => h.completa)
  const hojaEnCurso = hojasPendientes.find((h) => !h.completa)
  const ultimaFechaHistorica = useMemo(
    () => asientos.filter((a) => a.origen === 'historico').reduce((m, a) => (a.fecha > m ? a.fecha : m), ''),
    [asientos]
  )
  const maxOrden = useMemo(() => asientos.reduce((m, a) => Math.max(m, a.orden), 0), [asientos])

  // ---------------- Importar Excel histórico ----------------
  const importarHistorico = async (archivo) => {
    if (!archivo) return
    setTrabajando('Leyendo el Excel...')
    setMensaje(null)
    try {
      const { asientos: leidos, hojasImpresas, pendientes: pend } = await parseLibroHistorico(await archivo.arrayBuffer())
      if (!leidos.length) throw new Error('No se encontraron asientos en el archivo.')
      const yaHay = asientos.some((a) => a.origen === 'historico')
      if (
        !window.confirm(
          `Se encontraron ${leidos.length} asientos (${formatDateDMY(leidos[0].fecha)} al ${formatDateDMY(leidos[leidos.length - 1].fecha)}).\n` +
            `${hojasImpresas} hojas ya impresas y ${pend} asientos en la hoja que está sin terminar.\n\n` +
            (yaHay ? 'El historial ya estaba cargado: se va a reemplazar con este archivo.\n\n' : '') +
            '¿Importar?'
        )
      ) return
      setTrabajando(`Guardando ${leidos.length} asientos...`)
      await guardarLotes(
        leidos.map((a) => ({ orden: a.orden, fecha: a.fecha, origen: 'historico', clave: `hist:${a.orden}`, lineas: a.lineas, hoja: a.hoja }))
      )
      await cargar()
      avisar('ok', `✅ Historial importado: ${leidos.length} asientos.`)
    } catch (e) {
      avisar('error', `No se pudo importar: ${e.message}`)
    } finally {
      setTrabajando('')
      if (inputArchivoRef.current) inputArchivoRef.current.value = ''
    }
  }

  // ---------------- Traer asientos de la Caja Diaria ----------------
  // Toma los días de caja CERRADOS posteriores al último día del historial.
  // Los asientos que todavía no se imprimieron se actualizan si la caja cambió; los impresos no se tocan.
  const traerDeCaja = async () => {
    setTrabajando('Leyendo la Caja Diaria...')
    setMensaje(null)
    try {
      const cajas = await leerCajasDesdeSupabase(supabase)
      const porClave = new Map(asientos.map((a) => [a.clave, a]))
      const sinCerrar = []
      const nuevos = []
      let orden = maxOrden
      Object.keys(cajas)
        .filter((f) => !ultimaFechaHistorica || f > ultimaFechaHistorica)
        .sort()
        .forEach((fecha) => {
          const jornada = cajas[fecha]
          if (!jornada?.cerrada) {
            if ((jornada?.movimientos || []).length) sinCerrar.push(fecha)
            return
          }
          for (const a of asientosDesdeCaja(fecha, jornada)) {
            const existente = porClave.get(a.clave)
            if (existente?.hoja != null) continue // ya impreso
            if (existente && JSON.stringify(existente.lineas) === JSON.stringify(a.lineas)) continue
            nuevos.push({
              orden: existente ? existente.orden : ++orden,
              fecha: a.fecha,
              origen: 'caja',
              clave: a.clave,
              lineas: a.lineas,
              hoja: null
            })
          }
        })
      if (nuevos.length) await guardarLotes(nuevos)
      await cargar()
      const extra = sinCerrar.length ? ` Días sin cerrar (no se pasan al libro): ${sinCerrar.map(formatDateDMY).join(', ')}.` : ''
      avisar(nuevos.length ? 'ok' : 'info', (nuevos.length ? `✅ ${nuevos.length} asientos agregados/actualizados desde la Caja.` : 'No hay asientos nuevos de la Caja.') + extra)
    } catch (e) {
      avisar('error', `No se pudo leer la Caja: ${e.message}`)
    } finally {
      setTrabajando('')
    }
  }

  // ---------------- Imprimir hojas ----------------
  const imprimirCompletas = async () => {
    if (!hojasCompletas.length) return
    const desde = hojasCompletas[0].numero
    const hasta = hojasCompletas[hojasCompletas.length - 1].numero
    if (!window.confirm(`Se van a generar las hojas ${desde} a ${hasta} y quedarán marcadas como impresas.\n¿Continuar?`)) return
    setTrabajando('Generando Excel...')
    try {
      await generarExcelLibro(hojasCompletas, `Libro Diario hojas ${desde}-${hasta}.xlsx`)
      const marcar = hojasCompletas.flatMap((h) =>
        h.asientos.map((a) => ({ id: a.id, orden: a.orden, fecha: a.fecha, origen: a.origen, clave: a.clave, lineas: a.lineas, hoja: h.numero }))
      )
      await guardarLotes(marcar)
      await cargar()
      avisar('ok', `✅ Hojas ${desde} a ${hasta} generadas y marcadas como impresas.`)
    } catch (e) {
      avisar('error', `No se pudo generar: ${e.message}`)
    } finally {
      setTrabajando('')
    }
  }

  const reimprimir = async () => {
    const d = Number(hojaDesde)
    const h = Number(hojaHasta || hojaDesde)
    if (!d || !h || d > h || h > ultimaHoja) {
      avisar('error', `Indique hojas entre 1 y ${ultimaHoja}.`)
      return
    }
    const hojas = []
    for (let n = d; n <= h; n++) {
      const del = impresos.filter((a) => a.hoja === n).sort((a, b) => a.orden - b.orden)
      if (del.length) hojas.push({ numero: n, asientos: del })
    }
    setTrabajando('Generando Excel...')
    try {
      await generarExcelLibro(hojas, `Libro Diario hojas ${d}-${h} (copia).xlsx`)
    } catch (e) {
      avisar('error', `No se pudo generar: ${e.message}`)
    } finally {
      setTrabajando('')
    }
  }

  const verHojaEnCurso = async () => {
    if (!hojaEnCurso) return
    await generarExcelLibro([hojaEnCurso], `Libro Diario hoja ${hojaEnCurso.numero} (borrador).xlsx`)
  }

  // ---------------- Asiento manual ----------------
  const totDebe = manual.lineas.reduce((s, l) => s + (Number(l.debe) || 0), 0)
  const totHaber = manual.lineas.reduce((s, l) => s + (Number(l.haber) || 0), 0)
  const balanceado = Math.abs(totDebe - totHaber) < 0.005 && totDebe > 0

  const guardarManual = async (e) => {
    e.preventDefault()
    const lineas = manual.lineas
      .filter((l) => l.cuenta.trim() && (Number(l.debe) || Number(l.haber)))
      .map((l) => ({ cuenta: l.cuenta.trim(), debe: Number(l.debe) || 0, haber: Number(l.haber) || 0, obs: l.obs.trim() }))
    if (!manual.fecha || lineas.length < 2 || !balanceado) {
      avisar('error', 'Complete la fecha y al menos dos líneas; el Debe tiene que ser igual al Haber.')
      return
    }
    setTrabajando('Guardando asiento...')
    try {
      await guardarLotes([
        { orden: maxOrden + 1, fecha: manual.fecha, origen: 'manual', clave: `manual:${Date.now().toString(36)}`, lineas, hoja: null }
      ])
      setManualAbierto(false)
      setManual({ fecha: '', lineas: [lineaVacia(), lineaVacia()] })
      await cargar()
      avisar('ok', '✅ Asiento agregado.')
    } catch (err) {
      avisar('error', `No se pudo guardar: ${err.message}`)
    } finally {
      setTrabajando('')
    }
  }

  const borrarPendiente = async (a) => {
    if (!window.confirm(`¿Borrar el asiento del ${formatDateDMY(a.fecha)}?` + (a.origen === 'caja' ? '\n(Si vuelve a traer la Caja, se va a generar de nuevo.)' : ''))) return
    const { error } = await supabase.from('libro_diario').delete().eq('id', a.id)
    if (error) avisar('error', error.message)
    else cargar()
  }

  // ---------------- Pantalla ----------------
  if (faltaTabla) {
    return (
      <div className="bg-slate-900/80 border border-amber-500/30 rounded-2xl p-6 text-sm text-slate-300 space-y-2">
        <p className="flex items-center gap-2 font-bold text-amber-300">
          <AlertTriangle className="w-5 h-5" /> Falta crear la tabla del Libro Diario en la base de datos
        </p>
        <p>
          Abra Supabase → SQL Editor → New query, pegue el contenido del archivo <code className="text-amber-200">supabase/patch_libro_diario.sql</code> y presione Run. Después recargue esta página.
        </p>
      </div>
    )
  }

  const filasEnCurso = hojaEnCurso ? hojaEnCurso.filas : 0

  return (
    <div className="space-y-4">
      {mensaje && (
        <div
          className={`px-4 py-3 rounded-xl text-sm border flex items-start justify-between gap-3 ${
            mensaje.tipo === 'error'
              ? 'bg-red-500/10 border-red-500/30 text-red-300'
              : mensaje.tipo === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-slate-800/60 border-slate-700 text-slate-300'
          }`}
        >
          <span>{mensaje.texto}</span>
          <button type="button" onClick={() => setMensaje(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Resumen */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Tarjeta titulo="Hojas impresas" valor={ultimaHoja} detalle={`${impresos.length} asientos`} />
        <Tarjeta titulo="Hojas listas para imprimir" valor={hojasCompletas.length} detalle={hojasCompletas.length ? `Hojas ${hojasCompletas[0].numero} a ${hojasCompletas[hojasCompletas.length - 1].numero}` : 'Ninguna completa todavía'} resaltar={hojasCompletas.length > 0} />
        <Tarjeta titulo="Hoja en curso" valor={hojaEnCurso ? `N° ${hojaEnCurso.numero}` : '—'} detalle={`${filasEnCurso} de ${FILAS_POR_HOJA} renglones`} />
        <Tarjeta titulo="Último asiento" valor={asientos.length ? formatDateDMY(asientos.reduce((m, a) => (a.fecha > m ? a.fecha : m), '')) : '—'} detalle={`${asientos.length} asientos en total`} />
      </div>

      {/* Acciones */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center gap-2">
        <button type="button" disabled={!!trabajando || !hojasCompletas.length} onClick={imprimirCompletas} className="btn-ld bg-emerald-600 hover:bg-emerald-500 text-white">
          <Printer className="w-4 h-4" /> Generar hojas completas para imprimir
        </button>
        <button type="button" disabled={!!trabajando} onClick={traerDeCaja} className="btn-ld bg-blue-600 hover:bg-blue-500 text-white">
          <RefreshCw className="w-4 h-4" /> Traer días cerrados de la Caja
        </button>
        <button type="button" disabled={!!trabajando} onClick={() => setManualAbierto(true)} className="btn-ld bg-slate-800 hover:bg-slate-700 text-slate-200">
          <Plus className="w-4 h-4" /> Asiento manual
        </button>
        <button type="button" disabled={!!trabajando || !hojaEnCurso} onClick={verHojaEnCurso} className="btn-ld bg-slate-800 hover:bg-slate-700 text-slate-200" title="Descarga la hoja sin terminar para revisarla (no la marca como impresa)">
          <FileSpreadsheet className="w-4 h-4" /> Ver hoja en curso
        </button>
        <span className="flex-1" />
        <button type="button" disabled={!!trabajando} onClick={() => inputArchivoRef.current?.click()} className="btn-ld bg-slate-800 hover:bg-slate-700 text-slate-300" title="Importar el Excel 'Asientos diarios desde 17 Enero 24'">
          <Upload className="w-4 h-4" /> Importar historial (Excel)
        </button>
        <input ref={inputArchivoRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => importarHistorico(e.target.files?.[0])} />
      </div>

      {ultimaHoja > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            reimprimir()
          }}
          className="bg-slate-900/60 border border-slate-800 rounded-2xl px-4 py-3 flex flex-wrap items-center gap-2 text-xs text-slate-400"
        >
          <span className="font-semibold text-slate-300">Volver a generar hojas ya impresas:</span>
          desde
          <input type="number" min="1" max={ultimaHoja} value={hojaDesde} onChange={(e) => setHojaDesde(e.target.value)} className="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-white" />
          hasta
          <input type="number" min="1" max={ultimaHoja} value={hojaHasta} onChange={(e) => setHojaHasta(e.target.value)} placeholder={hojaDesde} className="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-white" />
          <button type="submit" disabled={!!trabajando} className="btn-ld bg-slate-800 hover:bg-slate-700 text-slate-200">
            <FileSpreadsheet className="w-4 h-4" /> Generar copia
          </button>
        </form>
      )}

      {trabajando && (
        <p className="text-sm text-amber-300 flex items-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin" /> {trabajando}
        </p>
      )}

      {/* Asientos sin imprimir */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-bold text-slate-200">Asientos sin imprimir ({pendientes.length})</h3>
        </div>
        {cargando ? (
          <p className="p-6 text-center text-slate-500 text-sm">Cargando...</p>
        ) : !asientos.length ? (
          <p className="p-6 text-center text-slate-500 text-sm">
            El libro está vacío. Empiece con <strong>Importar historial (Excel)</strong>.
          </p>
        ) : !pendientes.length ? (
          <p className="p-6 text-center text-slate-500 text-sm">No hay asientos pendientes.</p>
        ) : (
          <div className="overflow-x-auto">
            {hojasPendientes.map((h) => (
              <div key={h.numero}>
                <div className="px-4 py-1.5 bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-400 flex justify-between">
                  <span>Hoja {h.numero}</span>
                  <span className={h.completa ? 'text-emerald-400' : 'text-amber-400'}>
                    {h.completa ? 'Completa — lista para imprimir' : `En curso: ${h.filas} de ${FILAS_POR_HOJA} renglones`}
                  </span>
                </div>
                <table className="w-full text-xs">
                  <tbody>
                    {h.asientos.map((a) => (
                      <React.Fragment key={a.id}>
                        <tr className="border-t border-slate-800/70">
                          <td className="px-4 pt-2 font-bold text-slate-200">{formatDateDMY(a.fecha)}</td>
                          <td colSpan={2} />
                          <td className="px-2 pt-2 text-right text-[10px] text-slate-500">
                            {a.origen === 'caja' ? 'Caja' : a.origen === 'manual' ? 'Manual' : 'Historial'} · {filasDeAsiento(a)} renglones
                            <button type="button" onClick={() => borrarPendiente(a)} className="ml-2 text-slate-500 hover:text-red-400 cursor-pointer align-middle" title="Borrar asiento">
                              <Trash2 className="w-3.5 h-3.5 inline" />
                            </button>
                          </td>
                        </tr>
                        {a.lineas.map((l, i) => (
                          <tr key={i} className="text-slate-300">
                            <td className={`px-4 py-0.5 ${l.haber && !l.debe ? 'pl-10' : ''}`}>{l.cuenta}</td>
                            <td className="px-2 py-0.5 text-right font-mono w-36">{l.debe ? fmtMoney(l.debe) : ''}</td>
                            <td className="px-2 py-0.5 text-right font-mono w-36">{l.haber ? fmtMoney(l.haber) : ''}</td>
                            <td className="px-2 py-0.5 text-slate-400 w-56">{l.obs}</td>
                          </tr>
                        ))}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal asiento manual */}
      {manualAbierto && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form noValidate onSubmit={guardarManual} className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-3xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-100">Asiento manual</h3>
              <button type="button" onClick={() => setManualAbierto(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <label className="text-xs text-slate-400 flex items-center gap-2">
              Fecha
              <input type="date" value={manual.fecha} onChange={(e) => setManual((m) => ({ ...m, fecha: e.target.value }))} className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-white" />
            </label>
            <div className="grid grid-cols-[1fr_8rem_8rem_10rem_2rem] gap-2 text-[11px] text-slate-500 font-bold uppercase">
              <span>Cuenta (las del Haber empiezan con "a ...")</span>
              <span>Debe</span>
              <span>Haber</span>
              <span>Observaciones</span>
              <span />
            </div>
            {manual.lineas.map((l, i) => (
              <div key={i} className="grid grid-cols-[1fr_8rem_8rem_10rem_2rem] gap-2">
                {['cuenta', 'debe', 'haber', 'obs'].map((campo) => (
                  <input
                    key={campo}
                    type={campo === 'debe' || campo === 'haber' ? 'number' : 'text'}
                    step="0.01"
                    value={l[campo]}
                    onChange={(e) =>
                      setManual((m) => ({ ...m, lineas: m.lineas.map((x, k) => (k === i ? { ...x, [campo]: e.target.value } : x)) }))
                    }
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-sm text-white"
                  />
                ))}
                <button
                  type="button"
                  disabled={manual.lineas.length <= 2}
                  onClick={() => setManual((m) => ({ ...m, lineas: m.lineas.filter((_, k) => k !== i) }))}
                  className="text-slate-500 hover:text-red-400 disabled:opacity-30 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
            <div className="flex items-center justify-between text-xs">
              <button type="button" onClick={() => setManual((m) => ({ ...m, lineas: [...m.lineas, lineaVacia()] }))} className="text-blue-300 hover:text-blue-200 cursor-pointer flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> Agregar línea
              </button>
              <span className={balanceado ? 'text-emerald-400' : 'text-amber-400'}>
                Debe {fmtMoney(totDebe)} · Haber {fmtMoney(totHaber)}
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setManualAbierto(false)} className="btn-ld bg-slate-800 hover:bg-slate-700 text-slate-200">
                Cancelar
              </button>
              <button type="submit" disabled={!!trabajando} className="btn-ld bg-blue-600 hover:bg-blue-500 text-white">
                Guardar asiento
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

function Tarjeta({ titulo, valor, detalle, resaltar = false }) {
  return (
    <div className={`bg-slate-900/80 border rounded-2xl px-4 py-3 ${resaltar ? 'border-emerald-500/40' : 'border-slate-800'}`}>
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{titulo}</p>
      <p className="text-2xl font-black text-white mt-1">{valor}</p>
      <p className="text-[11px] text-slate-500">{detalle}</p>
    </div>
  )
}
