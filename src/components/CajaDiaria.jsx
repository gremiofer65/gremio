import { formatDateDMY, formatDateDMYOrEmpty } from '../utils/fechas'
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import * as XLSX from 'xlsx'
import { usePasos, Paso, IndicadorPasos, BotonesPasos } from './Pasos'
import {
  PlusCircle,
  TrendingUp,
  TrendingDown,
  DollarSign,
  Printer,
  Trash2,
  Edit2,
  CheckCircle2,
  AlertTriangle,
  Receipt,
  Wallet,
  Landmark,
  FileSpreadsheet,
  Check,
  X,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  FileText,
  ArrowDownCircle,
  Cloud,
  RefreshCw,
  Lock,
  Unlock
} from 'lucide-react'

// Listas base de respaldo si Tablas Maestras estuviera vacía
export const CONCEPTOS_INGRESOS_FALLBACK = [
  'Alquiler Campo de Deportes / Salón',
  'Alquiler Consultorios',
  'Billeteras (Locación Consultorios)',
  'Caja',
  'CENS (Centro Nivel Secundario)',
  'Centro Cultural',
  'CFL (Centro Formación Laboral)',
  'Consultas Médicas',
  'Cuota Jubilados',
  'Enfermería',
  'FAMS',
  'IAM SEGURO',
  'La Estrella Seg de Retiro',
  'Loc. Policlinico',
  'Odontología',
  'Operaciones en Banco',
  'Prácticas Médicas',
  'Transferencia entre cuentas',
  'Uso Natatorio',
  'Valores a Depositar',
  'Venta Cantina',
  'Otros Ingresos'
]

export const CONCEPTOS_EGRESOS_FALLBACK = [
  'Asesoramiento',
  'Comisiones Bancarias',
  'Cta. Bco. 10551/45',
  'Equipamiento e Instalaciones',
  'Gastos Generales',
  'Gastos Gremiales',
  'Gastos Policlinico',
  'Honorarios',
  'Imprenta y Utiles',
  'Impuestos y Tasas',
  'Insumos Médicos y Odontológicos',
  'Limpieza y Desinfección',
  'Lubricantes y Combustibles',
  'Luz Sede Social',
  'Mantenimiento y Mejoras',
  'Mejoras C. de Depor. (salón)',
  'Publicidad',
  'Seguros',
  'Serv. Cont. Y Aseso.',
  'Servicios de Farmacia',
  'Subsidios',
  'Sueldos y Cs Sociales',
  'Utiles Escolares (vaucher)',
  'Otros Egresos'
]

const DENOMINACIONES_BILLETES = [
  { label: '$ 20.000', value: 20000 },
  { label: '$ 10.000', value: 10000 },
  { label: '$ 2.000', value: 2000 },
  { label: '$ 1.000', value: 1000 },
  { label: '$ 500', value: 500 },
  { label: '$ 200', value: 200 },
  { label: '$ 100', value: 100 },
  { label: '$ 50', value: 50 },
  { label: 'Monedas / Otros', value: 1 }
]

// Las versiones anteriores arrancaban con una jornada de demostración (18/09/2025, ids "demo-1"... "demo-7").
// Se elimina si sigue intacta en el navegador para que no se suba a la base ni arrastre su saldo.
const DEMO_DATE = '2025-09-18'
function removeDemoRecord(records) {
  if (!records || typeof records !== 'object') return {}
  const demo = records[DEMO_DATE]
  const movs = demo?.movimientos || []
  const esDemo = demo && movs.length > 0 && movs.every((m) => String(m.id || '').startsWith('demo-'))
  if (!esDemo) return records
  const copy = { ...records }
  delete copy[DEMO_DATE]
  return copy
}

// Id de guardado ordenable cronológicamente (timestamp en base 36 de largo fijo + sufijo aleatorio)
function newSaveId() {
  return Date.now().toString(36).padStart(9, '0') + Math.random().toString(36).slice(2, 6).padEnd(4, '0')
}

// Interpreta el nombre de un chunk de caja. Soporta:
//   v2:    {fecha}__v2__{saveId}__{idx}__{total}__{contenido}
//   viejo: {fecha}__{idx}__{total}__{contenido}
function parseCajaChunkName(nombre) {
  if (!nombre) return null
  const parts = nombre.split('__')
  if (parts[1] === 'v2' && parts.length >= 6) {
    return {
      date: parts[0],
      saveId: parts[2],
      idx: parseInt(parts[3], 10),
      total: parseInt(parts[4], 10),
      content: parts.slice(5).join('__')
    }
  }
  if (parts.length >= 4) {
    return {
      date: parts[0],
      saveId: null,
      idx: parseInt(parts[1], 10),
      total: parseInt(parts[2], 10),
      content: parts.slice(3).join('__')
    }
  }
  return null
}

const TITULOS_PASOS_MOV_CAJA = ['Movimiento', 'Cheque y comprobante']
const TITULOS_PASOS_DEPOSITO = ['Elegir cheque', 'Cuenta y confirmar']

