import React, { useState, useMemo, useEffect, useCallback, lazy, Suspense } from 'react'
import initialData from './initialData.json'
import { supabase } from './lib/supabaseClient'
import { formatDateDMY, formatDateDMYOrEmpty } from './utils/fechas'
import { formatearCuit } from './utils/cuit'
import LibroIvaCompras from './components/LibroIvaCompras'
import OrdenesPagoModal from './components/OrdenesPagoModal'
import LoginPin, { CambiarPinModal, nombreDeUsuario, recordarUsuario } from './components/LoginPin'
import CierrePorInactividad from './components/CierrePorInactividad'
import { usePasos, Paso, IndicadorPasos, BotonesPasos } from './components/Pasos'
// Módulos pesados (Excel, lector de PDF bancarios) se cargan recién cuando se abre su pestaña
const CajaDiaria = lazy(() => import('./components/CajaDiaria'))
const ModuloBancos = lazy(() => import('./components/ModuloBancos'))
const LibroDiario = lazy(() => import('./components/LibroDiario'))
import {
  LayoutDashboard,
  BookOpen,
  UserCheck,
  Building2,
  Calendar,
  Search,
  PlusCircle,
  TrendingUp,
  TrendingDown,
  DollarSign,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  Filter,
  CheckCircle2,
  X,
  CreditCard,
  Users,
  Briefcase,
  AlertCircle,
  Loader2,
  FileSpreadsheet,
  Wallet,
  Receipt,
  Scale,
  Printer,
  ChevronRight,
  ChevronDown,
  History,
  Edit2,
  Trash2,
  Check,
  LogIn,
  LogOut,
  ShieldCheck,
  KeyRound,
  Menu,
  ArrowLeft,
  FolderPlus,
  PanelLeftClose,
  PanelLeftOpen,
  FileText,
  Landmark,
  Zap,
  Sparkles,
  Bell,
  Clock,
  AlertTriangle,
  Ban,
  RotateCcw,
  ArrowUpDown,
  Lock,
  Unlock,
  HelpCircle,
  Copy
} from 'lucide-react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area
} from 'recharts'

const MONTH_ORDER = {
  'ENERO': 1,
  'FEBRERO': 2,
  'MARZO': 3,
  'ABRIL': 4,
  'MAYO': 5,
  'JUNIO': 6,
  'JULIO': 7,
  'AGOSTO': 8,
  'SETIEMBRE': 9,
  'SEPTIEMBRE': 9,
  'OCTUBRE': 10,
  'NOVIEMBRE': 11,
  'DICIEMBRE': 12
}

const sortPeriodsChronologically = (periodList = []) => {
  return [...periodList].sort((a, b) => {
    const partsA = (a || '').trim().split(' ')
    const partsB = (b || '').trim().split(' ')
    
    const monthA = partsA[0]?.toUpperCase() || ''
    const yearA = parseInt(partsA[partsA.length - 1]?.length === 2 ? `20${partsA[partsA.length - 1]}` : partsA[partsA.length - 1]) || 2026

    const monthB = partsB[0]?.toUpperCase() || ''
    const yearB = parseInt(partsB[partsB.length - 1]?.length === 2 ? `20${partsB[partsB.length - 1]}` : partsB[partsB.length - 1]) || 2026

    if (yearA !== yearB) return yearA - yearB
    return (MONTH_ORDER[monthA] || 0) - (MONTH_ORDER[monthB] || 0)
  })
}

// Tablas maestras: siempre en MAYÚSCULAS y sin repetidos (ignorando mayúsculas/minúsculas)
const mayus = (t) => String(t ?? '').trim().replace(/\s+/g, ' ').toUpperCase()
const listaMayus = (arr = []) => Array.from(new Set(arr.filter((x) => x != null && String(x).trim()).map(mayus)))
const cuitMayus = (obj = {}) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [mayus(k), v]))

const sortAlphabetical = (arr = []) => {
  return [...arr].sort((a, b) => (a || '').localeCompare(b || '', 'es', { sensitivity: 'base' }))
}

// Períodos de honorarios ("Hon Ene 27") ordenados por mes: el año más reciente primero y,
// dentro de cada año, de enero a diciembre. Lo que no tenga formato de período va al final (alfabético).
// ---- Pagos a empleados: detalle de lo que se paga (Sueldo, Aguinaldo, Liquidación final...) ----
const MESES_NOMBRE = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const fmtImporteEmp = (n) => (Number(n) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// Arma el detalle corto, el detalle extenso y el total a partir de los ítems
const resumirItemsEmpleado = (items = []) => {
  const validos = items.filter((it) => String(it.concepto || '').trim())
  const total = validos.reduce((a, it) => a + (Number(it.importe) || 0), 0)
  return {
    detalle: validos.map((it) => it.concepto.trim()).join(' / '),
    detalleExtenso: validos.map((it) => `${it.concepto.trim()}: $ ${fmtImporteEmp(it.importe)}`).join('\n'),
    total: Math.round(total * 100) / 100
  }
}
// Recupera los ítems desde el detalle extenso guardado ("Sueldo Julio 2026: $ 450.000,00")
const itemsEmpleadoDesdeTexto = (texto = '', detalle = '') => {
  const items = String(texto || '')
    .split('\n')
    .map((l) => l.match(/^(.+?):\s*\$?\s*(-?[\d.]+(?:,\d+)?)\s*$/))
    .filter(Boolean)
    .map((m) => ({ concepto: m[1].trim(), importe: String(Number(m[2].replace(/\./g, '').replace(',', '.'))) }))
  if (items.length) return items
  return [{ concepto: detalle || '', importe: '' }]
}
// Sugerencias según la fecha del pago
const sugerenciasPagoEmpleado = (fecha) => {
  const [y, m] = String(fecha || '').split('-').map(Number)
  const anio = y || new Date().getFullYear()
  const mes = m ? m - 1 : new Date().getMonth()
  const anterior = mes === 0 ? { mes: 11, anio: anio - 1 } : { mes: mes - 1, anio }
  return [
    `Sueldo ${MESES_NOMBRE[anterior.mes]} ${anterior.anio}`,
    `Sueldo ${MESES_NOMBRE[mes]} ${anio}`,
    `Aguinaldo 1º semestre ${anio}`,
    `Aguinaldo 2º semestre ${anio}`,
    `Vacaciones ${anio}`,
    'Liquidación final',
    'Horas extras',
    'Adelanto de sueldo',
    'Premio / Bonificación'
  ]
}

const MESES_ORDEN_HON = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, set: 9, sep: 9, oct: 10, nov: 11, dic: 12 }
const claveMesHonorario = (txt) => {
  const m = String(txt || '').toLowerCase().match(/(ene|feb|mar|abr|may|jun|jul|ago|set|sep|oct|nov|dic)[a-z]*\.?\s+(\d{2}|\d{4})\s*$/)
  if (!m) return null
  const anio = Number(m[2].length === 2 ? `20${m[2]}` : m[2])
  return { anio, mes: MESES_ORDEN_HON[m[1]] }
}
const sortPeriodosHonorarios = (arr = []) =>
  [...arr].sort((a, b) => {
    const ka = claveMesHonorario(a)
    const kb = claveMesHonorario(b)
    if (ka && kb) return kb.anio - ka.anio || ka.mes - kb.mes
    if (ka) return -1
    if (kb) return 1
    return (a || '').localeCompare(b || '', 'es', { sensitivity: 'base' })
  })

const getTodayLocalDate = () => {
  const d = new Date()
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export { formatDateDMY }

// Categoría interna de la tabla 'maestros' donde se guardan los períodos contables cerrados (compartidos entre PCs)
const PERIODO_CERRADO_CATEGORIA = '__PERIODO_CERRADO__'

// Los ids reales de la base son UUID; los provisorios ("mov-...", "chq-...") indican que el registro aún no se guardó
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Muestra y registra un error devuelto por Supabase. Supabase NO lanza excepciones: devuelve { error },
// por eso cada operación debe revisarlo explícitamente.
const reportDbError = (accion, error) => {
  if (!error) return false
  const msg = error.message || String(error)
  console.error(`Error al ${accion}:`, msg)
  alert(`⚠️ No se pudo ${accion} en la base de datos.\n\nDetalle: ${msg}\n\nEl cambio puede no haber quedado guardado. Recargue la página para ver el estado real.`)
  return true
}

// Helpers para compatibilidad fiscal y metadatos sin depender estrictamente de columnas DDL
const TAX_TAG_REGEX = /\[TAX_METADATA:(.*?)\]/

const encodeTaxMetadata = (observaciones, taxObj) => {
  const baseObs = (observaciones || '').replace(TAX_TAG_REGEX, '').trim()
  if (!taxObj || typeof taxObj !== 'object') return baseObs || null
  const cleanTax = {
    tipo: taxObj.tipoComprobante || 'FACTURA_B',
    neto: Number(taxObj.netoGravado || 0),
    alic: Number(taxObj.alicuotaIva || 0),
    iva: Number(taxObj.ivaImporte || 0),
    noGrav: Number(taxObj.ivaNoGravado || 0),
    perc: Number(taxObj.percepciones || 0)
  }
  // Ingresos que no tienen columna propia en la tabla 'movimientos': se guardan aquí para no perder el desglose
  if (Number(taxObj.ingresosCFL || 0)) cleanTax.cfl = Number(taxObj.ingresosCFL)
  if (Number(taxObj.ingresosCENS || 0)) cleanTax.cens = Number(taxObj.ingresosCENS)
  if (Number(taxObj.ingresosBilleteras || 0)) cleanTax.bill = Number(taxObj.ingresosBilleteras)
  const tag = `[TAX_METADATA:${JSON.stringify(cleanTax)}]`
  return baseObs ? `${baseObs} ${tag}` : tag
}

const decodeTaxMetadata = (rawObservaciones, rawMov = {}) => {
  let tax = {
    tipoComprobante: rawMov.tipo_comprobante || (rawMov.rubro === 'MÉDICO' ? 'FACTURA_C' : rawMov.rubro === 'INGRESOS' ? 'RECIBO' : 'FACTURA_B'),
    netoGravado: rawMov.neto_gravado != null ? Number(rawMov.neto_gravado) : null,
    alicuotaIva: rawMov.alicuota_iva != null ? Number(rawMov.alicuota_iva) : 21,
    ivaImporte: rawMov.iva_importe != null ? Number(rawMov.iva_importe) : null,
    ivaNoGravado: rawMov.iva_no_gravado != null ? Number(rawMov.iva_no_gravado) : 0,
    percepciones: rawMov.percepciones != null ? Number(rawMov.percepciones) : 0,
    cleanObservaciones: rawObservaciones || ''
  }

  if (rawObservaciones && TAX_TAG_REGEX.test(rawObservaciones)) {
    try {
      const match = rawObservaciones.match(TAX_TAG_REGEX)
      if (match && match[1]) {
        const parsed = JSON.parse(match[1])
        tax.tipoComprobante = parsed.tipo || tax.tipoComprobante
        tax.netoGravado = parsed.neto != null ? Number(parsed.neto) : tax.netoGravado
        tax.alicuotaIva = parsed.alic != null ? Number(parsed.alic) : tax.alicuotaIva
        tax.ivaImporte = parsed.iva != null ? Number(parsed.iva) : tax.ivaImporte
        tax.ivaNoGravado = parsed.noGrav != null ? Number(parsed.noGrav) : tax.ivaNoGravado
        tax.percepciones = parsed.perc != null ? Number(parsed.perc) : tax.percepciones
        if (parsed.cfl != null) tax.ingresosCFL = Number(parsed.cfl)
        if (parsed.cens != null) tax.ingresosCENS = Number(parsed.cens)
        if (parsed.bill != null) tax.ingresosBilleteras = Number(parsed.bill)
      }
    } catch (e) {
      console.error('Error parseando metadatos fiscales:', e)
    }
    tax.cleanObservaciones = rawObservaciones.replace(TAX_TAG_REGEX, '').trim()
  }

  return tax
}

const getPeriodFromDate = (dateStr, availablePeriods = []) => {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T12:00:00')
  if (isNaN(d.getTime())) return ''
  const months = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SETIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']
  const mName = months[d.getMonth()]
  const shortYear = String(d.getFullYear()).slice(-2)
  const candidate = `${mName} ${shortYear}`
  if (availablePeriods.includes(candidate)) return candidate
  if (mName === 'SETIEMBRE') {
    const candidate2 = `SEPTIEMBRE ${shortYear}`
    if (availablePeriods.includes(candidate2)) return candidate2
  }
  return candidate
}

/**
 * Parser inteligente de prestaciones médicas en Detalle Extenso (ej: "21 consulta y 2 práctica a $ 8000 c/u" o "21 consultas a $8000 y 2 prácticas a $12000")
 */
export function parseDetalleHonorariosMedicos(rawText = '') {
  if (!rawText || typeof rawText !== 'string') return null
  const text = rawText.trim()
  if (!text) return null

  // 1. Detectar si hay un precio global compartido al final (ej: "... a $ 8000 c/u")
  const sharedPriceMatch = text.match(/(?:a|de|\$)\s*\$?\s*([\d.,]+)\s*(?:c\/u|cada\s*un[oa]|por\s*unida?d?)?\s*$/i)
  let sharedPrice = null
  if (sharedPriceMatch) {
    const pStr = sharedPriceMatch[1].replace(/\./g, '').replace(',', '.')
    const pNum = parseFloat(pStr)
    if (!isNaN(pNum) && pNum > 0) {
      sharedPrice = pNum
    }
  }

  // 2. Diccionario de conceptos médicos estándar
  const MEDICAL_KEYWORDS = {
    consulta: 'Consultas',
    consultas: 'Consultas',
    practica: 'Prácticas',
    practicas: 'Prácticas',
    práctica: 'Prácticas',
    prácticas: 'Prácticas',
    ecografia: 'Ecografías',
    ecografias: 'Ecografías',
    ecografía: 'Ecografías',
    ecografías: 'Ecografías',
    cirugia: 'Cirugías',
    cirugias: 'Cirugías',
    cirugía: 'Cirugías',
    cirugías: 'Cirugías',
    guardia: 'Guardias',
    guardias: 'Guardias',
    estudio: 'Estudios',
    estudios: 'Estudios',
    informe: 'Informes',
    informes: 'Informes',
    sesion: 'Sesiones',
    sesiones: 'Sesiones',
    sesión: 'Sesiones',
    radiografia: 'Radiografías',
    radiografias: 'Radiografías',
    radiografía: 'Radiografías',
    radiografías: 'Radiografías',
    interconsulta: 'Interconsultas',
    interconsultas: 'Interconsultas',
    control: 'Controles',
    controles: 'Controles',
    visita: 'Visitas',
    visitas: 'Visitas',
    atencion: 'Atenciones',
    atención: 'Atenciones',
    atenciones: 'Atenciones'
  }

  // Dividir por conectores ("y", "e", ",", ";", "\n", "+")
  const segments = text.split(/(?:\s+[ye]\s+|\s*,\s*|\s*;\s*|\r?\n|\s*\+\s*)/i)
  const items = []

  for (const seg of segments) {
    const segTrim = seg.trim()
    if (!segTrim) continue

    // Detectar precio unitario local dentro del segmento si existe: "a $ 8000", "($8000)", "$8000 c/u", ": $8000"
    const segPriceMatch = segTrim.match(/(?:a|de|\$|\(|:)\s*\$?\s*([\d.,]+)\s*(?:c\/u|cada\s*un[oa]|por\s*unida?d?)?\)?/i)
    let segPrice = null
    if (segPriceMatch) {
      const pStr = segPriceMatch[1].replace(/\./g, '').replace(',', '.')
      const pNum = parseFloat(pStr)
      if (!isNaN(pNum) && pNum > 0) {
        segPrice = pNum
      }
    }

    // Quitar la porción de precio del segmento
    const segWithoutPrice = segTrim.replace(/(?:a|de|\$|\(|:)\s*\$?\s*[\d.,]+(?:\s*c\/u|\s*cada\s*un[oa]|\s*por\s*unida?d?)?\)?/gi, ' ')

    const m = segWithoutPrice.match(/(\d+)\s*(?:de\s+)?([a-záéíóúñ]+)/i)
    if (m) {
      const qty = parseInt(m[1], 10)
      const word = m[2].toLowerCase()
      let concepto = null

      if (MEDICAL_KEYWORDS[word]) {
        concepto = MEDICAL_KEYWORDS[word]
      } else if (word.length >= 3 && !['los', 'las', 'del', 'por', 'con', 'para', 'una', 'uno', 'dias', 'mes', 'año'].includes(word)) {
        concepto = word.charAt(0).toUpperCase() + word.slice(1)
      }

      if (concepto && qty > 0) {
        const itemPrice = segPrice || sharedPrice || null
        items.push({
          cantidad: qty,
          concepto,
          precioUnitario: itemPrice,
          subtotal: itemPrice ? (qty * itemPrice) : null
        })
      }
    }
  }

  // Fallback global si segmentación no dio items
  if (items.length === 0) {
    const textWithoutPrices = text.replace(/(?:a|de|\$)\s*\$?\s*[\d.,]+(?:\s*c\/u|\s*cada\s*un[oa]|\s*por\s*unida?d?)?/gi, ' ')
    const regex = /(\d+)\s*(?:de\s+)?([a-záéíóúñ]+)/gi
    let m
    while ((m = regex.exec(textWithoutPrices)) !== null) {
      const qty = parseInt(m[1], 10)
      const word = m[2].toLowerCase()
      let concepto = null
      if (MEDICAL_KEYWORDS[word]) {
        concepto = MEDICAL_KEYWORDS[word]
      } else if (word.length >= 3 && !['los', 'las', 'del', 'por', 'con', 'para', 'una', 'uno', 'dias', 'mes', 'año'].includes(word)) {
        concepto = word.charAt(0).toUpperCase() + word.slice(1)
      }
      if (concepto && qty > 0) {
        items.push({
          cantidad: qty,
          concepto,
          precioUnitario: sharedPrice,
          subtotal: sharedPrice ? (qty * sharedPrice) : null
        })
      }
    }
  }

  if (items.length === 0 && !sharedPrice) return null

  const totalCantidad = items.reduce((acc, it) => acc + it.cantidad, 0)
  const totalCalculado = items.reduce((acc, it) => acc + (it.subtotal || 0), 0)

  return {
    rawText: text,
    items,
    sharedPrice,
    totalCantidad,
    totalCalculado: totalCalculado > 0 ? totalCalculado : (totalCantidad > 0 && sharedPrice ? totalCantidad * sharedPrice : null)
  }
}

const BANCOS_ARGENTINA = [
  'Banco de la Nación Argentina (BNA)',
  'Banco de la Provincia de Buenos Aires (BAPRO)',
  'Banco Santander Argentina',
  'Banco Galicia',
  'Banco BBVA Argentina',
  'Banco Macro',
  'Banco Ciudad de Buenos Aires',
  'Banco Credicoop Cooperativo Limitado',
  'Banco Patagonia',
  'Banco de Córdoba (BANCOR)',
  'Banco de Santa Fe',
  'Banco Supervielle',
  'Banco Hipotecario',
  'Banco HSBC Argentina',
  'Banco ICBC (Industrial and Commercial Bank of China)',
  'Banco Itaú Argentina',
  'Banco Comafi',
  'Banco de San Juan',
  'Banco de Entre Ríos',
  'Banco de Santa Cruz',
  'Banco del Chubut',
  'Banco de La Pampa',
  'Banco de Corrientes',
  'Banco de Neuquén (BPN)',
  'Banco de Formosa',
  'Banco de Santiago del Estero',
  'Banco de Tierra del Fuego',
  'Banco Rioja',
  'Banco Municipal de Rosario',
  'Banco Columbia',
  'Banco BICA',
  'Banco BST (Servicios y Transacciones)',
  'Banco CMF',
  'Banco Piano',
  'Banco Industrial (BIND)',
  'Banco Voii',
  'Banco Coinag',
  'Banco Meridian',
  'Banco Roela',
  'Banco Dino',
  'Banco Julio',
  'Banco Mariva',
  'Banco Interfinanzas',
  'Banco Saenz',
  'Banco del Sol',
  'Banco Brubank',
  'Banco Openbank Argentina',
  'Banco Ualá (Wilobank)',
  'Banco Reba (Compañía Financiera)',
  'Banco Citibank Argentina',
  'Banco BNP Paribas',
  'Banco Deutsche Bank',
  'Banco JPMorgan Chase',
  'Banco MUFG Bank',
  'Banco BICE (Inversión y Comercio Exterior)',
  'Caja de Crédito Cuenca',
  'Nuevo Banco del Chaco'
].sort((a, b) => a.localeCompare(b, 'es'))

const defaultMaestros = {
  proveedores: initialData.maestros?.proveedores ? sortAlphabetical(initialData.maestros.proveedores) : [],
  medicos: initialData.maestros?.medicos ? sortAlphabetical(initialData.maestros.medicos) : [],
  empleados: initialData.maestros?.empleados ? sortAlphabetical(initialData.maestros.empleados) : [
    'Administración',
    'Enfermería',
    'Mantenimiento',
    'Secretaría'
  ],
  sedes: initialData.maestros?.sedes && initialData.maestros.sedes.length > 0 ? sortAlphabetical(initialData.maestros.sedes) : [
    'Campo Deportes',
    'CENS',
    'Centro Cultural',
    'CFL',
    'Consultorios Externos',
    'OTROS',
    'Policlinica AMOS',
    'Sede Social'
  ],
  conceptosGastos: [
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
  ],
  conceptosHonorarios: [
    'Hon Ene 27',
    'Hon Feb 27',
    'Hon Mar 27',
    'Hon Abr 27',
    'Hon May 27',
    'Hon Jun 27',
    'Hon Jul 27',
    'Hon Ago 27',
    'Hon Set 27',
    'Hon Oct 27',
    'Hon Nov 27',
    'Hon Dic 27',
    'Hon Ene 26',
    'Hon Feb 26',
    'Hon Mar 26',
    'Hon Abr 26',
    'Hon May 26',
    'Hon Jun 26',
    'Hon Jul 26',
    'Hon Ago 26',
    'Hon Set 26',
    'Hon Oct 26',
    'Hon Nov 26',
    'Hon Dic 26',
    'Hon Ene 25',
    'Hon Feb 25',
    'Hon Mar 25',
    'Hon Abr 25',
    'Hon May 25',
    'Hon Jun 25',
    'Hon Jul 25',
    'Hon Ago 25',
    'Hon Set 25',
    'Hon Oct 25',
    'Hon Nov 25',
    'Hon Dic 25'
  ],
  ingresosTipos: [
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
  ],
  impuestos: initialData.maestros?.impuestos ? sortAlphabetical(initialData.maestros.impuestos) : [
    'AFIP / ARCA',
    'ARBA',
    'Municipalidad de Chivilcoy',
    'Seguridad e Higiene'
  ]
}

const defaultMaestrosCuit = {
  // Médicos y Profesionales
  'Alfonso Pablo Anibal': '20-17467749-3',
  'Altube María Soledad': '27-28601724-5',
  'Arguello Elisabet Claudia': '27-20812241-5',
  'Banchero Maria Cecilia': '27-13453424-4',
  'Bartoli Sergio Mario': '23-16301168-9',
  'Bonfigli Agustin': '20-29235525-5',
  'Caja Medicos Pcia Bs As': '30-68273765-0',
  'Capobianco Luis Antonio': '20-16016851-0',
  'CardioVascular Chivilcoy SRL': '30-71182196-8',
  'De Gaetani Carlos': '20-18136499-9',
  'Diagnost  Por Imágenes del Oeste SA (DIO)': '30-71137372-8',
  'Diagnostico Medico Chivilcoy SA': '30-71278860-3',
  'Diagnostico Por Imágenes del Oeste SA': '30-71137372-8',
  'Dipierrro Daniel Rodolfo': '20-13453109-7',
  'Falchettoni Mariano Miguel': '20-21826565-1',
  'Ferro Jose Miguel': '20-22738783-2',
  'Hohmann Cecilia Ana': '27-29812923-5',
  'Instituto Oftalmologico del Noroeste SA': '30-66500762-2',
  'Lopardo Norberto Raul': '20-29004599-2',
  'M.R.I. Buenos Aires SA': '30-69458426-4',
  'Mazzaro Esteban': '20-20573509-8',
  'Novas Martin': '20-29867151-5',
  'Perdomenico Maria Reina': '27-23942569-6',
  'Puchetta Maria Belen': '27-23455488-9',
  'Rattagan María Lucía': '27-31915107-4',
  'Rivero Mariano Adolfo': '20-23391107-1',
  'Villegas Adrian Pablo': '20-26175725-8',
  'Wolter Pamela Siomara': '27-30683276-6',
  'Dal Pozzo Maria Florencia (…4894831316)': '27-29940948-7',
  'Dal Pozzo Maria Florencia': '27-29940948-7',

  // Proveedores y Empresas
  'Red Link S A': '33-62974985-9',
  'Movistar': '30-67881435-7',
  'IE Emergencias Bolivar SA': '30-70908009-8',
  'Soma S.A.': '30-61608997-4',
  'Santorini - El Relámpago SA': '30-66517672-6',
  'Establecimiento San Ceferino SA  SPA': '33-65188101-9',
  'Establecimiento San Ceferino SA': '33-65188101-9',
  'ENCODESA Firma Digital': '30-71110353-4',
  'Encode S.A.': '30-71110353-4',
  'Lagrace Comunicaciones SRL Adolfo': '30-65903401-4',
  'Lagrace Comunicaciones SRL': '30-65903401-4',
  'Bata SRL': '30-70840732-8',
  'Aguas Certificadas el Oeste SA': '30-70815220-6',
  'Bringeri Hogar Total S. A.': '30-71072438-1',
  'Dattatec.com SRL "donweb" NUBE': '30-71017365-2',
  'Eden': '30-69383434-8',
  'Night Life Srl': '30-71600670-7',
  'CAUDA SILVIO GERMAN': '20-23455439-6',
  'LA FABRICA SH': '30-70952361-5',
  'Ricser Junin Srl': '30-71212351-2',
  'MANGINO SEBASTIAN ADOLFO': '20-22738632-1',
  'Emprendimientos Meat': '30-71725473-9',
  'SANGRE Y TIERRA SA': '30-71612828-4',
  'SEBASTIAN ALBERTO FALCONE': '23-17865042-4',
  'MAURICIO FABIAN CERDAN': '20-23052691-6',
  'LOGISTICA GORMET SA': '30-71515958-5',
  'MARIA FLORENCIA REPETTO': '27-32208740-9',
  'FAECyS': '30-52599763-7',
  'ARBA': '30-71165691-6',
  'ARCA Vep 931': '33-69345023-9',
  'AFIP / ARCA': '33-69345023-9',
  'IAM SEGURO': '30-50003923-4',
  'La Estrella Seg de Retiro': '30-65487621-3',
  'Sind.U de Guardavidas': '30-68541298-2',
  'Bomberos Voluntarios Chivilcoy': '30-67123456-1',
  'CHIVILCOY S.A.': '30-55298014-6',
  'FRIGORIFICO Y MATADERO CHIVILCOY S.A.': '30-63153679-0'
}

const TITULOS_AYUDA_CHEQUES = ['Pendiente', 'Imputar', 'Volver a pendiente', 'Otros estados', 'Texto rápido']

export default function App() {
  // Authentication State con Supabase Auth
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [currentUser, setCurrentUser] = useState(null)
  const [authUser, setAuthUser] = useState(null)
  // null | 'obligatorio' (primer ingreso sin PIN) | 'cambiar'
  const [pinModal, setPinModal] = useState(null)

  const aplicarSesion = useCallback((user) => {
    if (user) {
      setIsAuthenticated(true)
      setAuthUser(user)
      setCurrentUser({
        id: user.id,
        email: user.email,
        nombre: nombreDeUsuario(user),
        rol: 'Administrador'
      })
      recordarUsuario(nombreDeUsuario(user), user.email)
      // Si todavía no creó su PIN, se le pide (puede dejarlo para más tarde)
      if (!user.user_metadata?.pin_configurado && !sessionStorage.getItem('pin_mas_tarde')) {
        setPinModal((m) => m || 'obligatorio')
      }
    } else {
      setIsAuthenticated(false)
      setAuthUser(null)
      setCurrentUser(null)
      setPinModal(null)
    }
  }, [])

  // Escuchar y restaurar sesión activa de Supabase
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => aplicarSesion(session?.user || null))
    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, session) => aplicarSesion(session?.user || null))
    return () => subscription.unsubscribe()
  }, [aplicarSesion])

  const handleLogout = async () => {
    await supabase.auth.signOut()
    setIsAuthenticated(false)
    setCurrentUser(null)
  }

  // Navigation
  const [activeTab, setActiveTab] = useState('cuentacorriente') // 'cuentacorriente' | 'libro' | 'dashboard' | 'medicos' | 'maestros' | 'ivacompras' | 'bancos'
  const [selectedMes, setSelectedMes] = useState('ENERO 26')
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false)
  const [isMobileCCDetailOpen, setIsMobileCCDetailOpen] = useState(false)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false)

  // Cierre y Bloqueo de Períodos Contables
  const [periodosCerrados, setPeriodosCerrados] = useState(() => {
    try {
      const saved = localStorage.getItem('periodos_cerrados_v1')
      if (saved) return JSON.parse(saved)
    } catch (e) {}
    return {}
  })

  useEffect(() => {
    try {
      localStorage.setItem('periodos_cerrados_v1', JSON.stringify(periodosCerrados))
    } catch (e) {}
  }, [periodosCerrados])

  const isCurrentPeriodoCerrado = !!periodosCerrados[selectedMes]

  const handleToggleCerrarPeriodo = async (periodo = selectedMes) => {
    const isCurrentlyClosed = !!periodosCerrados[periodo]
    const action = isCurrentlyClosed ? 'REABRIR' : 'CERRAR Y BLOQUEAR'
    
    if (
      !window.confirm(
        `¿Deseas ${action} el período contable "${periodo}"?\n\n${
          isCurrentlyClosed
            ? 'Al reabrirlo, se permitirán nuevamente cargas y modificaciones en este período.'
            : 'Al cerrarlo, quedará protegido contra escritura para garantizar la inmutabilidad de los registros contables.'
        }`
      )
    ) {
      return
    }

    const nuevoEstado = !isCurrentlyClosed
    setPeriodosCerrados((prev) => ({
      ...prev,
      [periodo]: nuevoEstado
    }))

    // Persistir en Supabase para que el cierre valga en todas las PCs
    const query = nuevoEstado
      ? supabase.from('maestros').upsert(
          [{ categoria: PERIODO_CERRADO_CATEGORIA, nombre: periodo, activo: true }],
          { onConflict: 'categoria,nombre' }
        )
      : supabase.from('maestros').delete().match({ categoria: PERIODO_CERRADO_CATEGORIA, nombre: periodo })
    const { error } = await query
    if (error) {
      reportDbError(`${nuevoEstado ? 'cerrar' : 'reabrir'} el período "${periodo}"`, error)
      // Revertir el cambio local para no mostrar un estado que no quedó guardado
      setPeriodosCerrados((prev) => ({ ...prev, [periodo]: isCurrentlyClosed }))
    }
  }

  // Devuelve el primer período cerrado entre los indicados (o null si todos están abiertos)
  const getPeriodoCerrado = (...periodos) => periodos.filter(Boolean).find((p) => !!periodosCerrados[p]) || null

  // Modal y Emisión de Órdenes de Pago (OP)
  const [isOpModalOpen, setIsOpModalOpen] = useState(false)
  const [opBeneficiarioInicial, setOpBeneficiarioInicial] = useState('')

  const handleEmitirOP = async (opData) => {
    const idsToUpdate = opData.comprobantesIds || []
    if (idsToUpdate.length === 0) return

    const refPago = `OP ${opData.numero} [${opData.mediosPago.totalEntregado ? fmtMoney(opData.mediosPago.totalEntregado) : ''}]`

    setMovimientos((prev) =>
      prev.map((m) => {
        if (idsToUpdate.includes(m.id)) {
          return {
            ...m,
            fechaPago: opData.fecha,
            chequeOperacion: refPago
          }
        }
        return m
      })
    )

    // Guardar en Supabase (una sola operación para todos los comprobantes de la OP)
    try {
      // Los comprobantes con id provisorio (todavía sin guardar en la base) harían fallar toda la consulta
      const idsValidos = idsToUpdate.filter((id) => UUID_REGEX.test(String(id)))
      if (idsValidos.length < idsToUpdate.length) {
        alert('⚠️ Algunos comprobantes de esta OP todavía no estaban guardados en la base de datos y no se marcaron como pagados allí. Recargue la página y verifíquelos.')
      }
      if (idsValidos.length === 0) return
      const { error } = await supabase
        .from('movimientos')
        .update({
          fecha_pago: opData.fecha,
          cheque_operacion: refPago
        })
        .in('id', idsValidos)
      reportDbError(`registrar el pago de la OP ${opData.numero}`, error)
    } catch (err) {
      reportDbError(`registrar el pago de la OP ${opData.numero}`, err)
    }
  }

  // Data state
  // Arranca vacío: los movimientos reales vienen de Supabase. Antes se mostraban los del JSON de importación inicial
  // (datos viejos, con ids que no existen en la base) hasta que terminaba la carga, o para siempre si la carga fallaba.
  const [movimientos, setMovimientos] = useState([])
  const [maestros, setMaestros] = useState(() => {
    const base = { ...defaultMaestros, ...(initialData.maestros || {}) }
    const sorted = {}
    Object.keys(base).forEach((k) => {
      sorted[k] = Array.isArray(base[k]) ? sortAlphabetical(listaMayus(base[k])) : base[k]
    })
    return sorted
  })
  const [maestrosCuit, setMaestrosCuit] = useState(() => {
    try {
      const saved = localStorage.getItem('maestros_cuit_v1')
      if (saved) return cuitMayus({ ...defaultMaestrosCuit, ...JSON.parse(saved) })
    } catch (e) {}
    return cuitMayus(defaultMaestrosCuit)
  })

  useEffect(() => {
    try {
      localStorage.setItem('maestros_cuit_v1', JSON.stringify(maestrosCuit))
    } catch (e) {}
  }, [maestrosCuit])

  const [customCatalogLabels, setCustomCatalogLabels] = useState(() => {
    try {
      const saved = localStorage.getItem('custom_catalog_labels_v1')
      if (saved) return JSON.parse(saved)
    } catch (e) {}
    return {}
  })

  useEffect(() => {
    try {
      localStorage.setItem('custom_catalog_labels_v1', JSON.stringify(customCatalogLabels))
    } catch (e) {}
  }, [customCatalogLabels])

  const [meses, setMeses] = useState(() => {
    const defaultMeses = [
      'ENERO 26',
      'FEBRERO 26',
      'MARZO 26',
      'ABRIL 26',
      'MAYO 26',
      'JUNIO 26',
      'JULIO 26',
      'AGOSTO 26',
      'SETIEMBRE 26',
      'OCTUBRE 26'
    ]
    return sortPeriodsChronologically(initialData.meses || defaultMeses)
  })

  // Carga inicial y sincronización desde Supabase
  const loadDataFromSupabase = useCallback(async () => {
    try {
      // 1. Cargar Períodos y ordenarlos cronológicamente
      const { data: dbPeriodos } = await supabase
        .from('periodos')
        .select('*')

      if (dbPeriodos && dbPeriodos.length > 0) {
        const sorted = sortPeriodsChronologically(dbPeriodos.map((p) => p.nombre.trim()))
        setMeses(sorted)
      }

      // 2. Cargar Tablas Maestras (incluyendo categorías personalizadas persistidas)
      const { data: dbMaestros } = await supabase.from('maestros').select('*')
      if (dbMaestros && dbMaestros.length > 0) {
        const grouped = {}
        const cuitMap = {}
        const dynamicLabels = {}
        const cerradosDb = {}
        dbMaestros.forEach((item) => {
          if (!item.nombre) return
          if (item.categoria === '__CUIT_RECORD__' && item.nombre.includes(':::')) {
            const [ent, c] = item.nombre.split(':::')
            if (ent && c) cuitMap[mayus(ent)] = c
            return
          }
          if (item.categoria === PERIODO_CERRADO_CATEGORIA) {
            cerradosDb[item.nombre] = true
            return
          }
          if (item.categoria.startsWith('__CAJA_')) {
            // Ignorar registros internos de sincronización de Caja Diaria
            return
          }
          if (!grouped[item.categoria]) grouped[item.categoria] = []
          if (item.nombre.startsWith('__CAT_LABEL__:')) {
            dynamicLabels[item.categoria] = mayus(item.nombre.replace('__CAT_LABEL__:', ''))
          } else if (item.nombre.startsWith('__CATEGORY_HEADER__')) {
            const customName = item.nombre.replace('__CATEGORY_HEADER__', '').replace(/^:/, '')
            if (customName) dynamicLabels[item.categoria] = mayus(customName)
          } else {
            grouped[item.categoria].push(item.nombre)
          }
        })
        setMaestros((prev) => {
          const merged = { ...prev }
          Object.keys(grouped).forEach((cat) => {
            const combined = listaMayus([...(merged[cat] || []), ...grouped[cat]])
            merged[cat] = sortAlphabetical(combined)
          })
          return merged
        })
        if (Object.keys(cuitMap).length > 0) {
          setMaestrosCuit((prev) => ({ ...prev, ...cuitMap }))
        }
        if (Object.keys(dynamicLabels).length > 0) {
          setCustomCatalogLabels((prev) => ({ ...prev, ...dynamicLabels }))
        }
        // El estado de cierre de períodos se toma de la base (compartido entre todas las PCs).
        // Migración única: si la base todavía no tiene cierres pero esta PC sí los tenía guardados localmente, se suben.
        if (Object.keys(cerradosDb).length === 0) {
          let localCerrados = {}
          try {
            localCerrados = JSON.parse(localStorage.getItem('periodos_cerrados_v1') || '{}') || {}
          } catch {
            localCerrados = {}
          }
          const aSubir = Object.keys(localCerrados).filter((p) => localCerrados[p])
          if (aSubir.length > 0) {
            const { error: errCierre } = await supabase
              .from('maestros')
              .insert(aSubir.map((p) => ({ categoria: PERIODO_CERRADO_CATEGORIA, nombre: p, activo: true })))
            if (errCierre) {
              console.error('Error migrando períodos cerrados a Supabase:', errCierre.message)
            }
            // Aun si la subida falla, se mantienen cerrados en esta PC para no desbloquearlos por error
            aSubir.forEach((p) => {
              cerradosDb[p] = true
            })
          }
        }
        setPeriodosCerrados(cerradosDb)
      }

      // 3. Cargar Movimientos paginando de a 1000 filas.
      // Supabase (PostgREST) corta cada respuesta en 1000 filas como máximo aunque se pida un rango mayor,
      // por eso se piden páginas sucesivas hasta que una venga incompleta.
      const PAGE_SIZE = 1000
      let dbMovimientos = []
      let errMovs = null
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data: page, error } = await supabase
          .from('movimientos')
          .select('*')
          .order('fecha', { ascending: false })
          .order('id', { ascending: true }) // orden estable para que la paginación no repita ni saltee filas
          .range(from, from + PAGE_SIZE - 1)
        if (error) {
          errMovs = error
          break
        }
        dbMovimientos = dbMovimientos.concat(page || [])
        if (!page || page.length < PAGE_SIZE) break
      }

      if (errMovs) {
        alert('⚠️ No se pudieron cargar todos los movimientos desde la base de datos: ' + errMovs.message)
        console.error('Error cargando movimientos de Supabase:', errMovs.message)
      } else if (dbMovimientos) {
        const mapped = dbMovimientos.map((m) => {
          const taxInfo = decodeTaxMetadata(m.observaciones, m)
          return {
            id: m.id,
            fecha: m.fecha,
            facturaNro: m.factura_nro || '',
            tipoComprobante: taxInfo.tipoComprobante,
            netoGravado: taxInfo.netoGravado,
            alicuotaIva: taxInfo.alicuotaIva,
            ivaImporte: taxInfo.ivaImporte,
            ivaNoGravado: taxInfo.ivaNoGravado,
            percepciones: taxInfo.percepciones,
            rubro: m.rubro,
            empresaConcepto: m.empresa_concepto,
            detalle: m.detalle || '',
            detalleExtenso: m.detalle_extenso || '',
            realizadoEn: m.realizado_en || '',
            fechaPago: m.fecha_pago || '',
            chequeOperacion: m.cheque_operacion || '',
            mesPeriodo: m.mes_periodo || '',
            pagosS: Number(m.pagos_s || 0),
            ingresosS: Number(m.ingresos_s || 0),
            pagosMed: Number(m.pagos_med || 0),
            retencionesMed: Number(m.retenciones_med || 0),
            netoPagadoMed: Number(m.neto_pagado_med || 0),
            ingresosCFL: Number(m.ingresos_cfl ?? taxInfo.ingresosCFL ?? 0),
            ingresosCENS: Number(m.ingresos_cens ?? taxInfo.ingresosCENS ?? 0),
            ingresosBilleteras: Number(m.ingresos_billeteras ?? taxInfo.ingresosBilleteras ?? 0),
            alquilerCpoSalon: Number(m.alquiler_cpo_salon || 0),
            ventaCantina: Number(m.venta_cantina || 0),
            usoNatatorio: Number(m.uso_natatorio || 0),
            alquiConsultorios: Number(m.alqui_consultorios || 0),
            practicas: Number(m.practicas || 0),
            consultas: Number(m.consultas || 0),
            enfermeria: Number(m.enfermeria || 0),
            odontologia: Number(m.odontologia || 0),
            otIngresos: Number(m.ot_ingresos || 0),
            compensaciones: Number(m.compensaciones || 0),
            total: Number(m.total || 0),
            observaciones: taxInfo.cleanObservaciones
          }
        })
        setMovimientos(mapped)
      }
    } catch (err) {
      console.error('Error cargando de Supabase:', err)
    }
  }, [])

  // Solo se consulta la base cuando hay una sesión iniciada (las políticas RLS exigen usuario autenticado)
  useEffect(() => {
    if (!isAuthenticated) return
    loadDataFromSupabase()
  }, [isAuthenticated, loadDataFromSupabase])

  // Period / Year Filter State & Modal
  const [selectedYear, setSelectedYear] = useState('2026')
  const [isNewPeriodModalOpen, setIsNewPeriodModalOpen] = useState(false)
  const [newPeriodMonth, setNewPeriodMonth] = useState('ENERO')
  const [newPeriodYear, setNewPeriodYear] = useState('2026')

  // Extract unique years from existing period strings
  const availableYears = useMemo(() => {
    const yearsSet = new Set(['2025', '2026', '2027'])
    meses.forEach((m) => {
      const parts = (m || '').trim().split(' ')
      const yearPart = parts[parts.length - 1]
      if (yearPart) {
        const fullYear = yearPart.length === 2 ? `20${yearPart}` : yearPart
        yearsSet.add(fullYear)
      }
    })
    return Array.from(yearsSet).sort()
  }, [meses])

  // Filtered periods list based on selected year (cronológico)
  const filteredPeriods = useMemo(() => {
    const sorted = sortPeriodsChronologically(meses)
    if (selectedYear === 'TODOS') return sorted
    const shortYear = selectedYear.slice(-2)
    return sorted.filter((m) => {
      const parts = (m || '').trim().split(' ')
      const y = parts[parts.length - 1]
      return y === shortYear || y === selectedYear
    })
  }, [meses, selectedYear])

  // Handler to create new active period
  const handleCreatePeriod = async (e) => {
    e.preventDefault()
    const shortYear = newPeriodYear.slice(-2)
    const formattedPeriod = `${newPeriodMonth.toUpperCase()} ${shortYear}`

    if (meses.includes(formattedPeriod)) {
      alert(`El período "${formattedPeriod}" ya existe en el sistema.`)
      setSelectedMes(formattedPeriod)
      setIsNewPeriodModalOpen(false)
      return
    }

    const updated = sortPeriodsChronologically([...meses, formattedPeriod])
    setMeses(updated)
    setSelectedMes(formattedPeriod)
    setSelectedYear(newPeriodYear)
    setIsNewPeriodModalOpen(false)

    // Persistir en Supabase
    try {
      // upsert: crea el período o lo actualiza si ya existía (nombre es UNIQUE)
      const { error } = await supabase.from('periodos').upsert(
        [
          {
            nombre: formattedPeriod,
            anio: newPeriodYear,
            mes: newPeriodMonth.toUpperCase(),
            activo: true
          }
        ],
        { onConflict: 'nombre' }
      )
      reportDbError(`guardar el período "${formattedPeriod}"`, error)
    } catch (err) {
      reportDbError(`guardar el período "${formattedPeriod}"`, err)
    }
  }

  // Cuenta Corriente specific state
  const [selectedEntity, setSelectedEntity] = useState('')
  const [ccFilterType, setCcFilterType] = useState('TODOS') // 'TODOS' | 'PROVEEDORES' | 'MEDICOS' | 'EMPLEADOS'
  const [ccSaldoFilter, setCcSaldoFilter] = useState('TODOS') // 'TODOS' | 'CON_PENDIENTES' | 'AL_DIA'
  const [ccImputacionFilter, setCcImputacionFilter] = useState('TODOS') // 'TODOS' | 'FALTA_IMPUTAR' | 'IMPUTADOS'
  const [ccSearchTerm, setCcSearchTerm] = useState('')
  const [ccPeriodFilter, setCcPeriodFilter] = useState('TODOS')
  const [ccYearFilter, setCcYearFilter] = useState('TODOS')
  const [ccStartDate, setCcStartDate] = useState('')
  const [ccEndDate, setCcEndDate] = useState('')

  // Tablas Maestras CRUD state
  const [activeCatalogTab, setActiveCatalogTab] = useState('proveedores')
  const [newItemName, setNewItemName] = useState('')
  const [newItemCuit, setNewItemCuit] = useState('')
  const [editingItem, setEditingItem] = useState(null)
  const [catalogSearch, setCatalogSearch] = useState('')
  const [isNewCategoryModalOpen, setIsNewCategoryModalOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')

  // Catalog tab labels dictionary (estándar + personalizadas)
  const catalogLabels = useMemo(() => ({
    proveedores: 'Proveedores y Empresas',
    medicos: 'Médicos y Profesionales',
    conceptosGastos: 'Conceptos y Gastos',
    conceptosHonorarios: 'Honorarios Períodos',
    ingresosTipos: 'Conceptos de Ingresos',
    empleados: 'Personal y Empleados',
    sedes: 'Sedes y Ubicaciones',
    impuestos: 'Impuestos y Organismos',
    ...customCatalogLabels
  }), [customCatalogLabels])

  // Rubros disponibles dinámicos (estándar + catálogos maestros personalizados + rubros existentes)
  const availableRubros = useMemo(() => {
    const baseRubros = ['PROVEEDOR', 'EMPLEADOS', 'IMPUESTO', 'SEGUROS']
    const customRubros = Object.keys(maestros)
      .filter((k) => !['medicos', 'ingresosTipos', 'conceptosHonorarios'].includes(k))
      .map((k) => {
        if (k === 'proveedores') return 'PROVEEDOR'
        if (k === 'empleados') return 'EMPLEADOS'
        if (k === 'impuestos') return 'IMPUESTO'
        if (k === 'conceptosGastos') return 'CONCEPTOS GASTOS'
        if (k === 'sedes') return 'SEDES'
        return customCatalogLabels[k] ? customCatalogLabels[k].toUpperCase() : k.replace(/_/g, ' ').toUpperCase()
      })
    const fromMovs = (movimientos || []).map((m) => m.rubro).filter((r) => r && !['MÉDICO', 'INGRESOS'].includes(r))
    return Array.from(new Set([...baseRubros, ...customRubros, ...fromMovs])).sort((a, b) => a.localeCompare(b, 'es'))
  }, [maestros, customCatalogLabels, movimientos])

  // Obtener lista de entidades pertenecientes a un rubro
  const getEntityListForRubro = useCallback((rubro) => {
    if (!rubro) return maestros.proveedores || []
    const rUpper = String(rubro).toUpperCase().trim()

    if (rUpper === 'EMPLEADOS') return maestros.empleados || []
    if (rUpper === 'IMPUESTO' || rUpper === 'SEGUROS') return maestros.impuestos || []
    if (rUpper === 'MÉDICO' || rUpper === 'MEDICO') return maestros.medicos || []
    if (rUpper === 'PROVEEDOR') return maestros.proveedores || []
    if (rUpper === 'CONCEPTOS GASTOS' || rUpper === 'CONCEPTOSGASTOS') return maestros.conceptosGastos || []
    if (rUpper === 'SEDES') return maestros.sedes || []

    // Buscar coincidencia directa
    const directKey = rubro.replace(/\s+/g, '_')
    if (maestros[directKey] && maestros[directKey].length > 0) return maestros[directKey]
    if (maestros[rubro] && maestros[rubro].length > 0) return maestros[rubro]

    // Buscar por etiqueta personalizada
    const matchedKey = Object.keys(maestros).find((k) => {
      const label = (customCatalogLabels[k] || catalogLabels[k] || '').toUpperCase()
      return label === rUpper || k.toUpperCase() === rUpper
    })

    if (matchedKey && maestros[matchedKey] && maestros[matchedKey].length > 0) {
      return maestros[matchedKey]
    }

    if (maestros[directKey]) return maestros[directKey]
    if (matchedKey) return maestros[matchedKey]

    return maestros.proveedores || []
  }, [maestros, customCatalogLabels, catalogLabels])

  // Elementos a mostrar en Tablas Maestras (Búsqueda en TODAS las tablas o en la activa)
  const displayedCatalogItems = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase()
    if (!q) {
      const list =
        activeCatalogTab === 'conceptosHonorarios'
          ? sortPeriodosHonorarios(maestros[activeCatalogTab] || [])
          : sortAlphabetical(maestros[activeCatalogTab] || [])
      return list.map((item, index) => ({
        catalogKey: activeCatalogTab,
        item,
        index,
        isGlobal: false
      }))
    }

    const results = []
    Object.keys(maestros).forEach((catKey) => {
      const list = maestros[catKey] || []
      list.forEach((item) => {
        const itemCuit = (maestrosCuit[item] || '').toLowerCase()
        const catLabel = (catalogLabels[catKey] || catKey).toLowerCase()
        if (
          item.toLowerCase().includes(q) ||
          itemCuit.includes(q) ||
          catLabel.includes(q)
        ) {
          results.push({
            catalogKey: catKey,
            item,
            isGlobal: true
          })
        }
      })
    })

    return results
      .sort((a, b) => a.item.localeCompare(b.item, 'es'))
      .map((r, index) => ({ ...r, index }))
  }, [maestros, maestrosCuit, activeCatalogTab, catalogSearch, catalogLabels])

  // Handlers for Tablas Maestras con Supabase
  const handleAddItem = async (catalogKey) => {
    // Las tablas maestras se guardan siempre en MAYÚSCULAS
    const trimmed = newItemName.trim().replace(/\s+/g, ' ').toUpperCase()
    const trimmedCuit = newItemCuit.trim()
    if (!trimmed) return

    setMaestros((prev) => {
      const list = prev[catalogKey] || []
      if (list.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
        alert('Este registro ya existe en el catálogo.')
        return prev
      }
      return {
        ...prev,
        [catalogKey]: sortAlphabetical([...list, trimmed])
      }
    })

    if (trimmedCuit) {
      setMaestrosCuit((prev) => ({
        ...prev,
        [trimmed]: trimmedCuit
      }))
    }
    setNewItemName('')
    setNewItemCuit('')

    // Persistir en Supabase (upsert: inserta o, si ya existe, lo deja como está; sin borrar antes)
    try {
      const { error } = await supabase
        .from('maestros')
        .upsert([{ categoria: catalogKey, nombre: trimmed, activo: true }], { onConflict: 'categoria,nombre' })
      if (reportDbError(`guardar "${trimmed}" en el catálogo`, error)) return
      if (trimmedCuit) {
        await saveCuitRecord(trimmed, trimmedCuit)
      }
    } catch (err) {
      reportDbError(`guardar "${trimmed}" en el catálogo`, err)
    }
  }

  // Genera los 12 períodos de honorarios de un año ("Hon Ene 27" ... "Hon Dic 27"), solo los que falten
  const MESES_HON = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic']
  const anioSiguienteHonorarios = useMemo(() => {
    const anios = (maestros.conceptosHonorarios || [])
      .map((c) => String(c).match(/(\d{2})\s*$/))
      .filter(Boolean)
      .map((m) => Number(m[1]))
    if (!anios.length) return new Date().getFullYear() % 100
    // Si al último año todavía le faltan meses, se completa ese; si está completo, se genera el siguiente
    const ultimo = Math.max(...anios)
    return anios.filter((a) => a === ultimo).length < 12 ? ultimo : ultimo + 1
  }, [maestros.conceptosHonorarios])

  // Año a generar elegido por el usuario (vacío = el sugerido automáticamente)
  const [anioGenerarHon, setAnioGenerarHon] = useState('')

  const handleGenerarPeriodosHonorarios = async (anioElegido) => {
    const anio = Number(String(anioElegido).trim())
    const anioCompleto = anio < 100 ? 2000 + anio : anio
    if (!Number.isInteger(anioCompleto) || anioCompleto < 2000 || anioCompleto > 2099) {
      alert('Escriba un año válido de 4 cifras (por ejemplo 2028).')
      return
    }
    const yy = String(anioCompleto % 100).padStart(2, '0')
    const existentes = new Set((maestros.conceptosHonorarios || []).map((c) => String(c).trim().toLowerCase()))
    const nuevos = MESES_HON.map((m) => `HON ${m.toUpperCase()} ${yy}`).filter((n) => !existentes.has(n.toLowerCase()))
    if (nuevos.length === 0) {
      alert(`Los 12 períodos de honorarios de 20${yy} ya existen.`)
      return
    }
    if (!window.confirm(`¿Generar ${nuevos.length} períodos de honorarios de 20${yy}?

${nuevos.join(', ')}`)) return

    const { error } = await supabase
      .from('maestros')
      .upsert(nuevos.map((nombre) => ({ categoria: 'conceptosHonorarios', nombre, activo: true })), {
        onConflict: 'categoria,nombre'
      })
    if (reportDbError(`generar los períodos de honorarios de 20${yy}`, error)) return

    setMaestros((prev) => ({
      ...prev,
      conceptosHonorarios: sortAlphabetical([...(prev.conceptosHonorarios || []), ...nuevos])
    }))
    alert(`✅ Se generaron ${nuevos.length} períodos de honorarios de 20${yy}.`)
    setAnioGenerarHon('')
  }

  // Reemplaza el CUIT guardado de una entidad: primero inserta el nuevo y después borra los anteriores,
  // así si algo falla a mitad de camino nunca queda la entidad sin CUIT.
  const saveCuitRecord = async (entidad, cuit, entidadAnterior = null) => {
    const nuevoNombre = cuit ? `${entidad}:::${cuit}` : null
    if (nuevoNombre) {
      const { error } = await supabase
        .from('maestros')
        .upsert([{ categoria: '__CUIT_RECORD__', nombre: nuevoNombre, activo: true }], { onConflict: 'categoria,nombre' })
      if (reportDbError(`guardar el CUIT de "${entidad}"`, error)) return false
    }
    const nombres = [entidad, entidadAnterior].filter(Boolean)
    // Buscar registros de CUIT previos de estas entidades (comparación exacta del prefijo, sin comodines LIKE)
    const { data: previos, error: errPrev } = await supabase
      .from('maestros')
      .select('id, nombre')
      .eq('categoria', '__CUIT_RECORD__')
    if (reportDbError(`leer los CUIT de "${entidad}"`, errPrev)) return false
    const idsABorrar = (previos || [])
      .filter((r) => r.nombre !== nuevoNombre && nombres.some((n) => r.nombre.startsWith(`${n}:::`)))
      .map((r) => r.id)
    if (idsABorrar.length > 0) {
      const { error: errDel } = await supabase.from('maestros').delete().in('id', idsABorrar)
      if (reportDbError(`actualizar el CUIT de "${entidad}"`, errDel)) return false
    }
    return true
  }

  const handleCreateCategory = async (e) => {
    e.preventDefault()
    const trimmed = newCategoryName.trim().replace(/\s+/g, ' ').toUpperCase()
    if (!trimmed) return
    const key = trimmed.replace(/\s+/g, '_')
    if (maestros[key] || maestros[trimmed]) {
      alert('Esta tabla o catálogo ya existe.')
      setActiveCatalogTab(key)
      setIsNewCategoryModalOpen(false)
      return
    }

    setMaestros((prev) => ({
      ...prev,
      [key]: []
    }))
    setCustomCatalogLabels((prev) => ({
      ...prev,
      [key]: trimmed
    }))
    setActiveCatalogTab(key)
    setNewCategoryName('')
    setIsNewCategoryModalOpen(false)

    // Persistir categoría permanentemente en Supabase
    try {
      const { error } = await supabase.from('maestros').upsert(
        [
          {
            categoria: key,
            nombre: `__CAT_LABEL__:${trimmed}`,
            activo: true
          }
        ],
        { onConflict: 'categoria,nombre' }
      )
      reportDbError(`crear el catálogo "${trimmed}"`, error)
    } catch (err) {
      reportDbError(`crear el catálogo "${trimmed}"`, err)
    }
  }

  const handleDeleteCategory = async (catalogKey) => {
    const isStandard = ['proveedores', 'medicos', 'empleados', 'conceptosGastos', 'conceptosHonorarios', 'ingresosTipos', 'sedes', 'impuestos'].includes(catalogKey)
    if (isStandard) {
      alert('Las tablas maestras principales del sistema no pueden eliminarse.')
      return
    }
    const label = catalogLabels[catalogKey] || catalogKey
    if (!window.confirm(`¿Estás seguro de ELIMINAR la tabla/catálogo completo "${label}" y todos sus registros?`)) {
      return
    }

    setMaestros((prev) => {
      const copy = { ...prev }
      delete copy[catalogKey]
      return copy
    })
    setCustomCatalogLabels((prev) => {
      const copy = { ...prev }
      delete copy[catalogKey]
      return copy
    })
    setActiveCatalogTab('proveedores')

    try {
      const { error } = await supabase.from('maestros').delete().eq('categoria', catalogKey)
      reportDbError(`eliminar el catálogo "${label}"`, error)
    } catch (err) {
      reportDbError(`eliminar el catálogo "${label}"`, err)
    }
  }

  const handleStartEdit = (catalogKey, item) => {
    setEditingItem({
      catalogKey,
      oldVal: item,
      newVal: item,
      oldCuit: maestrosCuit[item] || '',
      newCuit: maestrosCuit[item] || ''
    })
  }

  const handleSaveEdit = async () => {
    if (!editingItem) return
    const { catalogKey, oldVal, newVal, newCuit } = editingItem
    const trimmed = newVal.trim().replace(/\s+/g, ' ').toUpperCase()
    const trimmedCuit = (newCuit || '').trim()
    if (!trimmed) return

    // Si el mismo nombre existe en otro catálogo (ej. un proveedor y un médico homónimos),
    // renombrar los movimientos cambiaría también los del otro. Se pregunta antes.
    const nameChanged = oldVal !== trimmed
    const otrosCatalogos = Object.keys(maestros).filter(
      (k) => k !== catalogKey && Array.isArray(maestros[k]) && maestros[k].includes(oldVal)
    )
    let renombrarMovimientos = nameChanged
    if (nameChanged && otrosCatalogos.length > 0) {
      renombrarMovimientos = window.confirm(
        `"${oldVal}" también existe en: ${otrosCatalogos.map((k) => catalogLabels[k] || k).join(', ')}.\n\n` +
          `¿Renombrar también los movimientos que usan ese nombre?\n\n` +
          `Aceptar = renombrar en catálogo y movimientos\nCancelar = renombrar solo en este catálogo`
      )
    }

    setMaestros((prev) => {
      const list = prev[catalogKey] || []
      const updated = list.map((x) => (x === oldVal ? trimmed : x))
      return {
        ...prev,
        [catalogKey]: sortAlphabetical(updated)
      }
    })

    setMaestrosCuit((prev) => {
      const copy = { ...prev }
      if (oldVal !== trimmed) {
        delete copy[oldVal]
      }
      if (trimmedCuit) {
        copy[trimmed] = trimmedCuit
      } else {
        delete copy[trimmed]
      }
      return copy
    })

    // Propagate name change to active movimientos
    if (renombrarMovimientos) {
      setMovimientos((prev) =>
        prev.map((m) => {
          if (m.empresaConcepto !== oldVal && m.realizadoEn !== oldVal) return m
          return {
            ...m,
            empresaConcepto: m.empresaConcepto === oldVal ? trimmed : m.empresaConcepto,
            realizadoEn: m.realizadoEn === oldVal ? trimmed : m.realizadoEn
          }
        })
      )
    }

    if (selectedEntity === oldVal) {
      setSelectedEntity(trimmed)
    }

    setEditingItem(null)

    // Persistir en Supabase
    try {
      if (nameChanged) {
        // Se actualiza el registro existente en lugar de borrar + insertar (si falla, no se pierde el original)
        const { error } = await supabase
          .from('maestros')
          .update({ nombre: trimmed })
          .match({ categoria: catalogKey, nombre: oldVal })
        if (reportDbError(`renombrar "${oldVal}" en el catálogo`, error)) return
      }
      // Antes, el CUIT solo se actualizaba si había uno nuevo; si se borraba, quedaba el viejo en la base
      if (trimmedCuit || maestrosCuit[oldVal] || maestrosCuit[trimmed]) {
        await saveCuitRecord(trimmed, trimmedCuit, nameChanged ? oldVal : null)
      }
      if (renombrarMovimientos) {
        // Mismo criterio que en pantalla: se renombran el concepto/empresa y la sede ("realizado en")
        const { error: errEmp } = await supabase
          .from('movimientos')
          .update({ empresa_concepto: trimmed })
          .eq('empresa_concepto', oldVal)
        reportDbError(`renombrar "${oldVal}" en los movimientos`, errEmp)
        const { error: errSede } = await supabase
          .from('movimientos')
          .update({ realizado_en: trimmed })
          .eq('realizado_en', oldVal)
        reportDbError(`renombrar la sede "${oldVal}" en los movimientos`, errSede)
      }
    } catch (err) {
      reportDbError(`actualizar "${oldVal}"`, err)
    }
  }

  const handleDeleteItem = async (catalogKey, itemToDelete) => {
    if (!window.confirm(`¿Estás seguro de eliminar "${itemToDelete}" del catálogo?`)) return

    setMaestros((prev) => {
      const list = prev[catalogKey] || []
      return {
        ...prev,
        [catalogKey]: list.filter((x) => x !== itemToDelete)
      }
    })

    setMaestrosCuit((prev) => {
      const copy = { ...prev }
      delete copy[itemToDelete]
      return copy
    })

    // Persistir eliminación en Supabase
    try {
      const { error } = await supabase.from('maestros').delete().match({ categoria: catalogKey, nombre: itemToDelete })
      if (reportDbError(`eliminar "${itemToDelete}" del catálogo`, error)) return
      await saveCuitRecord(itemToDelete, '')
    } catch (err) {
      reportDbError(`eliminar "${itemToDelete}" del catálogo`, err)
    }
  }

  // Helper para actualizar o agregar CUIT / CUIL de cualquier entidad en tiempo real
  const handleUpdateEntityCuit = async (entityName, newCuitValue, catalogCategory = null) => {
    const trimmedEntity = (entityName || '').trim()
    const trimmedCuit = (newCuitValue || '').trim()
    if (!trimmedEntity) return

    setMaestrosCuit((prev) => {
      const copy = { ...prev }
      if (trimmedCuit) {
        copy[trimmedEntity] = trimmedCuit
      } else {
        delete copy[trimmedEntity]
      }
      return copy
    })

    // Se guarda en la base solo cuando el CUIT está completo (11 números) o se borró del todo.
    // Antes se guardaba en cada tecla y quedaban CUIT a medio escribir y registros repetidos.
    const digitos = trimmedCuit.replace(/\D/g, '')
    if (trimmedCuit && digitos.length !== 11) return

    try {
      await saveCuitRecord(trimmedEntity, trimmedCuit)
    } catch (err) {
      reportDbError(`guardar el CUIT de "${trimmedEntity}"`, err)
    }
  }

  // Search & Filter for Libro Diario
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedRubro, setSelectedRubro] = useState('TODOS')
  const [selectedSede, setSelectedSede] = useState('TODAS')
  const [diarioSortOrder, setDiarioSortOrder] = useState('asc') // 'asc' (Cronológico) | 'desc' (Inverso)
  const [medicosPagoFilter, setMedicosPagoFilter] = useState('TODOS') // 'TODOS' | 'PENDIENTES' | 'PAGADOS'

  // Search & Filter for Cheques Module
  const [chequeSearchTerm, setChequeSearchTerm] = useState('')
  const [chequeFilterTipo, setChequeFilterTipo] = useState('TODOS') // 'TODOS' | 'PROPIO' | 'TERCERO'
  const [chequeFilterFormato, setChequeFilterFormato] = useState('TODOS') // 'TODOS' | 'FISICO' | 'ECHEQ'
  const [chequeFilterEstado, setChequeFilterEstado] = useState('TODOS') // 'TODOS' | 'VENCIDO' | 'HOY' | 'POR_VENCER' | 'PAGADOS' | 'PENDIENTES'
  const [chequeFilterMes, setChequeFilterMes] = useState('TODOS')
  const [isChequeHelpModalOpen, setIsChequeHelpModalOpen] = useState(false)
  const pasosAyudaCheq = usePasos(TITULOS_AYUDA_CHEQUES.length)
  const reiniciarPasosAyudaCheq = pasosAyudaCheq.reiniciar
  useEffect(() => {
    if (isChequeHelpModalOpen) reiniciarPasosAyudaCheq()
  }, [isChequeHelpModalOpen, reiniciarPasosAyudaCheq])
  const [copiedChequeHelp, setCopiedChequeHelp] = useState(false)

  const handleCopyChequeHelpText = () => {
    const text = `INSTRUCTIVO: GESTIÓN E IMPUTACIÓN DE CHEQUES

1. ¿Cuándo un cheque está "⏳ PENDIENTE"?
Un cheque figura como Pendiente mientras NO tenga cargada una Fecha de Pago / Cobro. Esto significa que está en cartera o emitido, pero aún no se cobró ni se debitó de la cuenta bancaria.

2. ¿Cómo SACARLO DE PENDIENTE e IMPUTARLO?
- Paso 1: En la pestaña "Cheques", haz clic sobre la fila del cheque a imputar.
- Paso 2: Se abrirá la ventana del movimiento. Baja hasta la sección "Estado y Medio de Pago".
- Paso 3: Haz clic en el botón verde "✓ Pagado Hoy" (o escribe la fecha en "Fecha de Pago").
- Paso 4: (Opcional) Indica la Referencia / Nº de Transf. / OP correspondiente.
- Paso 5: Haz clic en "Guardar Cambios". El cheque pasará a estado "✓ Pagado / Cobrado" y saldrá de los pendientes.

3. ¿Cómo VOLVER A DEJARLO EN PENDIENTE?
- Abre el cheque haciendo clic sobre él, en "Estado y Medio de Pago" presiona el botón "Dejar Pendiente" y haz clic en "Guardar Cambios".

4. CHEQUES ANULADOS, DEVUELTOS O CADUCADOS:
- Para cambiar a estos estados, escribe en el Detalle u Observaciones del cheque: "ANULADO", "DEVUELTO" o "CADUCADO". El sistema actualizará su estado automáticamente.`

    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text)
    }
    setCopiedChequeHelp(true)
    setTimeout(() => setCopiedChequeHelp(false), 2000)
  }

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [modalType, setModalType] = useState('EGRESO') // 'EGRESO' | 'MEDICO' | 'INGRESO'

  // Modal de carga por pasos (médicos tienen un paso extra de prestaciones)
  const titulosPasosMov =
    modalType === 'MEDICO'
      ? ['Médico y comprobante', 'Prestaciones', 'Importes', 'Pago']
      : modalType === 'INGRESO'
        ? ['Datos del ingreso', 'Importes', 'Cobro']
        : ['Proveedor y comprobante', 'Importes', 'Pago']
  const pasosMov = usePasos(titulosPasosMov.length)
  const reiniciarPasosMov = pasosMov.reiniciar
  // Cada vez que se abre el modal arranca desde el primer paso
  useEffect(() => {
    if (isModalOpen) reiniciarPasosMov()
  }, [isModalOpen, modalType, reiniciarPasosMov])

  const [editingId, setEditingId] = useState(null)
  const [isDropdownOpen, setIsDropdownOpen] = useState(false)
  const [entitySearchFilter, setEntitySearchFilter] = useState('')
  const [isBankDropdownOpen, setIsBankDropdownOpen] = useState(false)
  const [bankSearchFilter, setBankSearchFilter] = useState('')
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false)
  
  // Sede / Ubicación por defecto en las cargas: "OTROS" (tal como esté escrita en Tablas Maestras)
  const sedePorDefecto = useMemo(
    () => (maestros.sedes || []).find((s) => String(s).trim().toLowerCase() === 'otros') || 'OTROS',
    [maestros.sedes]
  )

  // Helper to obtain a fresh, blank form state for any modal type
  const getCleanFormData = useCallback((type = 'EGRESO') => {
    const today = getTodayLocalDate()
    return {
      fecha: today,
      mesPeriodo: getPeriodFromDate(today, meses) || selectedMes || 'OCTUBRE 26',
      facturaNro: '',
      rubro: type === 'MEDICO' ? 'MÉDICO' : type === 'INGRESO' ? 'INGRESOS' : 'PROVEEDOR',
      empresaConcepto: '',
      detalle: '',
      detalleExtenso: '',
      realizadoEn: sedePorDefecto,
      fechaPago: '',
      chequeOperacion: '',
      // Medio de Pago y Cheques
      medioPagoTipo: 'TRANSFERENCIA', // 'TRANSFERENCIA' | 'CHEQUE' | 'EFECTIVO' | 'DEBITO' | 'OTRO'
      chequeTipo: 'PROPIO', // 'PROPIO' | 'TERCERO'
      chequeFormato: 'FISICO', // 'FISICO' | 'ECHEQ'
      chequeNumero: '',
      chequeBanco: '',
      chequeFechaCobro: '',
      chequeEmisor: '',
      chequeTitular: '',
      chequeCuit: '',
      chequeCruzado: false,
      chequeNoALaOrden: false,
      // Desglose Fiscal e IVA (Libro IVA Compras)
      tipoComprobante: type === 'MEDICO' ? 'FACTURA_C' : type === 'INGRESO' ? 'RECIBO' : 'FACTURA_B',
      netoGravado: '',
      alicuotaIva: 21,
      ivaImporte: '',
      ivaNoGravado: '',
      percepciones: '',
      // Egresos
      pagosS: '',
      // Medicos
      pagosMed: '',
      aplicarRetencion: true,
      porcentajeRetencion: 5,
      retencionesMed: '',
      netoPagadoMed: '',
      medicoConsultasCant: '',
      medicoConsultasValor: '',
      medicoPracticasCant: '',
      medicoPracticasValor: '',
      medicoEcografiasCant: '',
      medicoEcografiasValor: '',
      medicoCirugiasCant: '',
      medicoCirugiasValor: '',
      medicoGuardiasCant: '',
      medicoGuardiasValor: '',
      medicoInformesCant: '',
      medicoInformesValor: '',
      medicoOtrasConcepto: '',
      medicoOtrasCantidad: '',
      medicoOtrasValor: '',
      medicoOtrasItems: [{ id: 'otra-1', concepto: '', cantidad: '', valor: '' }],
      medicoValorGlobal: '',
      // Ingresos Detallados
      ingresosCFL: '',
      ingresosCENS: '',
      ingresosBilleteras: '',
      alquiConsultorios: '',
      alquilerCpoSalon: '',
      ventaCantina: '',
      usoNatatorio: '',
      practicas: '',
      consultas: '',
      enfermeria: '',
      odontologia: '',
      otIngresos: '',
      compensaciones: '',
      observaciones: ''
    }
  }, [meses, selectedMes, sedePorDefecto])

  // Form State (siempre limpio)
  const [formData, setFormData] = useState(() => getCleanFormData('EGRESO'))

  // Format money helper
  const fmtMoney = (val) => {
    if (val === undefined || val === null || isNaN(val)) return '$ 0,00'
    const isNeg = val < 0
    const formatted = new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      minimumFractionDigits: 2
    }).format(Math.abs(val))
    return isNeg ? `- ${formatted}` : formatted
  }

  // Totals calculations
  const stats = useMemo(() => {
    let totalIngresos = 0
    let totalEgresosS = 0
    let totalPagosMed = 0
    let totalRetencionesMed = 0
    let totalNetoMed = 0

    const periodMovs = selectedMes
      ? movimientos.filter((m) => (m.mesPeriodo ? m.mesPeriodo.trim() === selectedMes.trim() : true))
      : movimientos

    periodMovs.forEach((m) => {
      if (m.rubro === 'PROVEEDOR' || m.rubro === 'EMPLEADOS' || m.rubro === 'IMPUESTO' || m.rubro === 'SEGUROS') {
        totalEgresosS += Number(m.pagosS || 0)
      } else if (m.rubro === 'MÉDICO') {
        totalPagosMed += Number(m.pagosMed || 0)
        totalRetencionesMed += Number(m.retencionesMed || 0)
        totalNetoMed += Number(m.netoPagadoMed || 0)
      } else if (m.rubro === 'INGRESOS') {
        const rowIngreso = Number(
          m.total || (
            Number(m.ingresosCFL || 0) +
            Number(m.ingresosCENS || 0) +
            Number(m.ingresosBilleteras || 0) +
            Number(m.alquiConsultorios || 0) +
            Number(m.alquilerCpoSalon || 0) +
            Number(m.ventaCantina || 0) +
            Number(m.usoNatatorio || 0) +
            Number(m.practicas || 0) +
            Number(m.consultas || 0) +
            Number(m.enfermeria || 0) +
            Number(m.odontologia || 0) +
            Number(m.otIngresos || 0) +
            Number(m.compensaciones || 0)
          )
        )
        totalIngresos += rowIngreso
      }
    })

    const totalEgresosTotal = totalEgresosS + totalNetoMed
    const saldoNeto = totalIngresos - totalEgresosTotal

    return {
      totalIngresos,
      totalEgresosS,
      totalPagosMed,
      totalRetencionesMed,
      totalNetoMed,
      totalEgresosTotal,
      saldoNeto,
      totalRegistros: periodMovs.length
    }
  }, [movimientos, selectedMes])

  // Helper para obtener la fecha efectiva para ordenar por Fecha Pago / Ref.
  const getFechaPagoRefSortKey = (m) => {
    if (m.fechaPago && typeof m.fechaPago === 'string' && m.fechaPago.trim() !== '') {
      const fp = m.fechaPago.trim()
      if (fp.includes('T')) return fp.split('T')[0]
      if (fp.includes('/')) {
        const parts = fp.split('/')
        if (parts.length === 3) {
          return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`
        }
      }
      return fp
    }
    const ref = `${m.chequeOperacion || ''} ${m.detalle || ''}`
    const cobroMatch = ref.match(/(?:cobro|pago|fecha)[:\s]*([0-9]{4}-[0-9]{2}-[0-9]{2})/i)
    if (cobroMatch) return cobroMatch[1]
    const slashMatch = ref.match(/(?:cobro|pago|fecha)[:\s]*([0-9]{1,2})\/([0-9]{1,2})\/([0-9]{4})/i)
    if (slashMatch) {
      return `${slashMatch[3]}-${slashMatch[2].padStart(2, '0')}-${slashMatch[1].padStart(2, '0')}`
    }
    if (m.fecha) {
      const f = String(m.fecha).trim()
      return f.includes('T') ? f.split('T')[0] : f
    }
    return '9999-99-99'
  }

  // Filtered and sorted movements for Libro Diario (ordenado por Fecha Pago / Ref.)
  const filteredMovimientos = useMemo(() => {
    return movimientos
      .filter((m) => {
        if (selectedMes && m.mesPeriodo && m.mesPeriodo.trim() !== selectedMes.trim()) {
          return false
        }

        const matchSearch =
          searchTerm === '' ||
          (m.empresaConcepto && m.empresaConcepto.toLowerCase().includes(searchTerm.toLowerCase())) ||
          (m.facturaNro && m.facturaNro.toLowerCase().includes(searchTerm.toLowerCase())) ||
          (m.detalle && m.detalle.toLowerCase().includes(searchTerm.toLowerCase())) ||
          (m.detalleExtenso && m.detalleExtenso.toLowerCase().includes(searchTerm.toLowerCase())) ||
          (m.chequeOperacion && m.chequeOperacion.toLowerCase().includes(searchTerm.toLowerCase()))

        const matchRubro = selectedRubro === 'TODOS' || m.rubro === selectedRubro
        const matchSede = selectedSede === 'TODAS' || m.realizadoEn === selectedSede

        return matchSearch && matchRubro && matchSede
      })
      .sort((a, b) => {
        const dateA = getFechaPagoRefSortKey(a)
        const dateB = getFechaPagoRefSortKey(b)
        let comp = 0
        if (dateA !== dateB) {
          comp = dateA.localeCompare(dateB)
        } else {
          const fA = a.fecha || ''
          const fB = b.fecha || ''
          if (fA !== fB) comp = fA.localeCompare(fB)
          else comp = String(a.id || '').localeCompare(String(b.id || ''))
        }
        return diarioSortOrder === 'desc' ? -comp : comp
      })
  }, [movimientos, selectedMes, searchTerm, selectedRubro, selectedSede, diarioSortOrder])

  // Helper para determinar si una categoría o rubro NO representa una cuenta corriente de entidad
  const isNonEntityCategory = useCallback((catName) => {
    if (!catName) return false
    const c = String(catName).toLowerCase().trim().replace(/[\s_]+/g, '')
    return [
      'impuestos', 'impuesto', 'tax', 'taxes',
      'rubros', 'rubro',
      'conceptosgastos', 'conceptosgasto', 'conceptos', 'concepto',
      'conceptoshonorarios', 'honorariosconceptos',
      'sedes', 'sede',
      'ingresostipos', 'ingresostipo', 'ingresos', 'ingreso',
      'organismos', 'organismo',
      'seguros', 'seguro'
    ].includes(c)
  }, [])

  // Helper de normalización para coincidencia robusta
  const normalizeEntityName = useCallback((s) => {
    return (s || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }, [])

  // ================= CUENTA CORRIENTE ENGINE =================
  const entidadesCC = useMemo(() => {
    const map = {}
    const normKeyMap = {} // normalizedName -> original key in map

    const registerEntity = (name, tipo) => {
      if (!name || name.startsWith('__')) return
      if (!map[name]) {
        map[name] = {
          nombre: name,
          tipo: tipo,
          totalDebito: 0,
          totalCredito: 0,
          movimientosCount: 0,
          pendientesCount: 0,
          montoPendiente: 0
        }
        const n = normalizeEntityName(name)
        if (n && !normKeyMap[n]) {
          normKeyMap[n] = name
        }
      }
    }

    // 1. Init standard maestros
    sortAlphabetical(maestros.proveedores || []).forEach((p) => registerEntity(p, 'PROVEEDOR'))
    sortAlphabetical(maestros.medicos || []).forEach((m) => registerEntity(m, 'MÉDICO'))
    sortAlphabetical(maestros.empleados || []).forEach((e) => registerEntity(e, 'EMPLEADOS'))

    // 2. Init custom catalogs & entity tables
    Object.keys(maestros).forEach((k) => {
      if (['proveedores', 'medicos', 'empleados'].includes(k.toLowerCase())) return
      if (isNonEntityCategory(k) || isNonEntityCategory(customCatalogLabels[k])) return
      const customType = (customCatalogLabels[k] || catalogLabels[k] || k.replace(/_/g, ' ')).toUpperCase()
      sortAlphabetical(maestros[k] || []).forEach((item) => registerEntity(item, customType))
    })

    const excludedEntities = new Set([
      ...(maestros.impuestos || []),
      ...(maestros.conceptosGastos || []),
      ...(maestros.conceptosHonorarios || []),
      ...(maestros.sedes || []),
      ...(maestros.ingresosTipos || []),
      ...(maestros.rubros || [])
    ])

    movimientos.forEach((m) => {
      const entName = m.empresaConcepto
      if (!entName) return

      // Excluir impuestos, seguros, ingresos generales y conceptos no asociados a cuentas corrientes
      if (isNonEntityCategory(m.rubro)) return
      if (excludedEntities.has(entName)) return

      // Buscar clave existente o coincidencia normalizada (ej: con/sin comas o mayúsculas)
      let targetKey = entName
      if (!map[targetKey]) {
        const n = normalizeEntityName(entName)
        if (normKeyMap[n] && map[normKeyMap[n]]) {
          targetKey = normKeyMap[n]
        } else {
          registerEntity(entName, m.rubro || 'PROVEEDOR')
          targetKey = entName
        }
      }

      map[targetKey].movimientosCount += 1

      if (m.rubro === 'MÉDICO') {
        const debito = Number(m.netoPagadoMed || m.pagosMed || 0)
        const credito = m.fechaPago ? debito : 0
        map[targetKey].totalDebito += debito
        map[targetKey].totalCredito += credito
        if (!m.fechaPago && debito > 0) {
          map[targetKey].pendientesCount += 1
          map[targetKey].montoPendiente += debito
        }
      } else {
        const monto = Number(m.pagosS || 0)
        const debito = monto
        const credito = m.fechaPago ? monto : 0
        map[targetKey].totalDebito += debito
        map[targetKey].totalCredito += credito
        if (!m.fechaPago && debito > 0) {
          map[targetKey].pendientesCount += 1
          map[targetKey].montoPendiente += debito
        }
      }
    })

    return Object.values(map)
      .map((ent) => ({
        ...ent,
        saldo: ent.totalDebito - ent.totalCredito
      }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
  }, [movimientos, maestros, customCatalogLabels, catalogLabels, isNonEntityCategory, normalizeEntityName])

  // Filtered entities list with strict alphabetical order and saldo/pending status filter
  const filteredEntidades = useMemo(() => {
    return entidadesCC.filter((e) => {
      const matchType =
        ccFilterType === 'TODOS' ||
        (ccFilterType === 'PROVEEDORES' && e.tipo === 'PROVEEDOR') ||
        (ccFilterType === 'MEDICOS' && e.tipo === 'MÉDICO') ||
        (ccFilterType === 'EMPLEADOS' && e.tipo === 'EMPLEADOS') ||
        e.tipo === ccFilterType ||
        (e.tipo && e.tipo.toUpperCase() === ccFilterType.toUpperCase())

      const matchSearch =
        ccSearchTerm === '' || e.nombre.toLowerCase().includes(ccSearchTerm.toLowerCase())

      const matchSaldo =
        ccSaldoFilter === 'TODOS' ||
        (ccSaldoFilter === 'CON_PENDIENTES' && (e.pendientesCount > 0 || e.saldo > 0)) ||
        (ccSaldoFilter === 'AL_DIA' && e.pendientesCount === 0 && e.saldo === 0)

      return matchType && matchSearch && matchSaldo
    })
  }, [entidadesCC, ccFilterType, ccSearchTerm, ccSaldoFilter])

  // Set default selected entity if empty
  useEffect(() => {
    if (!selectedEntity && filteredEntidades.length > 0) {
      const withMovs = filteredEntidades.find((e) => e.movimientosCount > 0) || filteredEntidades[0]
      setSelectedEntity(withMovs.nombre)
    }
  }, [filteredEntidades, selectedEntity])

  // Extract ledger movements with running balance for the selected entity
  const extractoCuenta = useMemo(() => {
    if (!selectedEntity) return { movimientos: [], totalDebito: 0, totalCredito: 0, saldoFinal: 0, totalPendientes: 0, montoPendiente: 0 }

    const selNorm = normalizeEntityName(selectedEntity)
    const entMovs = movimientos
      .filter((m) => {
        if (m.empresaConcepto !== selectedEntity && normalizeEntityName(m.empresaConcepto) !== selNorm) {
          return false
        }

        if (ccPeriodFilter !== 'TODOS') {
          if (m.mesPeriodo && m.mesPeriodo.trim() !== ccPeriodFilter.trim()) {
            return false
          }
        }

        if (ccYearFilter !== 'TODOS') {
          const yearSuffix = ccYearFilter.slice(-2)
          const matchesPeriodYear = m.mesPeriodo && m.mesPeriodo.includes(yearSuffix)
          const matchesDateYear = m.fecha && m.fecha.startsWith(ccYearFilter)
          if (!matchesPeriodYear && !matchesDateYear) return false
        }

        if (ccStartDate && m.fecha && m.fecha < ccStartDate) return false
        if (ccEndDate && m.fecha && m.fecha > ccEndDate) return false

        return true
      })
      .sort((a, b) => new Date(a.fecha) - new Date(b.fecha))

    let runningBalance = 0
    let sumDebito = 0
    let sumCredito = 0
    let totalPendientes = 0
    let montoPendiente = 0

    const allRows = []

    entMovs.forEach((m) => {
      let debito = 0
      let credito = 0
      let descripcion = m.detalle || 'Comprobante comercial'
      let comprobante = m.facturaNro || '-'
      const isPending = !m.fechaPago

      if (m.rubro === 'MÉDICO') {
        debito = Number(m.netoPagadoMed || m.pagosMed || 0)
        runningBalance += debito
        sumDebito += debito
        if (isPending) {
          totalPendientes += 1
          montoPendiente += debito
        }
        allRows.push({
          id: `${m.id}-dev`,
          movimientoOriginal: m,
          isPagoRow: false,
          faltaImputar: isPending,
          fecha: m.fecha,
          comprobante,
          tipoComprobante: 'Factura / Liquidación Honorario',
          detalle: `${descripcion} (Bruto: ${fmtMoney(m.pagosMed)} - Ret: ${fmtMoney(m.retencionesMed)})`,
          referencia: m.realizadoEn || 'Sede',
          debito,
          credito: 0,
          saldo: runningBalance
        })

        if (m.fechaPago) {
          credito = debito
          runningBalance -= credito
          sumCredito += credito
          allRows.push({
            id: `${m.id}-pago`,
            movimientoOriginal: m,
            isPagoRow: true,
            faltaImputar: false,
            fecha: m.fechaPago,
            comprobante: m.chequeOperacion || 'OP-TRANSF',
            tipoComprobante: 'Orden de Pago / Cheque',
            detalle: `Cancelación Honorario ${m.detalle || ''} - Ref: ${m.chequeOperacion || 'Efectivo/Banco'}`,
            referencia: m.realizadoEn || 'Sede',
            debito: 0,
            credito,
            saldo: runningBalance
          })
        }
      } else if (m.rubro === 'INGRESOS') {
        const monto = Number(m.total || 0)
        debito = monto
        runningBalance += debito
        sumDebito += debito
        if (isPending) {
          totalPendientes += 1
          montoPendiente += debito
        }
        allRows.push({
          id: `${m.id}-ing`,
          movimientoOriginal: m,
          isPagoRow: false,
          faltaImputar: isPending,
          fecha: m.fecha,
          comprobante,
          tipoComprobante: 'Recibo de Ingreso',
          detalle: descripcion,
          referencia: m.realizadoEn,
          debito,
          credito: 0,
          saldo: runningBalance
        })
      } else {
        const monto = Number(m.pagosS || 0)
        debito = monto
        runningBalance += debito
        sumDebito += debito
        if (isPending) {
          totalPendientes += 1
          montoPendiente += debito
        }
        allRows.push({
          id: `${m.id}-fac`,
          movimientoOriginal: m,
          isPagoRow: false,
          faltaImputar: isPending,
          fecha: m.fecha,
          comprobante,
          tipoComprobante: 'Factura / Comprobante de Compra',
          detalle: `${descripcion} ${m.realizadoEn ? `[${m.realizadoEn}]` : ''}`,
          referencia: m.chequeOperacion || '',
          debito,
          credito: 0,
          saldo: runningBalance
        })

        if (m.fechaPago) {
          credito = monto
          runningBalance -= credito
          sumCredito += credito
          allRows.push({
            id: `${m.id}-pago`,
            movimientoOriginal: m,
            isPagoRow: true,
            faltaImputar: false,
            fecha: m.fechaPago,
            comprobante: m.chequeOperacion || 'OP-PAGO',
            tipoComprobante: 'Orden de Pago / Comprobante de Cancelación',
            detalle: `Pago Fac. ${comprobante} - Medio: ${m.chequeOperacion || 'Transferencia Bancaria'}`,
            referencia: m.realizadoEn || '',
            debito: 0,
            credito,
            saldo: runningBalance
          })
        }
      }
    })

    const filteredRows = allRows.filter((r) => {
      if (ccImputacionFilter === 'FALTA_IMPUTAR') {
        return r.faltaImputar === true
      }
      if (ccImputacionFilter === 'IMPUTADOS') {
        return !r.faltaImputar
      }
      return true
    })

    return {
      movimientos: filteredRows,
      totalDebito: sumDebito,
      totalCredito: sumCredito,
      saldoFinal: runningBalance,
      totalPendientes,
      montoPendiente
    }
  }, [selectedEntity, movimientos, ccPeriodFilter, ccYearFilter, ccStartDate, ccEndDate, ccImputacionFilter])

  // Helper to export Cuenta Corriente Ledger to CSV/Excel
  const handleExportCCExcel = () => {
    if (!selectedEntity || extractoCuenta.movimientos.length === 0) {
      alert('No hay movimientos para exportar en este período o rango seleccionado.')
      return
    }

    const headers = ['Fecha', 'Comprobante', 'Tipo de Asiento', 'Detalle / Concepto', 'Referencia', 'Debito (+)', 'Credito (-)', 'Saldo Acumulado']
    const rows = extractoCuenta.movimientos.map((r) => [
      `"${formatDateDMYOrEmpty(r.fecha)}"`,
      `"${r.comprobante}"`,
      `"${r.tipoComprobante}"`,
      `"${(r.detalle || '').replace(/"/g, '""')}"`,
      `"${r.referencia || ''}"`,
      r.debito ? r.debito.toFixed(2) : '0.00',
      r.credito ? r.credito.toFixed(2) : '0.00',
      r.saldo ? r.saldo.toFixed(2) : '0.00'
    ])

    rows.push([])
    rows.push(['"TOTALES"', '""', '""', '""', '""', extractoCuenta.totalDebito.toFixed(2), extractoCuenta.totalCredito.toFixed(2), extractoCuenta.saldoFinal.toFixed(2)])

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map((e) => e.join(';'))].join('\r\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.setAttribute('href', url)
    const sanitizedName = selectedEntity.replace(/[^a-zA-Z0-9_-]/g, '_')
    const rangeTag = ccStartDate || ccEndDate ? `${ccStartDate || 'Inicio'}_a_${ccEndDate || 'Fin'}` : ccYearFilter !== 'TODOS' ? ccYearFilter : 'Historico'
    link.setAttribute('download', `Extracto_CC_${sanitizedName}_${rangeTag}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  // Medical Liquidation Summary & Counts
  const medicosCounts = useMemo(() => {
    const medMovs = movimientos.filter((m) => {
      if (m.rubro !== 'MÉDICO') return false
      if (selectedMes && m.mesPeriodo && m.mesPeriodo.trim() !== selectedMes.trim()) return false
      return true
    })
    const total = medMovs.length
    const pendientes = medMovs.filter((m) => !m.fechaPago).length
    const pagados = medMovs.filter((m) => !!m.fechaPago).length
    return { total, pendientes, pagados }
  }, [movimientos, selectedMes])

  const medicosData = useMemo(() => {
    return movimientos.filter((m) => {
      if (m.rubro !== 'MÉDICO') return false
      if (selectedMes && m.mesPeriodo && m.mesPeriodo.trim() !== selectedMes.trim()) return false
      if (medicosPagoFilter === 'PENDIENTES' && m.fechaPago) return false
      if (medicosPagoFilter === 'PAGADOS' && !m.fechaPago) return false
      return true
    })
  }, [movimientos, selectedMes, medicosPagoFilter])

  // Chart Data: Egresos by Rubro
  const egresosPorRubroData = useMemo(() => {
    const rubrosMap = {}
    const periodMovs = selectedMes
      ? movimientos.filter((m) => (m.mesPeriodo ? m.mesPeriodo.trim() === selectedMes.trim() : true))
      : movimientos

    periodMovs.forEach((m) => {
      if (m.rubro === 'INGRESOS') return
      const r = m.rubro || 'OTROS'
      const amount = Number(m.pagosS || 0) + Number(m.netoPagadoMed || 0)
      rubrosMap[r] = (rubrosMap[r] || 0) + amount
    })
    return Object.keys(rubrosMap).map((k) => ({
      name: k,
      valor: rubrosMap[k]
    }))
  }, [movimientos, selectedMes])

  // Chart Data 2: Evolución Mensual
  const evolucionMensualData = useMemo(() => {
    const periodosList = meses.slice().reverse()
    return periodosList.map((p) => {
      const pMovs = movimientos.filter((m) => m.mesPeriodo && m.mesPeriodo.trim() === p.trim())
      let ing = 0
      let egr = 0

      pMovs.forEach((m) => {
        if (m.rubro === 'INGRESOS') {
          ing += Number(
            m.total || (
              Number(m.ingresosCFL || 0) +
              Number(m.ingresosCENS || 0) +
              Number(m.ingresosBilleteras || 0) +
              Number(m.alquiConsultorios || 0) +
              Number(m.alquilerCpoSalon || 0) +
              Number(m.ventaCantina || 0) +
              Number(m.usoNatatorio || 0) +
              Number(m.practicas || 0) +
              Number(m.consultas || 0) +
              Number(m.enfermeria || 0) +
              Number(m.odontologia || 0) +
              Number(m.otIngresos || 0) +
              Number(m.compensaciones || 0)
            )
          )
        } else {
          egr += Number(m.pagosS || 0) + Number(m.netoPagadoMed || 0)
        }
      })

      return {
        mes: p,
        Ingresos: ing,
        Egresos: egr,
        Superavit: ing - egr
      }
    })
  }, [meses, movimientos])

  // Chart Data 3: Distribución del Gasto por Sede
  const gastosPorSedeData = useMemo(() => {
    const sedeMap = {}
    const periodMovs = selectedMes
      ? movimientos.filter((m) => (m.mesPeriodo ? m.mesPeriodo.trim() === selectedMes.trim() : true))
      : movimientos

    periodMovs.forEach((m) => {
      if (m.rubro === 'INGRESOS') return
      const s = m.realizadoEn || 'POLICLINICA AMOS'
      const amount = Number(m.pagosS || 0) + Number(m.netoPagadoMed || 0)
      sedeMap[s] = (sedeMap[s] || 0) + amount
    })

    return Object.keys(sedeMap)
      .map((k) => ({ name: k, total: sedeMap[k] }))
      .sort((a, b) => b.total - a.total)
  }, [movimientos, selectedMes])

  // Chart Data 4: Top 5 Entidades con Mayor Gasto
  const topEntidadesGasto = useMemo(() => {
    const entMap = {}
    const periodMovs = selectedMes
      ? movimientos.filter((m) => (m.mesPeriodo ? m.mesPeriodo.trim() === selectedMes.trim() : true))
      : movimientos

    periodMovs.forEach((m) => {
      if (m.rubro === 'INGRESOS') return
      const ent = m.empresaConcepto || 'Sin Especificar'
      const amount = Number(m.pagosS || 0) + Number(m.netoPagadoMed || 0)
      if (!entMap[ent]) {
        entMap[ent] = { nombre: ent, total: 0, rubro: m.rubro }
      }
      entMap[ent].total += amount
    })

    return Object.values(entMap)
      .sort((a, b) => b.total - a.total)
      .slice(0, 5)
  }, [movimientos, selectedMes])

  const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899']

  // Cheque Alerts & Notifications (Vencimientos, En Período, Por Vencer)
  const chequeAlerts = useMemo(() => {
    const todayStr = getTodayLocalDate()
    const today = new Date(todayStr + 'T00:00:00')
    const alerts = []

    movimientos.forEach((m) => {
      const ref = `${m.chequeOperacion || ''} ${m.detalle || ''} ${m.facturaNro || ''}`
      const upper = ref.toUpperCase()
      const isCheque =
        upper.includes('CHEQUE') ||
        upper.includes('CHQ') ||
        upper.includes('ECHEQ') ||
        upper.includes('E-CHEQ') ||
        (m.facturaNro && (m.facturaNro.startsWith('CHQ') || m.facturaNro.startsWith('ECHQ')))
      if (!isCheque) return

      // Extraer fecha de cobro/vencimiento si existe
      let cobroDateStr = null
      const cobroMatch = ref.match(/Cobro:?\s*([0-9]{4}-[0-9]{2}-[0-9]{2})/i)
      if (cobroMatch) {
        cobroDateStr = cobroMatch[1]
      } else {
        const slashMatch = ref.match(/Cobro:?\s*([0-9]{2})\/([0-9]{2})\/([0-9]{4})/i)
        if (slashMatch) {
          cobroDateStr = `${slashMatch[3]}-${slashMatch[2]}-${slashMatch[1]}`
        }
      }

      // Si no tiene fecha de cobro específica, usamos la fecha del movimiento o de pago
      const effectiveDateStr = cobroDateStr || (m.fechaPago ? String(m.fechaPago).slice(0, 10) : String(m.fecha).slice(0, 10))
      if (!effectiveDateStr) return

      const targetDate = new Date(effectiveDateStr + 'T00:00:00')
      const diffTime = targetDate.getTime() - today.getTime()
      const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24))

      const importe = Number(m.pagosS || m.netoPagadoMed || m.total || 0)
      const entidad = m.empresaConcepto || 'Sin Especificar'
      const isPagado = !!m.fechaPago

      const obsUpper = `${m.observaciones || ''} ${m.detalleExtenso || ''} ${m.chequeOperacion || ''}`.toUpperCase()
      const isAnulado = obsUpper.includes('ANULADO')
      const isCaducado = obsUpper.includes('CADUCADO')
      const isDevuelto = obsUpper.includes('DEVOLUCION') || obsUpper.includes('DEVUELTO')

      let status = 'ACTIVO' // 'ACTIVO' | 'PAGADO' | 'ANULADO' | 'CADUCADO' | 'DEVUELTO' | 'VENCIDO' | 'HOY' | 'POR_VENCER'
      let severity = 'info'
      let label = ''

      if (isAnulado) {
        status = 'ANULADO'
        severity = 'anulado'
        label = '⊘ Anulado'
      } else if (isCaducado) {
        status = 'CADUCADO'
        severity = 'caducado'
        label = '⌛ Caducado'
      } else if (isDevuelto) {
        status = 'DEVUELTO'
        severity = 'devuelto'
        label = '↩ Devuelto'
      } else if (isPagado) {
        status = 'PAGADO'
        severity = 'success'
        label = m.fechaPago ? `✓ Cobrado (${formatDateDMY(m.fechaPago)})` : '✓ Cobrado / Pagado'
      } else if (diffDays < 0) {
        status = 'VENCIDO'
        severity = 'danger'
        label = `Vencido hace ${Math.abs(diffDays)} ${Math.abs(diffDays) === 1 ? 'día' : 'días'}`
      } else if (diffDays === 0) {
        status = 'HOY'
        severity = 'today'
        label = 'Vence HOY'
      } else if (diffDays <= 7) {
        status = 'POR_VENCER'
        severity = 'warning'
        label = `Vence en ${diffDays} ${diffDays === 1 ? 'día' : 'días'}`
      } else {
        status = 'ACTIVO'
        severity = 'activo'
        label = `🟢 Activo en Cartera`
      }

      const isECheq = upper.includes('ECHEQ') || upper.includes('E-CHEQ') || upper.includes('ELECTR')

      alerts.push({
        id: m.id,
        movimiento: m,
        entidad,
        importe,
        fechaCobro: effectiveDateStr,
        diffDays,
        status,
        severity,
        label,
        isPagado,
        isAnulado,
        isCaducado,
        isDevuelto,
        chequeRef: m.chequeOperacion || ref,
        tipo: upper.includes('TERCERO') ? 'Tercero' : 'Propio',
        formato: isECheq ? 'E-Cheq' : 'Físico',
        rubro: m.rubro
      })
    })

    // Ordenar: primero los más críticos (vencidos sin pagar, hoy, próximos a vencer, activos, etc.)
    const isSpecialClosed = (a) => a.status === 'ANULADO' || a.status === 'CADUCADO' || a.status === 'DEVUELTO' || a.status === 'PAGADO'
    alerts.sort((a, b) => {
      if (isSpecialClosed(a) && !isSpecialClosed(b)) return 1
      if (!isSpecialClosed(a) && isSpecialClosed(b)) return -1
      return a.diffDays - b.diffDays
    })

    // Alertas críticas: ÚNICAMENTE los cheques vencidos (sin cobrar / sin pagar)
    const criticos = alerts.filter((a) => !a.isPagado && !isSpecialClosed(a) && a.status === 'VENCIDO')
    const vencidosCount = criticos.length
    const hoyCount = alerts.filter((a) => !a.isPagado && !isSpecialClosed(a) && a.status === 'HOY').length
    const porVencerCount = alerts.filter((a) => !a.isPagado && !isSpecialClosed(a) && a.status === 'POR_VENCER').length
    const activosCount = alerts.filter((a) => !a.isPagado && !isSpecialClosed(a)).length
    const pagadosCount = alerts.filter((a) => a.status === 'PAGADO').length
    const anuladosCount = alerts.filter((a) => a.status === 'ANULADO').length
    const caducadosCount = alerts.filter((a) => a.status === 'CADUCADO').length
    const devueltosCount = alerts.filter((a) => a.status === 'DEVUELTO').length

    return {
      all: alerts,
      criticos,
      vencidosCount,
      hoyCount,
      porVencerCount,
      activosCount,
      pagadosCount,
      anuladosCount,
      caducadosCount,
      devueltosCount,
      totalAlertas: vencidosCount
    }
  }, [movimientos, selectedMes])

  // Cheques filtrados según los controles de búsqueda del módulo
  const filteredCheques = useMemo(() => {
    return chequeAlerts.all.filter((item) => {
      if (chequeSearchTerm) {
        // Búsqueda flexible: sin importar mayúsculas, acentos, "&" o "y", ni el orden de las palabras
        const normalizar = (t) =>
          String(t || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/&/g, ' y ')
        const texto = normalizar(
          [item.entidad, item.chequeRef, item.movimiento.detalle, item.movimiento.facturaNro, item.movimiento.observaciones, item.importe].join(' ')
        )
        const palabras = normalizar(chequeSearchTerm).split(/[\s.,]+/).filter((w) => w && w !== 'y')
        if (!palabras.every((w) => texto.includes(w))) return false
      }

      if (chequeFilterTipo !== 'TODOS') {
        if (chequeFilterTipo === 'PROPIO' && item.tipo !== 'Propio') return false
        if (chequeFilterTipo === 'TERCERO' && item.tipo !== 'Tercero') return false
      }

      if (chequeFilterFormato !== 'TODOS') {
        if (chequeFilterFormato === 'ECHEQ' && item.formato !== 'E-Cheq') return false
        if (chequeFilterFormato === 'FISICO' && item.formato !== 'Físico') return false
      }

      if (chequeFilterEstado !== 'TODOS') {
        if (chequeFilterEstado === 'ACTIVOS' && (item.isPagado || item.status === 'ANULADO' || item.status === 'CADUCADO' || item.status === 'DEVUELTO')) return false
        if (chequeFilterEstado === 'PAGADOS' && item.status !== 'PAGADO') return false
        if (chequeFilterEstado === 'ANULADOS' && item.status !== 'ANULADO') return false
        if (chequeFilterEstado === 'CADUCADOS' && item.status !== 'CADUCADO') return false
        if (chequeFilterEstado === 'DEVUELTOS' && item.status !== 'DEVUELTO') return false
        if (chequeFilterEstado === 'VENCIDO' && item.status !== 'VENCIDO') return false
        if (chequeFilterEstado === 'HOY' && item.status !== 'HOY') return false
        if (chequeFilterEstado === 'POR_VENCER' && item.status !== 'POR_VENCER') return false
      }

      if (chequeFilterMes !== 'TODOS') {
        if (chequeFilterMes === 'ACTIVO') {
          if (item.movimiento.mesPeriodo && item.movimiento.mesPeriodo.trim() !== selectedMes.trim()) return false
        } else {
          if (item.movimiento.mesPeriodo && item.movimiento.mesPeriodo.trim() !== chequeFilterMes.trim()) return false
        }
      }

      return true
    })
  }, [chequeAlerts.all, chequeSearchTerm, chequeFilterTipo, chequeFilterFormato, chequeFilterEstado, chequeFilterMes, selectedMes])

  // Helper para exportar Cheques a Excel (CSV con formato compatible con Microsoft Excel)
  const exportChequesToExcel = (chequesToExport = []) => {
    if (!chequesToExport || chequesToExport.length === 0) {
      alert('No hay cheques para exportar con los filtros seleccionados.')
      return
    }

    const headers = [
      'Titular / Beneficiario',
      'Rubro',
      'Mes / Período',
      'Tipo Cheque',
      'Formato',
      'Estado Vencimiento',
      'Fecha Cobro / Vto',
      'Fecha Emisión',
      'Referencia / Banco',
      'Detalle',
      'Importe',
      'Estado de Pago'
    ]

    const rows = chequesToExport.map((c) => [
      `"${(c.entidad || '').replace(/"/g, '""')}"`,
      `"${(c.rubro || '').replace(/"/g, '""')}"`,
      `"${(c.movimiento.mesPeriodo || '').replace(/"/g, '""')}"`,
      `"${c.tipo}"`,
      `"${c.formato}"`,
      `"${c.label}"`,
      `"${formatDateDMY(c.fechaCobro)}"`,
      `"${formatDateDMY(c.movimiento.fecha)}"`,
      `"${(c.chequeRef || '').replace(/"/g, '""')}"`,
      `"${(c.movimiento.detalle || '').replace(/"/g, '""')}"`,
      Number(c.importe || 0).toFixed(2),
      `"${c.isPagado ? 'Pagado' : 'Pendiente'}"`
    ])

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const fileName = `Reporte_Cheques_${selectedMes.replace(/\s+/g, '_')}_${getTodayLocalDate()}.csv`
    link.setAttribute('href', url)
    link.setAttribute('download', fileName)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  // Handle Form Change with Auto Calculations
  const handleInputChange = (field, value) => {
    setFormData((prev) => {
      const updated = { ...prev, [field]: value }

      // Empleados: los ítems pagados arman el detalle y el total
      if (field === 'itemsEmpleado') {
        const r = resumirItemsEmpleado(value)
        updated.detalle = r.detalle
        updated.detalleExtenso = r.detalleExtenso
        if (r.total > 0) updated.pagosS = r.total.toFixed(2)
      }
      if (field === 'rubro' && value === 'EMPLEADOS') {
        updated.facturaNro = ''
        updated.tipoComprobante = 'RECIBO_X'
        if (!prev.itemsEmpleado?.length) updated.itemsEmpleado = [{ concepto: '', importe: '' }]
      }

      // Período contable automático (solo en cargas nuevas y si no se eligió a mano):
      //  - con fecha de pago -> mes del PAGO (ej. factura de noviembre pagada en diciembre = DICIEMBRE)
      //  - pendiente de pago -> mes de la fecha del comprobante
      if (field === 'mesPeriodo') {
        updated.periodoManual = true
      } else if (!editingId && !prev.periodoManual && (field === 'fecha' || field === 'fechaPago')) {
        const fechaBase = updated.fechaPago || updated.fecha
        const autoPeriod = getPeriodFromDate(fechaBase, meses)
        if (autoPeriod) {
          updated.mesPeriodo = autoPeriod
        }
      }

      if (field === 'pagosMed' || field === 'aplicarRetencion' || field === 'porcentajeRetencion') {
        const bruto = parseFloat(field === 'pagosMed' ? value : prev.pagosMed) || 0
        const isAplicar = field === 'aplicarRetencion' ? value : prev.aplicarRetencion
        const pct = parseFloat(field === 'porcentajeRetencion' ? value : prev.porcentajeRetencion) || 0

        if (!isAplicar || bruto === 0) {
          updated.retencionesMed = '0.00'
          updated.netoPagadoMed = bruto.toFixed(2)
        } else {
          const ret = bruto * (pct / 100)
          updated.retencionesMed = ret.toFixed(2)
          updated.netoPagadoMed = (bruto - ret).toFixed(2)
        }
      } else if (field === 'retencionesMed') {
        const bruto = parseFloat(prev.pagosMed) || 0
        const ret = parseFloat(value) || 0
        updated.netoPagadoMed = (bruto - ret).toFixed(2)
      } else if (field === 'netoGravado' || field === 'alicuotaIva' || field === 'ivaNoGravado' || field === 'percepciones') {
        const neto = parseFloat(field === 'netoGravado' ? value : prev.netoGravado) || 0
        const alic = parseFloat(field === 'alicuotaIva' ? value : prev.alicuotaIva) || 0
        const noGrav = parseFloat(field === 'ivaNoGravado' ? value : prev.ivaNoGravado) || 0
        const percep = parseFloat(field === 'percepciones' ? value : prev.percepciones) || 0

        const ivaCalc = neto * (alic / 100)
        const totalCalc = neto + ivaCalc + noGrav + percep

        updated.ivaImporte = ivaCalc > 0 ? ivaCalc.toFixed(2) : '0.00'
        if (totalCalc > 0 && modalType === 'EGRESO') {
          updated.pagosS = totalCalc.toFixed(2)
        }
      }

      return updated
    })
  }

  // Sincronizar desglose de prestaciones médicas con valores independientes por cada prestación
  const handleSyncMedicoDesglose = (overrides = {}) => {
    setFormData((prev) => {
      const updated = { ...prev, ...overrides }

      const items = [
        {
          nombre: 'consultas',
          cant: parseInt(updated.medicoConsultasCant, 10) || 0,
          valor: parseFloat(updated.medicoConsultasValor) || 0,
          label: (parseInt(updated.medicoConsultasCant, 10) || 0) === 1 ? 'consulta' : 'consultas'
        },
        {
          nombre: 'prácticas',
          cant: parseInt(updated.medicoPracticasCant, 10) || 0,
          valor: parseFloat(updated.medicoPracticasValor) || 0,
          label: (parseInt(updated.medicoPracticasCant, 10) || 0) === 1 ? 'práctica' : 'prácticas'
        },
        {
          nombre: 'ecografías',
          cant: parseInt(updated.medicoEcografiasCant, 10) || 0,
          valor: parseFloat(updated.medicoEcografiasValor) || 0,
          label: (parseInt(updated.medicoEcografiasCant, 10) || 0) === 1 ? 'ecografía' : 'ecografías'
        },
        {
          nombre: 'cirugías',
          cant: parseInt(updated.medicoCirugiasCant, 10) || 0,
          valor: parseFloat(updated.medicoCirugiasValor) || 0,
          label: (parseInt(updated.medicoCirugiasCant, 10) || 0) === 1 ? 'cirugía' : 'cirugías'
        },
        {
          nombre: 'guardias',
          cant: parseInt(updated.medicoGuardiasCant, 10) || 0,
          valor: parseFloat(updated.medicoGuardiasValor) || 0,
          label: (parseInt(updated.medicoGuardiasCant, 10) || 0) === 1 ? 'guardia' : 'guardias'
        },
        {
          nombre: 'informes',
          cant: parseInt(updated.medicoInformesCant, 10) || 0,
          valor: parseFloat(updated.medicoInformesValor) || 0,
          label: (parseInt(updated.medicoInformesCant, 10) || 0) === 1 ? 'informe' : 'informes'
        }
      ]

      // Prestaciones personalizadas adicionales (soporte para múltiples ítems)
      const customList = Array.isArray(updated.medicoOtrasItems) ? updated.medicoOtrasItems : []
      if (customList.length > 0) {
        customList.forEach((it) => {
          const itCant = parseInt(it.cantidad, 10) || 0
          const itVal = parseFloat(it.valor) || 0
          const itConc = (it.concepto || 'otra prestación').trim().toLowerCase()
          if (itCant > 0) {
            items.push({
              nombre: itConc,
              cant: itCant,
              valor: itVal,
              label: itConc
            })
          }
        })
      } else {
        const oCant = parseInt(updated.medicoOtrasCantidad, 10) || 0
        const oVal = parseFloat(updated.medicoOtrasValor) || 0
        const oConc = (updated.medicoOtrasConcepto || 'otra prestación').trim().toLowerCase()
        if (oCant > 0) {
          items.push({
            nombre: oConc,
            cant: oCant,
            valor: oVal,
            label: oConc
          })
        }
      }

      const activeItems = items.filter((it) => it.cant > 0)

      if (activeItems.length > 0) {
        const prices = activeItems.filter((it) => it.valor > 0).map((it) => it.valor)
        const allSamePrice = prices.length === activeItems.length && prices.every((p) => p === prices[0])
        const sharedPrice = allSamePrice ? prices[0] : null

        let generatedText = ''
        if (sharedPrice) {
          const parts = activeItems.map((it) => `${it.cant} ${it.label}`)
          generatedText = `${parts.join(' y ')} a $ ${sharedPrice} c/u`
        } else {
          const parts = activeItems.map((it) => {
            if (it.valor > 0) {
              return `${it.cant} ${it.label} a $ ${it.valor} c/u`
            }
            return `${it.cant} ${it.label}`
          })
          generatedText = parts.join(' y ')
        }

        if (generatedText) {
          updated.detalleExtenso = generatedText
        }

        const totalBruto = activeItems.reduce((acc, it) => acc + (it.cant * it.valor), 0)
        if (totalBruto > 0) {
          updated.pagosMed = totalBruto.toFixed(2)
          const isAplicar = updated.aplicarRetencion
          const pct = parseFloat(updated.porcentajeRetencion) || 0
          if (!isAplicar) {
            updated.retencionesMed = '0.00'
            updated.netoPagadoMed = totalBruto.toFixed(2)
          } else {
            const ret = totalBruto * (pct / 100)
            updated.retencionesMed = ret.toFixed(2)
            updated.netoPagadoMed = (totalBruto - ret).toFixed(2)
          }
        }
      }

      return updated
    })
  }

  // Helpers para agregar, editar y eliminar prestaciones médicas personalizadas dinámicas
  const handleAddCustomMedicoItem = () => {
    setFormData((prev) => {
      const currentList = Array.isArray(prev.medicoOtrasItems) && prev.medicoOtrasItems.length > 0
        ? [...prev.medicoOtrasItems]
        : (prev.medicoOtrasConcepto || prev.medicoOtrasCantidad)
        ? [{ id: 'otra-1', concepto: prev.medicoOtrasConcepto || '', cantidad: prev.medicoOtrasCantidad || '', valor: prev.medicoOtrasValor || '' }]
        : [{ id: 'otra-1', concepto: '', cantidad: '', valor: '' }]

      const newItem = {
        id: `otra-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        concepto: '',
        cantidad: '',
        valor: prev.medicoValorGlobal || ''
      }
      const updatedList = [...currentList, newItem]
      return {
        ...prev,
        medicoOtrasItems: updatedList,
        medicoOtrasConcepto: updatedList[0]?.concepto || '',
        medicoOtrasCantidad: updatedList[0]?.cantidad || '',
        medicoOtrasValor: updatedList[0]?.valor || ''
      }
    })
  }

  const handleUpdateCustomMedicoItem = (id, field, val) => {
    setFormData((prev) => {
      const currentList = Array.isArray(prev.medicoOtrasItems) && prev.medicoOtrasItems.length > 0
        ? [...prev.medicoOtrasItems]
        : [{ id: 'otra-1', concepto: prev.medicoOtrasConcepto || '', cantidad: prev.medicoOtrasCantidad || '', valor: prev.medicoOtrasValor || '' }]

      const updatedList = currentList.map((it) => (it.id === id ? { ...it, [field]: val } : it))
      return {
        ...prev,
        medicoOtrasItems: updatedList,
        medicoOtrasConcepto: updatedList[0]?.concepto || '',
        medicoOtrasCantidad: updatedList[0]?.cantidad || '',
        medicoOtrasValor: updatedList[0]?.valor || ''
      }
    })
    handleSyncMedicoDesglose({})
  }

  const handleRemoveCustomMedicoItem = (id) => {
    setFormData((prev) => {
      const currentList = Array.isArray(prev.medicoOtrasItems) ? prev.medicoOtrasItems : []
      const updatedList = currentList.filter((it) => it.id !== id)
      const finalList = updatedList.length > 0 ? updatedList : [{ id: `otra-${Date.now()}`, concepto: '', cantidad: '', valor: '' }]
      return {
        ...prev,
        medicoOtrasItems: finalList,
        medicoOtrasConcepto: finalList[0]?.concepto || '',
        medicoOtrasCantidad: finalList[0]?.cantidad || '',
        medicoOtrasValor: finalList[0]?.valor || ''
      }
    })
    handleSyncMedicoDesglose({})
  }

  // Helper para aplicar un valor unitario masivo a todas las prestaciones activas
  const handleApplyGlobalValorToAll = (valToApply) => {
    const vStr = String(valToApply || '')
    const updatedCustom = (formData.medicoOtrasItems || []).map((it) => ({
      ...it,
      valor: it.cantidad ? vStr : it.valor
    }))
    handleSyncMedicoDesglose({
      medicoValorGlobal: vStr,
      medicoConsultasValor: formData.medicoConsultasCant ? vStr : formData.medicoConsultasValor,
      medicoPracticasValor: formData.medicoPracticasCant ? vStr : formData.medicoPracticasValor,
      medicoEcografiasValor: formData.medicoEcografiasCant ? vStr : formData.medicoEcografiasValor,
      medicoCirugiasValor: formData.medicoCirugiasCant ? vStr : formData.medicoCirugiasValor,
      medicoGuardiasValor: formData.medicoGuardiasCant ? vStr : formData.medicoGuardiasValor,
      medicoInformesValor: formData.medicoInformesCant ? vStr : formData.medicoInformesValor,
      medicoOtrasValor: formData.medicoOtrasCantidad ? vStr : formData.medicoOtrasValor,
      medicoOtrasItems: updatedCustom
    })
  }

  // Detectar y cargar prestaciones desde un texto libre
  const handleParseAndFillMedico = (rawText) => {
    const parsed = parseDetalleHonorariosMedicos(rawText)
    if (!parsed) return

    let cCant = '', cVal = ''
    let pCant = '', pVal = ''
    let ecoCant = '', ecoVal = ''
    let cirCant = '', cirVal = ''
    let guaCant = '', guaVal = ''
    let infCant = '', infVal = ''
    let oQty = '', oVal = '', oConc = ''
    const customList = []

    parsed.items.forEach((it) => {
      const uPrice = it.precioUnitario ? String(it.precioUnitario) : (parsed.sharedPrice ? String(parsed.sharedPrice) : '')
      if (it.concepto === 'Consultas') {
        cCant = String(it.cantidad)
        cVal = uPrice
      } else if (it.concepto === 'Prácticas') {
        pCant = String(it.cantidad)
        pVal = uPrice
      } else if (it.concepto === 'Ecografías') {
        ecoCant = String(it.cantidad)
        ecoVal = uPrice
      } else if (it.concepto === 'Cirugías') {
        cirCant = String(it.cantidad)
        cirVal = uPrice
      } else if (it.concepto === 'Guardias') {
        guaCant = String(it.cantidad)
        guaVal = uPrice
      } else if (it.concepto === 'Informes') {
        infCant = String(it.cantidad)
        infVal = uPrice
      } else {
        customList.push({
          id: `otra-${customList.length + 1}-${Date.now()}`,
          concepto: it.concepto,
          cantidad: String(it.cantidad),
          valor: uPrice
        })
        oQty = String(it.cantidad)
        oVal = uPrice
        oConc = it.concepto
      }
    })

    setFormData((prev) => {
      const updated = {
        ...prev,
        medicoConsultasCant: cCant,
        medicoConsultasValor: cVal,
        medicoPracticasCant: pCant,
        medicoPracticasValor: pVal,
        medicoEcografiasCant: ecoCant,
        medicoEcografiasValor: ecoVal,
        medicoCirugiasCant: cirCant,
        medicoCirugiasValor: cirVal,
        medicoGuardiasCant: guaCant,
        medicoGuardiasValor: guaVal,
        medicoInformesCant: infCant,
        medicoInformesValor: infVal,
        medicoOtrasConcepto: oConc,
        medicoOtrasCantidad: oQty,
        medicoOtrasValor: oVal,
        medicoOtrasItems: customList.length > 0 ? customList : [{ id: 'otra-1', concepto: '', cantidad: '', valor: '' }]
      }

      if (parsed.totalCalculado && parsed.totalCalculado > 0) {
        updated.pagosMed = parsed.totalCalculado.toFixed(2)
        const isAplicar = updated.aplicarRetencion
        const pct = parseFloat(updated.porcentajeRetencion) || 0
        if (!isAplicar) {
          updated.retencionesMed = '0.00'
          updated.netoPagadoMed = parsed.totalCalculado.toFixed(2)
        } else {
          const ret = parsed.totalCalculado * (pct / 100)
          updated.retencionesMed = ret.toFixed(2)
          updated.netoPagadoMed = (parsed.totalCalculado - ret).toFixed(2)
        }
      }

      return updated
    })
  }

  // Close modal and reset form completely
  const handleCloseModal = () => {
    setIsModalOpen(false)
    setEditingId(null)
    setIsDropdownOpen(false)
    setEntitySearchFilter('')
    setIsBankDropdownOpen(false)
    setBankSearchFilter('')
    setFormData(getCleanFormData(modalType))
  }

  // Open modal for new creation (siempre 100% limpio y con verificación de período bloqueado)
  const handleOpenCreateModal = (type = 'EGRESO') => {
    if (isCurrentPeriodoCerrado) {
      alert(`⚠️ PERÍODO CONTABLE CERRADO:\n\nEl período "${selectedMes}" se encuentra cerrado y bloqueado para garantizar la inmutabilidad de los registros contables.\n\nPara cargar nuevos movimientos, debe reabrir el período desde la barra superior.`)
      return
    }
    setEditingId(null)
    setModalType(type)
    setIsDropdownOpen(false)
    setEntitySearchFilter('')
    setIsBankDropdownOpen(false)
    setBankSearchFilter('')
    setFormData(getCleanFormData(type))
    setIsModalOpen(true)
  }

  // Open modal for editing an existing movement
  const handleOpenEditModal = (mov) => {
    if (!mov) return
    setEditingId(mov.id)

    const type = mov.rubro === 'MÉDICO' ? 'MEDICO' : mov.rubro === 'INGRESOS' ? 'INGRESO' : 'EGRESO'
    setModalType(type)
    setIsDropdownOpen(false)
    setEntitySearchFilter('')
    setIsBankDropdownOpen(false)
    setBankSearchFilter('')

    const retMed = Number(mov.retencionesMed || 0)
    const pagMed = Number(mov.pagosMed || 0)
    const hasRet = retMed > 0
    const pctRet = hasRet && pagMed > 0 ? Number(((retMed / pagMed) * 100).toFixed(0)) : 5

    const rawRef = mov.chequeOperacion || ''
    let parsedMedioPago = 'TRANSFERENCIA'
    let parsedChequeTipo = 'PROPIO'
    let parsedChequeFormato = 'FISICO'
    let parsedChequeNumero = ''
    let parsedChequeBanco = ''
    let parsedChequeFechaCobro = ''
    let parsedChequeEmisor = ''
    let parsedChequeTitular = ''
    let parsedChequeCuit = ''
    let parsedChequeCruzado = false
    let parsedChequeNoALaOrden = false

    const upperRef = rawRef.toUpperCase()
    if (upperRef.includes('CHEQUE') || upperRef.includes('CHQ') || upperRef.includes('ECHEQ')) {
      parsedMedioPago = 'CHEQUE'
      if (upperRef.includes('TERCERO')) parsedChequeTipo = 'TERCERO'
      else if (upperRef.includes('PROPIO')) parsedChequeTipo = 'PROPIO'
      
      if (upperRef.includes('ECHEQ') || upperRef.includes('ELECTR')) parsedChequeFormato = 'ECHEQ'
      else parsedChequeFormato = 'FISICO'
      
      if (upperRef.includes('CRUZADO')) parsedChequeCruzado = true
      if (upperRef.includes('NO A LA ORDEN')) parsedChequeNoALaOrden = true
      
      // Intentar extraer número si existe "N°..." o "Nº..." o dígitos
      const numMatch = rawRef.match(/N[º°#]?\s*([0-9A-Za-z-]+)/i)
      if (numMatch) parsedChequeNumero = numMatch[1]
      
      // Intentar extraer banco "Bco..." o "Banco..."
      // Banco: "Bco: Provincia Bs As" (formato que guarda el sistema) o "Banco Nación - ..."
      const bcoMatch =
        rawRef.match(/(?:Banco|Bco\.?)\s*:\s*([^|(]+?)\s*(?:\||\(|$)/i) ||
        rawRef.match(/(?:Banco|Bco\.?)\s+([A-Za-z0-9\s]+?)(?:\s*-\s*|\s*\||\s*\(|$)/i)
      if (bcoMatch) parsedChequeBanco = bcoMatch[1].trim()

      // Librador / emisor y CUIT (antes no se leían y se perdían al volver a guardar)
      const libradorMatch = rawRef.match(/(?:Librador|Emisor)\s*:\s*([^|]+?)\s*(?:\||$)/i)
      if (libradorMatch) parsedChequeEmisor = libradorMatch[1].trim()
      const cuitMatch = rawRef.match(/CUIT\s*:\s*([0-9-]+)/i)
      if (cuitMatch) parsedChequeCuit = cuitMatch[1].trim()

      // Fecha de cobro: el campo de fecha necesita AAAA-MM-DD (se guarda como dd/mm/aaaa)
      const cobroMatch = rawRef.match(/Cobro:?\s*([0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{2}\/[0-9]{2}\/[0-9]{4})/i)
      if (cobroMatch) {
        const f = cobroMatch[1].trim()
        const dmy = f.match(/^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/)
        parsedChequeFechaCobro = dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : f
      }
    } else if (upperRef.includes('EFECTIVO')) {
      parsedMedioPago = 'EFECTIVO'
    } else if (upperRef.includes('DEBITO') || upperRef.includes('DÉBITO') || upperRef.includes('TARJETA')) {
      parsedMedioPago = 'DEBITO'
    }

    let medCCant = '', medCVal = ''
    let medPCant = '', medPVal = ''
    let medEcoCant = '', medEcoVal = ''
    let medCirCant = '', medCirVal = ''
    let medGuaCant = '', medGuaVal = ''
    let medInfCant = '', medInfVal = ''
    let medOQty = '', medOVal = '', medOConc = ''
    let medUnit = ''
    const medOtrasItemsList = []

    if (mov.rubro === 'MÉDICO') {
      const parsedMed = parseDetalleHonorariosMedicos(mov.detalleExtenso || mov.detalle)
      if (parsedMed) {
        parsedMed.items.forEach((it) => {
          const uPrice = it.precioUnitario ? String(it.precioUnitario) : (parsedMed.sharedPrice ? String(parsedMed.sharedPrice) : '')
          if (it.concepto === 'Consultas') {
            medCCant = String(it.cantidad)
            medCVal = uPrice
          } else if (it.concepto === 'Prácticas') {
            medPCant = String(it.cantidad)
            medPVal = uPrice
          } else if (it.concepto === 'Ecografías') {
            medEcoCant = String(it.cantidad)
            medEcoVal = uPrice
          } else if (it.concepto === 'Cirugías') {
            medCirCant = String(it.cantidad)
            medCirVal = uPrice
          } else if (it.concepto === 'Guardias') {
            medGuaCant = String(it.cantidad)
            medGuaVal = uPrice
          } else if (it.concepto === 'Informes') {
            medInfCant = String(it.cantidad)
            medInfVal = uPrice
          } else {
            medOtrasItemsList.push({
              id: `otra-${medOtrasItemsList.length + 1}-${Date.now()}`,
              concepto: it.concepto,
              cantidad: String(it.cantidad),
              valor: uPrice
            })
            medOQty = String(it.cantidad)
            medOVal = uPrice
            medOConc = it.concepto
          }
        })
        if (parsedMed.sharedPrice) medUnit = String(parsedMed.sharedPrice)
      }
    }

    setFormData({
      fecha: mov.fecha ? String(mov.fecha).slice(0, 10) : getTodayLocalDate(),
      mesPeriodo: mov.mesPeriodo || getPeriodFromDate(mov.fecha, meses) || selectedMes,
      facturaNro: mov.facturaNro || '',
      rubro: mov.rubro || 'PROVEEDOR',
      empresaConcepto: mov.empresaConcepto || '',
      detalle: mov.detalle || '',
      detalleExtenso: mov.detalleExtenso || '',
      itemsEmpleado: mov.rubro === 'EMPLEADOS' ? itemsEmpleadoDesdeTexto(mov.detalleExtenso, mov.detalle) : [],
      realizadoEn: mov.realizadoEn || sedePorDefecto,
      fechaPago: mov.fechaPago ? String(mov.fechaPago).slice(0, 10) : '',
      chequeOperacion: mov.chequeOperacion || '',
      medioPagoTipo: parsedMedioPago,
      chequeTipo: parsedChequeTipo,
      chequeFormato: parsedChequeFormato,
      chequeNumero: parsedChequeNumero,
      chequeBanco: parsedChequeBanco,
      chequeFechaCobro: parsedChequeFechaCobro,
      chequeEmisor: parsedChequeEmisor,
      chequeTitular: parsedChequeTitular,
      chequeCuit: parsedChequeCuit,
      chequeCruzado: parsedChequeCruzado,
      chequeNoALaOrden: parsedChequeNoALaOrden,
      // Desglose fiscal
      tipoComprobante: mov.tipoComprobante || (mov.rubro === 'MÉDICO' ? 'FACTURA_C' : mov.rubro === 'INGRESOS' ? 'RECIBO' : 'FACTURA_B'),
      netoGravado: mov.netoGravado !== undefined && mov.netoGravado !== null ? String(mov.netoGravado) : '',
      alicuotaIva: mov.alicuotaIva !== undefined && mov.alicuotaIva !== null ? mov.alicuotaIva : 21,
      ivaImporte: mov.ivaImporte !== undefined && mov.ivaImporte !== null ? String(mov.ivaImporte) : '',
      ivaNoGravado: mov.ivaNoGravado !== undefined && mov.ivaNoGravado !== null ? String(mov.ivaNoGravado) : '',
      percepciones: mov.percepciones !== undefined && mov.percepciones !== null ? String(mov.percepciones) : '',
      pagosS: mov.pagosS ? String(mov.pagosS) : '',
      pagosMed: mov.pagosMed ? String(mov.pagosMed) : '',
      aplicarRetencion: hasRet,
      porcentajeRetencion: pctRet,
      retencionesMed: mov.retencionesMed ? String(mov.retencionesMed) : '',
      netoPagadoMed: mov.netoPagadoMed ? String(mov.netoPagadoMed) : '',
      medicoConsultasCant: medCCant,
      medicoConsultasValor: medCVal,
      medicoPracticasCant: medPCant,
      medicoPracticasValor: medPVal,
      medicoEcografiasCant: medEcoCant,
      medicoEcografiasValor: medEcoVal,
      medicoCirugiasCant: medCirCant,
      medicoCirugiasValor: medCirVal,
      medicoGuardiasCant: medGuaCant,
      medicoGuardiasValor: medGuaVal,
      medicoInformesCant: medInfCant,
      medicoInformesValor: medInfVal,
      medicoOtrasConcepto: medOConc,
      medicoOtrasCantidad: medOQty,
      medicoOtrasValor: medOVal,
      medicoOtrasItems: medOtrasItemsList.length > 0 ? medOtrasItemsList : [{ id: 'otra-1', concepto: '', cantidad: '', valor: '' }],
      medicoValorGlobal: medUnit,
      ingresosCFL: mov.ingresosCFL ? String(mov.ingresosCFL) : '',
      ingresosCENS: mov.ingresosCENS ? String(mov.ingresosCENS) : '',
      ingresosBilleteras: mov.ingresosBilleteras ? String(mov.ingresosBilleteras) : '',
      alquiConsultorios: mov.alquiConsultorios ? String(mov.alquiConsultorios) : '',
      alquilerCpoSalon: mov.alquilerCpoSalon ? String(mov.alquilerCpoSalon) : '',
      ventaCantina: mov.ventaCantina ? String(mov.ventaCantina) : '',
      usoNatatorio: mov.usoNatatorio ? String(mov.usoNatatorio) : '',
      practicas: mov.practicas ? String(mov.practicas) : '',
      consultas: mov.consultas ? String(mov.consultas) : '',
      enfermeria: mov.enfermeria ? String(mov.enfermeria) : '',
      odontologia: mov.odontologia ? String(mov.odontologia) : '',
      otIngresos: mov.otIngresos ? String(mov.otIngresos) : '',
      compensaciones: mov.compensaciones ? String(mov.compensaciones) : '',
      observaciones: mov.observaciones || ''
    })
    setIsModalOpen(true)
  }

  // Handle Delete Movement
  const handleDeleteMovement = async () => {
    if (!editingId) return
    {
      const movADelete = movimientos.find((m) => m.id === editingId)
      const periodoBloqueado = getPeriodoCerrado(movADelete?.mesPeriodo)
      if (periodoBloqueado) {
        alert(`⚠️ El período ${periodoBloqueado} está CERRADO. No se pueden eliminar comprobantes de un período cerrado.`)
        return
      }
    }
    const confirmDelete = window.confirm(
      '¿Estás seguro de que deseas ELIMINAR este movimiento permanentemente? Esta acción eliminará el registro de la cuenta corriente y del libro diario.'
    )
    if (!confirmDelete) return

    const idToDelete = editingId
    setMovimientos((prev) => prev.filter((m) => m.id !== idToDelete))
    handleCloseModal()

    try {
      const { error } = await supabase.from('movimientos').delete().eq('id', idToDelete)
      if (error) {
        console.error('Error eliminando movimiento en Supabase:', error.message)
        alert('Error al eliminar en Supabase: ' + error.message)
      }
    } catch (err) {
      console.error('Error al conectar con Supabase:', err)
    }
  }

  // Handle Anular Movement (Void invoice / reset amounts to 0 with audit trail)
  const handleAnularMovement = async () => {
    if (!editingId) return
    {
      const movAAnular = movimientos.find((m) => m.id === editingId)
      const periodoBloqueado = getPeriodoCerrado(movAAnular?.mesPeriodo)
      if (periodoBloqueado) {
        alert(`⚠️ El período ${periodoBloqueado} está CERRADO. No se pueden anular comprobantes de un período cerrado.`)
        return
      }
    }
    const confirmAnular = window.confirm(
      '¿Deseas ANULAR este comprobante? Los importes se pondrán en $0 y se marcará como [ANULADO] en el concepto para mantener constancia contable sin alterar el saldo.'
    )
    if (!confirmAnular) return

    const idToVoid = editingId
    const currentMov = movimientos.find((m) => m.id === idToVoid)
    if (!currentMov) return

    const voidedDetalle = formData.detalle?.startsWith('[ANULADO]')
      ? formData.detalle
      : `[ANULADO] ${formData.detalle || ''}`.trim()
    const voidedObs = `Comprobante anulado el ${new Date().toLocaleDateString('es-AR')}. ${formData.observaciones || ''}`.trim()

    const updatedMov = {
      ...currentMov,
      detalle: voidedDetalle,
      observaciones: voidedObs,
      pagosS: 0,
      pagosMed: 0,
      retencionesMed: 0,
      netoPagadoMed: 0,
      total: 0,
      ingresosCFL: 0,
      ingresosCENS: 0,
      ingresosBilleteras: 0,
      alquiConsultorios: 0,
      alquilerCpoSalon: 0,
      ventaCantina: 0,
      usoNatatorio: 0,
      practicas: 0,
      consultas: 0,
      enfermeria: 0,
      odontologia: 0,
      otIngresos: 0,
      compensaciones: 0,
      fechaPago: null,
      chequeOperacion: null
    }

    setMovimientos((prev) => prev.map((m) => (m.id === idToVoid ? updatedMov : m)))
    handleCloseModal()

    try {
      const { error } = await supabase
        .from('movimientos')
        .update({
          detalle: voidedDetalle,
          observaciones: voidedObs,
          pagos_s: 0,
          pagos_med: 0,
          retenciones_med: 0,
          neto_pagado_med: 0,
          total: 0,
          alquiler_cpo_salon: 0,
          venta_cantina: 0,
          uso_natatorio: 0,
          alqui_consultorios: 0,
          practicas: 0,
          consultas: 0,
          enfermeria: 0,
          odontologia: 0,
          ot_ingresos: 0,
          compensaciones: 0,
          fecha_pago: null,
          cheque_operacion: null
        })
        .eq('id', idToVoid)

      if (error) {
        console.error('Error anulando comprobante en Supabase:', error.message)
      }
    } catch (err) {
      console.error('Error al anular movimiento en Supabase:', err)
    }
  }

  // Detección proactiva de comprobantes duplicados en tiempo real (por emisor/titular y número de comprobante)
  const duplicateVoucher = useMemo(() => {
    const rawFactura = formData.facturaNro ? String(formData.facturaNro).trim().toLowerCase() : ''
    if (!rawFactura || rawFactura === '-' || rawFactura === '0' || rawFactura === '0000') return null

    const rawEmpresa = formData.empresaConcepto ? String(formData.empresaConcepto).trim().toLowerCase() : ''
    if (!rawEmpresa) return null

    // Coincidencia exacta (Factura Nº + Titular/Empresa/Médico)
    const exact = movimientos.find((m) => {
      if (editingId && m.id === editingId) return false
      const mFactura = m.facturaNro ? String(m.facturaNro).trim().toLowerCase() : ''
      const mEmpresa = m.empresaConcepto ? String(m.empresaConcepto).trim().toLowerCase() : ''
      return mFactura === rawFactura && mEmpresa === rawEmpresa
    })
    if (exact) return { ...exact, matchType: 'EXACT' }

    return null
  }, [formData.facturaNro, formData.empresaConcepto, movimientos, editingId])

  // Handle Save / Update Movement
  const handleSaveMovement = async (e) => {
    e.preventDefault()

    // Validar duplicados si se detecta coincidencia exacta
    if (duplicateVoucher && duplicateVoucher.matchType === 'EXACT') {
      const proceed = window.confirm(
        `⚠️ COMPROBANTE YA EXISTE:\n\nYa existe un comprobante con el Nº "${formData.facturaNro}" registrado para "${formData.empresaConcepto}".\n\nFecha registrada: ${formatDateDMY(duplicateVoucher.fecha)}\nDetalle: ${duplicateVoucher.detalle || '-'}\nImporte: ${fmtMoney(duplicateVoucher.pagosS || duplicateVoucher.netoPagadoMed || duplicateVoucher.total)}\n\n¿Deseas guardarlo como duplicado de todas formas?`
      )
      if (!proceed) return
    }

    let totalIngresosCalculado = 0
    if (modalType === 'INGRESO') {
      totalIngresosCalculado =
        Number(formData.ingresosCFL || 0) +
        Number(formData.ingresosCENS || 0) +
        Number(formData.ingresosBilleteras || 0) +
        Number(formData.alquiConsultorios || 0) +
        Number(formData.alquilerCpoSalon || 0) +
        Number(formData.ventaCantina || 0) +
        Number(formData.usoNatatorio || 0) +
        Number(formData.practicas || 0) +
        Number(formData.consultas || 0) +
        Number(formData.enfermeria || 0) +
        Number(formData.odontologia || 0) +
        Number(formData.otIngresos || 0) +
        Number(formData.compensaciones || 0)
    }

    // Construir referencia completa de Medio de Pago / Cheque
    let computedChequeRef = formData.chequeOperacion || ''
    if (formData.medioPagoTipo === 'CHEQUE') {
      const partesCheque = []
      const esEcheq = formData.chequeFormato === 'ECHEQ'
      const labelTipo = formData.chequeTipo === 'TERCERO' ? 'Tercero' : 'Propio'
      const labelFormato = esEcheq ? 'E-Cheq' : 'Cheque Físico'
      
      partesCheque.push(`${labelFormato} ${labelTipo}`)
      
      if (formData.chequeNumero) {
        partesCheque.push(`N° ${formData.chequeNumero}`)
      }
      if (formData.chequeBanco) {
        partesCheque.push(`Bco: ${formData.chequeBanco}`)
      }
      if (formData.chequeFechaCobro) {
        partesCheque.push(`Cobro: ${formatDateDMY(formData.chequeFechaCobro)}`)
      }
      if (formData.chequeTipo === 'TERCERO') {
        if (formData.chequeEmisor) partesCheque.push(`Librador: ${formData.chequeEmisor}`)
        if (formData.chequeCuit) partesCheque.push(`CUIT: ${formData.chequeCuit}`)
      }
      if (formData.chequeCruzado) partesCheque.push('Cruzado')
      if (formData.chequeNoALaOrden) partesCheque.push('No a la orden')
      
      computedChequeRef = partesCheque.join(' | ')
    } else if (formData.medioPagoTipo === 'EFECTIVO') {
      // Sin repetir el prefijo en cada guardado ("Efectivo - Efectivo - ...")
      const ref = String(formData.chequeOperacion || '').replace(/^(?:\s*(?:Efectivo|D[ée]bito)\s*-\s*)+/i, '').trim()
      computedChequeRef = ref && ref !== 'Efectivo' ? `Efectivo - ${ref}` : 'Efectivo'
    } else if (formData.medioPagoTipo === 'DEBITO') {
      const ref = String(formData.chequeOperacion || '').replace(/^(?:\s*(?:Efectivo|D[ée]bito)\s*-\s*)+/i, '').trim()
      computedChequeRef = ref && ref !== 'Débito / Tarjeta' ? `Débito - ${ref}` : 'Débito / Tarjeta'
    }

    // Verificar el período REAL del comprobante (no solo el que se está viendo en pantalla).
    // En edición se controla tanto el período original como el nuevo, para no sacar ni meter comprobantes en un mes cerrado.
    {
      const movOriginal = editingId ? movimientos.find((m) => m.id === editingId) : null
      const periodoDestino = editingId
        ? formData.mesPeriodo || movOriginal?.mesPeriodo || selectedMes
        : formData.mesPeriodo || getPeriodFromDate(formData.fecha, meses) || selectedMes
      const periodoBloqueado = getPeriodoCerrado(selectedMes, periodoDestino, movOriginal?.mesPeriodo)
      if (periodoBloqueado) {
        alert(`⚠️ El período ${periodoBloqueado} se encuentra CERRADO Y BLOQUEADO.\nNo es posible registrar ni modificar comprobantes en períodos contables cerrados. Desbloquee el período desde el candado en la barra superior si requiere hacer ajustes administrativos.`)
        return
      }
    }

    if (editingId) {
      // 1. MODO EDICIÓN / MODIFICAR
      const currentMov = movimientos.find((m) => m.id === editingId) || {}
      const assignedPeriod = formData.mesPeriodo || currentMov.mesPeriodo || selectedMes
      const encodedObs = encodeTaxMetadata(formData.observaciones, {
        tipoComprobante: formData.tipoComprobante,
        netoGravado: formData.netoGravado,
        alicuotaIva: formData.alicuotaIva,
        ivaImporte: formData.ivaImporte,
        ivaNoGravado: formData.ivaNoGravado,
        percepciones: formData.percepciones,
        ingresosCFL: formData.ingresosCFL,
        ingresosCENS: formData.ingresosCENS,
        ingresosBilleteras: formData.ingresosBilleteras
      })

      const updatedMov = {
        ...currentMov,
        fecha: formData.fecha,
        facturaNro: formData.facturaNro,
        tipoComprobante: formData.tipoComprobante || 'FACTURA_B',
        netoGravado: Number(formData.netoGravado || 0),
        alicuotaIva: Number(formData.alicuotaIva || 0),
        ivaImporte: Number(formData.ivaImporte || 0),
        ivaNoGravado: Number(formData.ivaNoGravado || 0),
        percepciones: Number(formData.percepciones || 0),
        rubro: modalType === 'MEDICO' ? 'MÉDICO' : modalType === 'INGRESO' ? 'INGRESOS' : formData.rubro,
        empresaConcepto: formData.empresaConcepto || (modalType === 'INGRESO' ? 'Ingresos Varios' : ''),
        detalle: formData.detalle,
        detalleExtenso: formData.detalleExtenso,
        realizadoEn: formData.realizadoEn || sedePorDefecto,
        fechaPago: formData.fechaPago || null,
        chequeOperacion: computedChequeRef || null,
        mesPeriodo: assignedPeriod,
        pagosS: modalType === 'EGRESO' ? Number(formData.pagosS || 0) : 0,
        pagosMed: modalType === 'MEDICO' ? Number(formData.pagosMed || 0) : 0,
        retencionesMed: modalType === 'MEDICO' ? Number(formData.retencionesMed || 0) : 0,
        netoPagadoMed: modalType === 'MEDICO' ? Number(formData.netoPagadoMed || 0) : 0,
        ingresosCFL: Number(formData.ingresosCFL || 0),
        ingresosCENS: Number(formData.ingresosCENS || 0),
        ingresosBilleteras: Number(formData.ingresosBilleteras || 0),
        alquiConsultorios: Number(formData.alquiConsultorios || 0),
        alquilerCpoSalon: Number(formData.alquilerCpoSalon || 0),
        ventaCantina: Number(formData.ventaCantina || 0),
        usoNatatorio: Number(formData.usoNatatorio || 0),
        practicas: Number(formData.practicas || 0),
        consultas: Number(formData.consultas || 0),
        enfermeria: Number(formData.enfermeria || 0),
        odontologia: Number(formData.odontologia || 0),
        otIngresos: Number(formData.otIngresos || 0),
        compensaciones: Number(formData.compensaciones || 0),
        total: totalIngresosCalculado,
        observaciones: formData.observaciones || ''
      }

      setMovimientos((prev) => prev.map((m) => (m.id === editingId ? updatedMov : m)))
      handleCloseModal()

      try {
        const updatePayload = {
          fecha: updatedMov.fecha,
          factura_nro: updatedMov.facturaNro || null,
          rubro: updatedMov.rubro,
          empresa_concepto: updatedMov.empresaConcepto,
          detalle: updatedMov.detalle || null,
          detalle_extenso: updatedMov.detalleExtenso || null,
          realizado_en: updatedMov.realizadoEn || null,
          fecha_pago: updatedMov.fechaPago || null,
          cheque_operacion: updatedMov.chequeOperacion || null,
          mes_periodo: updatedMov.mesPeriodo || null,
          pagos_s: updatedMov.pagosS,
          ingresos_s: updatedMov.ingresosS || 0,
          pagos_med: updatedMov.pagosMed,
          retenciones_med: updatedMov.retencionesMed,
          neto_pagado_med: updatedMov.netoPagadoMed,
          alquiler_cpo_salon: updatedMov.alquilerCpoSalon,
          venta_cantina: updatedMov.ventaCantina,
          uso_natatorio: updatedMov.usoNatatorio,
          alqui_consultorios: updatedMov.alquiConsultorios,
          practicas: updatedMov.practicas,
          consultas: updatedMov.consultas,
          enfermeria: updatedMov.enfermeria,
          odontologia: updatedMov.odontologia,
          ot_ingresos: updatedMov.otIngresos,
          compensaciones: updatedMov.compensaciones,
          total: updatedMov.total,
          observaciones: encodedObs
        }

        const { error } = await supabase
          .from('movimientos')
          .update(updatePayload)
          .eq('id', editingId)

        if (error) {
          console.error('Error actualizando movimiento en Supabase:', error.message)
          alert(`⚠️ No se pudo guardar la modificación en la base de datos Supabase: ${error.message}`)
        }
      } catch (err) {
        console.error('Error enviando actualización a Supabase:', err)
        alert(`⚠️ Error de conexión al actualizar en Supabase: ${err.message}`)
      }
    } else {
      // 2. MODO CREACIÓN
      const assignedPeriod = formData.mesPeriodo || getPeriodFromDate(formData.fecha, meses) || selectedMes
      const encodedObs = encodeTaxMetadata(formData.observaciones, {
        tipoComprobante: formData.tipoComprobante,
        netoGravado: formData.netoGravado,
        alicuotaIva: formData.alicuotaIva,
        ivaImporte: formData.ivaImporte,
        ivaNoGravado: formData.ivaNoGravado,
        percepciones: formData.percepciones,
        ingresosCFL: formData.ingresosCFL,
        ingresosCENS: formData.ingresosCENS,
        ingresosBilleteras: formData.ingresosBilleteras
      })

      const newMov = {
        id: 'mov-' + Date.now(),
        fecha: formData.fecha,
        facturaNro: formData.facturaNro,
        tipoComprobante: formData.tipoComprobante || 'FACTURA_B',
        netoGravado: Number(formData.netoGravado || 0),
        alicuotaIva: Number(formData.alicuotaIva || 0),
        ivaImporte: Number(formData.ivaImporte || 0),
        ivaNoGravado: Number(formData.ivaNoGravado || 0),
        percepciones: Number(formData.percepciones || 0),
        rubro: modalType === 'MEDICO' ? 'MÉDICO' : modalType === 'INGRESO' ? 'INGRESOS' : formData.rubro,
        empresaConcepto: formData.empresaConcepto || (modalType === 'INGRESO' ? 'Ingresos Varios' : ''),
        detalle: formData.detalle,
        detalleExtenso: formData.detalleExtenso,
        realizadoEn: formData.realizadoEn || sedePorDefecto,
        fechaPago: formData.fechaPago || null,
        chequeOperacion: computedChequeRef || null,
        mesPeriodo: assignedPeriod,
        pagosS: modalType === 'EGRESO' ? Number(formData.pagosS || 0) : 0,
        pagosMed: modalType === 'MEDICO' ? Number(formData.pagosMed || 0) : 0,
        retencionesMed: modalType === 'MEDICO' ? Number(formData.retencionesMed || 0) : 0,
        netoPagadoMed: modalType === 'MEDICO' ? Number(formData.netoPagadoMed || 0) : 0,
        ingresosCFL: Number(formData.ingresosCFL || 0),
        ingresosCENS: Number(formData.ingresosCENS || 0),
        ingresosBilleteras: Number(formData.ingresosBilleteras || 0),
        alquiConsultorios: Number(formData.alquiConsultorios || 0),
        alquilerCpoSalon: Number(formData.alquilerCpoSalon || 0),
        ventaCantina: Number(formData.ventaCantina || 0),
        usoNatatorio: Number(formData.usoNatatorio || 0),
        practicas: Number(formData.practicas || 0),
        consultas: Number(formData.consultas || 0),
        enfermeria: Number(formData.enfermeria || 0),
        odontologia: Number(formData.odontologia || 0),
        otIngresos: Number(formData.otIngresos || 0),
        compensaciones: Number(formData.compensaciones || 0),
        total: totalIngresosCalculado,
        observaciones: formData.observaciones || ''
      }

      setMovimientos([newMov, ...movimientos])
      handleCloseModal()

      try {
        const insertPayload = {
          fecha: newMov.fecha,
          factura_nro: newMov.facturaNro || null,
          rubro: newMov.rubro,
          empresa_concepto: newMov.empresaConcepto,
          detalle: newMov.detalle || null,
          detalle_extenso: newMov.detalleExtenso || null,
          realizado_en: newMov.realizadoEn || null,
          fecha_pago: newMov.fechaPago || null,
          cheque_operacion: newMov.chequeOperacion || null,
          mes_periodo: newMov.mesPeriodo || null,
          pagos_s: newMov.pagosS,
          ingresos_s: newMov.ingresosS || 0,
          pagos_med: newMov.pagosMed,
          retenciones_med: newMov.retencionesMed,
          neto_pagado_med: newMov.netoPagadoMed,
          alquiler_cpo_salon: newMov.alquilerCpoSalon,
          venta_cantina: newMov.ventaCantina,
          uso_natatorio: newMov.usoNatatorio,
          alqui_consultorios: newMov.alquiConsultorios,
          practicas: newMov.practicas,
          consultas: newMov.consultas,
          enfermeria: newMov.enfermeria,
          odontologia: newMov.odontologia,
          ot_ingresos: newMov.otIngresos,
          compensaciones: newMov.compensaciones,
          total: newMov.total,
          observaciones: encodedObs
        }

        const { data: insertedData, error } = await supabase
          .from('movimientos')
          .insert([insertPayload])
          .select()

        if (error) {
          console.error('Error insertando movimiento en Supabase:', error.message)
          alert(`⚠️ No se pudo guardar el comprobante en Supabase: ${error.message}. Por favor verifique la conexión.`)
        } else if (insertedData && insertedData[0]?.id) {
          // Reemplazar id provisional con el UUID generado por Supabase
          setMovimientos((prev) =>
            prev.map((m) => (m.id === newMov.id ? { ...m, id: insertedData[0].id } : m))
          )
        }
      } catch (err) {
        console.error('Error enviando movimiento a Supabase:', err)
        alert(`⚠️ Error de red al guardar en Supabase: ${err.message}`)
      }
    }
  }

  const selectedEntityObj = entidadesCC.find((e) => e.nombre === selectedEntity)

  if (!isAuthenticated) {
    return <LoginPin supabase={supabase} />
  }

  // Helper para registrar un cheque recibido desde Caja Diaria en la Cartera de Cheques / Movimientos
  const handleRegistrarChequeDesdeCaja = async (chequeData) => {
    const newMov = {
      id: chequeData.id || `chq-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      fecha: chequeData.fecha || getTodayLocalDate(),
      facturaNro: chequeData.facturaNro || (chequeData.numero ? `CHQ-${chequeData.numero}` : ''),
      rubro: 'INGRESOS',
      empresaConcepto: chequeData.emisor || chequeData.concepto || 'Ingreso con Cheque (Caja Diaria)',
      detalle: chequeData.detalle || `Cheque recibido en Caja Diaria - ${formatDateDMY(chequeData.fecha)}`,
      detalleExtenso: chequeData.observaciones || '',
      realizadoEn: 'Caja Diaria Secretaría',
      fechaPago: null, // Activo en Cartera (no cobrado/depositado aún)
      chequeOperacion: chequeData.chequeOperacion || `${chequeData.formato === 'ECHEQ' ? 'E-Cheq' : 'Cheque'} de Tercero en Cartera - N° ${chequeData.numero || ''} (${chequeData.banco || ''}) | Cobro: ${formatDateDMY(chequeData.fechaCobro || chequeData.fecha)} | Librador: ${chequeData.emisor || ''}`,
      mesPeriodo: selectedMes,
      total: Number(chequeData.monto || 0),
      ingresosS: Number(chequeData.monto || 0),
      observaciones: chequeData.observaciones || 'Registrado desde Caja Diaria'
    }

    setMovimientos((prev) => [newMov, ...prev])

    try {
      if (supabase) {
        const { data: insertedChq, error: errChq } = await supabase.from('movimientos').insert([{
          fecha: newMov.fecha,
          factura_nro: newMov.facturaNro || null,
          rubro: newMov.rubro,
          empresa_concepto: newMov.empresaConcepto,
          detalle: newMov.detalle,
          detalle_extenso: newMov.detalleExtenso,
          realizado_en: newMov.realizadoEn,
          fecha_pago: null,
          cheque_operacion: newMov.chequeOperacion,
          mes_periodo: newMov.mesPeriodo,
          total: newMov.total,
          ingresos_s: newMov.ingresosS,
          observaciones: newMov.observaciones
        }]).select()

        if (errChq) {
          reportDbError('guardar el cheque en cartera', errChq)
        } else if (insertedChq && insertedChq[0]?.id) {
          // IMPORTANTE: guardar el id provisorio ANTES de reemplazarlo; si no, el map compara contra el id nuevo
          // y el cheque queda en pantalla con el id provisorio (después no se puede depositar en la base).
          const tempId = newMov.id
          const realId = insertedChq[0].id
          newMov.id = realId
          setMovimientos((prev) => prev.map((m) => (m.id === tempId ? { ...m, id: realId } : m)))
        }
      }
    } catch (err) {
      reportDbError('guardar el cheque en cartera', err)
    }

    return newMov
  }

  // Helper para bajar / depositar un cheque de cartera desde Caja Diaria.
  // Devuelve true solo si quedó guardado en la base (si no, la Caja no registra el depósito).
  const handleDepositarChequeDesdeCaja = async (chequeId, fechaDeposito, bancoDestino = 'Cta. Bco.') => {
    const cheque = movimientos.find((m) => m.id === chequeId)
    const notaDeposito = `[Depositado el ${formatDateDMY(fechaDeposito)} en ${bancoDestino}]`

    // Un id que no es UUID significa que el cheque todavía no se guardó en la base
    if (!UUID_REGEX.test(String(chequeId))) {
      alert('⚠️ Este cheque todavía no está guardado en la base de datos (id provisorio). Recargue la página y vuelva a intentarlo.')
      return false
    }

    // Mismo cheque cargado más de una vez (mismo número e importe, sin cobrar): se bajan todos juntos
    const numero = String(cheque?.facturaNro || '').trim().toUpperCase()
    const importe = Number(cheque?.ingresosS || cheque?.total || cheque?.pagosS || 0)
    const duplicados = numero
      ? movimientos.filter(
          (m) =>
            m.id !== chequeId &&
            !m.fechaPago &&
            UUID_REGEX.test(String(m.id)) &&
            String(m.facturaNro || '').trim().toUpperCase() === numero &&
            Number(m.ingresosS || m.total || m.pagosS || 0) === importe
        )
      : []
    let ids = [chequeId]
    if (
      duplicados.length &&
      window.confirm(
        `El cheque ${cheque.facturaNro} está cargado ${duplicados.length + 1} veces en el sistema (mismo número e importe).

` +
          '¿Marcar todas las copias como depositadas, para que no siga figurando en cartera?'
      )
    ) {
      ids = [chequeId, ...duplicados.map((m) => m.id)]
    }

    // Reflejar en pantalla solo lo que realmente quedó guardado
    const actualizados = {}
    const aplicarEnPantalla = () => {
      if (!Object.keys(actualizados).length) return
      setMovimientos((prev) => prev.map((m) => (actualizados[m.id] ? { ...m, fechaPago: fechaDeposito, detalle: actualizados[m.id] } : m)))
    }
    if (!supabase) return false
    for (const id of ids) {
      const mov = movimientos.find((m) => m.id === id)
      const detalle = `${mov?.detalle || ''} ${notaDeposito}`.trim()
      try {
        const { data, error } = await supabase
          .from('movimientos')
          .update({ fecha_pago: fechaDeposito, detalle })
          .eq('id', id)
          .select('id')
        if (reportDbError('registrar el depósito del cheque', error)) {
          aplicarEnPantalla()
          return !!actualizados[chequeId]
        }
        if (!data || data.length === 0) {
          alert('⚠️ No se encontró el cheque en la base de datos (puede haber sido borrado o modificado desde otra PC). Recargue la página y vuelva a intentarlo.')
          aplicarEnPantalla()
          return !!actualizados[chequeId]
        }
        actualizados[id] = detalle
      } catch (err) {
        reportDbError('registrar el depósito del cheque', err)
        aplicarEnPantalla()
        return !!actualizados[chequeId]
      }
    }
    aplicarEnPantalla()
    return true
  }

  return (
    <div className="flex h-screen print:h-auto print:min-h-0 print:overflow-visible print:block bg-slate-950 text-slate-100 overflow-hidden font-sans relative">
      {/* Cierre automático de sesión tras 10 minutos sin uso */}
      <CierrePorInactividad activo={isAuthenticated} minutos={10} onCerrar={handleLogout} />

      {pinModal && authUser && (
        <CambiarPinModal
          supabase={supabase}
          user={authUser}
          obligatorio={pinModal === 'obligatorio'}
          onClose={(updatedUser) => {
            if (updatedUser) {
              setAuthUser(updatedUser)
              setCurrentUser((cu) => (cu ? { ...cu, nombre: nombreDeUsuario(updatedUser) } : cu))
            } else if (pinModal === 'obligatorio') {
              sessionStorage.setItem('pin_mas_tarde', '1')
            }
            setPinModal(null)
          }}
        />
      )}
      {/* MOBILE OVERLAY */}
      {isMobileSidebarOpen && (
        <div
          onClick={() => setIsMobileSidebarOpen(false)}
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40 md:hidden animate-in fade-in"
        />
      )}

      {/* SIDEBAR */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 ${
          isSidebarCollapsed ? 'w-72 md:w-20' : 'w-72 md:w-64'
        } bg-slate-900 border-r border-slate-800 flex flex-col justify-between shrink-0 overflow-hidden transform transition-all duration-200 ease-in-out md:static md:translate-x-0 print:hidden ${
          isMobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col min-h-0 flex-1">
          {/* Logo / Header */}
          <div className="p-3.5 md:p-4 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className={`flex items-center gap-2.5 min-w-0 ${isSidebarCollapsed ? 'md:justify-center md:w-full' : ''}`}>
              <div
                onClick={() => isSidebarCollapsed && setIsSidebarCollapsed(false)}
                className={`w-9 h-9 md:w-10 md:h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center shadow-lg shadow-blue-500/20 shrink-0 ${
                  isSidebarCollapsed ? 'cursor-pointer' : ''
                }`}
                title={isSidebarCollapsed ? 'Haga clic para expandir menú' : 'Sistema Gestión'}
              >
                <Scale className="w-5 h-5 text-white" />
              </div>
              {!isSidebarCollapsed && (
                <div className="min-w-0">
                  <h1 className="font-bold text-sm md:text-base tracking-tight text-white truncate">Sistema Gestión</h1>
                  <p className="text-[11px] text-slate-400 truncate">Contabilidad & Finanzas</p>
                </div>
              )}
            </div>

            {/* Mobile close button */}
            <button
              onClick={() => setIsMobileSidebarOpen(false)}
              className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Desktop collapse / expand button */}
            {!isSidebarCollapsed && (
              <button
                type="button"
                onClick={() => setIsSidebarCollapsed(true)}
                className="hidden md:flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                title="Minimizar menú lateral (más espacio)"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Navigation Links */}
          {/* Menú con scroll propio: si no entra en la pantalla, se desplaza sin tapar los últimos ítems */}
          <nav className={`flex-1 min-h-0 overflow-y-auto px-2 md:px-3 space-y-1.5 py-3 ${isSidebarCollapsed ? 'md:px-2' : ''}`}>
            <button
              onClick={() => {
                setActiveTab('cuentacorriente')
                setIsMobileSidebarOpen(false)
                setIsMobileCCDetailOpen(false)
              }}
              title="Cuentas Corrientes"
              className={`w-full flex items-center ${
                isSidebarCollapsed ? 'md:justify-center md:px-0 md:py-3' : 'gap-3 px-3.5 py-2.5'
              } rounded-xl text-sm font-medium transition-all cursor-pointer ${
                activeTab === 'cuentacorriente'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Wallet className="w-4 h-4 text-emerald-400 shrink-0" />
              {!isSidebarCollapsed && <span className="truncate">Cuenta Corriente</span>}
            </button>

            <button
              onClick={() => {
                setActiveTab('libro')
                setIsMobileSidebarOpen(false)
              }}
              title="Planilla Gremio"
              className={`w-full flex items-center ${
                isSidebarCollapsed ? 'md:justify-center md:px-0 md:py-3' : 'gap-3 px-3.5 py-2.5'
              } rounded-xl text-sm font-medium transition-all cursor-pointer ${
                activeTab === 'libro'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <BookOpen className="w-4 h-4 shrink-0" />
              {!isSidebarCollapsed && <span className="truncate">Planilla Gremio</span>}
            </button>

            <button
              onClick={() => {
                setActiveTab('cajadiaria')
                setIsMobileSidebarOpen(false)
              }}
              title="Planilla de Caja Diaria"
              className={`w-full flex items-center ${
                isSidebarCollapsed ? 'md:justify-center md:px-0 md:py-3' : 'gap-3 px-3.5 py-2.5'
              } rounded-xl text-sm font-medium transition-all cursor-pointer ${
                activeTab === 'cajadiaria'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Receipt className="w-4 h-4 text-amber-400 shrink-0" />
              {!isSidebarCollapsed && <span className="truncate">Caja Diaria</span>}
            </button>

            <button
              onClick={() => {
                setActiveTab('librodiario')
                setIsMobileSidebarOpen(false)
              }}
              title="Libro Diario"
              className={`w-full flex items-center ${
                isSidebarCollapsed ? 'md:justify-center md:px-0 md:py-3' : 'gap-3 px-3.5 py-2.5'
              } rounded-xl text-sm font-medium transition-all cursor-pointer ${
                activeTab === 'librodiario'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <BookOpen className="w-4 h-4 text-amber-400 shrink-0" />
              {!isSidebarCollapsed && <span className="truncate">Libro Diario</span>}
            </button>

            <button
              onClick={() => {
                setActiveTab('cheques')
                setIsMobileSidebarOpen(false)
              }}
              title="Gestión de Cheques"
              className={`w-full flex items-center ${
                isSidebarCollapsed ? 'md:justify-center md:px-0 md:py-3' : 'gap-3 px-3.5 py-2.5'
              } rounded-xl text-sm font-medium transition-all cursor-pointer relative ${
                activeTab === 'cheques'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <div className="relative">
                <FileText className="w-4 h-4 shrink-0 text-amber-400" />
                {chequeAlerts.totalAlertas > 0 && isSidebarCollapsed && (
                  <span className="absolute -top-1.5 -right-1.5 w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                )}
              </div>
              {!isSidebarCollapsed && (
                <div className="flex items-center justify-between flex-1 min-w-0">
                  <span className="truncate">Cheques</span>
                  {chequeAlerts.totalAlertas > 0 && (
                    <span className="text-[10px] px-1.5 py-0.2 rounded-full font-bold bg-rose-500 text-white shrink-0">
                      {chequeAlerts.totalAlertas}
                    </span>
                  )}
                </div>
              )}
            </button>

            <button
              onClick={() => {
                setActiveTab('dashboard')
                setIsMobileSidebarOpen(false)
              }}
              title="Dashboard & Balances"
              className={`w-full flex items-center ${
                isSidebarCollapsed ? 'md:justify-center md:px-0 md:py-3' : 'gap-3 px-3.5 py-2.5'
              } rounded-xl text-sm font-medium transition-all cursor-pointer ${
                activeTab === 'dashboard'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              {!isSidebarCollapsed && <span className="truncate">Dashboard & Balances</span>}
            </button>

            <button
              onClick={() => {
                setActiveTab('medicos')
                setIsMobileSidebarOpen(false)
              }}
              title="Honorarios Médicos"
              className={`w-full flex items-center ${
                isSidebarCollapsed ? 'md:justify-center md:px-0 md:py-3' : 'gap-3 px-3.5 py-2.5'
              } rounded-xl text-sm font-medium transition-all cursor-pointer ${
                activeTab === 'medicos'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <UserCheck className="w-4 h-4 shrink-0 text-indigo-400" />
              {!isSidebarCollapsed && <span className="truncate">Honorarios Médicos</span>}
            </button>

            <button
              onClick={() => {
                setActiveTab('ivacompras')
                setIsMobileSidebarOpen(false)
              }}
              title="Libro IVA Compras Digital"
              className={`w-full flex items-center ${
                isSidebarCollapsed ? 'md:justify-center md:px-0 md:py-3' : 'gap-3 px-3.5 py-2.5'
              } rounded-xl text-sm font-medium transition-all cursor-pointer ${
                activeTab === 'ivacompras'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
              {!isSidebarCollapsed && <span className="truncate">Libro IVA Compras</span>}
            </button>

            <button
              onClick={() => {
                setActiveTab('bancos')
                setIsMobileSidebarOpen(false)
              }}
              title="Cuentas Bancarias & Conciliación"
              className={`w-full flex items-center ${
                isSidebarCollapsed ? 'md:justify-center md:px-0 md:py-3' : 'gap-3 px-3.5 py-2.5'
              } rounded-xl text-sm font-medium transition-all cursor-pointer ${
                activeTab === 'bancos'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Landmark className="w-4 h-4 text-sky-400 shrink-0" />
              {!isSidebarCollapsed && <span className="truncate">Bancos & Conciliación</span>}
            </button>

            <button
              onClick={() => {
                setActiveTab('maestros')
                setIsMobileSidebarOpen(false)
              }}
              title="Tablas Maestras"
              className={`w-full flex items-center ${
                isSidebarCollapsed ? 'md:justify-center md:px-0 md:py-3' : 'gap-3 px-3.5 py-2.5'
              } rounded-xl text-sm font-medium transition-all cursor-pointer ${
                activeTab === 'maestros'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Layers className="w-4 h-4 shrink-0" />
              {!isSidebarCollapsed && <span className="truncate">Tablas Maestras</span>}
            </button>
          </nav>
        </div>

        {/* Footer info & Logout */}
        <div className={`shrink-0 p-3 md:p-3.5 border-t border-slate-800 bg-slate-900/50 space-y-2.5 ${isSidebarCollapsed ? 'md:p-2.5' : ''}`}>
          <div className={`flex items-center justify-between ${isSidebarCollapsed ? 'md:flex-col md:gap-2 md:items-center' : ''}`}>
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400 font-bold text-xs shrink-0"
                title={currentUser?.email || currentUser?.nombre}
              >
                {currentUser?.nombre ? currentUser.nombre.charAt(0) : 'A'}
              </div>
              {!isSidebarCollapsed && (
                <div className="overflow-hidden">
                  <p className="text-xs font-bold text-white truncate">{currentUser?.nombre}</p>
                  <p className="text-[10px] text-slate-400 truncate">{currentUser?.email}</p>
                </div>
              )}
            </div>

            <div className={`flex items-center gap-1.5 ${isSidebarCollapsed ? 'md:flex-col' : ''}`}>
            <button
              onClick={() => setPinModal('cambiar')}
              title="Cambiar PIN"
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-blue-500/20 text-slate-400 hover:text-blue-400 border border-slate-700 hover:border-blue-500/30 transition cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              onClick={handleLogout}
              title="Cerrar Sesión"
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 border border-slate-700 hover:border-rose-500/30 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
            </div>
          </div>

          {!isSidebarCollapsed && (
            <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1 border-t border-slate-800/60">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
              <span>{entidadesCC.length} Cuentas activas</span>
            </div>
          )}
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden print:overflow-visible print:block print:h-auto bg-slate-950">
        {/* TOP NAVBAR */}
        <header className="min-h-16 py-2.5 md:py-0 border-b border-slate-800 px-3 md:px-6 flex flex-wrap items-center justify-between gap-2.5 bg-slate-900/80 backdrop-blur-md shrink-0 z-30 print:hidden">
          <div className="flex items-center gap-2.5 md:gap-3.5 min-w-0">
            {/* Mobile menu button */}
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="md:hidden p-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white border border-slate-700 focus:outline-none"
              title="Abrir menú"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Desktop toggle button */}
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              className="hidden md:flex p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition cursor-pointer"
              title={isSidebarCollapsed ? 'Expandir barra lateral' : 'Minimizar barra lateral (más espacio)'}
            >
              {isSidebarCollapsed ? <PanelLeftOpen className="w-4 h-4 text-blue-400" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>

            <div className="min-w-0">
              <h2 className="text-sm md:text-base lg:text-lg font-semibold text-white truncate">
                {activeTab === 'cuentacorriente' && 'Cuentas Corrientes'}
                {activeTab === 'libro' && 'Planilla Gremio'}
                {activeTab === 'cajadiaria' && 'Planilla de Caja Diaria'}
                {activeTab === 'librodiario' && 'Libro Diario'}
                {activeTab === 'cheques' && 'Gestión y Cartera de Cheques'}
                {activeTab === 'ivacompras' && 'Libro IVA Compras Digital'}
                {activeTab === 'bancos' && 'Cuentas Bancarias & Conciliación'}
                {activeTab === 'dashboard' && 'Dashboard y Balances'}
                {activeTab === 'medicos' && 'Honorarios Médicos'}
                {activeTab === 'maestros' && 'Tablas Maestras'}
              </h2>
            </div>
            {(activeTab === 'libro' || activeTab === 'dashboard' || activeTab === 'ivacompras' || activeTab === 'bancos') && (
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20 whitespace-nowrap">
                  {selectedMes}
                </span>

                {/* Período Cerrado / Bloqueo Toggle */}
                <button
                  type="button"
                  onClick={() => handleToggleCerrarPeriodo(selectedMes)}
                  className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                    isCurrentPeriodoCerrado
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30'
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                  }`}
                  title={
                    isCurrentPeriodoCerrado
                      ? 'Período CERRADO y bloqueado contra modificaciones. Clic para desbloquear.'
                      : 'Período ABIERTO para cargas. Clic para cerrar y proteger período.'
                  }
                >
                  {isCurrentPeriodoCerrado ? (
                    <>
                      <Lock className="w-3 h-3 text-rose-400" />
                      <span>Cerrado</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3 h-3 text-emerald-400" />
                      <span>Abierto</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 ml-auto">
            {/* NOTIFICACIONES DE CHEQUES / VENCIMIENTOS */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
                className={`relative p-2 rounded-lg border transition cursor-pointer flex items-center justify-center ${
                  chequeAlerts.vencidosCount > 0
                    ? 'bg-rose-500/10 border-rose-500/40 text-rose-400 hover:bg-rose-500/20 shadow-sm shadow-rose-950'
                    : chequeAlerts.hoyCount > 0 || chequeAlerts.porVencerCount > 0
                    ? 'bg-amber-500/10 border-amber-500/40 text-amber-400 hover:bg-amber-500/20 shadow-sm shadow-amber-950'
                    : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200 hover:bg-slate-700'
                }`}
                title="Notificaciones y Vencimientos de Cheques"
              >
                <Bell className="w-4 h-4" />
                {chequeAlerts.totalAlertas > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[9px] font-bold text-white ring-2 ring-slate-900 animate-pulse">
                    {chequeAlerts.totalAlertas}
                  </span>
                )}
              </button>

              {/* DROPDOWN DE NOTIFICACIONES */}
              {isNotificationsOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                  <div className="p-3.5 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-400" />
                      <h3 className="text-xs font-bold text-white">Cheques Vencidos</h3>
                    </div>
                    <div className="flex items-center gap-1">
                      {chequeAlerts.vencidosCount > 0 && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30">
                          {chequeAlerts.vencidosCount} Vencidos
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsNotificationsOpen(false)}
                        className="p-1 text-slate-400 hover:text-white rounded ml-1 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-800/60 custom-scrollbar p-1">
                    {chequeAlerts.criticos.length === 0 ? (
                      <div className="py-8 text-center text-slate-500 text-xs">
                        <CheckCircle2 className="w-6 h-6 mx-auto mb-1.5 opacity-40 text-emerald-400" />
                        No hay cheques vencidos en cartera.
                      </div>
                    ) : (
                      chequeAlerts.criticos.map((item) => (
                        <div
                          key={item.id}
                          onClick={() => {
                            setIsNotificationsOpen(false)
                            handleOpenEditModal(item.movimiento)
                          }}
                          className="p-2.5 hover:bg-slate-800/60 rounded-xl transition cursor-pointer space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-xs text-white truncate">
                              {item.entidad}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-bold border whitespace-nowrap bg-rose-500/20 text-rose-400 border-rose-500/40">
                              <AlertTriangle className="w-2.5 h-2.5 text-rose-400" />
                              <span>{item.label}</span>
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-slate-400">
                            <span className="truncate text-slate-300 font-mono text-[10px]">
                              {item.formato} • {item.tipo}
                            </span>
                            <span className="font-mono font-bold text-white">
                              {fmtMoney(item.importe)}
                            </span>
                          </div>

                          <div className="text-[10px] text-slate-500 truncate">
                            {item.chequeRef}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={() => handleOpenCreateModal('EGRESO')}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
              title="Cargar Gasto / Factura"
            >
              <ArrowDownRight className="w-3.5 h-3.5 text-rose-400" />
              <span className="hidden sm:inline">Cargar</span> Gasto
            </button>

            <button
              onClick={() => handleOpenCreateModal('MEDICO')}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
              title="Cargar Honorario Médico"
            >
              <UserCheck className="w-3.5 h-3.5 text-indigo-400" />
              <span className="hidden sm:inline">Honorario</span> Médico
            </button>

            <button
              onClick={() => handleOpenCreateModal('INGRESO')}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/20 transition cursor-pointer"
              title="Nuevo Ingreso"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Nuevo</span> Ingreso
            </button>
          </div>
        </header>

        {/* VIEW CONTAINER */}
        <div className="flex-1 overflow-y-auto print:overflow-visible print:block print:h-auto print:p-0 print:m-0 print:space-y-0 p-3 sm:p-5 lg:p-6 space-y-4 md:space-y-6">
          {/* BANNER DE ALERTA DE CHEQUES VENCIDOS SI CORRESPONDE */}
          {chequeAlerts.vencidosCount > 0 && (
            <div className="bg-gradient-to-r from-rose-950/40 via-slate-900 to-slate-900 border border-rose-500/40 rounded-2xl p-3 sm:p-4 shadow-lg flex flex-wrap items-center justify-between gap-3 print:hidden">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                    <span>Atención: Hay cheques vencidos pendientes de cobro/depósito</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-500/20 text-rose-400 border border-rose-500/40">
                      {chequeAlerts.vencidosCount} Vencidos
                    </span>
                  </h4>
                  <p className="text-[11px] text-slate-300">
                    {chequeAlerts.criticos.map((c) => `${c.entidad} (${c.label})`).slice(0, 2).join(' • ')}
                    {chequeAlerts.criticos.length > 2 && ` y ${chequeAlerts.criticos.length - 2} más...`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setIsNotificationsOpen(true)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition cursor-pointer shadow"
                >
                  Ver Cheques Vencidos
                </button>
              </div>
            </div>
          )}
          {/* TAB 1: CUENTA CORRIENTE */}
          {activeTab === 'cuentacorriente' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start print:block print:w-full">
              {/* LEFT COLUMN: ENTITIES SELECTOR */}
              <div
                className={`lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl flex flex-col overflow-hidden shadow-xl print:hidden ${
                  isMobileCCDetailOpen ? 'hidden lg:flex' : 'flex'
                }`}
              >
                {/* Entity Search & Type Filter */}
                <div className="p-3.5 sm:p-4 border-b border-slate-800 space-y-3 bg-slate-950/40">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Users className="w-4 h-4 text-blue-400" />
                      Cuentas Corrientes
                    </h3>
                    <span className="text-xs text-slate-400 font-mono">
                      {filteredEntidades.length} cuentas
                    </span>
                  </div>

                  {/* Search input */}
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Buscar cuenta por nombre..."
                      value={ccSearchTerm}
                      onChange={(e) => setCcSearchTerm(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  {/* Tabs Filter by Type */}
                  <div className="flex items-center gap-1 p-1 bg-slate-950 rounded-lg text-[11px] font-semibold text-slate-400 overflow-x-auto no-scrollbar">
                    <button
                      onClick={() => setCcFilterType('TODOS')}
                      className={`px-2.5 py-1 rounded cursor-pointer transition whitespace-nowrap ${
                        ccFilterType === 'TODOS' ? 'bg-blue-600 text-white font-bold' : 'hover:text-white'
                      }`}
                    >
                      Todos
                    </button>
                    <button
                      onClick={() => setCcFilterType('MEDICOS')}
                      className={`px-2.5 py-1 rounded cursor-pointer transition whitespace-nowrap ${
                        ccFilterType === 'MEDICOS' ? 'bg-blue-600 text-white font-bold' : 'hover:text-white'
                      }`}
                    >
                      Médicos
                    </button>
                    <button
                      onClick={() => setCcFilterType('PROVEEDORES')}
                      className={`px-2.5 py-1 rounded cursor-pointer transition whitespace-nowrap ${
                        ccFilterType === 'PROVEEDORES' ? 'bg-blue-600 text-white font-bold' : 'hover:text-white'
                      }`}
                    >
                      Proveed.
                    </button>
                    <button
                      onClick={() => setCcFilterType('EMPLEADOS')}
                      className={`px-2.5 py-1 rounded cursor-pointer transition whitespace-nowrap ${
                        ccFilterType === 'EMPLEADOS' ? 'bg-blue-600 text-white font-bold' : 'hover:text-white'
                      }`}
                    >
                      Personal
                    </button>
                    {Object.keys(maestros)
                      .filter((k) => {
                        if (['proveedores', 'medicos', 'empleados'].includes(k.toLowerCase())) return false
                        if (isNonEntityCategory(k) || isNonEntityCategory(customCatalogLabels[k])) return false
                        return true
                      })
                      .map((k) => {
                        const label = customCatalogLabels[k] || catalogLabels[k] || k.replace(/_/g, ' ')
                        const typeVal = label.toUpperCase()
                        return (
                          <button
                            key={k}
                            onClick={() => setCcFilterType(typeVal)}
                            className={`px-2.5 py-1 rounded cursor-pointer transition whitespace-nowrap ${
                              ccFilterType === typeVal ? 'bg-blue-600 text-white font-bold' : 'hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        )
                      })}
                  </div>

                  {/* Status Filter (Todas | Falta Imputar | Al Día) */}
                  <div className="grid grid-cols-3 gap-1 p-1 bg-slate-950/90 rounded-lg text-[10px] font-semibold text-slate-400 border border-slate-800/60">
                    <button
                      onClick={() => setCcSaldoFilter('TODOS')}
                      className={`py-1 rounded cursor-pointer transition ${
                        ccSaldoFilter === 'TODOS' ? 'bg-slate-800 text-white shadow-sm font-bold' : 'hover:text-white'
                      }`}
                    >
                      Todas
                    </button>
                    <button
                      onClick={() => setCcSaldoFilter('CON_PENDIENTES')}
                      className={`py-1 rounded cursor-pointer transition flex items-center justify-center gap-1 ${
                        ccSaldoFilter === 'CON_PENDIENTES' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold shadow-sm' : 'text-amber-400/80 hover:text-amber-300'
                      }`}
                    >
                      <Clock className="w-2.5 h-2.5" />
                      <span>Falta Imputar</span>
                    </button>
                    <button
                      onClick={() => setCcSaldoFilter('AL_DIA')}
                      className={`py-1 rounded cursor-pointer transition ${
                        ccSaldoFilter === 'AL_DIA' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold shadow-sm' : 'text-emerald-400/80 hover:text-emerald-300'
                      }`}
                    >
                      ✓ Al Día
                    </button>
                  </div>
                </div>

                {/* Entity List */}
                <div className="max-h-[60vh] lg:max-h-[calc(100vh-250px)] overflow-y-auto divide-y divide-slate-800/60 p-2 space-y-1">
                  {filteredEntidades.map((ent) => {
                    const isSelected = selectedEntity === ent.nombre

                    return (
                      <div
                        key={ent.nombre}
                        onClick={() => {
                          setSelectedEntity(ent.nombre)
                          setIsMobileCCDetailOpen(true)
                        }}
                        className={`p-3 rounded-xl cursor-pointer transition flex items-center justify-between ${
                          isSelected
                            ? 'bg-blue-600/15 border border-blue-500/40 text-white'
                            : 'hover:bg-slate-800/50 text-slate-300 border border-transparent'
                        }`}
                      >
                        <div className="min-w-0 flex-1 pr-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded border uppercase ${
                                ent.tipo === 'MÉDICO'
                                  ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20'
                                  : ent.tipo === 'EMPLEADOS'
                                  ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                  : 'bg-slate-800 text-slate-400 border-slate-700'
                              }`}
                            >
                              {ent.tipo}
                            </span>
                            <span className="font-semibold text-xs text-white truncate block">
                              {ent.nombre}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap items-center gap-2">
                            <span>{ent.movimientosCount} mov.</span>
                            {ent.pendientesCount > 0 && (
                              <span className="text-[10px] font-bold text-amber-300 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 rounded flex items-center gap-1 shadow-sm">
                                <Clock className="w-2.5 h-2.5 text-amber-400" />
                                {ent.pendientesCount} sin imputar
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-xs font-mono font-bold text-slate-200">
                            {fmtMoney(ent.totalDebito)}
                          </div>
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-bold inline-block mt-0.5 ${
                              ent.saldo === 0
                                ? 'text-emerald-400 bg-emerald-500/10'
                                : 'text-amber-400 bg-amber-500/10'
                            }`}
                          >
                            {ent.saldo === 0 ? 'Al día ($0)' : `Saldo: ${fmtMoney(ent.saldo)}`}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* RIGHT COLUMN: EXTRACTO BANCARIO / LIBRO MAYOR */}
              <div
                className={`lg:col-span-8 bg-slate-900 border border-slate-800 rounded-2xl flex flex-col overflow-hidden shadow-xl print:bg-white print:border-none print:shadow-none print:w-full print:p-0 print:block ${
                  !isMobileCCDetailOpen ? 'hidden lg:flex' : 'flex'
                }`}
              >
                {/* Header Summary for Selected Entity */}
                {selectedEntityObj ? (
                  <>
                    {/* PRINT-ONLY OFFICIAL DOCUMENT HEADER */}
                    <div className="hidden print:block mb-4 text-black">
                      <div className="flex justify-between items-start border-b-2 border-slate-900 pb-2 mb-3">
                        <div>
                          <h1 className="text-lg font-black uppercase tracking-wide text-slate-900">
                            EXTRACTO DE CUENTA CORRIENTE
                          </h1>
                          <p className="text-xs text-slate-700 font-semibold mt-0.5">
                            {selectedEntityObj.nombre} &bull; <span className="uppercase text-[10px] bg-slate-200 px-1.5 py-0.5 rounded font-bold">{selectedEntityObj.tipo}</span>
                          </p>
                        </div>
                        <div className="text-right text-[10px] text-slate-600 leading-tight">
                          <p><strong className="text-slate-900">Fecha de Emisión:</strong> {new Date().toLocaleDateString('es-AR')} {new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</p>
                          <p><strong className="text-slate-900">Período:</strong> {ccPeriodFilter !== 'TODOS' ? ccPeriodFilter : 'Histórico Completo'}</p>
                          {(ccStartDate || ccEndDate) && (
                            <p><strong className="text-slate-900">Rango:</strong> {ccStartDate || 'Inicio'} a {ccEndDate || 'Fin'}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex justify-between items-center bg-slate-50 border border-slate-300 rounded p-2.5 mb-3">
                        <div>
                          <span className="text-[9px] text-slate-500 uppercase font-bold block">Titular de la Cuenta</span>
                          <span className="font-bold text-slate-900 text-sm">{selectedEntityObj.nombre}</span>
                        </div>
                        <div className="flex items-center gap-4 text-right font-mono">
                          <div className="border-r border-slate-300 pr-3">
                            <span className="text-[9px] text-slate-500 uppercase font-sans font-bold block">Total Débito</span>
                            <span className="text-xs font-bold text-rose-600">{fmtMoney(extractoCuenta.totalDebito)}</span>
                          </div>
                          <div className="border-r border-slate-300 pr-3">
                            <span className="text-[9px] text-slate-500 uppercase font-sans font-bold block">Total Crédito</span>
                            <span className="text-xs font-bold text-emerald-600">{fmtMoney(extractoCuenta.totalCredito)}</span>
                          </div>
                          <div>
                            <span className="text-[9px] text-slate-500 uppercase font-sans font-bold block">Saldo Final</span>
                            <span className={`text-xs font-extrabold ${extractoCuenta.saldoFinal === 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {fmtMoney(extractoCuenta.saldoFinal)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 border-b border-slate-800 bg-slate-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setIsMobileCCDetailOpen(false)}
                          className="lg:hidden p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white border border-slate-700"
                          title="Volver a la lista"
                        >
                          <ArrowLeft className="w-4 h-4" />
                        </button>

                        <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-blue-600/10 border border-blue-500/20 flex items-center justify-center text-blue-400 font-bold text-base sm:text-lg shrink-0">
                          {selectedEntityObj.nombre.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm sm:text-base font-bold text-white truncate">{selectedEntityObj.nombre}</h3>
                            <span className="text-[10px] sm:text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-medium shrink-0">
                              {selectedEntityObj.tipo}
                            </span>
                            {maestrosCuit[selectedEntityObj.nombre] ? (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-[10px] sm:text-xs font-mono px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 flex items-center gap-1 font-bold">
                                  <CreditCard className="w-3 h-3 text-cyan-400" />
                                  CUIT: {maestrosCuit[selectedEntityObj.nombre]}
                                </span>
                                <a
                                  href={`https://www.google.com/search?q=${encodeURIComponent(selectedEntityObj.nombre + ' cuit')}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[10px] text-blue-400 hover:text-blue-300 underline font-medium"
                                  title="Buscar en Google"
                                >
                                  Google
                                </a>
                              </div>
                            ) : (
                              <a
                                href={`https://www.google.com/search?q=${encodeURIComponent(selectedEntityObj.nombre + ' cuit')}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[10px] sm:text-xs font-medium px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20 hover:bg-amber-500/20 transition shrink-0 flex items-center gap-1"
                                title="Buscar CUIT de esta entidad en Google"
                              >
                                <Search className="w-3 h-3 text-amber-400" />
                                <span>+ Buscar CUIT en Google</span>
                              </a>
                            )}
                          </div>
                          <p className="text-[11px] sm:text-xs text-slate-400 truncate">
                            Extracto cronológico de cuenta corriente y comprobantes
                          </p>
                        </div>
                      </div>

                      {/* Resumen Cards */}
                      <div className="grid grid-cols-3 sm:flex items-center gap-2 sm:gap-3 font-mono">
                        <div className="bg-slate-900 border border-slate-800 p-2 sm:px-3 sm:py-2 rounded-xl text-center sm:text-right">
                          <span className="text-[9px] sm:text-[10px] text-slate-400 uppercase font-sans font-bold block truncate">
                            Débito
                          </span>
                          <span className="text-xs sm:text-sm font-bold text-rose-400">
                            {fmtMoney(extractoCuenta.totalDebito)}
                          </span>
                        </div>

                        <div className="bg-slate-900 border border-slate-800 p-2 sm:px-3 sm:py-2 rounded-xl text-center sm:text-right">
                          <span className="text-[9px] sm:text-[10px] text-slate-400 uppercase font-sans font-bold block truncate">
                            Crédito
                          </span>
                          <span className="text-xs sm:text-sm font-bold text-emerald-400">
                            {fmtMoney(extractoCuenta.totalCredito)}
                          </span>
                        </div>

                        <div className="bg-slate-900 border border-slate-800 p-2 sm:px-4 sm:py-2 rounded-xl text-center sm:text-right ring-1 ring-blue-500/30">
                          <span className="text-[9px] sm:text-[10px] text-slate-400 uppercase font-sans font-bold block truncate">
                            Saldo
                          </span>
                          <span
                            className={`text-xs sm:text-base font-extrabold ${
                              extractoCuenta.saldoFinal === 0
                                ? 'text-emerald-400'
                                : 'text-amber-400'
                            }`}
                          >
                            {fmtMoney(extractoCuenta.saldoFinal)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Filter Toolbar */}
                    <div className="px-3.5 sm:px-5 py-3 border-b border-slate-800 bg-slate-950/40 flex flex-wrap items-center justify-between gap-3 text-xs print:hidden">
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                        <span className="font-semibold text-slate-400 flex items-center gap-1.5 text-xs">
                          <Filter className="w-3.5 h-3.5 text-blue-400" />
                          Filtros:
                        </span>

                        <div className="flex items-center gap-1">
                          <span className="text-slate-500 text-[11px]">Año:</span>
                          <select
                            value={ccYearFilter}
                            onChange={(e) => setCcYearFilter(e.target.value)}
                            className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-slate-200 text-xs focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                          >
                            <option value="TODOS">Todos</option>
                            {availableYears.map((y) => (
                              <option key={y} value={y}>
                                {y}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-1">
                          <span className="text-slate-500 text-[11px]">Período:</span>
                          <select
                            value={ccPeriodFilter}
                            onChange={(e) => {
                              setCcPeriodFilter(e.target.value)
                              setCcStartDate('')
                              setCcEndDate('')
                            }}
                            className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-slate-200 text-xs focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                          >
                            <option value="TODOS">Histórico</option>
                            {meses.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Imputación / Estado del Pago Filter */}
                        <div className="flex items-center gap-1">
                          <span className="text-slate-500 text-[11px]">Imputación:</span>
                          <select
                            value={ccImputacionFilter}
                            onChange={(e) => setCcImputacionFilter(e.target.value)}
                            className={`bg-slate-900 border rounded-lg px-2 py-1 text-xs focus:outline-none font-semibold cursor-pointer ${
                              ccImputacionFilter === 'FALTA_IMPUTAR'
                                ? 'border-amber-500/60 text-amber-300 bg-amber-950/20'
                                : 'border-slate-800 text-slate-200 focus:border-blue-500'
                            }`}
                          >
                            <option value="TODOS">Todos los comprobantes</option>
                            <option value="FALTA_IMPUTAR">⏳ Falta Imputar Pago ({extractoCuenta.totalPendientes || 0})</option>
                            <option value="IMPUTADOS">✓ Imputados / Pagados</option>
                          </select>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-slate-500 text-[11px]">Desde:</span>
                          <input
                            type="date"
                            value={ccStartDate}
                            onChange={(e) => {
                              setCcStartDate(e.target.value)
                              setCcPeriodFilter('TODOS')
                            }}
                            className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-0.5 text-slate-200 text-xs focus:outline-none focus:border-blue-500 font-mono"
                          />
                          <span className="text-slate-500 text-[11px]">Hasta:</span>
                          <input
                            type="date"
                            value={ccEndDate}
                            onChange={(e) => {
                              setCcEndDate(e.target.value)
                              setCcPeriodFilter('TODOS')
                            }}
                            className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-0.5 text-slate-200 text-xs focus:outline-none focus:border-blue-500 font-mono"
                          />
                        </div>

                        {(ccYearFilter !== 'TODOS' || ccPeriodFilter !== 'TODOS' || ccStartDate || ccEndDate || ccImputacionFilter !== 'TODOS') && (
                          <button
                            onClick={() => {
                              setCcYearFilter('TODOS')
                              setCcPeriodFilter('TODOS')
                              setCcStartDate('')
                              setCcEndDate('')
                              setCcImputacionFilter('TODOS')
                            }}
                            className="text-[11px] text-rose-400 hover:text-rose-300 font-semibold underline cursor-pointer"
                          >
                            ✕ Limpiar
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2 ml-auto sm:ml-0">
                        {/* BOTON EMITIR ORDEN DE PAGO FORMAL */}
                        <button
                          type="button"
                          onClick={() => {
                            setOpBeneficiarioInicial(selectedEntityObj?.nombre || '')
                            setIsOpModalOpen(true)
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md shadow-blue-600/30 transition cursor-pointer active:scale-95"
                          title="Emitir y formalizar Orden de Pago (OP) con retenciones y recibo"
                        >
                          <Receipt className="w-3.5 h-3.5 text-white" />
                          <span>+ Emitir OP</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleExportCCExcel}
                          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 font-semibold text-xs transition cursor-pointer active:scale-95 shadow-sm"
                          title="Descargar extracto detallado en Excel / CSV"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Excel</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 font-medium text-xs transition cursor-pointer"
                          title="Imprimir o guardar como PDF"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Imprimir</span>
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="p-6 text-center text-slate-400">Seleccione una cuenta para ver su extracto.</div>
                )}

                {/* Table of Ledger Entries */}
                <div className="p-3 bg-slate-950/40 border-b border-slate-800/80 flex items-center justify-between text-xs text-slate-400 print:hidden">
                  <span className="flex items-center gap-1.5 text-blue-400 font-medium">
                    <Edit2 className="w-3.5 h-3.5" />
                    Haz clic en cualquier comprobante o pago para modificarlo, registrar pago, anularlo o eliminarlo.
                  </span>
                </div>
                <div className="overflow-x-auto overflow-y-auto max-h-[60vh] print:overflow-visible print:max-h-none print:w-full">
                  <table className="w-full text-left text-xs border-collapse min-w-[650px] print:min-w-0 print:w-full print:text-[10px] print:table-fixed">
                    <thead className="bg-slate-950/80 sticky top-0 z-10 backdrop-blur border-b border-slate-800 text-slate-400 uppercase tracking-wider font-semibold print:bg-slate-100 print:text-slate-900 print:border-slate-400">
                      <tr>
                        <th className="py-3 px-4 print:py-1.5 print:px-2 print:w-[12%]">Fecha</th>
                        <th className="py-3 px-3 print:py-1.5 print:px-2 print:w-[18%]">Comprobante</th>
                        <th className="py-3 px-4 print:py-1.5 print:px-2 print:w-[40%]">Concepto / Detalle</th>
                        <th className="py-3 px-3 text-right text-rose-400 print:text-rose-700 font-bold print:py-1.5 print:px-2 print:w-[10%]">Débito (+)</th>
                        <th className="py-3 px-3 text-right text-emerald-400 print:text-emerald-700 font-bold print:py-1.5 print:px-2 print:w-[10%]">Crédito (-)</th>
                        <th className="py-3 px-4 text-right text-blue-400 print:text-slate-900 font-extrabold print:py-1.5 print:px-2 print:w-[10%]">Saldo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-medium">
                      {extractoCuenta.movimientos.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-16 text-center text-slate-500 print:text-slate-700 print:py-8">
                            <History className="w-8 h-8 mx-auto mb-2 opacity-40 print:hidden" />
                            {ccImputacionFilter === 'FALTA_IMPUTAR'
                              ? '¡Excelente! No hay comprobantes pendientes de imputar en este período/cuenta.'
                              : 'No hay movimientos registrados para esta cuenta en el período activo.'}
                          </td>
                        </tr>
                      ) : (
                        extractoCuenta.movimientos.map((row) => {
                          const isDebito = row.debito > 0
                          const isCredito = row.credito > 0

                          return (
                            <tr
                              key={row.id}
                              onClick={() => handleOpenEditModal(row.movimientoOriginal)}
                              className={`transition cursor-pointer group ${
                                row.faltaImputar
                                  ? 'bg-amber-950/10 hover:bg-amber-600/15'
                                  : 'hover:bg-blue-600/10 active:bg-blue-600/20'
                              }`}
                              title={row.faltaImputar ? '⏳ Comprobante sin pago imputado. Haz clic para imputar pago o registrar comprobante.' : 'Haz clic para modificar, anular o ver detalles de este movimiento'}
                            >
                              <td className="py-3 px-4 text-slate-300 print:text-slate-900 print:py-1.5 print:px-2 whitespace-nowrap group-hover:text-blue-300 transition">
                                {formatDateDMY(row.fecha)}
                              </td>
                              <td className="py-3 px-3 font-mono text-slate-300 print:text-slate-900 font-semibold print:py-1.5 print:px-2 whitespace-nowrap group-hover:text-blue-200">
                                {row.comprobante}
                              </td>
                              <td className="py-2.5 px-4 print:py-1.5 print:px-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border print:border-none print:p-0 ${
                                      isDebito
                                        ? 'bg-rose-500/10 text-rose-400 print:text-rose-700 border-rose-500/20'
                                        : 'bg-emerald-500/10 text-emerald-400 print:text-emerald-700 border-emerald-500/20'
                                    }`}
                                  >
                                    {row.tipoComprobante}
                                  </span>
                                  {row.faltaImputar && (
                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 flex items-center gap-1 shadow-sm">
                                      <Clock className="w-2.5 h-2.5 text-amber-400" />
                                      Falta Imputar Pago
                                    </span>
                                  )}
                                </div>
                                <div className="text-slate-300 print:text-slate-800 text-xs print:text-[9.5px] mt-1 leading-snug group-hover:text-slate-100">
                                  <span>{row.detalle}</span>
                                  {row.referencia && (
                                    <span className="text-slate-500 print:text-slate-600 ml-1 text-[11px] print:text-[9px]">
                                      • {row.referencia}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right font-mono font-semibold text-rose-400 print:text-rose-700 print:py-1.5 print:px-2 whitespace-nowrap">
                                {isDebito ? fmtMoney(row.debito) : '-'}
                              </td>
                              <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-400 print:text-emerald-700 print:py-1.5 print:px-2 whitespace-nowrap">
                                {isCredito ? fmtMoney(row.credito) : '-'}
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-bold text-white print:text-slate-900 print:py-1.5 print:px-2 whitespace-nowrap bg-slate-950/30 print:bg-transparent">
                                {fmtMoney(row.saldo)}
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                    {extractoCuenta.movimientos.length > 0 && (
                      <tfoot className="bg-slate-950 print:bg-slate-100 border-t-2 border-slate-700 print:border-slate-900 font-bold text-xs sticky bottom-0 z-10 shadow-lg print:shadow-none print:static">
                        <tr>
                          <td colSpan={3} className="py-3 px-4 print:py-1.5 print:px-2 text-slate-300 print:text-slate-900 uppercase tracking-wider">
                            Total General
                          </td>
                          <td className="py-3 px-3 print:py-1.5 print:px-2 text-right font-mono text-rose-400 print:text-rose-700 whitespace-nowrap">
                            {fmtMoney(extractoCuenta.totalDebito)}
                          </td>
                          <td className="py-3 px-3 print:py-1.5 print:px-2 text-right font-mono text-emerald-400 print:text-emerald-700 whitespace-nowrap">
                            {fmtMoney(extractoCuenta.totalCredito)}
                          </td>
                          <td className="py-3 px-4 print:py-1.5 print:px-2 text-right font-mono text-white print:text-slate-900 whitespace-nowrap bg-slate-900/80 print:bg-transparent">
                            <span className={extractoCuenta.saldoFinal === 0 ? 'text-emerald-400 print:text-emerald-700' : 'text-amber-400 print:text-amber-700'}>
                              {fmtMoney(extractoCuenta.saldoFinal)}
                            </span>
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>

                <div className="p-3 sm:p-4 border-t border-slate-800 bg-slate-950 flex flex-wrap justify-between items-center gap-2 text-xs print:hidden">
                  <div className="flex items-center gap-2 text-slate-400 text-[11px] sm:text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Partida doble contable aplicada</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => window.print()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5 text-slate-400" />
                      Imprimir
                    </button>
                  </div>
                </div>

                {/* PRINT-ONLY SIGNATURE FOOTER */}
                <div className="hidden print:grid grid-cols-2 gap-8 mt-12 pt-4 border-t border-slate-300 text-center text-[10px] text-slate-600">
                  <div>
                    <div className="border-b border-slate-400 w-48 mx-auto mb-1"></div>
                    <p className="font-bold text-slate-800">Firma y Sello Responsable</p>
                    <p>Administración / Contabilidad</p>
                  </div>
                  <div>
                    <div className="border-b border-slate-400 w-48 mx-auto mb-1"></div>
                    <p className="font-bold text-slate-800">Firma y Conformidad</p>
                    <p>{selectedEntityObj?.nombre || 'Titular'}</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: LIBRO DIARIO / CAJA */}
          {activeTab === 'libro' && (
            <div className="space-y-4">
              {/* SELECTOR DE EJERCICIO / AÑO / PERÍODO */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 shadow-lg flex flex-wrap items-center justify-between gap-3 print:hidden">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-600/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shrink-0">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-white uppercase tracking-wider">
                        Año / Ejercicio:
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-blue-500/20 text-blue-300 border border-blue-500/30">
                        {selectedMes}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Libro Diario y Caja correspondientes a este período contable
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {/* Selector Año */}
                  <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5">
                    <span className="text-[11px] text-slate-400 font-semibold">Año:</span>
                    <select
                      value={selectedYear}
                      onChange={(e) => setSelectedYear(e.target.value)}
                      className="bg-transparent text-xs text-white font-bold focus:outline-none cursor-pointer"
                    >
                      <option value="TODOS" className="bg-slate-900 text-white">Todos</option>
                      {availableYears.map((y) => (
                        <option key={y} value={y} className="bg-slate-900 text-white">
                          Año {y}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Selector Mes / Período */}
                  <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5">
                    <span className="text-[11px] text-slate-400 font-semibold">Mes:</span>
                    <select
                      value={selectedMes}
                      onChange={(e) => setSelectedMes(e.target.value)}
                      className="bg-transparent text-xs text-white font-bold focus:outline-none cursor-pointer"
                    >
                      {filteredPeriods.length === 0 ? (
                        <option value="" className="bg-slate-900 text-white">Sin períodos</option>
                      ) : (
                        filteredPeriods.map((m) => (
                          <option key={m} value={m} className="bg-slate-900 text-white">
                            {m}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  {/* Botón Nuevo Período */}
                  <button
                    type="button"
                    onClick={() => setIsNewPeriodModalOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition cursor-pointer shadow-md shadow-blue-600/20"
                    title="Crear un nuevo período / ejercicio contable"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>Nuevo Período</span>
                  </button>
                </div>
              </div>

              {/* STATS STRIP */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-slate-900 border border-slate-800/80 rounded-xl p-3 sm:p-4 shadow-sm relative overflow-hidden">
                  <div className="flex justify-between items-start">
                    <div className="min-w-0">
                      <p className="text-[10px] sm:text-xs font-medium text-slate-400 uppercase tracking-wider truncate">Ingresos</p>
                      <h3 className="text-base sm:text-xl font-bold text-emerald-400 mt-0.5 sm:mt-1 truncate">{fmtMoney(stats.totalIngresos)}</h3>
                    </div>
                    <div className="p-1.5 sm:p-2 bg-emerald-500/10 rounded-lg text-emerald-400 border border-emerald-500/20 shrink-0">
                      <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                  </div>
                  <p className="text-[10px] sm:text-[11px] text-slate-500 mt-1.5 sm:mt-2 truncate">Policlínica, CFL, CENS y Otros</p>
                </div>

                <div className="bg-slate-900 border border-slate-800/80 rounded-xl p-3 sm:p-4 shadow-sm relative overflow-hidden">
                  <div className="flex justify-between items-start">
                    <div className="min-w-0">
                      <p className="text-[10px] sm:text-xs font-medium text-slate-400 uppercase tracking-wider truncate">Egresos</p>
                      <h3 className="text-base sm:text-xl font-bold text-rose-400 mt-0.5 sm:mt-1 truncate">{fmtMoney(stats.totalEgresosTotal)}</h3>
                    </div>
                    <div className="p-1.5 sm:p-2 bg-rose-500/10 rounded-lg text-rose-400 border border-rose-500/20 shrink-0">
                      <TrendingDown className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                  </div>
                  <p className="text-[10px] sm:text-[11px] text-slate-500 mt-1.5 sm:mt-2 truncate">Proveed. y Sueldos</p>
                </div>

                <div className="bg-slate-900 border border-slate-800/80 rounded-xl p-3 sm:p-4 shadow-sm relative overflow-hidden">
                  <div className="flex justify-between items-start">
                    <div className="min-w-0">
                      <p className="text-[10px] sm:text-xs font-medium text-slate-400 uppercase tracking-wider truncate">Honorarios</p>
                      <h3 className="text-base sm:text-xl font-bold text-indigo-400 mt-0.5 sm:mt-1 truncate">{fmtMoney(stats.totalNetoMed)}</h3>
                    </div>
                    <div className="p-1.5 sm:p-2 bg-indigo-500/10 rounded-lg text-indigo-400 border border-indigo-500/20 shrink-0">
                      <UserCheck className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                  </div>
                  <p className="text-[10px] sm:text-[11px] text-slate-500 mt-1.5 sm:mt-2 truncate">Ret: {fmtMoney(stats.totalRetencionesMed)}</p>
                </div>

                <div className="bg-slate-900 border border-slate-800/80 rounded-xl p-3 sm:p-4 shadow-sm relative overflow-hidden">
                  <div className="flex justify-between items-start">
                    <div className="min-w-0">
                      <p className="text-[10px] sm:text-xs font-medium text-slate-400 uppercase tracking-wider truncate">Saldo Mes</p>
                      <h3
                        className={`text-base sm:text-xl font-bold mt-0.5 sm:mt-1 truncate ${
                          stats.saldoNeto >= 0 ? 'text-blue-400' : 'text-amber-400'
                        }`}
                      >
                        {fmtMoney(stats.saldoNeto)}
                      </h3>
                    </div>
                    <div className="p-1.5 sm:p-2 bg-blue-500/10 rounded-lg text-blue-400 border border-blue-500/20 shrink-0">
                      <DollarSign className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                  </div>
                  <p className="text-[10px] sm:text-[11px] text-slate-500 mt-1.5 sm:mt-2 truncate">{stats.totalRegistros} registros</p>
                </div>
              </div>

              {/* FILTROS & BÚSQUEDA */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 sm:p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4">
                <div className="flex items-center gap-3 flex-1">
                  <div className="relative w-full">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 sm:top-3 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Buscar por médico, proveedor, factura o detalle..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 sm:py-2 text-xs sm:text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-1 sm:flex-initial">
                    <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <select
                      value={selectedRubro}
                      onChange={(e) => setSelectedRubro(e.target.value)}
                      className="w-full sm:w-auto bg-slate-950 border border-slate-800 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 sm:py-2 focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                    >
                      <option value="TODOS">Todos los Rubros</option>
                      <option value="PROVEEDOR">PROVEEDOR</option>
                      <option value="MÉDICO">MÉDICO</option>
                      <option value="INGRESOS">INGRESOS</option>
                      {availableRubros
                        .filter((r) => !['PROVEEDOR', 'MÉDICO', 'INGRESOS'].includes(r))
                        .map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="flex-1 sm:flex-initial">
                    <select
                      value={selectedSede}
                      onChange={(e) => setSelectedSede(e.target.value)}
                      className="w-full sm:w-auto bg-slate-950 border border-slate-800 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 sm:py-2 focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                    >
                      <option value="TODAS">Todas las Sedes</option>
                      {(maestros.sedes || []).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1.5 flex-1 sm:flex-initial">
                    <ArrowUpDown className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    <select
                      value={diarioSortOrder}
                      onChange={(e) => setDiarioSortOrder(e.target.value)}
                      className="w-full sm:w-auto bg-slate-950 border border-slate-800 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 sm:py-2 focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                    >
                      <option value="asc">Orden: Fecha Pago (Cronológico ↑)</option>
                      <option value="desc">Orden: Fecha Pago (Inverso ↓)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* TABLA PRINCIPAL DE MOVIMIENTOS */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
                <div className="overflow-x-auto max-h-[580px]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-950/80 sticky top-0 z-10 backdrop-blur border-b border-slate-800 text-slate-400 uppercase tracking-wider font-semibold">
                      <tr>
                        <th className="py-3 px-3">Fecha</th>
                        <th className="py-3 px-3">Comprobante</th>
                        <th className="py-3 px-3">Rubro</th>
                        <th className="py-3 px-3">Empresa / Médico / Beneficiario</th>
                        <th className="py-3 px-3">Sede</th>
                        <th className="py-3 px-3">Detalle / Concepto</th>
                        <th
                          className="py-3 px-3 cursor-pointer select-none hover:text-blue-400 transition"
                          onClick={() => setDiarioSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                          title="Haz clic para alternar entre orden cronológico e inverso"
                        >
                          <div className="flex items-center gap-1">
                            <span>Fecha Pago / Ref.</span>
                            <span className="text-[11px] text-blue-400 font-bold">
                              {diarioSortOrder === 'asc' ? '▲' : '▼'}
                            </span>
                          </div>
                        </th>
                        <th className="py-3 px-3 text-right">Egresos Grales</th>
                        <th className="py-3 px-3 text-right">Honorario Bruto</th>
                        <th className="py-3 px-3 text-right">Retenciones</th>
                        <th className="py-3 px-3 text-right">Neto Médico</th>
                        <th className="py-3 px-3 text-right">Ingresos</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-medium">
                      {filteredMovimientos.length === 0 ? (
                        <tr>
                          <td colSpan={12} className="py-12 text-center text-slate-500">
                            No se encontraron movimientos para los filtros seleccionados.
                          </td>
                        </tr>
                      ) : (
                        filteredMovimientos.map((m, idx) => {
                          const isIngreso = m.rubro === 'INGRESOS'
                          const isMedico = m.rubro === 'MÉDICO'

                          return (
                            <tr
                              key={m.id || idx}
                              onClick={() => handleOpenEditModal(m)}
                              className="hover:bg-blue-600/10 active:bg-blue-600/20 transition cursor-pointer group"
                              title="Haz clic para modificar, registrar pago, anular o eliminar este movimiento"
                            >
                              <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap group-hover:text-blue-300">{formatDateDMY(m.fecha)}</td>
                              <td className="py-2.5 px-3 font-mono text-slate-400 whitespace-nowrap">
                                {m.facturaNro || '-'}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                    isIngreso
                                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                      : isMedico
                                      ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20'
                                      : m.rubro === 'EMPLEADOS'
                                      ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                      : m.rubro === 'IMPUESTO'
                                      ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                                      : 'bg-slate-800 text-slate-300 border-slate-700'
                                  }`}
                                >
                                  {m.rubro}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-200 font-semibold max-w-[200px] truncate">
                                {m.empresaConcepto}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {m.realizadoEn ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-slate-800 text-slate-300 border border-slate-700">
                                    <Building2 className="w-3 h-3 text-blue-400" />
                                    {m.realizadoEn}
                                  </span>
                                ) : (
                                  <span className="text-slate-600 text-xs">-</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-slate-400 max-w-[200px]">
                                <div className="font-medium text-slate-300 truncate">{m.detalle || '-'}</div>
                                {m.detalleExtenso && (
                                  <div className="text-[11px] text-slate-400/90 italic truncate" title={m.detalleExtenso}>
                                    📝 {m.detalleExtenso}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-slate-400 max-w-[160px] truncate">
                                {m.fechaPago ? (
                                  <div>
                                    <div className="text-slate-300">{formatDateDMY(m.fechaPago)}</div>
                                    <span className="text-[10px] text-slate-500 block">{m.chequeOperacion || ''}</span>
                                  </div>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                    <AlertCircle className="w-3 h-3 text-amber-400" />
                                    PENDIENTE
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-slate-300">
                                {m.pagosS > 0 ? fmtMoney(m.pagosS) : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-indigo-300">
                                {m.pagosMed > 0 ? fmtMoney(m.pagosMed) : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-amber-400/90">
                                {m.retencionesMed > 0 ? fmtMoney(m.retencionesMed) : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-indigo-400">
                                {m.netoPagadoMed > 0 ? fmtMoney(m.netoPagadoMed) : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-400">
                                {isIngreso ? fmtMoney(m.total || 0) : '-'}
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="bg-slate-950 p-4 border-t border-slate-800 flex justify-between items-center text-xs">
                  <span className="text-slate-400">
                    Mostrando <strong>{filteredMovimientos.length}</strong> de {movimientos.length} registros
                  </span>
                  <div className="flex gap-6 font-mono">
                    <span className="text-slate-300">
                      Total Egresos: <strong className="text-rose-400">{fmtMoney(stats.totalEgresosTotal)}</strong>
                    </span>
                    <span className="text-slate-300">
                      Total Ingresos: <strong className="text-emerald-400">{fmtMoney(stats.totalIngresos)}</strong>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: DASHBOARD & BALANCES */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 border border-slate-800 rounded-2xl p-5 shadow-xl relative overflow-hidden group hover:border-emerald-500/40 transition">
                  <div className="flex justify-between items-start">
                    <div>
                      <span className="text-[11px] font-bold text-emerald-400/90 uppercase tracking-wider flex items-center gap-1.5">
                        <TrendingUp className="w-3.5 h-3.5" />
                        Ingresos Totales
                      </span>
                      <h3 className="text-2xl font-black text-white mt-1 font-mono">{fmtMoney(stats.totalIngresos)}</h3>
                    </div>
                    <div className="p-3 bg-emerald-500/10 rounded-xl border border-emerald-500/20 text-emerald-400 group-hover:scale-110 transition">
                      <ArrowUpRight className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-slate-800/80 flex justify-between items-center text-xs">
                    <span className="text-slate-400">Período: <strong className="text-slate-200">{selectedMes}</strong></span>
                    <span className="text-emerald-400 font-semibold">Cobros Registrados</span>
                  </div>
                </div>

                <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 border border-slate-800 rounded-2xl p-5 shadow-xl relative overflow-hidden group hover:border-rose-500/40 transition">
                  <div className="flex justify-between items-start">
                    <div>
                      <span className="text-[11px] font-bold text-rose-400/90 uppercase tracking-wider flex items-center gap-1.5">
                        <TrendingDown className="w-3.5 h-3.5" />
                        Egresos Operativos
                      </span>
                      <h3 className="text-2xl font-black text-white mt-1 font-mono">{fmtMoney(stats.totalEgresosTotal)}</h3>
                    </div>
                    <div className="p-3 bg-rose-500/10 rounded-xl border border-rose-500/20 text-rose-400 group-hover:scale-110 transition">
                      <ArrowDownRight className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-slate-800/80 flex justify-between items-center text-xs">
                    <span className="text-slate-400">Proveedores + Sueldos</span>
                    <span className="text-rose-400 font-semibold">{fmtMoney(stats.totalEgresosS)}</span>
                  </div>
                </div>

                <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 border border-slate-800 rounded-2xl p-5 shadow-xl relative overflow-hidden group hover:border-indigo-500/40 transition">
                  <div className="flex justify-between items-start">
                    <div>
                      <span className="text-[11px] font-bold text-indigo-400/90 uppercase tracking-wider flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5" />
                        Neto Honorarios
                      </span>
                      <h3 className="text-2xl font-black text-indigo-300 mt-1 font-mono">{fmtMoney(stats.totalNetoMed)}</h3>
                    </div>
                    <div className="p-3 bg-indigo-500/10 rounded-xl border border-indigo-500/20 text-indigo-400 group-hover:scale-110 transition">
                      <Receipt className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-slate-800/80 flex justify-between items-center text-xs">
                    <span className="text-slate-400">Retenciones aplicadas:</span>
                    <strong className="text-amber-400 font-mono">{fmtMoney(stats.totalRetencionesMed)}</strong>
                  </div>
                </div>

                <div className={`bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 border rounded-2xl p-5 shadow-xl relative overflow-hidden group transition ${
                  stats.saldoNeto >= 0 ? 'border-blue-500/30 hover:border-blue-400' : 'border-amber-500/30 hover:border-amber-400'
                }`}>
                  <div className="flex justify-between items-start">
                    <div>
                      <span className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                        stats.saldoNeto >= 0 ? 'text-blue-400' : 'text-amber-400'
                      }`}>
                        <Scale className="w-3.5 h-3.5" />
                        {stats.saldoNeto >= 0 ? 'Superávit Financiero' : 'Déficit del Período'}
                      </span>
                      <h3 className={`text-2xl font-black mt-1 font-mono ${
                        stats.saldoNeto >= 0 ? 'text-blue-300' : 'text-amber-300'
                      }`}>
                        {fmtMoney(stats.saldoNeto)}
                      </h3>
                    </div>
                    <div className={`p-3 rounded-xl border group-hover:scale-110 transition ${
                      stats.saldoNeto >= 0 ? 'bg-blue-500/10 border-blue-500/20 text-blue-400' : 'bg-amber-500/10 border-amber-500/20 text-amber-400'
                    }`}>
                      <DollarSign className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-slate-800/80 flex justify-between items-center text-xs">
                    <span className="text-slate-400">Margen Operativo:</span>
                    <strong className={stats.saldoNeto >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {stats.totalIngresos > 0 ? `${((stats.saldoNeto / stats.totalIngresos) * 100).toFixed(1)}%` : '0%'}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Central Charts Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 mb-4 border-b border-slate-800">
                    <div>
                      <h4 className="text-sm font-bold text-white flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-blue-400" />
                        Evolución Histórica de Ingresos y Egresos
                      </h4>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Tendencia consolidada mes a mes del flujo de caja
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-xs font-mono">
                      <span className="flex items-center gap-1.5 text-emerald-400">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                        Ingresos
                      </span>
                      <span className="flex items-center gap-1.5 text-rose-400">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
                        Egresos
                      </span>
                    </div>
                  </div>

                  <div className="h-80 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={evolucionMensualData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="colorIng" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10b981" stopOpacity={0.4}/>
                            <stop offset="95%" stopColor="#10b981" stopOpacity={0.0}/>
                          </linearGradient>
                          <linearGradient id="colorEgr" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.4}/>
                            <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.0}/>
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="mes" stroke="#64748b" textAnchor="end" tick={{ fontSize: 11 }} />
                        <YAxis stroke="#64748b" tick={{ fontSize: 11 }} tickFormatter={(v) => `$${(v/1000).toFixed(0)}k`} />
                        <Tooltip
                          formatter={(val) => fmtMoney(val)}
                          contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.75rem', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)' }}
                        />
                        <Area type="monotone" dataKey="Ingresos" stroke="#10b981" strokeWidth={2.5} fillOpacity={1} fill="url(#colorIng)" />
                        <Area type="monotone" dataKey="Egresos" stroke="#f43f5e" strokeWidth={2.5} fillOpacity={1} fill="url(#colorEgr)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col justify-between">
                  <div className="pb-4 border-b border-slate-800">
                    <h4 className="text-sm font-bold text-white flex items-center gap-2">
                      <PieChart className="w-4 h-4 text-indigo-400" />
                      Egresos por Rubro
                    </h4>
                    <p className="text-xs text-slate-400 mt-0.5">Composición del gasto en {selectedMes}</p>
                  </div>

                  <div className="h-64 w-full my-auto">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={egresosPorRubroData}
                          cx="50%"
                          cy="50%"
                          innerRadius={55}
                          outerRadius={85}
                          paddingAngle={3}
                          dataKey="valor"
                        >
                          {egresosPorRubroData.map((_entry, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(val) => fmtMoney(val)}
                          contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.75rem' }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="space-y-1.5 pt-3 border-t border-slate-800 text-xs">
                    {egresosPorRubroData.slice(0, 4).map((r, i) => {
                      const pct = stats.totalEgresosTotal > 0 ? ((r.valor / stats.totalEgresosTotal) * 100).toFixed(1) : 0
                      return (
                        <div key={r.name} className="flex items-center justify-between">
                          <span className="flex items-center gap-2 text-slate-300 truncate">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }}></span>
                            {r.name}
                          </span>
                          <span className="font-mono text-slate-400 font-semibold">{pct}%</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>

              {/* Bottom Row: Gastos por Sede & Top 5 Mayores Desembolsos */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl">
                  <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-800">
                    <div>
                      <h4 className="text-sm font-bold text-white flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-amber-400" />
                        Distribución del Gasto por Sede
                      </h4>
                      <p className="text-xs text-slate-400 mt-0.5">Asignación de costos por establecimiento en {selectedMes}</p>
                    </div>
                  </div>

                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={gastosPorSedeData} layout="vertical" margin={{ top: 5, right: 20, left: 40, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                        <XAxis type="number" stroke="#64748b" tick={{ fontSize: 11 }} tickFormatter={(v) => `$${(v/1000).toFixed(0)}k`} />
                        <YAxis type="category" dataKey="name" stroke="#64748b" tick={{ fontSize: 11 }} />
                        <Tooltip
                          formatter={(val) => fmtMoney(val)}
                          contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.75rem' }}
                        />
                        <Bar dataKey="total" fill="#f59e0b" radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-800">
                      <div>
                        <h4 className="text-sm font-bold text-white flex items-center gap-2">
                          <DollarSign className="w-4 h-4 text-emerald-400" />
                          Mayores Desembolsos del Período
                        </h4>
                        <p className="text-xs text-slate-400 mt-0.5">Top 5 proveedores y profesionales en {selectedMes}</p>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-800/70">
                      {topEntidadesGasto.length === 0 ? (
                        <div className="py-8 text-center text-xs text-slate-500">Sin movimientos registrados en este período.</div>
                      ) : (
                        topEntidadesGasto.map((ent, idx) => (
                          <div key={ent.nombre} className="py-3 flex items-center justify-between">
                            <div className="flex items-center gap-3 min-w-0 pr-4">
                              <span className="w-6 h-6 rounded-lg bg-slate-950 text-blue-400 border border-slate-800 flex items-center justify-center font-mono text-xs font-bold shrink-0">
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-white truncate">{ent.nombre}</p>
                                <span className="text-[10px] text-slate-400 font-medium">{ent.rubro}</span>
                              </div>
                            </div>
                            <span className="text-xs font-mono font-bold text-rose-400 shrink-0">
                              {fmtMoney(ent.total)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-800 flex justify-between items-center text-xs text-slate-400">
                    <span>Cuentas con mayor impacto financiero</span>
                    <button
                      onClick={() => setActiveTab('cuentacorriente')}
                      className="text-blue-400 hover:text-blue-300 font-semibold flex items-center gap-1 transition cursor-pointer"
                    >
                      Ver Extractos <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: LIQUIDACIONES MÉDICAS */}
          {activeTab === 'medicos' && (
            <div className="space-y-4">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-white">Liquidación de Honorarios Médicos</h3>
                  <p className="text-xs text-slate-400">
                    Detalle de profesionales, comprobantes, retenciones aplicadas y neto a liquidar.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {/* Quick Payment Status Filter Pills */}
                  <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
                    <button
                      onClick={() => setMedicosPagoFilter('TODOS')}
                      className={`px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer ${
                        medicosPagoFilter === 'TODOS'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                      }`}
                    >
                      Todos ({medicosCounts.total})
                    </button>
                    <button
                      onClick={() => setMedicosPagoFilter('PENDIENTES')}
                      className={`px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer flex items-center gap-1 ${
                        medicosPagoFilter === 'PENDIENTES'
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'text-amber-400 hover:text-amber-300 hover:bg-amber-500/10'
                      }`}
                    >
                      <AlertCircle className="w-3.5 h-3.5" />
                      Pendientes ({medicosCounts.pendientes})
                    </button>
                    <button
                      onClick={() => setMedicosPagoFilter('PAGADOS')}
                      className={`px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer flex items-center gap-1 ${
                        medicosPagoFilter === 'PAGADOS'
                          ? 'bg-emerald-600 text-white'
                          : 'text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      Pagados ({medicosCounts.pagados})
                    </button>
                  </div>

                  <div className="grid grid-cols-3 sm:flex gap-2 sm:gap-4 font-mono text-[11px] sm:text-xs">
                    <div className="bg-slate-950 p-2 sm:px-3 sm:py-1.5 rounded-lg border border-slate-800 text-center sm:text-left">
                      <span className="text-[9px] text-slate-400 block sm:inline sm:mr-1">Bruto:</span>
                      <strong className="text-indigo-400">{fmtMoney(stats.totalPagosMed)}</strong>
                    </div>
                    <div className="bg-slate-950 p-2 sm:px-3 sm:py-1.5 rounded-lg border border-slate-800 text-center sm:text-left">
                      <span className="text-[9px] text-slate-400 block sm:inline sm:mr-1">Retenciones:</span>
                      <strong className="text-amber-400">{fmtMoney(stats.totalRetencionesMed)}</strong>
                    </div>
                    <div className="bg-slate-950 p-2 sm:px-3 sm:py-1.5 rounded-lg border border-slate-800 text-center sm:text-left">
                      <span className="text-[9px] text-slate-400 block sm:inline sm:mr-1">Neto:</span>
                      <strong className="text-emerald-400">{fmtMoney(stats.totalNetoMed)}</strong>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
                <div className="overflow-x-auto max-h-[580px]">
                  <table className="w-full text-left text-xs border-collapse min-w-[700px]">
                    <thead className="bg-slate-950/80 sticky top-0 border-b border-slate-800 text-slate-400 uppercase tracking-wider font-semibold">
                      <tr>
                        <th className="py-3 px-4">Fecha</th>
                        <th className="py-3 px-4">Factura Nº</th>
                        <th className="py-3 px-4">Médico / Profesional</th>
                        <th className="py-3 px-4">Período / Detalle</th>
                        <th className="py-3 px-4">Desglose / Prestaciones</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span>Fecha Pago / Referencia</span>
                            <select
                              value={medicosPagoFilter}
                              onChange={(e) => setMedicosPagoFilter(e.target.value)}
                              className="bg-slate-900 text-[11px] font-semibold text-slate-200 border border-slate-700/80 rounded-lg px-2 py-1 focus:outline-none focus:border-blue-500 cursor-pointer shadow-inner normal-case tracking-normal"
                              title="Filtrar por estado de pago"
                            >
                              <option value="TODOS">Todos ({medicosCounts.total})</option>
                              <option value="PENDIENTES">⏳ Solo Pendientes ({medicosCounts.pendientes})</option>
                              <option value="PAGADOS">✓ Solo Pagados ({medicosCounts.pagados})</option>
                            </select>
                          </div>
                        </th>
                        <th className="py-3 px-4 text-right">Bruto</th>
                        <th className="py-3 px-4 text-right">Retención</th>
                        <th className="py-3 px-4 text-right">Neto Liquidado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-medium">
                      {medicosData.map((m, i) => (
                        <tr
                          key={m.id || i}
                          onClick={() => handleOpenEditModal(m)}
                          className="hover:bg-blue-600/10 active:bg-blue-600/20 transition cursor-pointer group"
                          title="Haz clic para modificar, registrar pago, anular o eliminar este movimiento"
                        >
                          <td className="py-3 px-4 text-slate-300 whitespace-nowrap group-hover:text-blue-300 transition">{formatDateDMY(m.fecha)}</td>
                          <td className="py-3 px-4 font-mono text-slate-400 whitespace-nowrap">{m.facturaNro || '-'}</td>
                          <td className="py-3 px-4 text-white font-bold whitespace-nowrap">{m.empresaConcepto}</td>
                          <td className="py-3 px-4 text-slate-400 max-w-[180px] truncate">{m.detalle || '-'}</td>
                          <td className="py-3 px-4">
                            {(() => {
                              const parsed = parseDetalleHonorariosMedicos(m.detalleExtenso || m.detalle)
                              if (!parsed || (!parsed.items.length && !parsed.sharedPrice)) {
                                return <span className="text-slate-500 italic text-[11px]">-</span>
                              }
                              return (
                                <div className="flex flex-wrap gap-1 items-center max-w-[280px]">
                                  {parsed.items.map((it, idx) => (
                                    <span
                                      key={idx}
                                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-blue-500/15 text-blue-300 border border-blue-500/30 whitespace-nowrap"
                                    >
                                      <span className="font-bold text-white">{it.cantidad}</span>
                                      <span>{it.concepto}</span>
                                      {it.precioUnitario && !parsed.sharedPrice && (
                                        <span className="text-[10px] font-mono font-bold text-amber-300 bg-amber-500/20 px-1 rounded">
                                          ${it.precioUnitario}
                                        </span>
                                      )}
                                    </span>
                                  ))}
                                  {parsed.sharedPrice && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 whitespace-nowrap">
                                      @ {fmtMoney(parsed.sharedPrice)} c/u
                                    </span>
                                  )}
                                </div>
                              )
                            })()}
                          </td>
                          <td className="py-3 px-4 text-slate-400 whitespace-nowrap">
                            {m.fechaPago ? (
                              <span>{formatDateDMY(m.fechaPago)} ({m.chequeOperacion || 'OP-TRANSF'})</span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                <AlertCircle className="w-3 h-3 text-amber-400" />
                                PENDIENTE
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-indigo-300 font-semibold whitespace-nowrap">
                            {fmtMoney(m.pagosMed)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-amber-400 whitespace-nowrap">
                            {fmtMoney(m.retencionesMed)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-emerald-400 font-bold text-sm whitespace-nowrap">
                            {fmtMoney(m.netoPagadoMed)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: TABLAS MAESTRAS (CRUD COMPLETO CON NUEVA TABLA) */}
          {activeTab === 'maestros' && (
            <div className="space-y-4 md:space-y-6">
              {/* Catalogs Header and Tabs */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                      <Layers className="w-5 h-5 text-blue-400 shrink-0" />
                      Gestión de Tablas Maestras y Catálogos
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Agrega, modifica o elimina proveedores, conceptos de gastos, honorarios, ingresos, médicos y sedes. Ordenados alfabéticamente.
                    </p>
                  </div>

                  {/* Create New Category / Table Button */}
                  <button
                    type="button"
                    onClick={() => setIsNewCategoryModalOpen(true)}
                    className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 transition cursor-pointer self-start md:self-auto shrink-0"
                  >
                    <FolderPlus className="w-4 h-4 text-blue-400" />
                    <span>+ Nueva Tabla / Catálogo</span>
                  </button>
                </div>

                {/* Catalog Category Selector Tabs */}
                <div className="pt-4 flex flex-wrap gap-1.5 p-1 bg-slate-950 rounded-xl border border-slate-800 text-xs font-semibold overflow-x-auto">
                  {Object.keys(maestros).map((catKey) => {
                    const label = catalogLabels[catKey] || catKey.replace(/_/g, ' ')
                    const count = Array.isArray(maestros[catKey]) ? maestros[catKey].length : 0
                    const isActive = activeCatalogTab === catKey

                    return (
                      <button
                        key={catKey}
                        onClick={() => {
                          setActiveCatalogTab(catKey)
                          setEditingItem(null)
                        }}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition whitespace-nowrap cursor-pointer ${
                          isActive
                            ? 'bg-blue-600 text-white shadow-md'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {catKey === 'proveedores' && <Briefcase className="w-3.5 h-3.5" />}
                        {catKey === 'medicos' && <UserCheck className="w-3.5 h-3.5" />}
                        {catKey === 'empleados' && <Users className="w-3.5 h-3.5" />}
                        {catKey === 'conceptosGastos' && <Receipt className="w-3.5 h-3.5" />}
                        {catKey === 'conceptosHonorarios' && <Calendar className="w-3.5 h-3.5" />}
                        {catKey === 'ingresosTipos' && <TrendingUp className="w-3.5 h-3.5" />}
                        {catKey === 'sedes' && <Building2 className="w-3.5 h-3.5" />}
                        {catKey === 'impuestos' && <Scale className="w-3.5 h-3.5" />}
                        <span>{label}</span>
                        <span className="text-[10px] px-1 py-0.2 bg-slate-800/80 rounded font-mono">
                          {count}
                        </span>
                      </button>
                    )
                  })}
                </div>

                {/* Form to Add New Item + Search Filter */}
                <div className="pt-4 grid grid-cols-1 md:grid-cols-12 gap-3 sm:gap-4 items-center">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      handleAddItem(activeCatalogTab)
                    }}
                    className="md:col-span-7 flex flex-wrap sm:flex-nowrap gap-2"
                  >
                    <input
                      type="text"
                      required
                      placeholder={`Nombre / Razón Social para ${catalogLabels[activeCatalogTab] || activeCatalogTab}...`}
                      value={newItemName}
                      onChange={(e) => setNewItemName(e.target.value.toUpperCase())}
                      className="flex-1 min-w-[170px] bg-slate-950 border border-slate-800 rounded-xl px-3 sm:px-4 py-2 sm:py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 font-medium"
                    />
                    {['proveedores', 'medicos', 'empleados'].includes(activeCatalogTab) && (
                      <input
                        type="text"
                        placeholder="CUIT / CUIL (ej: 30-71182196-8)..."
                        value={newItemCuit}
                        onChange={(e) => setNewItemCuit(formatearCuit(e.target.value))}
                        className="w-full sm:w-48 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 sm:py-2.5 text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                      />
                    )}
                    <button
                      type="submit"
                      className="px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 shadow-lg shadow-emerald-600/20 transition cursor-pointer shrink-0"
                    >
                      <PlusCircle className="w-4 h-4" />
                      <span>Agregar</span>
                    </button>
                  </form>

                  <div className="md:col-span-5 relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 sm:top-3 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Buscar en TODAS las tablas maestras (nombre o CUIT)..."
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-8 py-2 sm:py-2.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                    />
                    {catalogSearch && (
                      <button
                        type="button"
                        onClick={() => setCatalogSearch('')}
                        className="absolute right-3 top-2.5 sm:top-3 text-slate-500 hover:text-white"
                        title="Limpiar búsqueda"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Items List Table with Edit and Delete */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                <div className="p-3.5 sm:p-4 bg-slate-950/60 border-b border-slate-800 flex flex-wrap justify-between items-center gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-300 uppercase tracking-wider">
                      {catalogSearch.trim() !== ''
                        ? `Búsqueda Global en Todas las Tablas ("${catalogSearch}")`
                        : `Listado de ${catalogLabels[activeCatalogTab] || activeCatalogTab} (${
                            activeCatalogTab === 'conceptosHonorarios' ? 'Ordenado por Mes' : 'Orden Alfabético'
                          })`}
                    </span>
                    {catalogSearch.trim() !== '' && (
                      <button
                        type="button"
                        onClick={() => setCatalogSearch('')}
                        className="text-[11px] text-blue-400 hover:underline cursor-pointer font-medium"
                      >
                        (Ver tabla actual)
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {activeCatalogTab === 'conceptosHonorarios' && catalogSearch.trim() === '' && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault()
                          handleGenerarPeriodosHonorarios(anioGenerarHon || 2000 + anioSiguienteHonorarios)
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <label className="text-slate-400 font-semibold" htmlFor="anio-generar-hon">
                          Año:
                        </label>
                        <input
                          id="anio-generar-hon"
                          type="number"
                          min="2000"
                          max="2099"
                          value={anioGenerarHon}
                          onChange={(e) => setAnioGenerarHon(e.target.value)}
                          placeholder={String(2000 + anioSiguienteHonorarios)}
                          className="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-mono focus:outline-none focus:border-blue-500"
                        />
                        <button
                          type="submit"
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-600/20 text-blue-300 hover:bg-blue-600 hover:text-white border border-blue-500/30 transition cursor-pointer"
                          title="Agregar los 12 meses del año elegido (Hon Ene ... Hon Dic)"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          <span>Generar períodos {anioGenerarHon || 2000 + anioSiguienteHonorarios}</span>
                        </button>
                      </form>
                    )}
                    {!['proveedores', 'medicos', 'empleados', 'conceptosGastos', 'conceptosHonorarios', 'ingresosTipos', 'sedes', 'impuestos'].includes(activeCatalogTab) && catalogSearch.trim() === '' && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(activeCatalogTab)}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-600/20 text-rose-300 hover:bg-rose-600 hover:text-white border border-rose-500/30 transition cursor-pointer"
                        title="Eliminar esta tabla / catálogo personalizado"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Eliminar Tabla</span>
                      </button>
                    )}
                    <span className="text-slate-400 font-mono">
                      {catalogSearch.trim() !== ''
                        ? `${displayedCatalogItems.length} coincidencias encontradas`
                        : `Total: ${maestros[activeCatalogTab]?.length || 0} registros`}
                    </span>
                  </div>
                </div>

                <div className="divide-y divide-slate-800/60 max-h-[520px] overflow-y-auto">
                  {displayedCatalogItems.length === 0 ? (
                    <div className="p-8 text-center text-slate-500 text-xs">
                      {catalogSearch.trim() !== ''
                        ? `No se encontraron coincidencias en ninguna tabla maestra para "${catalogSearch}".`
                        : 'No hay registros cargados en esta tabla.'}
                    </div>
                  ) : (
                    displayedCatalogItems.map(({ catalogKey, item, index, isGlobal }) => {
                      const isEditing =
                        editingItem &&
                        editingItem.catalogKey === catalogKey &&
                        editingItem.oldVal === item
                      const itemCuit = maestrosCuit[item]
                      const isCuitEligible = ['proveedores', 'medicos', 'empleados'].includes(catalogKey)
                      const catLabel = catalogLabels[catalogKey] || catalogKey.replace(/_/g, ' ')

                      return (
                        <div
                          key={`${catalogKey}-${item}-${index}`}
                          className="px-3.5 sm:px-5 py-3 flex items-center justify-between hover:bg-slate-800/40 transition group"
                        >
                          <div className="flex-1 flex items-center gap-2 sm:gap-3 pr-2 sm:pr-4 min-w-0 flex-wrap">
                            <span className="text-xs font-mono text-slate-500 w-6 sm:w-7 shrink-0">#{index + 1}</span>

                            {isGlobal && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveCatalogTab(catalogKey)
                                  setCatalogSearch('')
                                }}
                                className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-600/15 text-blue-300 border border-blue-500/30 hover:bg-blue-600 hover:text-white transition cursor-pointer shrink-0"
                                title={`Filtrar solo por la tabla ${catLabel}`}
                              >
                                {catLabel}
                              </button>
                            )}

                            {isEditing ? (
                              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1 max-w-xl">
                                <input
                                  type="text"
                                  autoFocus
                                  placeholder="Nombre o Razón Social..."
                                  value={editingItem.newVal}
                                  onChange={(e) =>
                                    setEditingItem({ ...editingItem, newVal: e.target.value.toUpperCase() })
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveEdit()
                                    if (e.key === 'Escape') setEditingItem(null)
                                  }}
                                  className="flex-1 min-w-[150px] bg-slate-950 border border-blue-500 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none"
                                />
                                {isCuitEligible && (
                                  <input
                                    type="text"
                                    placeholder="CUIT / CUIL..."
                                    value={editingItem.newCuit || ''}
                                    onChange={(e) =>
                                      setEditingItem({ ...editingItem, newCuit: formatearCuit(e.target.value) })
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleSaveEdit()
                                      if (e.key === 'Escape') setEditingItem(null)
                                    }}
                                    className="w-36 bg-slate-950 border border-blue-500/80 rounded-lg px-2.5 py-1.5 text-xs font-mono text-blue-200 focus:outline-none"
                                  />
                                )}
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={handleSaveEdit}
                                    className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer"
                                    title="Guardar cambios"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingItem(null)}
                                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 transition cursor-pointer"
                                    title="Cancelar"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0 flex-wrap">
                                <span className="text-xs font-semibold text-slate-200 truncate">{item}</span>
                                {isCuitEligible && (
                                  itemCuit ? (
                                    <span className="inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded bg-blue-500/10 text-blue-300 border border-blue-500/20 whitespace-nowrap">
                                      <CreditCard className="w-3 h-3 text-blue-400" />
                                      CUIT: {itemCuit}
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleStartEdit(catalogKey, item)}
                                      className="text-[10px] text-slate-500 hover:text-blue-400 italic cursor-pointer transition flex items-center gap-0.5"
                                      title="Agregar CUIT/CUIL a este registro"
                                    >
                                      + CUIT/CUIL
                                    </button>
                                  )
                                )}
                              </div>
                            )}
                          </div>

                          {!isEditing && (
                            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-2">
                              <button
                                type="button"
                                onClick={() => handleStartEdit(catalogKey, item)}
                                className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-800 hover:bg-blue-600/20 text-slate-300 hover:text-blue-400 border border-slate-700 hover:border-blue-500/40 transition cursor-pointer"
                              >
                                <Edit2 className="w-3 h-3" />
                                <span className="hidden sm:inline">Modificar</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleDeleteItem(catalogKey, item)}
                                className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-400 border border-slate-700 hover:border-rose-500/40 transition cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span className="hidden sm:inline">Quitar</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            </div>
          )}
          {/* TAB 6: GESTIÓN DE CHEQUES */}
          {activeTab === 'cheques' && (
            <div className="space-y-4 md:space-y-6 animate-in fade-in duration-150">
              {/* BANNER INFORMATIVO: CÓMO IMPUTAR O SACAR DE PENDIENTE */}
              <div className="bg-gradient-to-r from-blue-950/40 via-indigo-950/30 to-slate-900 border border-blue-500/30 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md print:hidden">
                <div className="flex items-start sm:items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                    <HelpCircle className="w-5 h-5 text-blue-400" />
                  </div>
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                      <span>¿Cómo sacar un cheque de "Pendiente" o imputarlo?</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 font-bold border border-blue-500/30">
                        Instructivo
                      </span>
                    </p>
                    <p className="text-xs text-slate-400">
                      Haz clic en cualquier cheque de la tabla para abrirlo, dirígete a <strong className="text-slate-200">"Estado y Medio de Pago"</strong> y presiona <strong className="text-emerald-400">"✓ Pagado Hoy"</strong> o ingresa la fecha de cobro/débito.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsChequeHelpModalOpen(true)}
                  className="self-start sm:self-auto px-3.5 py-1.5 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white shadow transition cursor-pointer flex items-center gap-1.5 shrink-0"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>Ver Guía Completa (?)</span>
                </button>
              </div>

              {/* HEADER & METRICS CARDS */}
              <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 shadow-lg flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] text-slate-400 font-medium truncate">Total Cheques</p>
                    <p className="text-lg sm:text-xl font-black text-white font-mono">{chequeAlerts.all.length}</p>
                  </div>
                </div>

                <div className="bg-slate-900 border border-rose-500/30 rounded-2xl p-3.5 sm:p-4 shadow-lg flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] text-rose-300 font-medium truncate">Cheques Vencidos</p>
                    <p className="text-lg sm:text-xl font-black text-rose-400 font-mono">{chequeAlerts.vencidosCount}</p>
                  </div>
                </div>

                <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-3.5 sm:p-4 shadow-lg flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] text-amber-300 font-medium truncate">Vencen Hoy / 7 Días</p>
                    <p className="text-lg sm:text-xl font-black text-amber-400 font-mono">
                      {chequeAlerts.hoyCount + chequeAlerts.porVencerCount}
                    </p>
                  </div>
                </div>

                <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-3.5 sm:p-4 shadow-lg flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
                    <DollarSign className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] text-slate-400 font-medium truncate">Monto en Cartera</p>
                    <p className="text-sm sm:text-base font-black text-emerald-400 font-mono truncate">
                      {fmtMoney(chequeAlerts.all.reduce((acc, c) => acc + c.importe, 0))}
                    </p>
                  </div>
                </div>
              </div>

              {/* FILTERS & SEARCH BAR & ACTIONS */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 shadow-lg space-y-3 print:hidden">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex-1 min-w-[240px] relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Buscar por titular, banco, Nº de cheque o referencia..."
                      value={chequeSearchTerm}
                      onChange={(e) => setChequeSearchTerm(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Filtro Estado */}
                    <select
                      value={chequeFilterEstado}
                      onChange={(e) => setChequeFilterEstado(e.target.value)}
                      className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer font-medium"
                    >
                      <option value="TODOS">Todos los Estados ({chequeAlerts.all.length})</option>
                      <option value="ACTIVOS">🟢 Activos en Cartera ({chequeAlerts.activosCount})</option>
                      <option value="PAGADOS">✓ Cobrados / Pagados ({chequeAlerts.pagadosCount})</option>
                      <option value="DEVUELTOS">↩ Devueltos ({chequeAlerts.devueltosCount})</option>
                      <option value="ANULADOS">⊘ Anulados ({chequeAlerts.anuladosCount})</option>
                      <option value="CADUCADOS">⌛ Caducados ({chequeAlerts.caducadosCount})</option>
                      {chequeAlerts.vencidosCount > 0 && (
                        <option value="VENCIDO">🚨 Vencidos ({chequeAlerts.vencidosCount})</option>
                      )}
                      {chequeAlerts.hoyCount > 0 && (
                        <option value="HOY">⚡ Vence Hoy ({chequeAlerts.hoyCount})</option>
                      )}
                      {chequeAlerts.porVencerCount > 0 && (
                        <option value="POR_VENCER">⏳ Próximos 7 días ({chequeAlerts.porVencerCount})</option>
                      )}
                    </select>

                    {/* Filtro Tipo: Propio vs Tercero */}
                    <select
                      value={chequeFilterTipo}
                      onChange={(e) => setChequeFilterTipo(e.target.value)}
                      className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer font-medium"
                    >
                      <option value="TODOS">Todos los Tipos</option>
                      <option value="PROPIO">Cheque Propio</option>
                      <option value="TERCERO">Cheque de Tercero</option>
                    </select>

                    {/* Filtro Formato: Físico vs Echeq */}
                    <select
                      value={chequeFilterFormato}
                      onChange={(e) => setChequeFilterFormato(e.target.value)}
                      className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer font-medium"
                    >
                      <option value="TODOS">Todos los Formatos</option>
                      <option value="ECHEQ">E-Cheq (Electrónico)</option>
                      <option value="FISICO">Papel / Físico</option>
                    </select>

                    {/* Filtro Mes/Período */}
                    <select
                      value={chequeFilterMes}
                      onChange={(e) => setChequeFilterMes(e.target.value)}
                      className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer font-medium"
                    >
                      <option value="TODOS">Todos los Períodos</option>
                      <option value="ACTIVO">Solo Período Activo ({selectedMes})</option>
                      {meses.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>

                    {/* Botón Exportar a Excel */}
                    <button
                      type="button"
                      onClick={() => exportChequesToExcel(filteredCheques)}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 transition cursor-pointer"
                      title="Descargar listado de cheques filtrados en Excel (CSV)"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Descargar Excel</span>
                    </button>

                    {/* Botón Imprimir */}
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
                      title="Imprimir listado completo de cheques"
                    >
                      <Printer className="w-3.5 h-3.5 text-blue-400" />
                      <span>Imprimir</span>
                    </button>

                    {/* Botón Ayuda e Imputación */}
                    <button
                      type="button"
                      onClick={() => setIsChequeHelpModalOpen(true)}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition cursor-pointer shadow-sm active:scale-95"
                      title="Ver instructivo: cómo sacar cheques de pendiente e imputarlos"
                    >
                      <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
                      <span>Ayuda e Imputación (?)</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* PRINT HEADER FOR CHEQUES */}
              <div className="hidden print:block mb-4 p-2 border-b-2 border-slate-900">
                <div className="flex justify-between items-center">
                  <div>
                    <h1 className="text-xl font-black uppercase text-slate-950">
                      Reporte de Gestión y Cartera de Cheques
                    </h1>
                    <p className="text-xs text-slate-700">
                      Gremio / Policlínica AMOS • Período: {selectedMes} • Fecha de emisión: {formatDateDMY(getTodayLocalDate())}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-bold text-slate-950">Total Registros: {filteredCheques.length}</p>
                    <p className="text-xs font-black font-mono text-slate-950">
                      Suma Total: {fmtMoney(filteredCheques.reduce((a, b) => a + b.importe, 0))}
                    </p>
                  </div>
                </div>
              </div>

              {/* TABLE OF CHEQUES */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-xl overflow-hidden print:border-none print:shadow-none print:bg-transparent">
                <div className="overflow-x-auto max-h-[600px] print:max-h-none overflow-y-auto custom-scrollbar">
                  <table className="w-full text-left border-collapse text-xs print:text-[10px]">
                    <thead className="bg-slate-950/80 print:bg-slate-100 sticky top-0 z-10 text-[11px] print:text-[10px] text-slate-400 print:text-slate-900 uppercase tracking-wider font-semibold border-b border-slate-800 print:border-slate-900">
                      <tr>
                        <th className="py-3 px-4 print:py-1.5 print:px-2">Estado / Vencimiento</th>
                        <th className="py-3 px-3 print:py-1.5 print:px-2">Tipo / Formato</th>
                        <th className="py-3 px-3 print:py-1.5 print:px-2">Titular / Beneficiario</th>
                        <th className="py-3 px-4 print:py-1.5 print:px-2">Detalle / Referencia Bancaria</th>
                        <th className="py-3 px-3 print:py-1.5 print:px-2">Emisión</th>
                        <th className="py-3 px-4 print:py-1.5 print:px-2 text-right">Importe</th>
                        <th className="py-3 px-3 print:py-1.5 print:px-2 text-center print:hidden">
                          <button
                            type="button"
                            onClick={() => setIsChequeHelpModalOpen(true)}
                            className="inline-flex items-center gap-1 hover:text-amber-300 transition cursor-pointer uppercase font-semibold"
                            title="¿Cómo gestionar o imputar? Clic para ver ayuda"
                          >
                            <span>Gestión</span>
                            <HelpCircle className="w-3 h-3 text-amber-400" />
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 print:divide-slate-300 font-medium">
                      {filteredCheques.map((item) => {
                          const isAnulado = item.status === 'ANULADO'
                          const isCaducado = item.status === 'CADUCADO'
                          const isDevuelto = item.status === 'DEVUELTO'
                          const isPagado = item.status === 'PAGADO'
                          const isVencido = item.status === 'VENCIDO'
                          const isHoy = item.status === 'HOY'
                          const isPorVencer = item.status === 'POR_VENCER'

                          const badgeStyle = isAnulado
                            ? 'bg-red-500/20 text-red-400 border-red-500/40 font-bold'
                            : isCaducado
                            ? 'bg-orange-500/20 text-orange-400 border-orange-500/40'
                            : isDevuelto
                            ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                            : isPagado
                            ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 font-semibold'
                            : isVencido
                            ? 'bg-rose-500/20 text-rose-400 border-rose-500/40'
                            : isHoy
                            ? 'bg-red-500 text-white font-extrabold border-red-400 animate-pulse'
                            : isPorVencer
                            ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                            : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40 font-semibold'

                          return (
                            <tr
                              key={item.id}
                              onClick={() => handleOpenEditModal(item.movimiento)}
                              className="hover:bg-blue-600/10 active:bg-blue-600/20 transition cursor-pointer group"
                              title="Haz clic para ver o editar la información completa del cheque"
                            >
                              <td className="py-3 px-4 whitespace-nowrap">
                                <div className="flex flex-col gap-1">
                                  <span className={`inline-flex items-center gap-1.5 text-[10px] px-2.5 py-0.5 rounded-full font-bold border w-fit ${badgeStyle}`}>
                                    {isAnulado && <Ban className="w-2.5 h-2.5 text-red-400" />}
                                    {isCaducado && <Clock className="w-2.5 h-2.5 text-orange-400" />}
                                    {isDevuelto && <RotateCcw className="w-2.5 h-2.5 text-purple-400" />}
                                    {isPagado && <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400" />}
                                    {isVencido && <AlertTriangle className="w-2.5 h-2.5 text-rose-400" />}
                                    {isHoy && <Zap className="w-2.5 h-2.5" />}
                                    {isPorVencer && <Clock className="w-2.5 h-2.5 text-amber-400" />}
                                    {!isAnulado && !isCaducado && !isDevuelto && !isPagado && !isVencido && !isHoy && !isPorVencer && (
                                      <FileText className="w-2.5 h-2.5 text-cyan-400" />
                                    )}
                                    <span>{item.label}</span>
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    Cobro: {formatDateDMY(item.fechaCobro)}
                                  </span>
                                </div>
                              </td>

                              <td className="py-3 px-3 whitespace-nowrap">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                      item.tipo === 'Propio'
                                        ? 'bg-blue-500/10 text-blue-400 border-blue-500/30'
                                        : 'bg-purple-500/10 text-purple-400 border-purple-500/30'
                                    }`}
                                  >
                                    {item.tipo}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                      item.formato === 'E-Cheq'
                                        ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30'
                                        : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                    }`}
                                  >
                                    {item.formato}
                                  </span>
                                </div>
                              </td>

                              <td className="py-3 px-3">
                                <div className="font-bold text-slate-200 group-hover:text-blue-300 transition">
                                  {item.entidad}
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  {item.rubro} • {item.movimiento.mesPeriodo || 'Sin mes'}
                                </div>
                              </td>

                              <td className="py-3 px-4">
                                <div className="text-slate-300 font-mono text-xs font-semibold">
                                  {item.chequeRef}
                                </div>
                                {item.movimiento.detalle && (
                                  <div className="text-[11px] text-slate-400 mt-0.5">
                                    {item.movimiento.detalle}
                                  </div>
                                )}
                              </td>

                              <td className="py-3 px-3 text-slate-400 whitespace-nowrap font-mono text-[11px]">
                                {formatDateDMY(item.movimiento.fecha)}
                              </td>

                              <td className="py-3 px-4 text-right font-mono font-bold text-white whitespace-nowrap text-sm">
                                {fmtMoney(item.importe)}
                              </td>

                              <td className="py-3 px-3 text-center whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                    item.isPagado
                                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                      : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                                  }`}
                                >
                                  {item.isPagado ? '✓ Pagado' : '⏳ Pendiente'}
                                </span>
                              </td>
                            </tr>
                          )
                        })}

                      {chequeAlerts.all.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-16 text-center text-slate-500">
                            <FileText className="w-8 h-8 mx-auto mb-2 opacity-40" />
                            No hay cheques registrados en el sistema actualmente.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB CAJA DIARIA */}
          {activeTab === 'cajadiaria' && (
            <Suspense fallback={<div className="p-8 text-center text-slate-400">Cargando módulo...</div>}>
            <CajaDiaria
              currentUser={currentUser}
              movimientosGlobales={movimientos}
              maestros={maestros}
              chequesEnCartera={chequeAlerts.all}
              onRegistrarCheque={handleRegistrarChequeDesdeCaja}
              onDepositarCheque={handleDepositarChequeDesdeCaja}
              bancosList={BANCOS_ARGENTINA}
              supabase={supabase}
              fmtMoney={fmtMoney}
            />
            </Suspense>
          )}

          {/* TAB LIBRO DIARIO */}
          {activeTab === 'librodiario' && (
            <Suspense fallback={<div className="p-8 text-center text-slate-400">Cargando módulo...</div>}>
              <LibroDiario supabase={supabase} fmtMoney={fmtMoney} />
            </Suspense>
          )}

          {/* TAB 7: LIBRO IVA COMPRAS DIGITAL */}
          {activeTab === 'ivacompras' && (
            <LibroIvaCompras
              movimientos={movimientos}
              selectedMes={selectedMes}
              meses={meses}
              onSelectMes={setSelectedMes}
              fmtMoney={fmtMoney}
            />
          )}

          {/* TAB 8: CUENTAS BANCARIAS & CONCILIACIÓN */}
          {activeTab === 'bancos' && (
            <Suspense fallback={<div className="p-8 text-center text-slate-400">Cargando módulo...</div>}>
            <ModuloBancos
              movimientos={movimientos}
              setMovimientos={setMovimientos}
              selectedMes={selectedMes}
              meses={meses}
              onSelectMes={setSelectedMes}
              bancosList={BANCOS_ARGENTINA}
              supabase={supabase}
              fmtMoney={fmtMoney}
              isCurrentPeriodoCerrado={isCurrentPeriodoCerrado}
            />
            </Suspense>
          )}
        </div>
      </main>

      {/* MODAL DE AYUDA (?): GESTIÓN E IMPUTACIÓN DE CHEQUES */}
      {isChequeHelpModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-slate-200">
            {/* MODAL HEADER */}
            <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/80 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30 flex items-center justify-center shrink-0">
                  <HelpCircle className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-bold text-base sm:text-lg text-white flex items-center gap-2">
                    <span>Instructivo: Gestión e Imputación de Cheques</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                      Ayuda (?)
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Aprende cómo sacar cheques de pendiente, imputarlos como pagados y gestionar sus estados
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsChequeHelpModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                title="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* MODAL BODY */}
            <div ref={pasosAyudaCheq.contenedorRef} className="p-4 sm:p-6 overflow-y-auto space-y-5">
              <IndicadorPasos pasos={TITULOS_AYUDA_CHEQUES} paso={pasosAyudaCheq.paso} onIr={pasosAyudaCheq.irA} className="pb-3 border-b border-slate-800" />
              <Paso n={0} paso={pasosAyudaCheq.paso}>
              {/* 1. ¿QUÉ SIGNIFICA PENDIENTE? */}
              <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-xl space-y-1.5">
                <h4 className="text-xs sm:text-sm font-bold text-sky-400 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-sky-400" />
                  <span>1. ¿Cuándo un cheque figura como "⏳ Pendiente"?</span>
                </h4>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Un cheque está en estado <span className="text-amber-400 font-semibold">"Pendiente"</span> (o <em>Activo en Cartera / Por Vencer / Vencido</em>) mientras <strong>no posea una Fecha de Pago / Cobro</strong> cargada. Esto indica que el cheque está emitido o recibido, pero su monto todavía no fue cobrado ni debitado formalmente en el banco.
                </p>
              </div>
              </Paso>

              <Paso n={1} paso={pasosAyudaCheq.paso}>
              {/* 2. PASO A PASO: CÓMO SACARLO DE PENDIENTE E IMPUTARLO */}
              <div className="space-y-2">
                <h4 className="text-xs sm:text-sm font-bold text-emerald-400 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>2. Paso a Paso: Cómo Sacarlo de Pendiente e Imputarlo</span>
                </h4>
                <div className="space-y-2">
                  {[
                    {
                      num: 'Paso 1',
                      title: 'Haz clic en el cheque',
                      desc: 'En la tabla de cheques, haz clic sobre la fila del cheque que deseas imputar. Se abrirá la ventana con todos sus datos.'
                    },
                    {
                      num: 'Paso 2',
                      title: 'Baja a "Estado y Medio de Pago"',
                      desc: 'Desplázate hacia abajo en el formulario hasta encontrar el recuadro "Estado y Medio de Pago".'
                    },
                    {
                      num: 'Paso 3',
                      title: 'Asigna la Fecha de Pago / Cobro',
                      desc: 'Haz clic en el botón verde "✓ Pagado Hoy" si se acreditó o debitó en el día, o escribe manualmente la fecha correspondiente en el campo "Fecha de Pago".'
                    },
                    {
                      num: 'Paso 4',
                      title: 'Referencia / OP (Opcional)',
                      desc: 'Puedes indicar en el campo de referencia el Nº de transferencia, Orden de Pago o débito bancario asociado.'
                    },
                    {
                      num: 'Paso 5',
                      title: 'Guardar Cambios',
                      desc: 'Presiona el botón "Guardar Cambios". Al guardar, el cheque pasará inmediatamente a "✓ Pagado / Cobrado" y saldrá de los pendientes y de las alertas de vencimiento.'
                    }
                  ].map((s, idx) => (
                    <div key={idx} className="flex items-start gap-3 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80">
                      <span className="px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-black shrink-0 mt-0.5">
                        {s.num}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-white">{s.title}</p>
                        <p className="text-xs text-slate-400 mt-0.5">{s.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              </Paso>

              <Paso n={2} paso={pasosAyudaCheq.paso}>
              {/* 3. ¿CÓMO VOLVER A DEJARLO PENDIENTE? */}
              <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-xl space-y-1.5">
                <h4 className="text-xs sm:text-sm font-bold text-amber-400 flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-amber-400" />
                  <span>3. ¿Cómo volver a dejarlo en "⏳ Pendiente" si te equivocaste?</span>
                </h4>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Abre nuevamente el cheque haciendo clic sobre él, baja a <strong className="text-white">"Estado y Medio de Pago"</strong> y presiona el botón <span className="text-amber-400 font-bold border border-amber-500/30 px-1.5 py-0.5 rounded bg-amber-500/10">Dejar Pendiente</span>. Esto borrará la fecha de pago. Luego presiona <strong>"Guardar Cambios"</strong> y volverá a figurar como pendiente.
                </p>
              </div>
              </Paso>

              <Paso n={3} paso={pasosAyudaCheq.paso}>
              {/* 4. OTROS ESTADOS: ANULADOS, DEVUELTOS Y CADUCADOS */}
              <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-xl space-y-2">
                <h4 className="text-xs sm:text-sm font-bold text-purple-400 flex items-center gap-2">
                  <Ban className="w-4 h-4 text-purple-400" />
                  <span>4. Estados Especiales: Anulados, Devueltos y Caducados</span>
                </h4>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Para registrar estos casos sin eliminar el comprobante:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="p-2 rounded-lg bg-red-950/30 border border-red-500/30">
                    <span className="font-bold text-red-400 block mb-1">⊘ Anulado</span>
                    <span className="text-[11px] text-slate-400">Escribe <code className="text-red-300 bg-red-950/60 px-1 rounded">ANULADO</code> en el Detalle u Observaciones.</span>
                  </div>
                  <div className="p-2 rounded-lg bg-purple-950/30 border border-purple-500/30">
                    <span className="font-bold text-purple-400 block mb-1">↩ Devuelto</span>
                    <span className="text-[11px] text-slate-400">Escribe <code className="text-purple-300 bg-purple-950/60 px-1 rounded">DEVUELTO</code> en el Detalle u Observaciones.</span>
                  </div>
                  <div className="p-2 rounded-lg bg-orange-950/30 border border-orange-500/30">
                    <span className="font-bold text-orange-400 block mb-1">⌛ Caducado</span>
                    <span className="text-[11px] text-slate-400">Escribe <code className="text-orange-300 bg-orange-950/60 px-1 rounded">CADUCADO</code> en el Detalle u Observaciones.</span>
                  </div>
                </div>
              </div>
              </Paso>

              <Paso n={4} paso={pasosAyudaCheq.paso}>
              {/* 5. TEXTO RÁPIDO COPIABLE */}
              <div className="p-4 bg-slate-950 border border-amber-500/30 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                    📋 Resumen para Copiar y Enviar
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyChequeHelpText}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 border border-amber-500/40 transition cursor-pointer"
                  >
                    {copiedChequeHelp ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400 font-bold">¡Copiado!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar Texto</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="text-[11px] font-mono text-slate-300 bg-slate-900/90 p-3 rounded-lg border border-slate-800 whitespace-pre-wrap leading-relaxed select-all">
{`INSTRUCTIVO: GESTIÓN E IMPUTACIÓN DE CHEQUES

1. ¿Cuándo un cheque está "⏳ PENDIENTE"?
Un cheque figura como Pendiente mientras NO tenga cargada una Fecha de Pago / Cobro.

2. ¿Cómo SACARLO DE PENDIENTE e IMPUTARLO?
- Paso 1: En la pestaña "Cheques", haz clic sobre la fila del cheque a imputar.
- Paso 2: Se abrirá la ventana del movimiento. Baja hasta "Estado y Medio de Pago".
- Paso 3: Haz clic en "✓ Pagado Hoy" (o escribe la fecha en "Fecha de Pago").
- Paso 4: (Opcional) Indica la Referencia / Nº de Transf. / OP.
- Paso 5: Haz clic en "Guardar Cambios". El cheque pasará a "✓ Pagado / Cobrado".

3. ¿Cómo VOLVER A DEJARLO EN PENDIENTE?
- Abre el cheque haciendo clic sobre él, presiona "Dejar Pendiente" y guarda los cambios.`}
                </pre>
              </div>
              </Paso>
            </div>

            {/* MODAL FOOTER */}
            <div className="p-4 border-t border-slate-800 bg-slate-950/80 flex items-center justify-between gap-3 shrink-0">
              <span className="text-xs text-slate-400">
                Puedes consultar esta guía en cualquier momento desde el botón (?)
              </span>
              <div className="flex items-center gap-2">
                <BotonesPasos
                  pasos={pasosAyudaCheq}
                  botonFinal={
                    <button
                      type="button"
                      onClick={() => setIsChequeHelpModalOpen(false)}
                      className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-lg transition cursor-pointer"
                    >
                      Entendido / Cerrar
                    </button>
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EMISIÓN DE ORDEN DE PAGO (OP) FORMAL */}
      <OrdenesPagoModal
        isOpen={isOpModalOpen}
        onClose={() => {
          setIsOpModalOpen(false)
          setOpBeneficiarioInicial('')
        }}
        movimientos={movimientos}
        entidadesCC={entidadesCC}
        maestrosCuit={maestrosCuit}
        bancosList={BANCOS_ARGENTINA}
        onEmitirOP={handleEmitirOP}
        beneficiarioInicial={opBeneficiarioInicial}
        isCurrentPeriodoCerrado={isCurrentPeriodoCerrado}
        fmtMoney={fmtMoney}
      />

      {/* MODAL DE CARGA RÁPIDA */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 flex justify-between items-center bg-slate-950/50 shrink-0">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div
                  className={`p-2 rounded-lg shrink-0 ${
                    modalType === 'INGRESO'
                      ? 'bg-emerald-500/10 text-emerald-400'
                      : modalType === 'MEDICO'
                      ? 'bg-indigo-500/10 text-indigo-400'
                      : 'bg-rose-500/10 text-rose-400'
                  }`}
                >
                  {editingId ? <Edit2 className="w-5 h-5" /> : <PlusCircle className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-sm sm:text-base text-white truncate">
                      {editingId ? (
                        modalType === 'MEDICO'
                          ? 'Modificar Honorario Médico'
                          : modalType === 'INGRESO'
                          ? 'Modificar Ingreso'
                          : 'Modificar Comprobante / Gasto'
                      ) : (
                        modalType === 'EGRESO' && 'Cargar Egreso / Factura'
                      )}
                      {!editingId && modalType === 'MEDICO' && 'Cargar Honorario Médico'}
                      {!editingId && modalType === 'INGRESO' && 'Cargar Ingreso (CFL, CENS, Billeteras, Policlínica)'}
                    </h3>
                    {editingId && (
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          formData.fechaPago
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                            : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                        }`}
                      >
                        {formData.fechaPago ? `✓ Pagado (${formatDateDMY(formData.fechaPago)})` : '⏳ Pendiente de Pago'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-xs text-slate-400 font-medium">Período contable:</span>
                    <select
                      value={formData.mesPeriodo || selectedMes}
                      onChange={(e) => handleInputChange('mesPeriodo', e.target.value)}
                      className="bg-slate-950 border border-slate-750 rounded px-2 py-0.5 text-xs text-blue-300 font-bold focus:outline-none focus:border-blue-500 cursor-pointer"
                    >
                      {meses.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
              <button
                onClick={handleCloseModal}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form ref={pasosMov.contenedorRef} noValidate onSubmit={pasosMov.onSubmitPasos(handleSaveMovement)} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              <IndicadorPasos pasos={titulosPasosMov} paso={pasosMov.paso} onIr={pasosMov.irA} className="pb-3 border-b border-slate-800" />
              <Paso n={0} paso={pasosMov.paso}>
              {/* Dynamic Entity and Invoice Input Fields Ordered so Entity is chosen FIRST */}
              {modalType === 'MEDICO' ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Fecha Emisión</label>
                      <input
                        type="date"
                        required
                        value={formData.fecha}
                        onChange={(e) => handleInputChange('fecha', e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div className="relative">
                      <label className="text-xs font-semibold text-slate-300 block mb-1">
                        1. Médico / Profesional <span className="text-rose-400">*</span>
                      </label>
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setIsDropdownOpen(!isDropdownOpen)
                            setEntitySearchFilter('')
                          }}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-left flex items-center justify-between text-slate-200 focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className={formData.empresaConcepto ? 'text-white font-semibold truncate' : 'text-slate-500 truncate'}>
                              {formData.empresaConcepto || '-- Seleccione o busque un médico --'}
                            </span>
                            {formData.empresaConcepto && maestrosCuit[formData.empresaConcepto] && (
                              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-900 text-cyan-300 border border-cyan-500/30 shrink-0">
                                CUIT: {maestrosCuit[formData.empresaConcepto]}
                              </span>
                            )}
                          </div>
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
                        </button>

                        {isDropdownOpen && (
                          <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                            <div className="p-2 border-b border-slate-800 bg-slate-950">
                              <div className="relative">
                                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                                <input
                                  type="text"
                                  autoFocus
                                  placeholder="Filtrar médico por nombre o CUIT..."
                                  value={entitySearchFilter}
                                  onChange={(e) => setEntitySearchFilter(e.target.value)}
                                  className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                                />
                              </div>
                            </div>

                            <div className="max-h-48 overflow-y-auto p-1 divide-y divide-slate-800/40">
                              {sortAlphabetical(maestros.medicos || [])
                                .filter((m) => {
                                  if (!entitySearchFilter) return true
                                  const term = entitySearchFilter.toLowerCase()
                                  const cuit = (maestrosCuit[m] || '').toLowerCase()
                                  return m.toLowerCase().includes(term) || cuit.includes(term)
                                })
                                .map((m) => (
                                  <div
                                    key={m}
                                    onClick={() => {
                                      handleInputChange('empresaConcepto', m)
                                      setIsDropdownOpen(false)
                                    }}
                                    className={`px-3 py-2 text-xs rounded-lg cursor-pointer transition flex items-center justify-between gap-2 ${
                                      formData.empresaConcepto === m
                                        ? 'bg-blue-600 text-white font-bold'
                                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="truncate">{m}</span>
                                      {maestrosCuit[m] && (
                                        <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-950/80 text-cyan-300 border border-cyan-500/30 shrink-0">
                                          {maestrosCuit[m]}
                                        </span>
                                      )}
                                    </div>
                                    {formData.empresaConcepto === m && <Check className="w-3.5 h-3.5 text-white shrink-0 ml-1" />}
                                  </div>
                                ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* CUIT / CUIL display and fast-edit for selected Médico */}
                      {formData.empresaConcepto && (
                        <div className="mt-2 p-2 rounded-lg bg-slate-950/90 border border-slate-800 flex items-center justify-between gap-2 flex-wrap text-xs animate-in fade-in">
                          <div className="flex items-center gap-1.5 flex-1 min-w-[190px]">
                            <span className="text-[11px] font-bold text-slate-400 shrink-0">CUIT / CUIL:</span>
                            <input
                              type="text"
                              placeholder="Ej: 20-17467749-3 (Escribe para guardar CUIT)"
                              value={maestrosCuit[formData.empresaConcepto] || ''}
                              onChange={(e) => handleUpdateEntityCuit(formData.empresaConcepto, formatearCuit(e.target.value), 'medicos')}
                              className="bg-slate-900 border border-slate-700/80 rounded px-2 py-0.5 text-xs font-mono font-bold text-cyan-300 placeholder-slate-500 focus:outline-none focus:border-cyan-400 flex-1 min-w-[130px]"
                            />
                          </div>
                          <a
                            href={`https://www.google.com/search?q=${encodeURIComponent(formData.empresaConcepto + ' cuit')}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[10px] text-blue-400 hover:text-blue-300 underline font-medium flex items-center gap-1 shrink-0"
                            title="Buscar CUIT de este médico en Google"
                          >
                            <Search className="w-3 h-3" />
                            Buscar en Google
                          </a>
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      2. Comprobante / Factura Nº
                    </label>
                    <input
                      type="text"
                      placeholder="00001-00000123"
                      value={formData.facturaNro}
                      onChange={(e) => handleInputChange('facturaNro', e.target.value)}
                      className={`w-full bg-slate-950 border rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none ${
                        duplicateVoucher
                          ? 'border-rose-500 bg-rose-950/30 text-rose-200 focus:border-rose-400 font-semibold'
                          : 'border-slate-800 focus:border-blue-500'
                      }`}
                    />
                    {duplicateVoucher && (
                      <span className="text-[11px] font-semibold flex items-center gap-1 mt-1 text-rose-400">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        ¡Factura ya cargada para {duplicateVoucher.empresaConcepto}!
                      </span>
                    )}
                  </div>
                </>
              ) : modalType === 'EGRESO' ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Fecha Emisión</label>
                      <input
                        type="date"
                        required
                        value={formData.fecha}
                        onChange={(e) => handleInputChange('fecha', e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Rubro</label>
                      <select
                        value={formData.rubro}
                        onChange={(e) => {
                          handleInputChange('rubro', e.target.value)
                          handleInputChange('empresaConcepto', '')
                          setIsDropdownOpen(false)
                        }}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                      >
                        {availableRubros.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                    <div className="relative">
                      <label className="text-xs font-semibold text-slate-300 block mb-1">
                        1.{' '}
                        {formData.rubro === 'EMPLEADOS'
                          ? 'Empleado / Personal'
                          : formData.rubro === 'IMPUESTO' || formData.rubro === 'SEGUROS'
                          ? 'Organismo / Entidad'
                          : formData.rubro === 'PROVEEDOR'
                          ? 'Proveedor / Empresa'
                          : `${formData.rubro}`}{' '}
                        <span className="text-rose-400">*</span>
                      </label>

                      <button
                        type="button"
                        onClick={() => {
                          setIsDropdownOpen(!isDropdownOpen)
                          setEntitySearchFilter('')
                        }}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-left flex items-center justify-between text-slate-200 focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className={formData.empresaConcepto ? 'text-white font-semibold truncate' : 'text-slate-500 truncate'}>
                            {formData.empresaConcepto ||
                              `-- Buscar ${
                                formData.rubro === 'EMPLEADOS'
                                  ? 'empleado'
                                  : formData.rubro === 'IMPUESTO' || formData.rubro === 'SEGUROS'
                                  ? 'organismo'
                                  : formData.rubro === 'PROVEEDOR'
                                  ? 'proveedor'
                                  : (formData.rubro || '').toLowerCase()
                              } --`}
                          </span>
                          {formData.empresaConcepto && maestrosCuit[formData.empresaConcepto] && (
                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-900 text-cyan-300 border border-cyan-500/30 shrink-0">
                              CUIT: {maestrosCuit[formData.empresaConcepto]}
                            </span>
                          )}
                        </div>
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
                      </button>

                      {isDropdownOpen && (
                        <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                          <div className="p-2 border-b border-slate-800 bg-slate-950">
                            <div className="relative">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                              <input
                                type="text"
                                autoFocus
                                placeholder="Escribe para filtrar opciones o CUIT..."
                                value={entitySearchFilter}
                                onChange={(e) => setEntitySearchFilter(e.target.value)}
                                className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                              />
                            </div>
                          </div>

                          <div className="max-h-48 overflow-y-auto p-1 divide-y divide-slate-800/40">
                            {sortAlphabetical(
                              getEntityListForRubro(formData.rubro)
                            )
                              .filter((ent) => {
                                if (!entitySearchFilter) return true
                                const term = entitySearchFilter.toLowerCase()
                                const cuit = (maestrosCuit[ent] || '').toLowerCase()
                                return ent.toLowerCase().includes(term) || cuit.includes(term)
                              })
                              .map((ent) => (
                                <div
                                  key={ent}
                                  onClick={() => {
                                    handleInputChange('empresaConcepto', ent)
                                    setIsDropdownOpen(false)
                                  }}
                                  className={`px-3 py-2 text-xs rounded-lg cursor-pointer transition flex items-center justify-between gap-2 ${
                                    formData.empresaConcepto === ent
                                      ? 'bg-blue-600 text-white font-bold'
                                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="truncate">{ent}</span>
                                    {maestrosCuit[ent] && (
                                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-950/80 text-cyan-300 border border-cyan-500/30 shrink-0">
                                        {maestrosCuit[ent]}
                                      </span>
                                    )}
                                  </div>
                                  {formData.empresaConcepto === ent && <Check className="w-3.5 h-3.5 text-white shrink-0 ml-1" />}
                                </div>
                              ))}
                          </div>
                        </div>
                      )}

                      {/* CUIT / CUIL display and fast-edit for selected Proveedor / Empleado / Organismo */}
                      {formData.empresaConcepto && (
                        <div className="mt-2 p-2 rounded-lg bg-slate-950/90 border border-slate-800 flex items-center justify-between gap-2 flex-wrap text-xs animate-in fade-in">
                          <div className="flex items-center gap-1.5 flex-1 min-w-[190px]">
                            <span className="text-[11px] font-bold text-slate-400 shrink-0">CUIT / CUIL:</span>
                            <input
                              type="text"
                              placeholder="Ej: 30-71182196-8 (Escribe para guardar CUIT)"
                              value={maestrosCuit[formData.empresaConcepto] || ''}
                              onChange={(e) =>
                                handleUpdateEntityCuit(
                                  formData.empresaConcepto,
                                  formatearCuit(e.target.value),
                                  formData.rubro === 'EMPLEADOS' ? 'empleados' : formData.rubro === 'IMPUESTO' || formData.rubro === 'SEGUROS' ? 'impuestos' : 'proveedores'
                                )
                              }
                              className="bg-slate-900 border border-slate-700/80 rounded px-2 py-0.5 text-xs font-mono font-bold text-cyan-300 placeholder-slate-500 focus:outline-none focus:border-cyan-400 flex-1 min-w-[130px]"
                            />
                          </div>
                          <a
                            href={`https://www.google.com/search?q=${encodeURIComponent(formData.empresaConcepto + ' cuit')}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[10px] text-blue-400 hover:text-blue-300 underline font-medium flex items-center gap-1 shrink-0"
                            title="Buscar CUIT de esta entidad en Google"
                          >
                            <Search className="w-3 h-3" />
                            Buscar en Google
                          </a>
                        </div>
                      )}
                    </div>

                    {formData.rubro === 'EMPLEADOS' ? (
                      <div className="sm:col-span-2 bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-300">
                            2. ¿Qué se le paga? <span className="text-rose-400">*</span>
                          </label>
                          <span className="text-[11px] text-slate-400">
                            Total: <strong className="text-emerald-400 font-mono">{fmtMoney(resumirItemsEmpleado(formData.itemsEmpleado).total)}</strong>
                          </span>
                        </div>
                        <datalist id="sugerencias-pago-empleado">
                          {sugerenciasPagoEmpleado(formData.fechaPago || formData.fecha).map((sug) => (
                            <option key={sug} value={sug} />
                          ))}
                        </datalist>
                        {(formData.itemsEmpleado?.length ? formData.itemsEmpleado : [{ concepto: '', importe: '' }]).map((it, i, lista) => (
                          <div key={i} className="grid grid-cols-[1fr_9rem_2rem] gap-2">
                            <input
                              type="text"
                              list="sugerencias-pago-empleado"
                              placeholder="Ej: Sueldo Julio 2026, Aguinaldo, Liquidación final..."
                              value={it.concepto}
                              onChange={(e) =>
                                handleInputChange('itemsEmpleado', lista.map((x, k) => (k === i ? { ...x, concepto: e.target.value } : x)))
                              }
                              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
                            />
                            <input
                              type="number"
                              step="0.01"
                              placeholder="Importe"
                              value={it.importe}
                              onChange={(e) =>
                                handleInputChange('itemsEmpleado', lista.map((x, k) => (k === i ? { ...x, importe: e.target.value } : x)))
                              }
                              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                            />
                            <button
                              type="button"
                              disabled={lista.length <= 1}
                              onClick={() => handleInputChange('itemsEmpleado', lista.filter((_, k) => k !== i))}
                              className="text-slate-500 hover:text-rose-400 disabled:opacity-30 cursor-pointer flex items-center justify-center"
                              title="Quitar"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            handleInputChange('itemsEmpleado', [
                              ...(formData.itemsEmpleado?.length ? formData.itemsEmpleado : [{ concepto: '', importe: '' }]),
                              { concepto: '', importe: '' }
                            ])
                          }
                          className="text-xs text-blue-300 hover:text-blue-200 cursor-pointer flex items-center gap-1"
                        >
                          <PlusCircle className="w-3.5 h-3.5" /> Agregar otro concepto
                        </button>
                      </div>
                    ) : (
                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">
                        2. Comprobante / Factura Nº
                      </label>
                      <input
                        type="text"
                        placeholder="00001-00000123"
                        value={formData.facturaNro}
                        onChange={(e) => handleInputChange('facturaNro', e.target.value)}
                        className={`w-full bg-slate-950 border rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none ${
                          duplicateVoucher
                            ? 'border-rose-500 bg-rose-950/30 text-rose-200 focus:border-rose-400 font-semibold'
                            : 'border-slate-800 focus:border-blue-500'
                        }`}
                      />
                      {duplicateVoucher && (
                        <span className="text-[11px] font-semibold flex items-center gap-1 mt-1 text-rose-400">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          ¡Factura ya cargada para {duplicateVoucher.empresaConcepto}!
                        </span>
                      )}
                    </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Fecha Emisión</label>
                      <input
                        type="date"
                        required
                        value={formData.fecha}
                        onChange={(e) => handleInputChange('fecha', e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">
                        Concepto Principal de Ingreso <span className="text-rose-400">*</span>
                      </label>
                      <select
                        required
                        value={formData.empresaConcepto}
                        onChange={(e) => handleInputChange('empresaConcepto', e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                      >
                        <option value="">-- Seleccione concepto de ingreso --</option>
                        {sortAlphabetical(maestros.ingresosTipos || []).map((it) => (
                          <option key={it} value={it}>
                            {it}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">Comprobante / Recibo Nº</label>
                    <input
                      type="text"
                      placeholder="00001-00000123"
                      value={formData.facturaNro}
                      onChange={(e) => handleInputChange('facturaNro', e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </>
              )}

              {/* AVISO PROACTIVO DE COMPROBANTE EXISTENTE PARA NO CARGAR DE GUSTO */}
              {duplicateVoucher && (
                <div
                  className={`p-3.5 rounded-xl border space-y-2.5 animate-in fade-in zoom-in-95 duration-150 ${
                    duplicateVoucher.matchType === 'EXACT'
                      ? 'bg-rose-500/10 border-rose-500/40 text-rose-200'
                      : 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold text-xs sm:text-sm">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>
                        {duplicateVoucher.matchType === 'EXACT'
                          ? '⚠️ COMPROBANTE YA EXISTENTE EN EL SISTEMA'
                          : 'ℹ️ Factura coincidente encontrada en otro registro'}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-900 border border-slate-700">
                      Período: {duplicateVoucher.mesPeriodo || 'N/A'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs bg-slate-950/80 p-2.5 rounded-lg border border-slate-800 text-slate-300">
                    <div>
                      <span className="text-[10px] text-slate-500 block font-medium">Titular / Empresa:</span>
                      <strong className="text-white truncate block">{duplicateVoucher.empresaConcepto}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block font-medium">Fecha / Concepto:</span>
                      <span className="text-slate-300 block truncate">
                        {formatDateDMY(duplicateVoucher.fecha)} {duplicateVoucher.detalle ? `(${duplicateVoucher.detalle})` : ''}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block font-medium">Importe / Estado:</span>
                      <span className="font-mono font-bold text-white block">
                        {fmtMoney(
                          duplicateVoucher.pagosS ||
                            duplicateVoucher.netoPagadoMed ||
                            duplicateVoucher.pagosMed ||
                            duplicateVoucher.total
                        )}
                        <span
                          className={`ml-1.5 text-[10px] font-normal ${
                            duplicateVoucher.fechaPago ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {duplicateVoucher.fechaPago ? '✓ Pagada' : '⏳ Pendiente'}
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-0.5">
                    <p className="text-[11px] text-slate-300">
                      Para evitar cargar los datos nuevamente, puedes abrir este comprobante directamente para modificarlo.
                    </p>
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(duplicateVoucher)}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-md transition cursor-pointer shrink-0 flex items-center justify-center gap-1.5"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      Abrir Comprobante Existente
                    </button>
                  </div>
                </div>
              )}

              {/* Sede y Detalle Desplegable con Palomita */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1">
                    Sede / Ubicación
                  </label>
                  <select
                    value={formData.realizadoEn}
                    onChange={(e) => handleInputChange('realizadoEn', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer font-medium"
                  >
                    {sortAlphabetical(
                      (maestros.sedes || []).some((s) => String(s).trim().toLowerCase() === 'otros')
                        ? maestros.sedes || []
                        : [...(maestros.sedes || []), sedePorDefecto]
                    ).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                {!(modalType === 'EGRESO' && formData.rubro === 'EMPLEADOS') && (
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1">
                    {modalType === 'MEDICO' ? 'Período / Detalle' : 'Concepto / Detalle'} <span className="text-rose-400">*</span>
                  </label>
                  
                  {/* Desplegable Palomita */}
                  <select
                    value={formData.detalle}
                    onChange={(e) => handleInputChange('detalle', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                  >
                    <option value="">-- Seleccione opción sugerida --</option>
                    {(modalType === 'MEDICO'
                      ? sortPeriodosHonorarios(maestros.conceptosHonorarios || [])
                      : maestros.conceptosGastos || []
                    ).map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>

                  <div className="mt-1.5">
                    <input
                      type="text"
                      placeholder={modalType === 'MEDICO' ? 'O escribe período específico (ej: Hon Ago 26)...' : 'O escribe detalle personalizado...'}
                      value={formData.detalle}
                      onChange={(e) => handleInputChange('detalle', e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-slate-300 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
                )}
              </div>

              {/* Detalle Extenso / Observaciones Amplias */}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-xs font-semibold text-slate-300 block">
                    Detalle Extenso / Descripción Completa
                  </label>
                  <div className="flex items-center gap-2">
                    {modalType === 'MEDICO' && formData.detalleExtenso && (
                      <button
                        type="button"
                        onClick={() => handleParseAndFillMedico(formData.detalleExtenso)}
                        className="text-[10px] font-bold text-blue-400 hover:text-blue-300 flex items-center gap-1 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20 transition cursor-pointer"
                        title="Detectar consultas, prácticas y precio unitario automáticamente desde este texto"
                      >
                        <Sparkles className="w-3 h-3 text-blue-400" />
                        Detectar Prestaciones
                      </button>
                    )}
                    <span className="text-[10px] text-slate-500 font-mono">Multi-línea</span>
                  </div>
                </div>
                <textarea
                  rows={2}
                  placeholder={modalType === 'MEDICO' ? 'Ej: 21 consulta y 2 práctica a $ 8000 c/u...' : 'Escribe aquí información adicional, número de remito, notas...'}
                  value={formData.detalleExtenso}
                  onChange={(e) => handleInputChange('detalleExtenso', e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500 leading-relaxed font-sans"
                ></textarea>
              </div>
              </Paso>

              {/* Importes según el tipo */}
              {modalType === 'EGRESO' && (
                <Paso n={1} paso={pasosMov.paso}>
                <div className="bg-slate-950 p-3.5 sm:p-4 rounded-xl border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                    <span className="text-xs font-bold text-slate-200">
                      {formData.rubro === 'EMPLEADOS' ? 'Importe a pagar' : 'Desglose Fiscal & Comprobante (Libro IVA Compras)'}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      Total: <strong className="text-emerald-400 font-bold">{fmtMoney(formData.pagosS || 0)}</strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {formData.rubro !== 'EMPLEADOS' && (
                    <div>
                      <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                        Tipo de Comprobante
                      </label>
                      <select
                        value={formData.tipoComprobante || 'FACTURA_B'}
                        onChange={(e) => handleInputChange('tipoComprobante', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500 font-medium"
                      >
                        <option value="FACTURA_A">Factura A (Discrimina IVA)</option>
                        <option value="FACTURA_B">Factura B (Consumidor Final / Exento)</option>
                        <option value="FACTURA_C">Factura C (Monotributo)</option>
                        <option value="FACTURA_M">Factura M</option>
                        <option value="RECIBO_X">Recibo X / Comprobante Prov.</option>
                        <option value="NOTA_CREDITO_A">Nota de Crédito A</option>
                        <option value="NOTA_CREDITO_B">Nota de Crédito B</option>
                        <option value="NOTA_DEBITO_A">Nota de Débito A</option>
                      </select>
                    </div>
                    )}

                    <div>
                      <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                        Total Comprobante ($) <span className="text-rose-400">*</span>
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        required
                        placeholder="0.00"
                        value={formData.pagosS}
                        onChange={(e) => handleInputChange('pagosS', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-sm text-white font-mono font-bold focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  {/* Detalle IVA si es Factura A / M o tiene discriminación (no aplica a sueldos) */}
                  {formData.rubro === 'EMPLEADOS' ? null : (formData.tipoComprobante === 'FACTURA_A' || formData.tipoComprobante === 'FACTURA_M' || formData.tipoComprobante === 'NOTA_CREDITO_A' || formData.tipoComprobante === 'NOTA_DEBITO_A') ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 animate-in fade-in">
                      <div>
                        <label className="text-[10px] font-medium text-slate-400 block mb-0.5">
                          Neto Gravado ($)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          placeholder="0.00"
                          value={formData.netoGravado}
                          onChange={(e) => handleInputChange('netoGravado', e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-medium text-slate-400 block mb-0.5">
                          Alícuota IVA
                        </label>
                        <select
                          value={formData.alicuotaIva}
                          onChange={(e) => handleInputChange('alicuotaIva', e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                        >
                          <option value="21">21.0%</option>
                          <option value="10.5">10.5%</option>
                          <option value="27">27.0%</option>
                          <option value="0">0.0%</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] font-medium text-slate-400 block mb-0.5">
                          IVA Crédito ($)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          placeholder="0.00"
                          value={formData.ivaImporte}
                          onChange={(e) => handleInputChange('ivaImporte', e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-emerald-400 font-mono font-bold focus:outline-none focus:border-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-medium text-slate-400 block mb-0.5">
                          Percepciones / Otros ($)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          placeholder="0.00"
                          value={formData.percepciones}
                          onChange={(e) => handleInputChange('percepciones', e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-cyan-300 font-mono focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div>
                        <label className="text-[10px] font-medium text-slate-400 block mb-0.5">
                          Subtotal / No Gravado ($)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          placeholder="0.00"
                          value={formData.ivaNoGravado}
                          onChange={(e) => handleInputChange('ivaNoGravado', e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-medium text-slate-400 block mb-0.5">
                          Percepciones IIBB / Otros ($)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          placeholder="0.00"
                          value={formData.percepciones}
                          onChange={(e) => handleInputChange('percepciones', e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-cyan-300 font-mono focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>
                </Paso>
              )}

              {modalType === 'MEDICO' && (
                <Paso n={1} paso={pasosMov.paso}>
                <div className="bg-slate-950 p-3.5 sm:p-4 rounded-xl border border-slate-800 space-y-4">
                  {/* Assistant / Breakdown Engine con prestaciones y valores independientes */}
                  <div className="bg-slate-900/90 p-3.5 sm:p-4 rounded-xl border border-blue-500/20 space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-800 pb-2.5">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-blue-400" />
                        <div>
                          <span className="text-xs font-bold text-white block">Desglose de Prestaciones Médicas</span>
                          <span className="text-[10px] text-slate-400">Cada prestación tiene su propia cantidad y valor unitario</span>
                        </div>
                      </div>

                      {/* Asignación rápida masiva de valor */}
                      <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
                        <span className="text-[10px] text-slate-400 font-medium pl-1">Valor a todas:</span>
                        <input
                          type="number"
                          step="0.01"
                          placeholder="Ej: 8000"
                          value={formData.medicoValorGlobal || ''}
                          onChange={(e) => setFormData((prev) => ({ ...prev, medicoValorGlobal: e.target.value }))}
                          className="w-20 bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-xs text-amber-300 font-mono font-bold focus:outline-none focus:border-amber-400"
                        />
                        <button
                          type="button"
                          onClick={() => handleApplyGlobalValorToAll(formData.medicoValorGlobal)}
                          className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-bold transition cursor-pointer"
                          title="Aplica este valor a todas las prestaciones con cantidad > 0"
                        >
                          Aplicar
                        </button>
                      </div>
                    </div>

                    {/* Grilla de prestaciones con sus propios valores individuales */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {/* 1. Consultas */}
                      <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-blue-400 flex items-center gap-1">
                            🩺 Consultas
                          </span>
                          {(parseInt(formData.medicoConsultasCant, 10) || 0) > 0 && (parseFloat(formData.medicoConsultasValor) || 0) > 0 && (
                            <span className="text-[11px] font-mono font-bold text-emerald-400">
                              {fmtMoney((parseInt(formData.medicoConsultasCant, 10) || 0) * (parseFloat(formData.medicoConsultasValor) || 0))}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">Cantidad</label>
                            <input
                              type="number"
                              min="0"
                              placeholder="0"
                              value={formData.medicoConsultasCant}
                              onChange={(e) => handleSyncMedicoDesglose({ medicoConsultasCant: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-mono font-bold focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div>
                            <label className="text-[9px] font-semibold text-amber-400 block mb-0.5">Valor ($ c/u)</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="0.00"
                              value={formData.medicoConsultasValor}
                              onChange={(e) => handleSyncMedicoDesglose({ medicoConsultasValor: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-amber-300 font-mono font-bold focus:outline-none focus:border-amber-400"
                            />
                          </div>
                        </div>
                      </div>

                      {/* 2. Prácticas */}
                      <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-indigo-400 flex items-center gap-1">
                            💉 Prácticas
                          </span>
                          {(parseInt(formData.medicoPracticasCant, 10) || 0) > 0 && (parseFloat(formData.medicoPracticasValor) || 0) > 0 && (
                            <span className="text-[11px] font-mono font-bold text-emerald-400">
                              {fmtMoney((parseInt(formData.medicoPracticasCant, 10) || 0) * (parseFloat(formData.medicoPracticasValor) || 0))}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">Cantidad</label>
                            <input
                              type="number"
                              min="0"
                              placeholder="0"
                              value={formData.medicoPracticasCant}
                              onChange={(e) => handleSyncMedicoDesglose({ medicoPracticasCant: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-mono font-bold focus:outline-none focus:border-indigo-500"
                            />
                          </div>
                          <div>
                            <label className="text-[9px] font-semibold text-amber-400 block mb-0.5">Valor ($ c/u)</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="0.00"
                              value={formData.medicoPracticasValor}
                              onChange={(e) => handleSyncMedicoDesglose({ medicoPracticasValor: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-amber-300 font-mono font-bold focus:outline-none focus:border-amber-400"
                            />
                          </div>
                        </div>
                      </div>

                      {/* 3. Ecografías */}
                      <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-cyan-400 flex items-center gap-1">
                            📷 Ecografías
                          </span>
                          {(parseInt(formData.medicoEcografiasCant, 10) || 0) > 0 && (parseFloat(formData.medicoEcografiasValor) || 0) > 0 && (
                            <span className="text-[11px] font-mono font-bold text-emerald-400">
                              {fmtMoney((parseInt(formData.medicoEcografiasCant, 10) || 0) * (parseFloat(formData.medicoEcografiasValor) || 0))}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">Cantidad</label>
                            <input
                              type="number"
                              min="0"
                              placeholder="0"
                              value={formData.medicoEcografiasCant}
                              onChange={(e) => handleSyncMedicoDesglose({ medicoEcografiasCant: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-mono font-bold focus:outline-none focus:border-cyan-500"
                            />
                          </div>
                          <div>
                            <label className="text-[9px] font-semibold text-amber-400 block mb-0.5">Valor ($ c/u)</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="0.00"
                              value={formData.medicoEcografiasValor}
                              onChange={(e) => handleSyncMedicoDesglose({ medicoEcografiasValor: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-amber-300 font-mono font-bold focus:outline-none focus:border-amber-400"
                            />
                          </div>
                        </div>
                      </div>

                      {/* 4. Cirugías */}
                      <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-rose-400 flex items-center gap-1">
                            🏥 Cirugías
                          </span>
                          {(parseInt(formData.medicoCirugiasCant, 10) || 0) > 0 && (parseFloat(formData.medicoCirugiasValor) || 0) > 0 && (
                            <span className="text-[11px] font-mono font-bold text-emerald-400">
                              {fmtMoney((parseInt(formData.medicoCirugiasCant, 10) || 0) * (parseFloat(formData.medicoCirugiasValor) || 0))}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">Cantidad</label>
                            <input
                              type="number"
                              min="0"
                              placeholder="0"
                              value={formData.medicoCirugiasCant}
                              onChange={(e) => handleSyncMedicoDesglose({ medicoCirugiasCant: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-mono font-bold focus:outline-none focus:border-rose-500"
                            />
                          </div>
                          <div>
                            <label className="text-[9px] font-semibold text-amber-400 block mb-0.5">Valor ($ c/u)</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="0.00"
                              value={formData.medicoCirugiasValor}
                              onChange={(e) => handleSyncMedicoDesglose({ medicoCirugiasValor: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-amber-300 font-mono font-bold focus:outline-none focus:border-amber-400"
                            />
                          </div>
                        </div>
                      </div>

                      {/* 5. Guardias */}
                      <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-purple-400 flex items-center gap-1">
                            ⏱️ Guardias
                          </span>
                          {(parseInt(formData.medicoGuardiasCant, 10) || 0) > 0 && (parseFloat(formData.medicoGuardiasValor) || 0) > 0 && (
                            <span className="text-[11px] font-mono font-bold text-emerald-400">
                              {fmtMoney((parseInt(formData.medicoGuardiasCant, 10) || 0) * (parseFloat(formData.medicoGuardiasValor) || 0))}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">Cantidad</label>
                            <input
                              type="number"
                              min="0"
                              placeholder="0"
                              value={formData.medicoGuardiasCant}
                              onChange={(e) => handleSyncMedicoDesglose({ medicoGuardiasCant: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-mono font-bold focus:outline-none focus:border-purple-500"
                            />
                          </div>
                          <div>
                            <label className="text-[9px] font-semibold text-amber-400 block mb-0.5">Valor ($ c/u)</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="0.00"
                              value={formData.medicoGuardiasValor}
                              onChange={(e) => handleSyncMedicoDesglose({ medicoGuardiasValor: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-amber-300 font-mono font-bold focus:outline-none focus:border-amber-400"
                            />
                          </div>
                        </div>
                      </div>

                      {/* 6. Informes */}
                      <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-teal-400 flex items-center gap-1">
                            📋 Informes / Est.
                          </span>
                          {(parseInt(formData.medicoInformesCant, 10) || 0) > 0 && (parseFloat(formData.medicoInformesValor) || 0) > 0 && (
                            <span className="text-[11px] font-mono font-bold text-emerald-400">
                              {fmtMoney((parseInt(formData.medicoInformesCant, 10) || 0) * (parseFloat(formData.medicoInformesValor) || 0))}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">Cantidad</label>
                            <input
                              type="number"
                              min="0"
                              placeholder="0"
                              value={formData.medicoInformesCant}
                              onChange={(e) => handleSyncMedicoDesglose({ medicoInformesCant: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-mono font-bold focus:outline-none focus:border-teal-500"
                            />
                          </div>
                          <div>
                            <label className="text-[9px] font-semibold text-amber-400 block mb-0.5">Valor ($ c/u)</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="0.00"
                              value={formData.medicoInformesValor}
                              onChange={(e) => handleSyncMedicoDesglose({ medicoInformesValor: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-amber-300 font-mono font-bold focus:outline-none focus:border-amber-400"
                            />
                          </div>
                        </div>
                      </div>

                      {/* 7. Otras prestaciones personalizadas (múltiples) */}
                      <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-2.5 sm:col-span-2 lg:col-span-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
                          <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                            <span className="text-blue-400">➕</span> Otras Prestaciones Personalizadas
                            {(Array.isArray(formData.medicoOtrasItems) ? formData.medicoOtrasItems.length : 1) > 1 && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-mono font-bold">
                                {formData.medicoOtrasItems.length} ítems
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={handleAddCustomMedicoItem}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 hover:text-white border border-blue-500/30 text-xs font-semibold cursor-pointer transition shadow-sm"
                            title="Agregar otra fila de prestación personalizada"
                          >
                            <PlusCircle className="w-3.5 h-3.5 text-blue-400" />
                            <span>➕ Agregar Otra Prestación</span>
                          </button>
                        </div>

                        <div className="space-y-2.5">
                          {(Array.isArray(formData.medicoOtrasItems) && formData.medicoOtrasItems.length > 0
                            ? formData.medicoOtrasItems
                            : [{ id: 'otra-1', concepto: formData.medicoOtrasConcepto || '', cantidad: formData.medicoOtrasCantidad || '', valor: formData.medicoOtrasValor || '' }]
                          ).map((item, index) => {
                            const itCant = parseInt(item.cantidad, 10) || 0
                            const itVal = parseFloat(item.valor) || 0
                            const itSubtotal = itCant * itVal
                            const totalItemsCount = Array.isArray(formData.medicoOtrasItems) ? formData.medicoOtrasItems.length : 1

                            return (
                              <div
                                key={item.id || index}
                                className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1.5"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                                    Prestación #{index + 1}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    {itSubtotal > 0 && (
                                      <span className="text-[11px] font-mono font-bold text-emerald-400">
                                        Subtotal: {fmtMoney(itSubtotal)}
                                      </span>
                                    )}
                                    {totalItemsCount > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveCustomMedicoItem(item.id)}
                                        className="p-1 rounded hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 transition cursor-pointer"
                                        title="Eliminar esta prestación personalizada"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  <div>
                                    <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">Nombre / Tipo</label>
                                    <input
                                      type="text"
                                      placeholder="Ej: endoscopías, ecodopler, etc."
                                      value={item.concepto || ''}
                                      onChange={(e) => handleUpdateCustomMedicoItem(item.id, 'concepto', e.target.value)}
                                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[9px] font-semibold text-slate-400 block mb-0.5">Cantidad</label>
                                    <input
                                      type="number"
                                      min="0"
                                      placeholder="0"
                                      value={item.cantidad || ''}
                                      onChange={(e) => handleUpdateCustomMedicoItem(item.id, 'cantidad', e.target.value)}
                                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white font-mono font-bold focus:outline-none focus:border-blue-500"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[9px] font-semibold text-amber-400 block mb-0.5">Valor ($ c/u)</label>
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      placeholder="0.00"
                                      value={item.valor || ''}
                                      onChange={(e) => handleUpdateCustomMedicoItem(item.id, 'valor', e.target.value)}
                                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-amber-300 font-mono font-bold focus:outline-none focus:border-amber-400"
                                    />
                                  </div>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Resumen en vivo */}
                    {(() => {
                      const cConsultas = parseInt(formData.medicoConsultasCant, 10) || 0
                      const cPracticas = parseInt(formData.medicoPracticasCant, 10) || 0
                      const cEcografias = parseInt(formData.medicoEcografiasCant, 10) || 0
                      const cCirugias = parseInt(formData.medicoCirugiasCant, 10) || 0
                      const cGuardias = parseInt(formData.medicoGuardiasCant, 10) || 0
                      const cInformes = parseInt(formData.medicoInformesCant, 10) || 0

                      const customList = Array.isArray(formData.medicoOtrasItems) && formData.medicoOtrasItems.length > 0
                        ? formData.medicoOtrasItems
                        : [{ cantidad: formData.medicoOtrasCantidad, valor: formData.medicoOtrasValor }]

                      const cOtras = customList.reduce((acc, it) => acc + (parseInt(it.cantidad, 10) || 0), 0)
                      const totalPrestaciones = cConsultas + cPracticas + cEcografias + cCirugias + cGuardias + cInformes + cOtras

                      if (totalPrestaciones === 0) return null

                      const totalBruto =
                        cConsultas * (parseFloat(formData.medicoConsultasValor) || 0) +
                        cPracticas * (parseFloat(formData.medicoPracticasValor) || 0) +
                        cEcografias * (parseFloat(formData.medicoEcografiasValor) || 0) +
                        cCirugias * (parseFloat(formData.medicoCirugiasValor) || 0) +
                        cGuardias * (parseFloat(formData.medicoGuardiasValor) || 0) +
                        cInformes * (parseFloat(formData.medicoInformesValor) || 0) +
                        customList.reduce((acc, it) => acc + ((parseInt(it.cantidad, 10) || 0) * (parseFloat(it.valor) || 0)), 0)

                      return (
                        <div className="pt-2 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1 text-xs bg-slate-950 px-3 py-2.5 rounded-lg border border-slate-800">
                          <span className="text-slate-400">
                            Total Prestaciones:{' '}
                            <strong className="text-white font-mono font-bold">
                              {totalPrestaciones}
                            </strong>
                          </span>
                          <span className="font-mono font-bold text-emerald-400 text-sm">
                            Total Bruto Calculado: {fmtMoney(totalBruto)}
                          </span>
                        </div>
                      )
                    })()}
                  </div>
                </div>
                </Paso>
              )}

              {modalType === 'MEDICO' && (
                <Paso n={2} paso={pasosMov.paso}>
                <div className="bg-slate-950 p-3.5 sm:p-4 rounded-xl border border-slate-800 space-y-4">

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={formData.aplicarRetencion}
                        onChange={(e) => handleInputChange('aplicarRetencion', e.target.checked)}
                        className="w-4 h-4 rounded border-slate-700 bg-slate-900 text-blue-600 focus:ring-blue-500 focus:ring-offset-slate-950 cursor-pointer accent-blue-600"
                      />
                      <span className="text-xs font-semibold text-slate-200">
                        Aplicar Retención Impositiva
                      </span>
                    </label>

                    {formData.aplicarRetencion && (
                      <div className="flex items-center gap-1.5 bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-800 self-start sm:self-auto">
                        <span className="text-[11px] text-slate-400 font-medium">Porcentaje:</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="100"
                          value={formData.porcentajeRetencion}
                          onChange={(e) => handleInputChange('porcentajeRetencion', e.target.value)}
                          className="w-12 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-xs text-amber-300 font-mono font-bold text-center focus:outline-none focus:border-amber-500"
                        />
                        <span className="text-xs font-bold text-amber-400">%</span>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[11px] font-semibold text-indigo-400 block mb-1">Bruto Facturado ($)</label>
                      <input
                        type="number"
                        step="0.01"
                        required
                        placeholder="0.00"
                        value={formData.pagosMed}
                        onChange={(e) => handleInputChange('pagosMed', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white font-mono font-bold focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-amber-400 block mb-1">
                        Retención {formData.aplicarRetencion ? `(${formData.porcentajeRetencion}%)` : '(Sin retención)'}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        disabled={!formData.aplicarRetencion}
                        placeholder="0.00"
                        value={formData.retencionesMed}
                        onChange={(e) => handleInputChange('retencionesMed', e.target.value)}
                        className={`w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none ${
                          formData.aplicarRetencion
                            ? 'text-amber-300 focus:border-amber-500'
                            : 'text-slate-500 opacity-50 cursor-not-allowed'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-emerald-400 block mb-1">Neto Liquidado ($)</label>
                      <input
                        type="number"
                        step="0.01"
                        readOnly
                        value={formData.netoPagadoMed}
                        className="w-full bg-slate-900/80 border border-slate-800 rounded-lg px-3 py-2 text-sm text-emerald-400 font-mono font-bold cursor-not-allowed"
                      />
                    </div>
                  </div>
                </div>
                </Paso>
              )}

              {/* MODAL INGRESO: CAMPOS SEPARADOS PARA CFL, CENS, BILLETERAS, POLICLÍNICA */}
              {modalType === 'INGRESO' && (
                <Paso n={1} paso={pasosMov.paso}>
                <div className="bg-slate-950 p-3 sm:p-4 rounded-xl border border-slate-800 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <p className="text-xs font-bold text-white flex items-center gap-1.5">
                      <TrendingUp className="w-4 h-4 text-emerald-400" />
                      Desglose de Ingresos por Origen ($)
                    </p>
                    <span className="text-xs font-mono font-bold text-emerald-400">
                      Total: {fmtMoney(
                        Number(formData.ingresosCFL || 0) +
                        Number(formData.ingresosCENS || 0) +
                        Number(formData.ingresosBilleteras || 0) +
                        Number(formData.alquiConsultorios || 0) +
                        Number(formData.alquilerCpoSalon || 0) +
                        Number(formData.ventaCantina || 0) +
                        Number(formData.usoNatatorio || 0) +
                        Number(formData.practicas || 0) +
                        Number(formData.consultas || 0) +
                        Number(formData.enfermeria || 0) +
                        Number(formData.odontologia || 0) +
                        Number(formData.otIngresos || 0) +
                        Number(formData.compensaciones || 0)
                      )}
                    </span>
                  </div>

                  {/* Bloque Institucional & Cobros Digitales */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-900/60 p-3 rounded-lg border border-slate-800/80">
                    <div>
                      <label className="text-[11px] font-bold text-blue-400 block mb-1">
                        🏛️ Ingresos CFL
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={formData.ingresosCFL}
                        onChange={(e) => handleInputChange('ingresosCFL', e.target.value)}
                        className="w-full bg-slate-950 border border-blue-500/40 rounded px-2.5 py-1.5 text-xs text-white font-mono font-bold focus:border-blue-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-indigo-400 block mb-1">
                        🎓 Ingresos CENS
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={formData.ingresosCENS}
                        onChange={(e) => handleInputChange('ingresosCENS', e.target.value)}
                        className="w-full bg-slate-950 border border-indigo-500/40 rounded px-2.5 py-1.5 text-xs text-white font-mono font-bold focus:border-indigo-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-emerald-400 block mb-1">
                        📱 Billeteras (Loc. Consultorios)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={formData.ingresosBilleteras}
                        onChange={(e) => handleInputChange('ingresosBilleteras', e.target.value)}
                        className="w-full bg-slate-950 border border-emerald-500/40 rounded px-2.5 py-1.5 text-xs text-white font-mono font-bold focus:border-emerald-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Resto de Rubros */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Alquiler Consultorios (Otros)</label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={formData.alquiConsultorios}
                        onChange={(e) => handleInputChange('alquiConsultorios', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Alquiler Salón / Campo</label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={formData.alquilerCpoSalon}
                        onChange={(e) => handleInputChange('alquilerCpoSalon', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Venta Cantina</label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={formData.ventaCantina}
                        onChange={(e) => handleInputChange('ventaCantina', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Uso Natatorio</label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={formData.usoNatatorio}
                        onChange={(e) => handleInputChange('usoNatatorio', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Consultas</label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={formData.consultas}
                        onChange={(e) => handleInputChange('consultas', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Prácticas</label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={formData.practicas}
                        onChange={(e) => handleInputChange('practicas', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Odontología</label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={formData.odontologia}
                        onChange={(e) => handleInputChange('odontologia', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Enfermería</label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={formData.enfermeria}
                        onChange={(e) => handleInputChange('enfermeria', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Otros Ingresos / Comp.</label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={formData.otIngresos}
                        onChange={(e) => handleInputChange('otIngresos', e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                </div>
                </Paso>
              )}

              {/* Pago / Cheque / Medio de Pago */}
              <Paso n={pasosMov.total - 1} paso={pasosMov.paso}>
              <div className="bg-slate-950/70 p-3.5 sm:p-4 rounded-xl border border-slate-800/90 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-blue-400" />
                    <span className="text-xs font-bold text-slate-200">
                      Estado y Medio de Pago
                    </span>
                    {formData.fechaPago ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                        {formData.fechaPago === getTodayLocalDate() ? '✓ Pagado Hoy' : `✓ Pagado (${formatDateDMY(formData.fechaPago)})`}
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30">
                        ⏳ Pendiente de Pago
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        handleInputChange('fechaPago', getTodayLocalDate())
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold transition cursor-pointer flex items-center gap-1 ${
                        formData.fechaPago === getTodayLocalDate()
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/20'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                      Pagado Hoy
                    </button>
                    {formData.fechaPago && (
                      <button
                        type="button"
                        onClick={() => {
                          handleInputChange('fechaPago', '')
                          handleInputChange('chequeOperacion', '')
                        }}
                        className="px-2.5 py-1 rounded text-[11px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/30 hover:bg-amber-500/20 transition cursor-pointer flex items-center gap-1"
                      >
                        <AlertCircle className="w-3 h-3" />
                        Dejar Pendiente
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label className="text-[11px] font-medium block mb-1">
                      {formData.fechaPago === getTodayLocalDate() ? (
                        <span className="text-emerald-400 font-semibold flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          Fecha de Pago (Cargada Automáticamente: Hoy)
                        </span>
                      ) : formData.fechaPago ? (
                        <span className="text-emerald-400 font-semibold">
                          Fecha de Pago
                        </span>
                      ) : (
                        <span className="text-slate-400">
                          Fecha de Pago (Opcional)
                        </span>
                      )}
                    </label>
                    <input
                      type="date"
                      value={formData.fechaPago}
                      onChange={(e) => handleInputChange('fechaPago', e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-medium text-slate-300 block mb-1">
                      Medio / Instrumento de Pago
                    </label>
                    <div className="grid grid-cols-4 gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
                      {[
                        { id: 'TRANSFERENCIA', label: 'Transf.', icon: Landmark },
                        { id: 'CHEQUE', label: 'Cheque', icon: FileText },
                        { id: 'EFECTIVO', label: 'Efectivo', icon: Wallet },
                        { id: 'DEBITO', label: 'Débito', icon: CreditCard }
                      ].map((m) => {
                        const Icon = m.icon
                        const isSelected = formData.medioPagoTipo === m.id
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => handleInputChange('medioPagoTipo', m.id)}
                            className={`flex items-center justify-center gap-1 py-1.5 rounded text-[11px] font-semibold transition cursor-pointer ${
                              isSelected
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                            }`}
                          >
                            <Icon className="w-3 h-3" />
                            <span>{m.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>

                {/* Sub-formulario detallado cuando se elige CHEQUE */}
                {formData.medioPagoTipo === 'CHEQUE' && (
                  <div className="bg-slate-900/90 border border-blue-500/30 rounded-xl p-3 sm:p-3.5 space-y-3 shadow-inner">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                      <div className="flex items-center gap-1.5 text-blue-400 text-xs font-bold">
                        <FileText className="w-4 h-4" />
                        <span>Detalles del Cheque</span>
                      </div>
                      
                      {/* Tipo de Cheque: Propio vs Tercero */}
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-400">Tipo:</span>
                        <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-slate-800 text-[11px]">
                          <button
                            type="button"
                            onClick={() => handleInputChange('chequeTipo', 'PROPIO')}
                            className={`px-2 py-0.5 rounded font-semibold transition cursor-pointer ${
                              formData.chequeTipo === 'PROPIO'
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            Propio
                          </button>
                          <button
                            type="button"
                            onClick={() => handleInputChange('chequeTipo', 'TERCERO')}
                            className={`px-2 py-0.5 rounded font-semibold transition cursor-pointer ${
                              formData.chequeTipo === 'TERCERO'
                                ? 'bg-purple-600 text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            De Tercero
                          </button>
                        </div>

                        {/* Formato: Físico vs E-Cheq */}
                        <span className="text-[11px] text-slate-400 ml-1">Formato:</span>
                        <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-slate-800 text-[11px]">
                          <button
                            type="button"
                            onClick={() => handleInputChange('chequeFormato', 'FISICO')}
                            className={`px-2 py-0.5 rounded font-semibold transition cursor-pointer flex items-center gap-1 ${
                              formData.chequeFormato === 'FISICO'
                                ? 'bg-emerald-600 text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            <FileText className="w-2.5 h-2.5" />
                            Papel / Físico
                          </button>
                          <button
                            type="button"
                            onClick={() => handleInputChange('chequeFormato', 'ECHEQ')}
                            className={`px-2 py-0.5 rounded font-semibold transition cursor-pointer flex items-center gap-1 ${
                              formData.chequeFormato === 'ECHEQ'
                                ? 'bg-indigo-600 text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            <Zap className="w-2.5 h-2.5" />
                            E-Cheq (Electrónico)
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[10px] font-semibold text-slate-400 block mb-1">
                          Nº de Cheque
                        </label>
                        <input
                          type="text"
                          placeholder="Ej: 00482910"
                          value={formData.chequeNumero}
                          onChange={(e) => handleInputChange('chequeNumero', e.target.value)}
                          className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                        />
                      </div>
                      <div className="relative">
                        <label className="text-[10px] font-semibold text-slate-400 block mb-1">
                          Banco Emisor / Cuenta
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            placeholder="Buscar banco (ej: Galicia, Nación, BBVA)..."
                            value={formData.chequeBanco}
                            onFocus={() => {
                              setIsBankDropdownOpen(true)
                              setBankSearchFilter(formData.chequeBanco || '')
                            }}
                            onChange={(e) => {
                              handleInputChange('chequeBanco', e.target.value)
                              setBankSearchFilter(e.target.value)
                              setIsBankDropdownOpen(true)
                            }}
                            className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500 pr-14"
                          />
                          <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                            {formData.chequeBanco && (
                              <button
                                type="button"
                                onClick={() => {
                                  handleInputChange('chequeBanco', '')
                                  setBankSearchFilter('')
                                }}
                                className="p-1 hover:text-slate-200 text-slate-500 rounded"
                                title="Limpiar selección"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setIsBankDropdownOpen(!isBankDropdownOpen)}
                              className="p-1 text-slate-400 hover:text-slate-200 rounded"
                            >
                              <ChevronDown className={`w-3 h-3 transition-transform ${isBankDropdownOpen ? 'rotate-180' : ''}`} />
                            </button>
                          </div>
                        </div>

                        {/* Searchable Dropdown List */}
                        {isBankDropdownOpen && (
                          <div className="absolute z-50 left-0 right-0 mt-1 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                            <div className="p-1.5 border-b border-slate-800 bg-slate-950/80 flex items-center gap-1.5">
                              <Search className="w-3 h-3 text-slate-400 shrink-0" />
                              <input
                                type="text"
                                autoFocus
                                placeholder="Filtrar entre todos los bancos..."
                                value={bankSearchFilter}
                                onChange={(e) => setBankSearchFilter(e.target.value)}
                                className="w-full bg-transparent text-xs text-slate-200 placeholder-slate-500 focus:outline-none"
                              />
                              {bankSearchFilter && (
                                <button
                                  type="button"
                                  onClick={() => setBankSearchFilter('')}
                                  className="text-slate-500 hover:text-slate-300 text-[10px]"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            <div className="max-h-48 overflow-y-auto divide-y divide-slate-800/40 custom-scrollbar">
                              {BANCOS_ARGENTINA.filter((b) =>
                                b.toLowerCase().includes((bankSearchFilter || '').toLowerCase().trim())
                              ).map((banco) => (
                                <button
                                  key={banco}
                                  type="button"
                                  onClick={() => {
                                    handleInputChange('chequeBanco', banco)
                                    setIsBankDropdownOpen(false)
                                    setBankSearchFilter('')
                                  }}
                                  className={`w-full text-left px-2.5 py-1.5 text-xs transition flex items-center justify-between cursor-pointer ${
                                    formData.chequeBanco === banco
                                      ? 'bg-blue-600/30 text-blue-300 font-semibold'
                                      : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                                  }`}
                                >
                                  <span className="truncate">{banco}</span>
                                  {formData.chequeBanco === banco && (
                                    <Check className="w-3 h-3 text-blue-400 shrink-0 ml-1" />
                                  )}
                                </button>
                              ))}
                              {BANCOS_ARGENTINA.filter((b) =>
                                b.toLowerCase().includes((bankSearchFilter || '').toLowerCase().trim())
                              ).length === 0 && (
                                <div className="px-3 py-3 text-center text-xs text-slate-500">
                                  <span>No se encontró ningún banco oficial con ese nombre.</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleInputChange('chequeBanco', bankSearchFilter)
                                      setIsBankDropdownOpen(false)
                                    }}
                                    className="block mx-auto mt-1 text-[11px] text-blue-400 hover:underline cursor-pointer"
                                  >
                                    Usar "{bankSearchFilter}" como banco personalizado
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-slate-400 block mb-1">
                          Fecha Cobro / Vencimiento
                        </label>
                        <input
                          type="date"
                          value={formData.chequeFechaCobro}
                          onChange={(e) => handleInputChange('chequeFechaCobro', e.target.value)}
                          className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>

                    {formData.chequeTipo === 'TERCERO' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-800/80">
                        <div>
                          <label className="text-[10px] font-semibold text-slate-400 block mb-1">
                            Librador / Titular del Cheque (Tercero)
                          </label>
                          <input
                            type="text"
                            placeholder="Nombre / Razón Social del emisor original"
                            value={formData.chequeEmisor}
                            onChange={(e) => handleInputChange('chequeEmisor', e.target.value)}
                            className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-slate-400 block mb-1">
                            CUIT Librador
                          </label>
                          <input
                            type="text"
                            placeholder="Ej: 30-71234567-9"
                            value={formData.chequeCuit}
                            onChange={(e) => handleInputChange('chequeCuit', formatearCuit(e.target.value))}
                            className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={formData.chequeCruzado}
                          onChange={(e) => handleInputChange('chequeCruzado', e.target.checked)}
                          className="rounded border-slate-700 bg-slate-950 text-blue-600 focus:ring-0 w-3.5 h-3.5"
                        />
                        <span>Cruzado</span>
                      </label>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={formData.chequeNoALaOrden}
                          onChange={(e) => handleInputChange('chequeNoALaOrden', e.target.checked)}
                          className="rounded border-slate-700 bg-slate-950 text-blue-600 focus:ring-0 w-3.5 h-3.5"
                        />
                        <span>No a la orden</span>
                      </label>
                    </div>
                  </div>
                )}

                {/* Campo de Referencia / Transferencia / OP para cuando no es Cheque o como complemento */}
                {formData.medioPagoTipo !== 'CHEQUE' && (
                  <div>
                    <label className="text-[11px] font-medium text-slate-400 block mb-1">
                      Referencia / Nº de Transf. / OP {formData.fechaPago ? '' : '(Opcional)'}
                    </label>
                    <input
                      type="text"
                      placeholder="Nº de Transferencia, comprobante bancario, OP, etc..."
                      value={formData.chequeOperacion}
                      onChange={(e) => handleInputChange('chequeOperacion', e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                )}
              </div>
              </Paso>

              {/* Submit / Action Buttons */}
              <div className="pt-3 sm:pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                {editingId ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDeleteMovement}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 transition cursor-pointer"
                      title="Eliminar definitivamente este registro"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Eliminar</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleAnularMovement}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 transition cursor-pointer"
                      title="Anular comprobante dejando importes en $0"
                    >
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>Anular</span>
                    </button>
                  </div>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2.5 ml-auto">
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    className="px-3.5 sm:px-4 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <BotonesPasos
                    pasos={pasosMov}
                    botonFinal={
                      <button
                        type="submit"
                        className="px-4 sm:px-5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 transition cursor-pointer font-medium"
                      >
                        {editingId ? 'Guardar Cambios' : 'Guardar Movimiento'}
                      </button>
                    }
                  />
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL CREAR NUEVA CATEGORÍA / TABLA MAESTRA */}
      {isNewCategoryModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-800 flex justify-between items-center bg-slate-950/60">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400">
                  <FolderPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-white">Crear Nueva Tabla / Catálogo</h3>
                  <p className="text-xs text-slate-400">Habilita una nueva categoría de maestros</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewCategoryModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCategory} className="p-6 space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">
                  Nombre de la Tabla o Catálogo
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Ej: Insumos de Farmacia, Convenios, Bancos..."
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value.toUpperCase())}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 font-medium"
                />
              </div>

              <div className="pt-3 border-t border-slate-800 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsNewCategoryModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Crear Tabla</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL CREAR NUEVO PERÍODO */}
      {isNewPeriodModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-800 flex justify-between items-center bg-slate-950/60">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-white">Crear Nuevo Período / Ejercicio</h3>
                  <p className="text-xs text-slate-400">Habilita un nuevo mes y año contable</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewPeriodModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePeriod} className="p-6 space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">
                  Mes
                </label>
                <select
                  value={newPeriodMonth}
                  onChange={(e) => setNewPeriodMonth(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500 font-bold cursor-pointer"
                >
                  <option value="ENERO">ENERO</option>
                  <option value="FEBRERO">FEBRERO</option>
                  <option value="MARZO">MARZO</option>
                  <option value="ABRIL">ABRIL</option>
                  <option value="MAYO">MAYO</option>
                  <option value="JUNIO">JUNIO</option>
                  <option value="JULIO">JULIO</option>
                  <option value="AGOSTO">AGOSTO</option>
                  <option value="SETIEMBRE">SETIEMBRE</option>
                  <option value="OCTUBRE">OCTUBRE</option>
                  <option value="NOVIEMBRE">NOVIEMBRE</option>
                  <option value="DICIEMBRE">DICIEMBRE</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">
                  Año / Ejercicio
                </label>
                <div className="flex flex-wrap gap-2">
                  {['2025', '2026', '2027', '2028', '2029', '2030'].map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => setNewPeriodYear(yr)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        newPeriodYear === yr
                          ? 'bg-blue-600 text-white border-blue-500 shadow-md'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                    >
                      {yr}
                    </button>
                  ))}
                </div>
                <div className="mt-2.5">
                  <input
                    type="number"
                    min="2020"
                    max="2050"
                    placeholder="O escribe otro año específico (ej: 2031, 2032...)"
                    value={newPeriodYear}
                    onChange={(e) => setNewPeriodYear(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 font-mono"
                  />
                </div>
              </div>

              <div className="bg-slate-950/80 p-3 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
                <span className="text-slate-400">Nombre del Período:</span>
                <span className="font-mono font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded border border-emerald-500/30">
                  {newPeriodMonth} {newPeriodYear.slice(-2)}
                </span>
              </div>

              <div className="pt-3 border-t border-slate-800 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsNewPeriodModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Habilitar Período</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