export default function CajaDiaria({
  currentUser,
  movimientosGlobales = [],
  maestros = {},
  chequesEnCartera = [],
  onRegistrarCheque,
  onDepositarCheque,
  bancosList = [],
  supabase,
  fmtMoney = (val) => `$ ${Number(val || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}) {
  // Fecha seleccionada (YYYY-MM-DD)
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date()
    const year = d.getFullYear()
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  })

  // Almacén de jornadas de caja (por fecha)
  const [cajasData, setCajasData] = useState(() => {
    try {
      const stored = localStorage.getItem('caja_diaria_records_v1')
      if (stored) return removeDemoRecord(JSON.parse(stored))
    } catch (e) {
      console.error('Error cargando caja diaria local:', e)
    }
    // Sin datos de demostración: una PC nueva arranca vacía y toma los datos reales de la base
    return {}
  })

  // Copia siempre actualizada de las jornadas. Permite armar el registro a guardar de forma síncrona
  // (React no garantiza ejecutar el updater de setState en el momento, por eso no se puede leer desde ahí).
  const cajasDataRef = useRef(cajasData)

  // Guardar en localStorage ante cambios
  useEffect(() => {
    try {
      localStorage.setItem('caja_diaria_records_v1', JSON.stringify(cajasData))
    } catch (e) {
      console.error('Error guardando en localStorage:', e)
    }
  }, [cajasData])

  // Estado de sincronización en tiempo real con Supabase
  const [syncStatus, setSyncStatus] = useState('idle') // 'idle' | 'syncing' | 'saved' | 'error'
  const [lastSyncTime, setLastSyncTime] = useState(() =>
    new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  )
  const saveTimeoutsRef = useRef({})
  const syncPendingRef = useRef(new Map())
  const savesInFlightRef = useRef(new Map()) // fecha -> cantidad de guardados en curso
  const broadcastChannelRef = useRef(null)

  const markSaveStart = (date) => savesInFlightRef.current.set(date, (savesInFlightRef.current.get(date) || 0) + 1)
  const markSaveEnd = (date) => {
    const n = (savesInFlightRef.current.get(date) || 1) - 1
    if (n <= 0) savesInFlightRef.current.delete(date)
    else savesInFlightRef.current.set(date, n)
  }

  // Si un guardado falla (ej. sin conexión), el cambio queda pendiente y se reintenta a los 5 segundos.
  // Mientras esté pendiente, la sincronización no lo pisa con la versión vieja de la base.
  const saveDayRef = useRef(null)
  const retryLater = (date, record) => {
    if (saveTimeoutsRef.current[date] || syncPendingRef.current.has(date)) return // ya hay un cambio más nuevo en cola
    syncPendingRef.current.set(date, record)
    saveTimeoutsRef.current[date] = setTimeout(() => {
      delete saveTimeoutsRef.current[date]
      const r = syncPendingRef.current.get(date)
      syncPendingRef.current.delete(date)
      if (r) saveDayRef.current?.(date, r)
    }, 5000)
  }

  // ¿Hay cambios locales de esta fecha que todavía no terminaron de guardarse?
  // Mientras sea así, la sincronización remota NO debe pisar esa fecha (evita perder lo que se está cargando).
  const hasLocalPendingChanges = (date) =>
    syncPendingRef.current.has(date) || !!saveTimeoutsRef.current[date] || savesInFlightRef.current.has(date)

  // Guardar una jornada específica en Supabase.
  // Se guarda partida en "chunks" dentro de la tabla 'maestros'. Formato v2:
  //   {fecha}__v2__{saveId}__{idx}__{total}__{contenido}
  // Cada guardado usa un saveId nuevo: primero se insertan los chunks nuevos y recién después se borran los de
  // guardados ANTERIORES. Así nunca hay un momento sin datos, y si dos PCs guardan a la vez no se mezclan chunks:
  // al leer se toma el guardado completo más reciente.
  const saveDayToSupabase = useCallback(
    async (date, record) => {
      if (!supabase || !date || !record) return
      markSaveStart(date)
      try {
        setSyncStatus('syncing')
        const json = JSON.stringify(record)
        const chunkSize = 180
        const chunks = []
        for (let i = 0; i < json.length; i += chunkSize) {
          chunks.push(json.slice(i, i + chunkSize))
        }
        const saveId = newSaveId()

        // 1. Insertar los chunks nuevos
        const rows = chunks.map((chunk, idx) => ({
          categoria: '__CAJA_DATA__',
          nombre: `${date}__v2__${saveId}__${String(idx).padStart(3, '0')}__${String(chunks.length).padStart(3, '0')}__${chunk}`,
          activo: true
        }))
        const { error } = await supabase.from('maestros').insert(rows)
        if (error) {
          console.error('Error guardando jornada de caja en Supabase:', error.message)
          setSyncStatus('error')
          retryLater(date, record)
          return
        }

        // 2. Borrar los chunks de guardados anteriores de esta fecha (formato viejo o saveId menor)
        const { data: existentes, error: errSel } = await supabase
          .from('maestros')
          .select('id, nombre')
          .eq('categoria', '__CAJA_DATA__')
          .like('nombre', `${date}%`)
        if (!errSel && existentes) {
          const idsViejos = existentes
            .filter((r) => {
              const p = parseCajaChunkName(r.nombre)
              if (!p || p.date !== date) return false
              return p.saveId === null || p.saveId < saveId
            })
            .map((r) => r.id)
          if (idsViejos.length > 0) {
            const { error: errDel } = await supabase.from('maestros').delete().in('id', idsViejos)
            if (errDel) console.warn('No se pudieron limpiar guardados anteriores de caja:', errDel.message)
          }
        }

        setSyncStatus('saved')
        setLastSyncTime(new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }))
        // Emitir broadcast en tiempo real a otras PCs conectadas
        try {
          broadcastChannelRef.current?.send({
            type: 'broadcast',
            event: 'caja_updated',
            payload: { date, timestamp: Date.now() }
          })
        } catch (bErr) {
          console.warn('Broadcast send warning:', bErr)
        }
        setTimeout(() => setSyncStatus('idle'), 2500)
      } catch (err) {
        console.error('Error en saveDayToSupabase:', err)
        setSyncStatus('error')
        retryLater(date, record)
      } finally {
        markSaveEnd(date)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [supabase]
  )

  useEffect(() => {
    saveDayRef.current = saveDayToSupabase
  }, [saveDayToSupabase])

  // Desencadenar guardado con debounce de 600ms
  const scheduleSaveToSupabase = useCallback(
    (date, record) => {
      if (!supabase || !date) return
      syncPendingRef.current.set(date, record)
      setSyncStatus('syncing')

      if (saveTimeoutsRef.current[date]) {
        clearTimeout(saveTimeoutsRef.current[date])
      }

      saveTimeoutsRef.current[date] = setTimeout(async () => {
        const toSave = syncPendingRef.current.get(date)
        syncPendingRef.current.delete(date)
        // Se marca "en curso" antes de soltar el timeout, para que la sincronización no pise esta fecha en el medio
        markSaveStart(date)
        delete saveTimeoutsRef.current[date]
        try {
          if (toSave) await saveDayToSupabase(date, toSave)
        } finally {
          markSaveEnd(date)
        }
      }, 600)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [supabase, saveDayToSupabase]
  )

  // Guarda una jornada en el estado local y programa su guardado en Supabase
  const commitDay = (date, record) => {
    cajasDataRef.current = { ...cajasDataRef.current, [date]: record }
    setCajasData(cajasDataRef.current)
    scheduleSaveToSupabase(date, record)
  }

  // Forzar guardado inmediato (por ejemplo, en onBlur del input de Saldo Inicial)
  const flushSaveToSupabase = useCallback(
    async (date, recordToSave = null) => {
      if (!supabase || !date) return
      if (saveTimeoutsRef.current[date]) {
        clearTimeout(saveTimeoutsRef.current[date])
        delete saveTimeoutsRef.current[date]
      }
      const record = recordToSave || syncPendingRef.current.get(date) || cajasDataRef.current[date]
      syncPendingRef.current.delete(date)
      if (record) {
        await saveDayToSupabase(date, record)
      }
    },
    [supabase, saveDayToSupabase]
  )

  // Cargar jornadas desde Supabase y sincronizar con localStorage
  const loadCajasFromSupabase = useCallback(async () => {
    if (!supabase) return
    try {
      // Paginado: Supabase devuelve como máximo 1000 filas por consulta y cada jornada ocupa varios chunks
      const PAGE_SIZE = 1000
      let data = []
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data: page, error } = await supabase
          .from('maestros')
          .select('nombre')
          .eq('categoria', '__CAJA_DATA__')
          .order('id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1)
        if (error) {
          console.error('Error cargando caja diaria de Supabase:', error.message)
          return
        }
        data = data.concat(page || [])
        if (!page || page.length < PAGE_SIZE) break
      }

      // Si Supabase aún no tiene registros pero en esta PC hay datos (configurados previamente), subirlos
      if (data.length === 0) {
        const parsedLocal = removeDemoRecord(cajasDataRef.current)
        for (const [d, rec] of Object.entries(parsedLocal)) {
          if (rec && (Number(rec.saldoInicial) > 0 || (rec.movimientos && rec.movimientos.length > 0))) {
            await saveDayToSupabase(d, rec)
          }
        }
        return
      }

      // Agrupar chunks por fecha y por guardado (saveId)
      const byDate = {}
      data.forEach((item) => {
        const p = parseCajaChunkName(item.nombre)
        if (!p) return
        const key = p.saveId || '__legacy__'
        if (!byDate[p.date]) byDate[p.date] = {}
        if (!byDate[p.date][key]) byDate[p.date][key] = { total: p.total, saveId: p.saveId, parts: [] }
        byDate[p.date][key].parts.push({ idx: p.idx, content: p.content })
      })

      const reconstructed = {}
      Object.keys(byDate).forEach((d) => {
        // Candidatos del más reciente al más viejo (el formato viejo queda último)
        const grupos = Object.values(byDate[d]).sort((a, b) => {
          if (a.saveId === b.saveId) return 0
          if (a.saveId === null) return 1
          if (b.saveId === null) return -1
          return a.saveId < b.saveId ? 1 : -1
        })
        for (const g of grupos) {
          g.parts.sort((a, b) => a.idx - b.idx)
          if (g.saveId !== null && g.parts.length !== g.total) continue // guardado incompleto o en curso
          try {
            reconstructed[d] = JSON.parse(g.parts.map((x) => x.content).join(''))
            break
          } catch (e) {
            console.warn('Error parseando registro de caja para fecha:', d, e)
          }
        }
      })

      // Ignorar la jornada de demostración si una versión anterior la subió a la base
      if (removeDemoRecord(reconstructed) !== reconstructed) delete reconstructed[DEMO_DATE]

      // No pisar las fechas que tienen cambios locales sin guardar todavía
      Object.keys(reconstructed).forEach((d) => {
        if (hasLocalPendingChanges(d)) delete reconstructed[d]
      })
      if (Object.keys(reconstructed).length === 0) return

      cajasDataRef.current = { ...cajasDataRef.current, ...reconstructed }
      setCajasData(cajasDataRef.current)
      setLastSyncTime(new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }))
    } catch (err) {
      console.error('Error en loadCajasFromSupabase:', err)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, saveDayToSupabase])

  // Escuchar cambios en tiempo real desde Supabase (Broadcast + Polling + Focus)
  useEffect(() => {
    loadCajasFromSupabase()

    if (!supabase) return

    // 1. Canal Realtime Broadcast (comunicación instantánea WebSocket directa entre navegadores)
    const channel = supabase.channel('caja_diaria_broadcast', {
      config: { broadcast: { self: false } }
    })

    channel.on('broadcast', { event: 'caja_updated' }, () => {
      loadCajasFromSupabase()
    })

    channel.subscribe()
    broadcastChannelRef.current = channel

    // 2. Polling periódico de respaldo cada 4 segundos
    const interval = setInterval(() => {
      loadCajasFromSupabase()
    }, 4000)

    // 3. Sincronización inmediata al volver a la pestaña/ventana del navegador
    const onFocus = () => loadCajasFromSupabase()
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)

    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
      if (channel) supabase.removeChannel(channel)
    }
  }, [supabase, loadCajasFromSupabase])

  // Datos de la caja actual seleccionada
  const currentCaja = useMemo(() => {
    const record = cajasData[selectedDate]
    if (record) return record

    // Si no existe, buscar el saldo final de la fecha previa más reciente
    const allDates = Object.keys(cajasData).sort()
    let prevSaldo = 0
    for (const d of allDates) {
      if (d < selectedDate) {
        const prev = cajasData[d]
        const ingEf = (prev.movimientos || [])
          .filter((m) => m.tipo === 'ingreso' && m.medioPago === 'efectivo')
          .reduce((acc, m) => acc + (Number(m.monto) || 0), 0)
        const egEf = (prev.movimientos || [])
          .filter((m) => m.tipo === 'egreso' && m.medioPago === 'efectivo')
          .reduce((acc, m) => acc + (Number(m.monto) || 0), 0)
        prevSaldo =
          prev.cerrada && prev.saldoCierre !== undefined && prev.saldoCierre !== null
            ? Number(prev.saldoCierre) || 0
            : (Number(prev.saldoInicial) || 0) + ingEf - egEf
      }
    }

    return {
      saldoInicial: prevSaldo,
      responsable: currentUser?.nombre || 'Secretaría',
      observaciones: '',
      recuentoManual: null,
      desgloseBilletes: {},
      movimientos: []
    }
  }, [cajasData, selectedDate, currentUser])

  // Modal para agregar / editar movimiento
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingMovId, setEditingMovId] = useState(null)
  const [modalTipo, setModalTipo] = useState('ingreso') // 'ingreso' | 'egreso'
  const [modalSubcategoria, setModalSubcategoria] = useState('ordinario') // 'ordinario' | 'banco'
  const [modalConcepto, setModalConcepto] = useState('')
  const [modalMedioPago, setModalMedioPago] = useState('efectivo') // 'efectivo' | 'transferencia_cheque' | 'cheque'
  const [modalMonto, setModalMonto] = useState('')
  const [modalComprobante, setModalComprobante] = useState('')
  const [modalObservaciones, setModalObservaciones] = useState('')

  // Campos específicos cuando se ingresa un Cheque
  const [isChequeEntry, setIsChequeEntry] = useState(false)
  const [chequeNumero, setChequeNumero] = useState('')
  const [chequeBanco, setChequeBanco] = useState('')
  const [chequeFechaCobro, setChequeFechaCobro] = useState('')
  const [chequeEmisor, setChequeEmisor] = useState('')
  const [chequeFormato, setChequeFormato] = useState('FISICO') // 'FISICO' | 'ECHEQ'
  const [chequeCuit, setChequeCuit] = useState('')

  // Modal para Depositar Cheques de Cartera (Bajar cheques)
  const [isDepositarModalOpen, setIsDepositarModalOpen] = useState(false)
  const [selectedChequeToDeposit, setSelectedChequeToDeposit] = useState(null)
  const [depositoBancoDestino, setDepositoBancoDestino] = useState('Cta. Bco. 10551/45')

  // Modal para calculadora de arqueo
  const [isArqueoModalOpen, setIsArqueoModalOpen] = useState(false)
  // Texto del Saldo Inicial mientras se escribe (null = no se está editando). Evita el "0" adelante.
  const [saldoInicialTxt, setSaldoInicialTxt] = useState(null)

  // Modales por pasos
  const pasosMovCaja = usePasos(TITULOS_PASOS_MOV_CAJA.length)
  const pasosDep = usePasos(TITULOS_PASOS_DEPOSITO.length, {
    validar: (paso) => (paso === 0 && !selectedChequeToDeposit ? 'Seleccione el cheque a depositar.' : null)
  })
  const reiniciarPasosMovCaja = pasosMovCaja.reiniciar
  const reiniciarPasosDep = pasosDep.reiniciar
  useEffect(() => {
    if (isModalOpen) reiniciarPasosMovCaja()
  }, [isModalOpen, reiniciarPasosMovCaja])
  useEffect(() => {
    if (isDepositarModalOpen) reiniciarPasosDep()
  }, [isDepositarModalOpen, reiniciarPasosDep])
  const [billetesTemp, setBilletesTemp] = useState({})
  const [recuentoDirectoInput, setRecuentoDirectoInput] = useState('')

  // Toast / Mensajes de éxito
  const [toastMessage, setToastMessage] = useState('')
  const showToast = (msg) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(''), 4000)
  }

  // Cheques activos en cartera (no cobrados ni anulados)
  const chequesDisponibles = useMemo(() => {
    return (chequesEnCartera || []).filter((c) => !c.isPagado && c.status !== 'ANULADO' && c.status !== 'CADUCADO')
  }, [chequesEnCartera])

  // Cálculos de la jornada
  const totals = useMemo(() => {
    const movs = currentCaja.movimientos || []

    const ingresosEfectivo = movs
      .filter((m) => m.tipo === 'ingreso' && m.medioPago === 'efectivo')
      .reduce((acc, m) => acc + (Number(m.monto) || 0), 0)

    const ingresosBanco = movs
      .filter((m) => m.tipo === 'ingreso' && (m.medioPago === 'transferencia_cheque' || m.medioPago === 'cheque'))
      .reduce((acc, m) => acc + (Number(m.monto) || 0), 0)

    const operacionesEnBancoTotal = movs
      .filter(
        (m) =>
          m.subcategoria === 'banco' ||
          (m.concepto || '').toLowerCase().includes('banco') ||
          (m.concepto || '').toLowerCase().includes('valores a depositar') ||
          (m.concepto || '').toLowerCase().includes('transferencia')
      )
      .reduce((acc, m) => acc + (Number(m.monto) || 0), 0)

    const egresosEfectivo = movs
      .filter((m) => m.tipo === 'egreso' && m.medioPago === 'efectivo')
      .reduce((acc, m) => acc + (Number(m.monto) || 0), 0)

    const egresosBanco = movs
      .filter((m) => m.tipo === 'egreso' && (m.medioPago === 'transferencia_cheque' || m.medioPago === 'cheque'))
      .reduce((acc, m) => acc + (Number(m.monto) || 0), 0)

    const totalIngresos = ingresosEfectivo + ingresosBanco
    const totalEgresos = egresosEfectivo + egresosBanco

    const saldoInicialEf = Number(currentCaja.saldoInicial) || 0
    const saldoTeoricoEfectivo = saldoInicialEf + ingresosEfectivo - egresosEfectivo
    const saldoNetoBanco = ingresosBanco - egresosBanco

    // Recuento físico de billetes o manual
    let recuentoFisico = null
    const desglose = currentCaja.desgloseBilletes || {}
    const hasDesglose = Object.values(desglose).some((qty) => Number(qty) > 0)

    if (hasDesglose) {
      recuentoFisico = DENOMINACIONES_BILLETES.reduce((acc, b) => {
        const qty = Number(desglose[b.value]) || 0
        return acc + qty * b.value
      }, 0)
    } else if (currentCaja.recuentoManual !== null && currentCaja.recuentoManual !== undefined) {
      recuentoFisico = Number(currentCaja.recuentoManual)
    }

    const diferenciaCaja = recuentoFisico !== null ? recuentoFisico - saldoTeoricoEfectivo : null

    return {
      saldoInicialEf,
      ingresosEfectivo,
      ingresosBanco,
      operacionesEnBancoTotal,
      totalIngresos,
      egresosEfectivo,
      egresosBanco,
      totalEgresos,
      saldoTeoricoEfectivo,
      saldoNetoBanco,
      recuentoFisico,
      diferenciaCaja
    }
  }, [currentCaja])

  // Actualizar un campo de la jornada actual.
  // El registro se arma ANTES de llamar a setState (desde cajasDataRef), así siempre se programa el guardado.
  // Si el día todavía no existe, se parte de currentCaja para conservar el saldo inicial arrastrado del día anterior.
  const updateCurrentCaja = (field, value) => {
    if (avisarSiCerrada()) return
    const existing = cajasDataRef.current[selectedDate] || currentCaja
    commitDay(selectedDate, { ...existing, [field]: value })
  }

  // ===== Cierre de caja del día =====
  const cajaCerrada = !!currentCaja.cerrada

  // Si el día está cerrado, avisa y devuelve true para cortar la acción
  const avisarSiCerrada = () => {
    if (!cajaCerrada) return false
    showToast('🔒 La caja de este día está cerrada. Use "Reabrir caja" para modificarla.')
    return true
  }

  // Próximo día hábil (lunes a viernes) a partir de una fecha YYYY-MM-DD
  const proximoDiaHabil = (dateStr) => {
    const [y, m, d] = dateStr.split('-').map(Number)
    const dt = new Date(y, m - 1, d)
    do {
      dt.setDate(dt.getDate() + 1)
    } while (dt.getDay() === 0 || dt.getDay() === 6)
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
  }

  const handleCerrarCaja = async () => {
    if (cajaCerrada) return
    // El efectivo que pasa al día siguiente es el contado en el arqueo; si no hubo arqueo, el saldo teórico
    const saldoCierre = Number(
      (totals.recuentoFisico !== null ? totals.recuentoFisico : totals.saldoTeoricoEfectivo).toFixed(2)
    )
    const siguiente = proximoDiaHabil(selectedDate)

    const lineas = [
      `¿Cerrar la caja del ${formatDateDMY(selectedDate)}?`,
      '',
      `Saldo teórico (sistema): ${fmtMoney(totals.saldoTeoricoEfectivo)}`,
      `Recuento físico (arqueo): ${totals.recuentoFisico !== null ? fmtMoney(totals.recuentoFisico) : 'SIN ARQUEO'}`
    ]
    if (totals.diferenciaCaja !== null && Math.abs(totals.diferenciaCaja) >= 0.01) {
      lineas.push(`${totals.diferenciaCaja > 0 ? 'Sobrante' : 'Faltante'}: ${fmtMoney(Math.abs(totals.diferenciaCaja))}`)
    }
    if (totals.recuentoFisico === null) {
      lineas.push('', '⚠️ No se hizo el arqueo de efectivo. Se tomará el saldo teórico.')
    }
    lineas.push(
      '',
      `Saldo inicial del ${formatDateDMY(siguiente)}: ${fmtMoney(saldoCierre)}`,
      '',
      'El día quedará bloqueado (se puede reabrir si hace falta corregir algo).'
    )
    if (!window.confirm(lineas.join('\n'))) return

    const existing = cajasDataRef.current[selectedDate] || currentCaja
    const cerrado = {
      ...existing,
      cerrada: true,
      cerradaEn: new Date().toISOString(),
      cerradaPor: currentUser?.nombre || existing.responsable || 'Secretaría',
      saldoCierre
    }
    commitDay(selectedDate, cerrado)
    await flushSaveToSupabase(selectedDate, cerrado)

    // Si el día siguiente ya existe y está abierto, actualizar su saldo inicial con el saldo de cierre.
    // Si no existe, se arma solo a partir del saldo de cierre de este día.
    const nextRec = cajasDataRef.current[siguiente]
    if (nextRec && !nextRec.cerrada && Number(nextRec.saldoInicial) !== saldoCierre) {
      const actualizado = { ...nextRec, saldoInicial: saldoCierre }
      commitDay(siguiente, actualizado)
      await flushSaveToSupabase(siguiente, actualizado)
    }

    setSelectedDate(siguiente)
    showToast(`✅ Caja del ${formatDateDMY(selectedDate)} cerrada. Abierta la caja del ${formatDateDMY(siguiente)}.`)
  }

  const handleReabrirCaja = async () => {
    if (!cajaCerrada) return
    if (
      !window.confirm(
        `¿Reabrir la caja del ${formatDateDMY(selectedDate)}?\n\nSe podrá volver a modificar. Al terminar, ciérrela de nuevo para actualizar el saldo inicial del día siguiente.`
      )
    )
      return
    const existing = cajasDataRef.current[selectedDate] || currentCaja
    // eslint-disable-next-line no-unused-vars
    const { cerrada, cerradaEn, cerradaPor, saldoCierre, ...resto } = existing
    commitDay(selectedDate, resto)
    await flushSaveToSupabase(selectedDate, resto)
    showToast(`🔓 Caja del ${formatDateDMY(selectedDate)} reabierta.`)
  }

  // Navegación de días
  const changeDay = (offset) => {
    const parts = selectedDate.split('-')
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
    d.setDate(d.getDate() + offset)
    const year = d.getFullYear()
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    setSelectedDate(`${year}-${month}-${day}`)
  }

  const setToday = () => {
    const d = new Date()
    const year = d.getFullYear()
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    setSelectedDate(`${year}-${month}-${day}`)
  }

  // Listados de conceptos tomados DIRECTAMENTE de las Tablas Maestras (sin duplicados)
  const allIngresosConceptos = useMemo(() => {
    const list = maestros && maestros.ingresosTipos && maestros.ingresosTipos.length > 0
      ? maestros.ingresosTipos
      : CONCEPTOS_INGRESOS_FALLBACK
    return Array.from(new Set(list)).sort((a, b) => a.localeCompare(b, 'es'))
  }, [maestros])

  const allEgresosConceptos = useMemo(() => {
    const list = maestros && maestros.conceptosGastos && maestros.conceptosGastos.length > 0
      ? maestros.conceptosGastos
      : CONCEPTOS_EGRESOS_FALLBACK
    return Array.from(new Set(list)).sort((a, b) => a.localeCompare(b, 'es'))
  }, [maestros])

  // Abrir modal de nuevo movimiento
  const openNewModal = (tipo = 'ingreso', subcategoria = 'ordinario') => {
    if (avisarSiCerrada()) return
    setEditingMovId(null)
    setModalTipo(tipo)
    setModalSubcategoria(subcategoria)
    setModalConcepto('')
    setModalMedioPago(subcategoria === 'banco' ? 'transferencia_cheque' : 'efectivo')
    setModalMonto('')
    setModalComprobante('')
    setModalObservaciones('')

    setIsChequeEntry(false)
    setChequeNumero('')
    setChequeBanco(bancosList[0] || 'Banco de la Nación Argentina (BNA)')
    setChequeFechaCobro(selectedDate)
    setChequeEmisor('')
    setChequeFormato('FISICO')
    setChequeCuit('')

    setIsModalOpen(true)
  }

  // Abrir modal para editar
  const openEditModal = (mov) => {
    if (avisarSiCerrada()) return
    setEditingMovId(mov.id)
    setModalTipo(mov.tipo)
    setModalSubcategoria(mov.subcategoria || 'ordinario')
    setModalConcepto(mov.concepto)
    setModalMedioPago(mov.medioPago)
    setModalMonto(mov.monto)
    setModalComprobante(mov.comprobante || '')
    setModalObservaciones(mov.observaciones || '')

    setIsChequeEntry(!!mov.chequeDetails)
    if (mov.chequeDetails) {
      setChequeNumero(mov.chequeDetails.numero || '')
      setChequeBanco(mov.chequeDetails.banco || '')
      setChequeFechaCobro(mov.chequeDetails.fechaCobro || '')
      setChequeEmisor(mov.chequeDetails.emisor || '')
      setChequeFormato(mov.chequeDetails.formato || 'FISICO')
      setChequeCuit(mov.chequeDetails.cuit || '')
    }

    setIsModalOpen(true)
  }

  // Guardar movimiento (con alta automática en Cartera de Cheques si es cheque)
  const handleSaveMovimiento = async (e) => {
    e.preventDefault()
    if (!modalConcepto.trim() || !modalMonto || Number(modalMonto) <= 0) {
      alert('Por favor selecciona un concepto y especifica un monto válido mayor a 0.')
      return
    }

    const currentMovs = currentCaja.movimientos || []
    let updatedMovs = []

    let chequeDetails = null
    let linkedChequeMovId = null

    // Si se indicó que es cheque o el concepto es Valores a Depositar / Cheque
    if (isChequeEntry || modalMedioPago === 'cheque' || modalConcepto.toLowerCase().includes('valores a depositar')) {
      chequeDetails = {
        numero: chequeNumero.trim() || modalComprobante.trim() || `CHQ-${Date.now().toString().slice(-6)}`,
        banco: chequeBanco.trim() || 'Banco',
        fechaCobro: chequeFechaCobro || selectedDate,
        emisor: chequeEmisor.trim() || 'Cliente / Tercero',
        formato: chequeFormato,
        cuit: chequeCuit.trim()
      }

      // Si es un nuevo ingreso de cheque, registrarlo en la Cartera de Cheques global
      if (modalTipo === 'ingreso' && onRegistrarCheque && !editingMovId) {
        try {
          const createdMov = await onRegistrarCheque({
            fecha: selectedDate,
            concepto: modalConcepto,
            numero: chequeDetails.numero,
            banco: chequeDetails.banco,
            fechaCobro: chequeDetails.fechaCobro,
            emisor: chequeDetails.emisor,
            formato: chequeDetails.formato,
            monto: Number(modalMonto),
            observaciones: modalObservaciones
          })
          if (createdMov) linkedChequeMovId = createdMov.id
        } catch (err) {
          console.error('Error registrando en cartera de cheques:', err)
        }
      }
    }

    if (editingMovId) {
      updatedMovs = currentMovs.map((m) =>
        m.id === editingMovId
          ? {
              ...m,
              tipo: modalTipo,
              subcategoria: modalSubcategoria,
              concepto: modalConcepto.trim(),
              medioPago: isChequeEntry ? 'transferencia_cheque' : modalMedioPago,
              monto: Number(modalMonto),
              comprobante: modalComprobante.trim() || (chequeDetails ? `Cheque N° ${chequeDetails.numero}` : ''),
              observaciones: modalObservaciones.trim(),
              chequeDetails: chequeDetails || m.chequeDetails
            }
          : m
      )
      showToast('Movimiento actualizado.')
    } else {
      const newMov = {
        id: `mov-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
        tipo: modalTipo,
        subcategoria: modalSubcategoria,
        concepto: modalConcepto.trim(),
        medioPago: isChequeEntry ? 'transferencia_cheque' : modalMedioPago,
        monto: Number(modalMonto),
        comprobante: modalComprobante.trim() || (chequeDetails ? `Cheque N° ${chequeDetails.numero}` : ''),
        observaciones: modalObservaciones.trim(),
        chequeDetails,
        linkedChequeMovId
      }
      updatedMovs = [...currentMovs, newMov]

      if (isChequeEntry) {
        showToast(`✅ Cheque N° ${chequeDetails.numero} ingresado a Caja y AGREGADO a la Cartera de Cheques.`)
      } else {
        showToast('Movimiento añadido a la caja diaria.')
      }
    }

    updateCurrentCaja('movimientos', updatedMovs)
    setIsModalOpen(false)
  }

  // Eliminar movimiento
  const handleDeleteMovimiento = (id) => {
    if (avisarSiCerrada()) return
    if (!window.confirm('¿Deseas eliminar este movimiento de la caja diaria?')) return
    const updated = (currentCaja.movimientos || []).filter((m) => m.id !== id)
    updateCurrentCaja('movimientos', updated)
    showToast('Movimiento eliminado.')
  }

  // Abrir modal para depositar cheque de cartera
  const openDepositarModal = (cheque = null) => {
    if (avisarSiCerrada()) return
    setSelectedChequeToDeposit(cheque)
    setDepositoBancoDestino('Cta. Bco. 10551/45')
    setIsDepositarModalOpen(true)
  }

  // Confirmar depósito de cheque: lo registra en Caja Diaria y lo baja de la cartera de cheques
  const handleConfirmarDepositoCheque = async () => {
    if (!selectedChequeToDeposit) {
      alert('Por favor selecciona un cheque para depositar.')
      return
    }

    const chq = selectedChequeToDeposit
    const chqNro = chq.chequeRef || `Cheque ${chq.entidad}`
    const importe = Number(chq.importe || 0)

    // 1. Bajar el cheque de la cartera (marcarlo como Depositado) y confirmar que quedó guardado
    if (onDepositarCheque && chq.id) {
      let ok = false
      try {
        ok = (await onDepositarCheque(chq.id, selectedDate, depositoBancoDestino)) !== false
      } catch (err) {
        console.error('Error bajando cheque de cartera:', err)
      }
      if (!ok) {
        showToast('⚠️ El depósito NO se registró: el cheque sigue en cartera. Vuelva a intentarlo.')
        return
      }
    }

    // 2. Registrar el movimiento bancario en la Caja Diaria del día seleccionado
    const newBankMov = {
      id: `dep-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      tipo: 'ingreso',
      subcategoria: 'banco',
      concepto: 'Valores a Depositar',
      medioPago: 'transferencia_cheque',
      monto: importe,
      comprobante: `Depósito en ${depositoBancoDestino}`,
      observaciones: `Cheque de ${chq.entidad} depositado (${chqNro})`,
      depositedChequeId: chq.id
    }

    const currentMovs = currentCaja.movimientos || []
    updateCurrentCaja('movimientos', [...currentMovs, newBankMov])

    setIsDepositarModalOpen(false)
    setSelectedChequeToDeposit(null)
    showToast(`✅ Cheque por ${fmtMoney(importe)} DEPOSITADO en ${depositoBancoDestino} y bajado de Cartera.`)
  }

  // Importar movimientos del Libro Diario correspondientes al día seleccionado según Fecha Pago / Ref.
  const handleImportarDelLibro = () => {
    if (avisarSiCerrada()) return
    if (!movimientosGlobales || movimientosGlobales.length === 0) {
      alert('No hay movimientos cargados en el Libro Diario para importar.')
      return
    }

    const matched = movimientosGlobales.filter((m) => {
      let effectiveDate = ''
      if (m.fechaPago && typeof m.fechaPago === 'string' && m.fechaPago.trim() !== '') {
        const fp = m.fechaPago.trim()
        if (fp.includes('T')) {
          effectiveDate = fp.split('T')[0]
        } else if (fp.includes('/')) {
          const parts = fp.split('/')
          if (parts.length === 3) {
            // DD/MM/YYYY
            effectiveDate = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`
          } else {
            effectiveDate = fp
          }
        } else {
          effectiveDate = fp
        }
      } else {
        // Si no tiene fechaPago explícita, revisar si en chequeOperacion o detalle se especificó fecha de cobro/pago
        const ref = `${m.chequeOperacion || ''} ${m.detalle || ''}`
        const cobroMatch = ref.match(/(?:cobro|pago|fecha)[:\s]*([0-9]{4}-[0-9]{2}-[0-9]{2})/i)
        if (cobroMatch) {
          effectiveDate = cobroMatch[1]
        } else {
          const slashMatch = ref.match(/(?:cobro|pago|fecha)[:\s]*([0-9]{1,2})\/([0-9]{1,2})\/([0-9]{4})/i)
          if (slashMatch) {
            effectiveDate = `${slashMatch[3]}-${slashMatch[2].padStart(2, '0')}-${slashMatch[1].padStart(2, '0')}`
          } else if (m.fecha) {
            // Fallback a fecha de emisión solo si no hay fecha de pago
            effectiveDate = String(m.fecha).includes('T') ? String(m.fecha).split('T')[0] : String(m.fecha).trim()
          }
        }
      }
      return effectiveDate === selectedDate
    })

    if (matched.length === 0) {
      alert(`No se encontraron movimientos registrados en el Libro Diario con Fecha de Pago/Ref para la fecha ${formatDateDMY(selectedDate)}.`)
      return
    }

    const currentMovs = currentCaja.movimientos || []
    const newItems = []

    matched.forEach((m) => {
      const isIngreso = m.rubro === 'INGRESOS' || (m.ingresosS && Number(m.ingresosS) > 0) || (m.total && Number(m.total) > 0)
      const isEfectivo = !m.chequeOperacion || m.chequeOperacion.toLowerCase().includes('efectivo') || m.chequeOperacion === ''
      const isBanco =
        (m.chequeOperacion && !isEfectivo) ||
        (m.empresaConcepto || '').toLowerCase().includes('banco') ||
        (m.empresaConcepto || '').toLowerCase().includes('transferencia')

      let monto = 0
      if (m.rubro === 'MÉDICO') {
        monto = Number(m.netoPagadoMed || m.pagosMed || 0)
      } else if (isIngreso) {
        monto = Number(m.total || m.ingresosS || 0)
      } else {
        monto = Number(m.pagosS || 0)
      }

      if (monto > 0) {
        newItems.push({
          id: `imp-${m.id || Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          tipo: isIngreso ? 'ingreso' : 'egreso',
          subcategoria: isBanco ? 'banco' : 'ordinario',
          concepto: m.empresaConcepto || m.rubro || 'Movimiento Libro',
          medioPago: isEfectivo ? 'efectivo' : 'transferencia_cheque',
          monto: monto,
          comprobante: m.facturaNro || m.chequeOperacion || '',
          observaciones: m.detalle || m.observaciones || ''
        })
      }
    })

    if (newItems.length === 0) {
      alert('No se encontraron importes válidos para importar.')
      return
    }

    updateCurrentCaja('movimientos', [...currentMovs, ...newItems])
    showToast(`Se importaron ${newItems.length} movimientos desde el Libro Diario.`)
  }

  // Abrir modal de arqueo
  const openArqueoModal = () => {
    if (avisarSiCerrada()) return
    setBilletesTemp(currentCaja.desgloseBilletes || {})
    setRecuentoDirectoInput(
      currentCaja.recuentoManual !== null && currentCaja.recuentoManual !== undefined
        ? String(currentCaja.recuentoManual)
        : ''
    )
    setIsArqueoModalOpen(true)
  }

  // Guardar arqueo
  const handleSaveArqueo = () => {
    const hasBilletes = Object.values(billetesTemp).some((q) => Number(q) > 0)
    // Si el día todavía no tiene registro, se parte de currentCaja (conserva el saldo inicial arrastrado)
    const existing = cajasDataRef.current[selectedDate] || currentCaja

    if (hasBilletes) {
      const calcTotal = DENOMINACIONES_BILLETES.reduce((acc, b) => {
        const qty = Number(billetesTemp[b.value]) || 0
        return acc + qty * b.value
      }, 0)
      commitDay(selectedDate, { ...existing, desgloseBilletes: billetesTemp, recuentoManual: calcTotal })
    } else if (recuentoDirectoInput !== '') {
      commitDay(selectedDate, { ...existing, desgloseBilletes: {}, recuentoManual: Number(recuentoDirectoInput) })
    } else {
      commitDay(selectedDate, { ...existing, desgloseBilletes: {}, recuentoManual: null })
    }

    setIsArqueoModalOpen(false)
    showToast('Arqueo de caja actualizado y sincronizado en la nube.')
  }

  // Exportar a Excel
  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new()
    const wsData = []

    wsData.push(['', '', 'Planilla de caja Diaria Secretaría', '', '', '', '', '', '', '', '', '', '', ''])
    wsData.push([])
    wsData.push(['', '', 'SALDO INICIAL DE CAJA', '', '', totals.saldoInicialEf, '', '', '', '', '', '', '', ''])
    wsData.push([])
    wsData.push(['', '', '', '', '', '', '.', 'Fecha', formatDateDMY(selectedDate), '', '', '', '', ''])
    wsData.push([])
    wsData.push(['INGRESOS', '', 'EFECTIVO', '', 'TRANSF/CHEQUES', '', 'EGRESOS', '', '', 'EFECTIVO', '', 'TRANSF/CHEQUES', '', ''])

    const ordIngresos = (currentCaja.movimientos || []).filter((m) => m.tipo === 'ingreso' && m.subcategoria !== 'banco')
    const bancoIngresos = (currentCaja.movimientos || []).filter((m) => m.tipo === 'ingreso' && m.subcategoria === 'banco')
    const egresosList = (currentCaja.movimientos || []).filter((m) => m.tipo === 'egreso')

    const maxOrd = Math.max(ordIngresos.length, Math.floor(egresosList.length / 2), 5)
    for (let i = 0; i < maxOrd; i++) {
      const ing = ordIngresos[i]
      const egr = egresosList[i]
      wsData.push([
        ing ? ing.concepto : '',
        '',
        ing && ing.medioPago === 'efectivo' ? ing.monto : '',
        '',
        ing && (ing.medioPago === 'transferencia_cheque' || ing.medioPago === 'cheque') ? ing.monto : '',
        '',
        egr ? egr.concepto : '',
        '',
        '',
        egr && egr.medioPago === 'efectivo' ? egr.monto : '',
        '',
        egr && (egr.medioPago === 'transferencia_cheque' || egr.medioPago === 'cheque') ? egr.monto : '',
        '',
        ''
      ])
    }

    wsData.push([
      'OPERACIONES EN BANCO',
      '',
      '',
      '',
      '',
      '',
      egresosList[maxOrd] ? egresosList[maxOrd].concepto : '',
      '',
      '',
      egresosList[maxOrd] && egresosList[maxOrd].medioPago === 'efectivo' ? egresosList[maxOrd].monto : '',
      '',
      egresosList[maxOrd] && (egresosList[maxOrd].medioPago === 'transferencia_cheque' || egresosList[maxOrd].medioPago === 'cheque') ? egresosList[maxOrd].monto : '',
      '',
      ''
    ])

    const maxBanco = Math.max(bancoIngresos.length, egresosList.length - maxOrd - 1, 4)
    for (let i = 0; i < maxBanco; i++) {
      const bIng = bancoIngresos[i]
      const egrIndex = maxOrd + 1 + i
      const egr = egresosList[egrIndex]
      wsData.push([
        bIng ? (bIng.comprobante ? `${bIng.concepto} (${bIng.comprobante})` : bIng.concepto) : '',
        '',
        bIng && bIng.medioPago === 'efectivo' ? bIng.monto : '',
        '',
        bIng && (bIng.medioPago === 'transferencia_cheque' || bIng.medioPago === 'cheque') ? bIng.monto : '',
        '',
        egr ? egr.concepto : '',
        '',
        '',
        egr && egr.medioPago === 'efectivo' ? egr.monto : '',
        '',
        egr && (egr.medioPago === 'transferencia_cheque' || egr.medioPago === 'cheque') ? egr.monto : '',
        '',
        ''
      ])
    }

    wsData.push([])
    wsData.push(['', '', 'Total de Ingresos', '', '', totals.ingresosEfectivo, '', totals.ingresosBanco, '', totals.diferenciaCaja !== null ? totals.diferenciaCaja : 0, '', '', '', ''])
    wsData.push([])
    wsData.push(['', '', 'Total de Egresos', '', '', totals.egresosEfectivo, '', totals.egresosBanco, '', '', '', '', '', ''])
    wsData.push(['', '', '', '', '', '', '', '', '', 'Recuento', '', totals.recuentoFisico !== null ? totals.recuentoFisico : totals.saldoTeoricoEfectivo, '', ''])
    wsData.push(['', '', '', '', '', '', '', totals.saldoTeoricoEfectivo, '', '', '', '', '', ''])
    wsData.push([])
    wsData.push(['', '', '', '', '', '', '', `Firma del responsable de caja: ${currentCaja.responsable || 'Secretaría'}`])

    const ws = XLSX.utils.aoa_to_sheet(wsData)
    ws['!cols'] = [
      { wch: 30 },
      { wch: 4 },
      { wch: 18 },
      { wch: 4 },
      { wch: 20 },
      { wch: 4 },
      { wch: 30 },
      { wch: 16 },
      { wch: 4 },
      { wch: 18 },
      { wch: 4 },
      { wch: 20 },
      { wch: 4 }
    ]

    XLSX.utils.book_append_sheet(wb, ws, 'Caja Diaria')
    XLSX.writeFile(wb, `Caja_Diaria_${formatDateDMY(selectedDate).replace(/\//g, '-')}.xlsx`)
    showToast('Planilla Excel descargada exitosamente.')
  }

  const ingresosOrdinarios = useMemo(() => {
    return (currentCaja.movimientos || []).filter((m) => m.tipo === 'ingreso' && m.subcategoria !== 'banco')
  }, [currentCaja.movimientos])

  const operacionesBanco = useMemo(() => {
    return (currentCaja.movimientos || []).filter((m) => m.tipo === 'ingreso' && m.subcategoria === 'banco')
  }, [currentCaja.movimientos])

  const egresosList = useMemo(() => {
    return (currentCaja.movimientos || []).filter((m) => m.tipo === 'egreso')
  }, [currentCaja.movimientos])

  return (
    <div className="flex-1 overflow-y-auto p-3 sm:p-5 md:p-6 space-y-6 text-slate-100 bg-slate-950 print:p-0 print:bg-white print:text-black">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 bg-emerald-600 text-white px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2.5 animate-bounce print:hidden">
          <CheckCircle2 className="w-5 h-5 text-white" />
          <span className="text-sm font-semibold">{toastMessage}</span>
        </div>
      )}

      {/* HEADER CONTROLS (Oculto en impresión) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-900/90 border border-slate-800 p-4 rounded-2xl shadow-xl backdrop-blur-md print:hidden">
        {/* Título y Selector de Fecha */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400">
            <Receipt className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg md:text-xl font-bold text-white flex flex-wrap items-center gap-2">
              Planilla de Caja Diaria
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-600/20 text-blue-400 border border-blue-500/30">
                Secretaría
              </span>
              <span
                className={`text-[11px] px-2.5 py-0.5 rounded-full flex items-center gap-1.5 border font-medium ${
                  syncStatus === 'syncing'
                    ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                    : syncStatus === 'saved'
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : syncStatus === 'error'
                    ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                    : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}
                title="Sincronización en tiempo real compartida entre todas las PCs"
              >
                {syncStatus === 'syncing' ? (
                  <>
                    <RefreshCw className="w-3 h-3 animate-spin text-amber-400" />
                    <span>Guardando en nube...</span>
                  </>
                ) : syncStatus === 'saved' ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>Sincronizado en la nube</span>
                  </>
                ) : syncStatus === 'error' ? (
                  <>
                    <AlertTriangle className="w-3 h-3 text-rose-400" />
                    <span>Error al sincronizar</span>
                  </>
                ) : (
                  <>
                    <Cloud className="w-3 h-3 text-blue-400" />
                    <span>Nube activa</span>
                  </>
                )}
              </span>
            </h1>
            <p className="text-xs text-slate-400">Control de ingresos, operaciones en banco, cheques, egresos y arqueo</p>
          </div>
        </div>

        {/* Date Navigator */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-800/90 rounded-xl p-1 border border-slate-700">
            <button
              onClick={() => changeDay(-1)}
              title="Día anterior"
              className="p-1.5 rounded-lg hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-transparent border-none text-xs sm:text-sm font-semibold text-white px-2.5 py-1 focus:outline-none cursor-pointer"
            />
            <button
              onClick={() => changeDay(1)}
              title="Día siguiente"
              className="p-1.5 rounded-lg hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            onClick={setToday}
            className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-blue-400 border border-slate-700 transition cursor-pointer"
          >
            Hoy
          </button>

          {/* Botón Sincronizar con la Nube */}
          <button
            onClick={() => {
              loadCajasFromSupabase()
              showToast('Caja diaria sincronizada desde la nube.')
            }}
            title={`Recargar y sincronizar con la nube ahora (Última: ${lastSyncTime})`}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin text-amber-400' : ''}`} />
            <span>Sincronizar {lastSyncTime && <span className="opacity-60 text-[10px]">({lastSyncTime})</span>}</span>
          </button>

          {/* Botón Depositar Cheque de Cartera */}
          <button
            onClick={() => openDepositarModal()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 transition cursor-pointer"
            title="Depositar cheques recibidos en cartera y bajarlos"
          >
            <ArrowDownCircle className="w-3.5 h-3.5" />
            <span>Depositar Cheques ({chequesDisponibles.length})</span>
          </button>

          {/* Botones de acción */}
          <button
            onClick={handleImportarDelLibro}
            title="Sincronizar y traer movimientos cargados hoy en el Libro Diario"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Traer del Libro</span>
          </button>

          <button
            onClick={handleExportExcel}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 transition cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>

          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 transition cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir</span>
          </button>
        </div>
      </div>

      {/* CABECERA OFICIAL PARA IMPRESIÓN (Visible solo en Print) */}
      <div className="hidden print:block mb-4 border-b-2 border-black pb-3">
        <div className="flex justify-between items-center">
          <div>
            <h1 className="text-xl font-bold uppercase tracking-wide">Planilla de Caja Diaria Secretaría</h1>
            <p className="text-xs text-gray-700">Gremio / Institución - Control de Arqueo y Movimientos</p>
          </div>
          <div className="text-right">
            <p className="text-sm font-bold">Fecha: {formatDateDMY(selectedDate)}</p>
            <p className="text-xs text-gray-700">Responsable: {currentCaja.responsable || 'Secretaría'}</p>
          </div>
        </div>
        <div className="mt-2 text-sm">
          <span className="font-bold">SALDO INICIAL DE CAJA EFECTIVO: </span>
          <span>{fmtMoney(totals.saldoInicialEf)}</span>
        </div>
      </div>

      {/* SALDO INICIAL (barra a lo ancho, arriba de las tarjetas) */}
      <div className="bg-slate-900/90 border border-amber-500/30 px-4 py-3 rounded-2xl flex flex-col sm:flex-row sm:items-center gap-3 print:hidden">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400">
            <Wallet className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-200 uppercase tracking-wider">Saldo Inicial en Efectivo</p>
            <p className="text-[10px] text-slate-500">Apertura en efectivo físico del día</p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-1 sm:max-w-md">
          <span className="text-lg font-black text-slate-400">$</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            value={saldoInicialTxt ?? (Number(currentCaja.saldoInicial) ? String(currentCaja.saldoInicial) : '')}
            onFocus={() => setSaldoInicialTxt(Number(currentCaja.saldoInicial) ? String(currentCaja.saldoInicial) : '')}
            onChange={(e) => {
              setSaldoInicialTxt(e.target.value)
              updateCurrentCaja('saldoInicial', e.target.value === '' ? 0 : Number(e.target.value))
            }}
            onBlur={() => {
              setSaldoInicialTxt(null)
              flushSaveToSupabase(selectedDate)
            }}
            readOnly={cajaCerrada}
            placeholder="0,00"
            className="text-xl font-black text-white bg-slate-950/60 border border-slate-700/60 rounded-lg px-3 py-1.5 w-full focus:outline-none focus:border-amber-500 transition"
          />
          <button
            type="button"
            disabled={cajaCerrada}
            onClick={() => {
              flushSaveToSupabase(selectedDate)
              showToast(`✅ Saldo Inicial (${fmtMoney(currentCaja.saldoInicial)}) guardado y sincronizado en la nube.`)
            }}
            title="Guardar saldo inicial en la nube ahora para que lo vean todas las PCs"
            className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-bold cursor-pointer transition whitespace-nowrap shadow-sm"
          >
            Guardar
          </button>
        </div>

        <div className="flex items-center gap-3 sm:ml-auto text-[11px]">
          <span className="text-slate-400">
            = <strong className="text-amber-300">{fmtMoney(currentCaja.saldoInicial)}</strong>
          </span>
          {syncStatus === 'syncing' && (
            <span className="text-amber-400 flex items-center gap-1 font-medium">
              <RefreshCw className="w-3 h-3 animate-spin" /> Guardando...
            </span>
          )}
          {syncStatus === 'saved' && (
            <span className="text-emerald-400 flex items-center gap-1 font-medium">
              <Check className="w-3 h-3" /> En la nube
            </span>
          )}
        </div>
      </div>

      {/* KPI METRICS CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 print:hidden">
        {/* Total Ingresos */}
        <div className="bg-slate-900/90 border border-slate-800 p-3.5 rounded-2xl relative overflow-hidden group hover:border-slate-700 transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Ingresos del Día</span>
            <div className="p-1.5 rounded-xl bg-emerald-500/10 text-emerald-400">
              <TrendingUp className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-lg md:text-xl font-black text-emerald-400 mt-2">{fmtMoney(totals.totalIngresos)}</p>
          <div className="flex justify-between text-[10px] text-slate-400 mt-1">
            <span>Ef: {fmtMoney(totals.ingresosEfectivo)}</span>
            <span>Bco: {fmtMoney(totals.ingresosBanco)}</span>
          </div>
        </div>

        {/* OPERACIONES EN BANCO & CHEQUES (DESTACADO) */}
        <div className="bg-slate-900/90 border border-indigo-500/30 p-3.5 rounded-2xl relative overflow-hidden group hover:border-indigo-500/50 transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-indigo-300 uppercase tracking-wider">Operaciones Banco</span>
            <div className="p-1.5 rounded-xl bg-indigo-500/20 text-indigo-400">
              <Landmark className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-lg md:text-xl font-black text-indigo-300 mt-2">{fmtMoney(totals.operacionesEnBancoTotal)}</p>
          <div className="flex justify-between text-[10px] text-slate-400 mt-1">
            <span>Transf & Valores</span>
            <button
              onClick={() => openDepositarModal()}
              className="text-amber-400 hover:text-amber-300 font-bold underline cursor-pointer"
            >
              Depositar Chq
            </button>
          </div>
        </div>

        {/* Total Egresos */}
        <div className="bg-slate-900/90 border border-slate-800 p-3.5 rounded-2xl relative overflow-hidden group hover:border-slate-700 transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Egresos del Día</span>
            <div className="p-1.5 rounded-xl bg-rose-500/10 text-rose-400">
              <TrendingDown className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-lg md:text-xl font-black text-rose-400 mt-2">{fmtMoney(totals.totalEgresos)}</p>
          <div className="flex justify-between text-[10px] text-slate-400 mt-1">
            <span>Ef: {fmtMoney(totals.egresosEfectivo)}</span>
            <span>Bco: {fmtMoney(totals.egresosBanco)}</span>
          </div>
        </div>

        {/* Saldo Teórico en Efectivo */}
        <div className="bg-slate-900/90 border border-blue-500/30 p-3.5 rounded-2xl relative overflow-hidden shadow-lg shadow-blue-500/5 group hover:border-blue-500/50 transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-blue-300 uppercase tracking-wider">Saldo Teórico Ef.</span>
            <div className="p-1.5 rounded-xl bg-blue-500/20 text-blue-400">
              <DollarSign className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-lg md:text-xl font-black text-white mt-2">{fmtMoney(totals.saldoTeoricoEfectivo)}</p>
          <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1">
            <span>Inicial + Ing.Ef - Egr.Ef</span>
            <button
              onClick={openArqueoModal}
              className="text-blue-400 hover:text-blue-300 font-bold underline cursor-pointer"
            >
              Arqueo
            </button>
          </div>
        </div>
      </div>

      {/* PANEL DE ARQUEO Y CUADRE DE CAJA */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl print:border print:border-gray-300 print:bg-white print:p-3 print:mb-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3 print:border-gray-300">
          <div className="flex items-center gap-2.5">
            <Calculator className="w-5 h-5 text-amber-400 print:hidden" />
            <h2 className="text-sm md:text-base font-bold text-white print:text-black">
              Arqueo de Efectivo y Cierre de Caja
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {!cajaCerrada ? (
              <>
                <button
                  onClick={openArqueoModal}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 transition cursor-pointer"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Desglose por Billetes</span>
                </button>
                <button
                  onClick={handleCerrarCaja}
                  title="Cerrar la caja de este día y pasar el saldo al día siguiente"
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/30 transition cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Cerrar Caja del Día</span>
                </button>
              </>
            ) : (
              <>
                <span className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                  <Lock className="w-3.5 h-3.5" />
                  Caja cerrada
                </span>
                <button
                  onClick={handleReabrirCaja}
                  title="Reabrir la caja para corregir movimientos"
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Reabrir caja</span>
                </button>
              </>
            )}
          </div>
        </div>

        {cajaCerrada ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200 print:border-gray-300 print:bg-white print:text-black">
            <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 print:hidden" />
            <span>
              Caja cerrada
              {currentCaja.cerradaEn ? ` el ${new Date(currentCaja.cerradaEn).toLocaleString('es-AR')}` : ''}
              {currentCaja.cerradaPor ? ` por ${currentCaja.cerradaPor}` : ''}. Saldo de cierre en efectivo:{' '}
              <strong>{fmtMoney(currentCaja.saldoCierre)}</strong> (pasa como saldo inicial del día siguiente).
            </span>
          </div>
        ) : (
          <p className="mt-3 text-[11px] text-slate-400 print:hidden">
            Al terminar el día: hacé el arqueo (Desglose por Billetes) y presioná <strong className="text-emerald-300">Cerrar Caja del Día</strong>.
            El efectivo contado pasa como saldo inicial del próximo día hábil.
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4 text-center">
          <div className="bg-slate-950/60 p-3.5 rounded-xl border border-slate-800 print:border-gray-200 print:bg-gray-50">
            <span className="text-xs text-slate-400 uppercase font-semibold print:text-gray-600">Saldo Teórico (Sistema)</span>
            <p className="text-lg md:text-xl font-bold text-white mt-1 print:text-black">
              {fmtMoney(totals.saldoTeoricoEfectivo)}
            </p>
          </div>

          <div className="bg-slate-950/60 p-3.5 rounded-xl border border-slate-800 print:border-gray-200 print:bg-gray-50">
            <span className="text-xs text-slate-400 uppercase font-semibold print:text-gray-600">Recuento Físico (Arqueo)</span>
            <p className="text-lg md:text-xl font-bold text-amber-400 mt-1 print:text-black">
              {totals.recuentoFisico !== null ? fmtMoney(totals.recuentoFisico) : 'Sin arqueo'}
            </p>
          </div>

          <div
            className={`p-3.5 rounded-xl border ${
              totals.diferenciaCaja === null
                ? 'bg-slate-950/60 border-slate-800 text-slate-400 print:bg-gray-50 print:border-gray-200'
                : totals.diferenciaCaja === 0
                ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-400 print:bg-emerald-50 print:border-emerald-300'
                : totals.diferenciaCaja > 0
                ? 'bg-blue-950/30 border-blue-500/40 text-blue-400 print:bg-blue-50 print:border-blue-300'
                : 'bg-rose-950/30 border-rose-500/40 text-rose-400 print:bg-rose-50 print:border-rose-300'
            }`}
          >
            <span className="text-xs uppercase font-semibold">
              {totals.diferenciaCaja === null
                ? 'Diferencia de Caja'
                : totals.diferenciaCaja === 0
                ? 'Caja Cuadrada'
                : totals.diferenciaCaja > 0
                ? 'Sobrante en Caja'
                : 'Faltante en Caja'}
            </span>
            <p className="text-lg md:text-xl font-bold mt-1">
              {totals.diferenciaCaja !== null ? fmtMoney(totals.diferenciaCaja) : '$ 0,00'}
            </p>
          </div>
        </div>
      </div>

      {/* TABLAS BIMODALES: INGRESOS (+ OPERACIONES EN BANCO & CHEQUES) & EGRESOS */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 print:grid-cols-2 print:gap-4">
        {/* ================= COLUMNA IZQUIERDA: INGRESOS & BANCO ================= */}
        <div className="space-y-6">
          {/* SECCIÓN 1: INGRESOS HABITUALES */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl flex flex-col print:border print:border-gray-400 print:bg-white">
            <div className="p-4 bg-slate-850 border-b border-slate-800 flex items-center justify-between print:bg-gray-100 print:border-gray-400 print:p-2">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                <h3 className="font-bold text-white text-sm md:text-base uppercase tracking-wider print:text-black">
                  INGRESOS DE CAJA
                </h3>
              </div>
              <button
                onClick={() => openNewModal('ingreso', 'ordinario')}
                className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/30 transition cursor-pointer print:hidden"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>Nuevo Ingreso</span>
              </button>
            </div>

            <div className="flex-1 overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-950/80 text-slate-400 uppercase text-[11px] font-semibold border-b border-slate-800 print:bg-gray-200 print:text-black print:border-gray-400">
                  <tr>
                    <th className="py-2.5 px-3">Concepto / Detalle</th>
                    <th className="py-2.5 px-3 text-right">Efectivo</th>
                    <th className="py-2.5 px-3 text-right">Transf / Cheques</th>
                    <th className="py-2.5 px-2 text-center w-16 print:hidden">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 print:divide-gray-300">
                  {ingresosOrdinarios.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500 italic print:text-gray-500">
                        No se registraron ingresos de caja ordinarios.
                      </td>
                    </tr>
                  ) : (
                    ingresosOrdinarios.map((mov) => (
                      <tr key={mov.id} className="hover:bg-slate-800/40 transition print:hover:bg-transparent">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-200 print:text-black flex items-center gap-1.5">
                            {mov.chequeDetails && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-mono">
                                CHEQUE
                              </span>
                            )}
                            {mov.concepto}
                          </div>
                          {(mov.comprobante || mov.observaciones) && (
                            <div className="text-[11px] text-slate-400 print:text-gray-600">
                              {[mov.comprobante, mov.observaciones].filter(Boolean).join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium text-emerald-400 print:text-black">
                          {mov.medioPago === 'efectivo' ? fmtMoney(mov.monto) : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium text-blue-400 print:text-black">
                          {mov.medioPago === 'transferencia_cheque' || mov.medioPago === 'cheque'
                            ? fmtMoney(mov.monto)
                            : '-'}
                        </td>
                        <td className="py-2.5 px-2 text-center print:hidden">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={() => openEditModal(mov)}
                              title="Editar"
                              className="p-1 rounded text-slate-400 hover:text-blue-400 hover:bg-slate-800 transition cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteMovimiento(mov.id)}
                              title="Eliminar"
                              className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* SECCIÓN 2: OPERACIONES EN BANCO & VALORES A DEPOSITAR (SEPARADA Y DESTACADA) */}
          <div className="bg-slate-900/90 border border-indigo-500/40 rounded-2xl overflow-hidden shadow-xl flex flex-col print:border print:border-gray-400 print:bg-white">
            <div className="p-4 bg-indigo-950/40 border-b border-indigo-500/30 flex items-center justify-between print:bg-gray-100 print:border-gray-400 print:p-2">
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-indigo-400" />
                <h3 className="font-bold text-indigo-200 text-sm md:text-base uppercase tracking-wider print:text-black">
                  OPERACIONES EN BANCO & VALORES A DEPOSITAR
                </h3>
              </div>
              <div className="flex items-center gap-2 print:hidden">
                <button
                  onClick={() => openDepositarModal()}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 transition cursor-pointer"
                  title="Depositar cheques recibidos y bajarlos de cartera"
                >
                  <ArrowDownCircle className="w-3.5 h-3.5" />
                  <span>Depositar Cheque ({chequesDisponibles.length})</span>
                </button>
                <button
                  onClick={() => openNewModal('ingreso', 'banco')}
                  className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 transition cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>+ Op. Banco</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-950/80 text-slate-400 uppercase text-[11px] font-semibold border-b border-slate-800 print:bg-gray-200 print:text-black print:border-gray-400">
                  <tr>
                    <th className="py-2.5 px-3">Operación / Transferencia</th>
                    <th className="py-2.5 px-3 text-right">Efectivo / Cheque</th>
                    <th className="py-2.5 px-3 text-right">Transf. Bancaria</th>
                    <th className="py-2.5 px-2 text-center w-16 print:hidden">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 print:divide-gray-300">
                  {operacionesBanco.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500 italic print:text-gray-500">
                        No se registraron operaciones en banco ni valores a depositar hoy.
                      </td>
                    </tr>
                  ) : (
                    operacionesBanco.map((mov) => (
                      <tr key={mov.id} className="hover:bg-slate-800/40 transition print:hover:bg-transparent">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-200 print:text-black flex items-center gap-1.5">
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-mono">
                              BANCO
                            </span>
                            {mov.concepto}
                          </div>
                          {(mov.comprobante || mov.observaciones) && (
                            <div className="text-[11px] text-slate-400 print:text-gray-600">
                              {[mov.comprobante, mov.observaciones].filter(Boolean).join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium text-emerald-400 print:text-black">
                          {mov.medioPago === 'efectivo' ? fmtMoney(mov.monto) : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium text-indigo-400 print:text-black">
                          {mov.medioPago === 'transferencia_cheque' || mov.medioPago === 'cheque'
                            ? fmtMoney(mov.monto)
                            : '-'}
                        </td>
                        <td className="py-2.5 px-2 text-center print:hidden">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={() => openEditModal(mov)}
                              title="Editar"
                              className="p-1 rounded text-slate-400 hover:text-blue-400 hover:bg-slate-800 transition cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteMovimiento(mov.id)}
                              title="Eliminar"
                              className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-slate-950 font-bold border-t-2 border-slate-800 print:bg-gray-200 print:border-gray-400">
                  <tr>
                    <td className="py-3 px-3 text-slate-300 print:text-black">TOTAL INGRESOS (+ BANCO)</td>
                    <td className="py-3 px-3 text-right text-emerald-400 print:text-black">
                      {fmtMoney(totals.ingresosEfectivo)}
                    </td>
                    <td className="py-3 px-3 text-right text-blue-400 print:text-black">
                      {fmtMoney(totals.ingresosBanco)}
                    </td>
                    <td className="print:hidden"></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>

        {/* ================= COLUMNA DERECHA: EGRESOS ================= */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl flex flex-col print:border print:border-gray-400 print:bg-white">
          <div className="p-4 bg-slate-850 border-b border-slate-800 flex items-center justify-between print:bg-gray-100 print:border-gray-400 print:p-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
              <h3 className="font-bold text-white text-sm md:text-base uppercase tracking-wider print:text-black">
                EGRESOS DEL DÍA
              </h3>
            </div>
            <button
              onClick={() => openNewModal('egreso', 'ordinario')}
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/30 transition cursor-pointer print:hidden"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Nuevo Egreso</span>
            </button>
          </div>

          <div className="flex-1 overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-950/80 text-slate-400 uppercase text-[11px] font-semibold border-b border-slate-800 print:bg-gray-200 print:text-black print:border-gray-400">
                <tr>
                  <th className="py-2.5 px-3">Concepto / Detalle</th>
                  <th className="py-2.5 px-3 text-right">Efectivo</th>
                  <th className="py-2.5 px-3 text-right">Transf / Cheques</th>
                  <th className="py-2.5 px-2 text-center w-16 print:hidden">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 print:divide-gray-300">
                {egresosList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500 italic print:text-gray-500">
                      No se registraron egresos en esta fecha.
                    </td>
                  </tr>
                ) : (
                  egresosList.map((mov) => (
                    <tr key={mov.id} className="hover:bg-slate-800/40 transition print:hover:bg-transparent">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-200 print:text-black">{mov.concepto}</div>
                        {(mov.comprobante || mov.observaciones) && (
                          <div className="text-[11px] text-slate-400 print:text-gray-600">
                            {[mov.comprobante, mov.observaciones].filter(Boolean).join(' • ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-medium text-rose-400 print:text-black">
                        {mov.medioPago === 'efectivo' ? fmtMoney(mov.monto) : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-medium text-amber-400 print:text-black">
                        {mov.medioPago === 'transferencia_cheque' || mov.medioPago === 'cheque'
                          ? fmtMoney(mov.monto)
                          : '-'}
                      </td>
                      <td className="py-2.5 px-2 text-center print:hidden">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => openEditModal(mov)}
                            title="Editar"
                            className="p-1 rounded text-slate-400 hover:text-blue-400 hover:bg-slate-800 transition cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteMovimiento(mov.id)}
                            title="Eliminar"
                            className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="bg-slate-950 font-bold border-t-2 border-slate-800 print:bg-gray-200 print:border-gray-400">
                <tr>
                  <td className="py-3 px-3 text-slate-300 print:text-black">TOTAL EGRESOS</td>
                  <td className="py-3 px-3 text-right text-rose-400 print:text-black">
                    {fmtMoney(totals.egresosEfectivo)}
                  </td>
                  <td className="py-3 px-3 text-right text-amber-400 print:text-black">
                    {fmtMoney(totals.egresosBanco)}
                  </td>
                  <td className="print:hidden"></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>

      {/* PIE DE PLANILLA: RESPONSABLE & FIRMA */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl flex flex-col md:flex-row items-center justify-between gap-4 print:border-none print:bg-transparent print:p-0 print:mt-12">
        <div className="w-full md:w-1/2 space-y-2 print:hidden">
          <label className="text-xs font-semibold text-slate-400">Responsable / Operador de Caja:</label>
          <input
            type="text"
            value={currentCaja.responsable || ''}
            onChange={(e) => updateCurrentCaja('responsable', e.target.value)}
            onBlur={() => flushSaveToSupabase(selectedDate)}
            readOnly={cajaCerrada}
            placeholder="Nombre y apellido del responsable"
            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="w-full md:w-1/2 text-center md:text-right border-t md:border-t-0 md:border-l border-slate-800 pt-4 md:pt-0 md:pl-6 print:border-none print:w-full">
          <div className="inline-block text-center pt-8 border-t border-slate-600 print:border-black min-w-64">
            <p className="text-xs text-slate-400 print:text-black font-semibold">
              Firma del responsable de caja
            </p>
            <p className="text-[11px] text-slate-500 print:text-gray-700">
              {currentCaja.responsable || 'Secretaría General / Administración'}
            </p>
          </div>
        </div>
      </div>

      {/* ================= MODAL DE MOVIMIENTO (NUEVO / EDITAR CON SOPORTE DE CHEQUE) ================= */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-4 bg-slate-850 border-b border-slate-700 flex items-center justify-between">
              <h3 className="font-bold text-white text-base flex items-center gap-2">
                {modalSubcategoria === 'banco' ? (
                  <Landmark className="w-5 h-5 text-indigo-400" />
                ) : modalTipo === 'ingreso' ? (
                  <TrendingUp className="w-5 h-5 text-emerald-400" />
                ) : (
                  <TrendingDown className="w-5 h-5 text-rose-400" />
                )}
                {editingMovId
                  ? 'Editar Movimiento'
                  : modalSubcategoria === 'banco'
                  ? 'Cargar Operación en Banco / Valores'
                  : `Nuevo ${modalTipo === 'ingreso' ? 'Ingreso' : 'Egreso'}`}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form ref={pasosMovCaja.contenedorRef} noValidate onSubmit={pasosMovCaja.onSubmitPasos(handleSaveMovimiento)} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto custom-scrollbar">
              <IndicadorPasos pasos={TITULOS_PASOS_MOV_CAJA} paso={pasosMovCaja.paso} onIr={pasosMovCaja.irA} className="pb-3 border-b border-slate-800" />
              <Paso n={0} paso={pasosMovCaja.paso}>
              {/* Selector Categoría & Medio de Pago */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1.5">Tipo</label>
                  <div className="grid grid-cols-2 gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setModalTipo('ingreso')
                        setModalSubcategoria('ordinario')
                      }}
                      className={`py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                        modalTipo === 'ingreso' && modalSubcategoria === 'ordinario'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Ingreso
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setModalTipo('egreso')
                        setModalSubcategoria('ordinario')
                        setIsChequeEntry(false)
                      }}
                      className={`py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                        modalTipo === 'egreso' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Egreso
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1.5">Medio de Pago</label>
                  <div className="grid grid-cols-2 gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setModalMedioPago('efectivo')
                        setIsChequeEntry(false)
                      }}
                      className={`py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                        modalMedioPago === 'efectivo' && !isChequeEntry
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Efectivo
                    </button>
                    <button
                      type="button"
                      onClick={() => setModalMedioPago('transferencia_cheque')}
                      className={`py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                        modalMedioPago === 'transferencia_cheque' || isChequeEntry
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Transf/Cheq
                    </button>
                  </div>
                </div>
              </div>

              {/* Selector de Concepto (Solo Lista Desplegable) */}
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Concepto *</label>
                <select
                  required
                  value={modalConcepto}
                  onChange={(e) => {
                    const val = e.target.value
                    setModalConcepto(val)
                    if (val.toLowerCase().includes('valores a depositar') || val.toLowerCase().includes('cheque')) {
                      setIsChequeEntry(true)
                      setModalMedioPago('transferencia_cheque')
                    }
                  }}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500 cursor-pointer font-medium"
                >
                  <option value="" disabled>-- Seleccionar Concepto --</option>
                  {(modalTipo === 'ingreso' ? allIngresosConceptos : allEgresosConceptos).map((c, i) => (
                    <option key={i} value={c} className="bg-slate-900 text-white py-1">
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              {/* Monto */}
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Monto ($) *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  min="0.01"
                  value={modalMonto}
                  onChange={(e) => setModalMonto(e.target.value)}
                  placeholder="0.00"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-base font-bold text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              </Paso>

              <Paso n={1} paso={pasosMovCaja.paso}>
              {/* Interruptor para chequear si es Cheque y registrar en Cartera */}
              {modalTipo === 'ingreso' && (
                <div className="p-3 bg-amber-950/20 border border-amber-500/30 rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-amber-300 flex items-center gap-1.5 cursor-pointer">
                      <FileText className="w-4 h-4 text-amber-400" />
                      <span>¿Se cobró con Cheque de Tercero?</span>
                    </label>
                    <input
                      type="checkbox"
                      checked={isChequeEntry}
                      onChange={(e) => {
                        setIsChequeEntry(e.target.checked)
                        if (e.target.checked) {
                          setModalMedioPago('transferencia_cheque')
                        }
                      }}
                      className="w-4 h-4 accent-amber-500 cursor-pointer rounded"
                    />
                  </div>

                  {isChequeEntry && (
                    <div className="space-y-3 pt-2 border-t border-amber-500/20 animate-in fade-in">
                      <p className="text-[11px] text-amber-200/80">
                        Al guardar, se registrará en la <strong>Caja Diaria</strong> y se añadirá automáticamente a la <strong>Cartera de Cheques</strong>.
                      </p>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-400 mb-1">N° de Cheque *</label>
                          <input
                            type="text"
                            required={isChequeEntry}
                            value={chequeNumero}
                            onChange={(e) => setChequeNumero(e.target.value)}
                            placeholder="Ej: 65564801"
                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500 font-mono"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-400 mb-1">Formato</label>
                          <select
                            value={chequeFormato}
                            onChange={(e) => setChequeFormato(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500 cursor-pointer"
                          >
                            <option value="FISICO">Cheque Físico</option>
                            <option value="ECHEQ">E-Cheq (Electrónico)</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-400 mb-1">Banco Emisor</label>
                          <input
                            type="text"
                            list="bancos-cheque-list"
                            value={chequeBanco}
                            onChange={(e) => setChequeBanco(e.target.value)}
                            placeholder="Ej: Banco Galicia"
                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                          />
                          <datalist id="bancos-cheque-list">
                            {(bancosList.length > 0 ? bancosList : ['Banco Galicia', 'Banco Nación', 'Banco Provincia', 'Banco Macro']).map(
                              (b, idx) => (
                                <option key={idx} value={b} />
                              )
                            )}
                          </datalist>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-400 mb-1">Fecha de Cobro / Vence</label>
                          <input
                            type="date"
                            value={chequeFechaCobro}
                            onChange={(e) => setChequeFechaCobro(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500 cursor-pointer"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-400 mb-1">Librador / Titular</label>
                        <input
                          type="text"
                          value={chequeEmisor}
                          onChange={(e) => setChequeEmisor(e.target.value)}
                          placeholder="Nombre o Razón Social del emisor del cheque"
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Comprobante / N° Operación */}
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Comprobante / N° Operación</label>
                <input
                  type="text"
                  value={modalComprobante}
                  onChange={(e) => setModalComprobante(e.target.value)}
                  placeholder="Ej: Op 005, Recibo 123, Factura..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* Observaciones */}
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Observaciones</label>
                <input
                  type="text"
                  value={modalObservaciones}
                  onChange={(e) => setModalObservaciones(e.target.value)}
                  placeholder="Ej: Salón, Sede Social, etc."
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              </Paso>

              {/* Botones de guardar */}
              <div className="pt-3 border-t border-slate-800 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold transition cursor-pointer"
                >
                  Cancelar
                </button>
                <BotonesPasos
                  pasos={pasosMovCaja}
                  botonFinal={
                <button
                  type="submit"
                  className={`px-5 py-2 rounded-xl text-white text-sm font-bold shadow-lg transition cursor-pointer ${
                    isChequeEntry
                      ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/30'
                      : modalTipo === 'ingreso'
                      ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/30'
                      : 'bg-rose-600 hover:bg-rose-500 shadow-rose-600/30'
                  }`}
                >
                  {isChequeEntry ? 'Guardar Cheque en Caja y Cartera' : 'Guardar'}
                </button>
                  }
                />
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL DEPOSITAR CHEQUE DE CARTERA (BAJAR CHEQUE) ================= */}
      {isDepositarModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-4 bg-slate-850 border-b border-slate-700 flex items-center justify-between">
              <h3 className="font-bold text-white text-base flex items-center gap-2">
                <ArrowDownCircle className="w-5 h-5 text-amber-400" />
                Depositar Cheque de Cartera en Banco
              </h3>
              <button
                onClick={() => setIsDepositarModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div ref={pasosDep.contenedorRef} className="p-5 space-y-4 max-h-[78vh] overflow-y-auto custom-scrollbar">
              <IndicadorPasos pasos={TITULOS_PASOS_DEPOSITO} paso={pasosDep.paso} onIr={pasosDep.irA} className="pb-3 border-b border-slate-800" />
              <p className="text-xs text-slate-300">
                Selecciona el cheque en cartera que vas a depositar en el banco hoy ({formatDateDMY(selectedDate)}). Al confirmar, se registrará en la <strong>Caja Diaria</strong> y se <strong>bajará de la Cartera de Cheques</strong> (marcado como Cobrado / Depositado).
              </p>

              <Paso n={1} paso={pasosDep.paso}>
              {/* Selector de Cuenta Bancaria Destino */}
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Cuenta Bancaria Destino *</label>
                <select
                  value={depositoBancoDestino}
                  onChange={(e) => setDepositoBancoDestino(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500 cursor-pointer font-medium"
                >
                  <option value="Cta. Bco. 10551/45">Cta. Bco. 10551/45</option>
                  <option value="Cta. Bco. 10523/24">Cta. Bco. 10523/24</option>
                  <option value="Banco Nación (Cuenta Recaudadora)">Banco Nación (Cuenta Recaudadora)</option>
                  <option value="Banco Provincia (Cuenta Operativa)">Banco Provincia (Cuenta Operativa)</option>
                </select>
              </div>
              </Paso>

              <Paso n={0} paso={pasosDep.paso}>
              {/* Lista de Cheques Disponibles en Cartera */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-400">
                  Seleccionar Cheque de la Cartera ({chequesDisponibles.length} disponibles):
                </label>

                {chequesDisponibles.length === 0 ? (
                  <div className="p-6 text-center bg-slate-950 rounded-xl border border-slate-800 text-slate-500 text-xs">
                    No hay cheques pendientes en cartera para depositar.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto custom-scrollbar pr-1">
                    {chequesDisponibles.map((chq) => {
                      const isSelected = selectedChequeToDeposit && selectedChequeToDeposit.id === chq.id
                      return (
                        <div
                          key={chq.id}
                          onClick={() => setSelectedChequeToDeposit(chq)}
                          className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between gap-3 ${
                            isSelected
                              ? 'bg-amber-950/40 border-amber-500 shadow-md shadow-amber-500/10'
                              : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="radio"
                              name="selected_cheque"
                              checked={isSelected}
                              onChange={() => setSelectedChequeToDeposit(chq)}
                              className="accent-amber-500 cursor-pointer shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-bold text-xs sm:text-sm text-white truncate flex items-center gap-2">
                                <span>{chq.entidad}</span>
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 font-mono">
                                  {chq.formato}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                {chq.chequeRef} • Vence: {chq.fechaCobro ? formatDateDMY(chq.fechaCobro) : 'Al día'}
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="font-bold text-sm text-amber-400 font-mono">
                              {fmtMoney(chq.importe)}
                            </span>
                            <p className="text-[10px] text-emerald-400 font-semibold">Listo p/ depositar</p>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
              </Paso>

              <Paso n={1} paso={pasosDep.paso}>
              {/* Resumen del Depósito */}
              {selectedChequeToDeposit && (
                <div className="bg-amber-950/20 border border-amber-500/30 p-3.5 rounded-xl flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-amber-300">Importe a Depositar:</span>
                    <p className="text-[11px] text-slate-400">{selectedChequeToDeposit.entidad}</p>
                  </div>
                  <span className="text-lg font-black text-amber-400 font-mono">
                    {fmtMoney(selectedChequeToDeposit.importe)}
                  </span>
                </div>
              )}
              </Paso>

              {/* Botones */}
              <div className="pt-3 border-t border-slate-800 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsDepositarModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold transition cursor-pointer"
                >
                  Cancelar
                </button>
                <BotonesPasos
                  pasos={pasosDep}
                  botonFinal={
                <button
                  type="button"
                  disabled={!selectedChequeToDeposit}
                  onClick={handleConfirmarDepositoCheque}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-sm font-bold shadow-lg shadow-amber-600/30 transition cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowDownCircle className="w-4 h-4" />
                  <span>Confirmar Depósito & Bajar de Cartera</span>
                </button>
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL CALCULADORA DE ARQUEO ================= */}
      {isArqueoModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-4 bg-slate-850 border-b border-slate-700 flex items-center justify-between">
              <h3 className="font-bold text-white text-base flex items-center gap-2">
                <Calculator className="w-5 h-5 text-amber-400" />
                Arqueo Físico de Billetes
              </h3>
              <button
                onClick={() => setIsArqueoModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto custom-scrollbar">
              <p className="text-xs text-slate-400">
                Ingresa la cantidad de billetes por denominación para calcular automáticamente el recuento físico de caja.
              </p>

              <div className="space-y-2.5">
                {DENOMINACIONES_BILLETES.map((b) => {
                  const qty = Number(billetesTemp[b.value]) || ''
                  const subtotal = (Number(qty) || 0) * b.value
                  return (
                    <div
                      key={b.value}
                      className="flex items-center justify-between gap-3 bg-slate-950 p-2.5 rounded-xl border border-slate-800"
                    >
                      <span className="text-sm font-bold text-slate-300 w-28">{b.label}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-500">Cant:</span>
                        <input
                          type="number"
                          min="0"
                          value={qty}
                          onChange={(e) => {
                            const val = e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10))
                            setBilletesTemp((prev) => ({
                              ...prev,
                              [b.value]: val
                            }))
                          }}
                          placeholder="0"
                          className="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-sm text-center text-white focus:outline-none focus:border-amber-500"
                        />
                      </div>
                      <span className="text-xs font-semibold text-amber-400 w-28 text-right">
                        {fmtMoney(subtotal)}
                      </span>
                    </div>
                  )
                })}
              </div>

              {/* Total Arqueo Calculado */}
              <div className="bg-amber-950/20 border border-amber-500/30 p-3 rounded-xl flex items-center justify-between">
                <span className="text-xs font-bold text-amber-300 uppercase">Total Recuento:</span>
                <span className="text-lg font-black text-amber-400">
                  {fmtMoney(
                    DENOMINACIONES_BILLETES.reduce((acc, b) => {
                      const qty = Number(billetesTemp[b.value]) || 0
                      return acc + qty * b.value
                    }, 0)
                  )}
                </span>
              </div>

              {/* O ingreso directo */}
              <div className="pt-2 border-t border-slate-800">
                <label className="block text-xs font-semibold text-slate-400 mb-1">O ingresar Total Manual Directo ($):</label>
                <input
                  type="number"
                  step="0.01"
                  value={recuentoDirectoInput}
                  onChange={(e) => setRecuentoDirectoInput(e.target.value)}
                  placeholder="Ej: 1507920"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-800 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsArqueoModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveArqueo}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-bold shadow-lg shadow-amber-600/30 transition cursor-pointer"
                >
                  Aplicar Arqueo
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
