// ============================================================================
// LIBRO DIARIO
// Asiento = { fecha: 'AAAA-MM-DD', clave, origen, orden?, hoja?, lineas: [{ cuenta, debe, haber, obs }] }
// En la hoja impresa cada asiento ocupa 1 fila de fecha + 1 fila por línea.
// Cada hoja del libro: 1 fila de encabezado (Debe / Haber / Observaciones) + FILAS_POR_HOJA filas.
// ============================================================================
import ExcelJS from 'exceljs'
import { CUENTAS_LIBRO_DIARIO, CONCEPTOS_EXCLUIDOS_LIBRO } from '../config/cuentasLibroDiario'

export const FILAS_POR_HOJA = 60

const normalizar = (t) =>
  String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

// Nombre de la cuenta en el libro para un concepto de la Caja Diaria
export const cuentaLibro = (concepto) => {
  const n = normalizar(concepto)
  const encontrado = Object.entries(CUENTAS_LIBRO_DIARIO).find(([k]) => normalizar(k) === n)
  return encontrado ? encontrado[1] : String(concepto || '').trim()
}

const redondear = (n) => Math.round((Number(n) || 0) * 100) / 100

// Une los comprobantes de un mismo concepto en el día (si son muchos, "Varios")
const unirComprobantes = (lista) => {
  const unicos = [...new Set(lista.map((c) => String(c || '').trim()).filter(Boolean))]
  if (unicos.length === 0) return ''
  if (unicos.length > 3) return 'Varios'
  return unicos.join(' / ')
}

// Agrupa los movimientos en EFECTIVO de un tipo por cuenta (en el orden en que aparecen)
const agruparPorCuenta = (movs) => {
  const grupos = new Map()
  for (const m of movs) {
    const cuenta = cuentaLibro(m.concepto)
    if (!cuenta || CONCEPTOS_EXCLUIDOS_LIBRO.some((x) => normalizar(x) === normalizar(cuenta))) continue
    if (!grupos.has(cuenta)) grupos.set(cuenta, { cuenta, monto: 0, comprobantes: [] })
    const g = grupos.get(cuenta)
    g.monto = redondear(g.monto + (Number(m.monto) || 0))
    g.comprobantes.push(m.comprobante)
  }
  return [...grupos.values()].filter((g) => g.monto > 0)
}

// Asientos de un día de Caja Diaria. Solo la columna EFECTIVO pasa al libro.
//  - Ingresos:  Caja  /  a FAMS, a Loc. Policlinico, ...
//  - Egresos:   Gastos Generales, Serv. Farmacias, ...  /  a Caja
export function asientosDesdeCaja(fecha, jornada) {
  const movs = (jornada?.movimientos || []).filter((m) => m.medioPago === 'efectivo' && Number(m.monto) > 0)
  const asientos = []

  const ingresos = agruparPorCuenta(movs.filter((m) => m.tipo === 'ingreso'))
  if (ingresos.length) {
    const total = redondear(ingresos.reduce((a, g) => a + g.monto, 0))
    asientos.push({
      fecha,
      origen: 'caja',
      clave: `caja:${fecha}:ingresos`,
      lineas: [
        { cuenta: 'Caja', debe: total, haber: 0, obs: '' },
        ...ingresos.map((g) => ({ cuenta: `a ${g.cuenta}`, debe: 0, haber: g.monto, obs: unirComprobantes(g.comprobantes) }))
      ]
    })
  }

  const egresos = agruparPorCuenta(movs.filter((m) => m.tipo === 'egreso'))
  if (egresos.length) {
    const total = redondear(egresos.reduce((a, g) => a + g.monto, 0))
    asientos.push({
      fecha,
      origen: 'caja',
      clave: `caja:${fecha}:egresos`,
      lineas: [
        ...egresos.map((g) => ({ cuenta: g.cuenta, debe: g.monto, haber: 0, obs: unirComprobantes(g.comprobantes) })),
        { cuenta: 'a Caja', debe: 0, haber: total, obs: '' }
      ]
    })
  }
  return asientos
}

export const filasDeAsiento = (a) => 1 + (a.lineas?.length || 0)

// Reparte asientos en hojas de FILAS_POR_HOJA filas sin partir un asiento entre dos hojas.
// Devuelve [{ numero, asientos, filas, completa }]. Una hoja está completa si el asiento siguiente
// ya no entra en ella (o si quedó exactamente llena).
export function paginar(asientos, primeraHoja = 1) {
  const hojas = []
  let actual = { numero: primeraHoja, asientos: [], filas: 0, completa: false }
  for (const a of asientos) {
    const n = Math.min(filasDeAsiento(a), FILAS_POR_HOJA)
    if (actual.filas + n > FILAS_POR_HOJA && actual.asientos.length) {
      actual.completa = true
      hojas.push(actual)
      actual = { numero: actual.numero + 1, asientos: [], filas: 0, completa: false }
    }
    actual.asientos.push(a)
    actual.filas += n
  }
  if (actual.asientos.length) {
    actual.completa = actual.filas >= FILAS_POR_HOJA
    hojas.push(actual)
  }
  return hojas
}

// ----------------------------------------------------------------------------
// Importación del Excel histórico ("Asientos diarios desde 17 Enero 24.xlsx")
// ----------------------------------------------------------------------------
const valorCelda = (v) => {
  if (v === null || v === undefined) return null
  if (v instanceof Date) return v
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((t) => t.text).join('')
    if ('result' in v) return v.result ?? null
    if (v.text) return v.text
    return null
  }
  return v
}

const fechaISO = (d) =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`

const esEncabezado = (b, c) => normalizar(b) === 'debe' && normalizar(c) === 'haber'

// Devuelve { asientos: [{ orden, fecha, lineas, hoja }], hojasImpresas, pendientes }
// Las hojas se numeran según los encabezados del archivo. Lo que está después del último encabezado
// que tiene asientos debajo es la hoja en curso: queda pendiente (hoja = null).
export async function parseLibroHistorico(arrayBuffer) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(arrayBuffer)
  const ws = wb.worksheets.find((w) => w.rowCount > 0) || wb.worksheets[0]
  if (!ws) throw new Error('El archivo no tiene hojas con datos.')

  // Filas [A, B, C, D] con los valores ya resueltos
  const filas = []
  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    filas.push([1, 2, 3, 4].map((n) => valorCelda(row.getCell(n).value)))
  }

  // Corrección: en algunos tramos la columna A quedó corrida una fila hacia abajo
  // (la fila de la fecha tiene importes, que en realidad son de la cuenta de la fila siguiente).
  // Se realinea cada asiento afectado: cuenta de la fila r+k con importes de la fila r+k-1.
  for (let r = 0; r < filas.length; r++) {
    const [a, b, c] = filas[r]
    if (!(a instanceof Date) || (b === null && c === null) || esEncabezado(b, c)) continue
    const bloque = [r]
    for (let k = r + 1; k < filas.length; k++) {
      const [ak, bk, ck] = filas[k]
      if (ak instanceof Date || ak === null || esEncabezado(bk, ck)) break
      bloque.push(k)
    }
    if (bloque.length < 2) continue
    const importes = bloque.map((k) => filas[k].slice(1))
    filas[r] = [a, null, null, null]
    for (let i = 1; i < bloque.length; i++) filas[bloque[i]] = [filas[bloque[i]][0], ...importes[i - 1]]
    r = bloque[bloque.length - 1]
  }

  const asientos = []
  let hoja = 0
  let actual = null

  for (const [a, b, c, d] of filas) {

    if (esEncabezado(b, c)) {
      hoja += 1
      continue
    }
    if (a instanceof Date && b === null && c === null) {
      actual = { fecha: fechaISO(a), hoja: hoja || 1, lineas: [] }
      asientos.push(actual)
      continue
    }
    const cuenta = a instanceof Date ? '' : String(a ?? '').trim()
    const debe = typeof b === 'number' ? b : Number(String(b ?? '').replace(',', '.')) || 0
    const haber = typeof c === 'number' ? c : Number(String(c ?? '').replace(',', '.')) || 0
    const obs = d instanceof Date ? fechaISO(d) : String(d ?? '').trim()
    if (!cuenta && !debe && !haber && !obs) continue
    if (!actual) continue // filas sueltas antes del primer asiento
    actual.lineas.push({ cuenta, debe: redondear(debe), haber: redondear(haber), obs })
  }

  const conLineas = asientos.filter((x) => x.lineas.length > 0)
  const ultimaHojaConDatos = conLineas.length ? conLineas[conLineas.length - 1].hoja : 0
  const resultado = conLineas.map((x, i) => ({
    orden: i + 1,
    fecha: x.fecha,
    lineas: x.lineas,
    // La última hoja con datos todavía no está completa: no se imprimió
    hoja: x.hoja === ultimaHojaConDatos ? null : x.hoja
  }))
  return {
    asientos: resultado,
    hojasImpresas: ultimaHojaConDatos - 1,
    pendientes: resultado.filter((x) => x.hoja === null).length
  }
}

// ----------------------------------------------------------------------------
// Generación del Excel con el formato del libro (hoja oficio vertical)
// ----------------------------------------------------------------------------
const FMT_PESOS = '_-"$" * #,##0.00_-;-"$" * #,##0.00_-;_-"$" * "-"??_-;_-@_-'
const FMT_FECHA = 'dd/mm/yyyy'
const FINO = { style: 'thin', color: { indexed: 64 } }
const FUENTE = { name: 'Calibri', size: 11 }

const bordesFila = (row, encabezado = false) => {
  row.getCell(1).border = encabezado ? { left: FINO, right: FINO, top: FINO, bottom: FINO } : { left: FINO, right: FINO }
  for (const n of [2, 3, 4]) {
    row.getCell(n).border = encabezado ? { right: FINO, top: FINO, bottom: FINO } : { right: FINO }
  }
  for (const n of [1, 2, 3, 4]) row.getCell(n).font = FUENTE
  row.getCell(2).numFmt = FMT_PESOS
  row.getCell(3).numFmt = FMT_PESOS
}

// hojas: [{ numero, asientos }] -> descarga un .xlsx.
// Cada hoja del libro va en su propia pestaña, ajustada a UNA página: así ningún asiento queda
// cortado entre dos páginas, sin importar la impresora o el papel.
// Si una hoja tiene más renglones de los que entran (pasa con hojas viejas del historial),
// se reparte en varias páginas sin partir ningún asiento.
export async function generarExcelLibro(hojas, nombreArchivo) {
  const wb = new ExcelJS.Workbook()

  const paginas = []
  for (const hoja of hojas) {
    const partes = paginar(hoja.asientos)
    partes.forEach((parte, i) =>
      paginas.push({ nombre: partes.length > 1 ? `Hoja ${hoja.numero}-${i + 1}` : `Hoja ${hoja.numero}`, asientos: parte.asientos })
    )
  }

  paginas.forEach((hoja) => {
    const ws = wb.addWorksheet(hoja.nombre, {
      pageSetup: {
        paperSize: 5, // Oficio / Legal
        orientation: 'portrait',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
        horizontalCentered: true,
        margins: { left: 0.25, right: 0.25, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 }
      }
    })
    ws.columns = [{ width: 37.86 }, { width: 15.71 }, { width: 15.71 }, { width: 21.43 }]

    // Encabezado de la hoja
    let r = 1
    const enc = ws.getRow(r)
    enc.values = ['', 'Debe', 'Haber', 'Observaciones']
    bordesFila(enc, true)
    for (const n of [1, 2, 3, 4]) enc.getCell(n).alignment = { horizontal: 'center' }

    let usadas = 0
    for (const asiento of hoja.asientos) {
      r += 1
      usadas += 1
      const filaFecha = ws.getRow(r)
      const [y, m, d] = asiento.fecha.split('-').map(Number)
      filaFecha.getCell(1).value = new Date(Date.UTC(y, m - 1, d))
      bordesFila(filaFecha)
      filaFecha.getCell(1).numFmt = FMT_FECHA
      filaFecha.getCell(1).alignment = { horizontal: 'left' }

      const primeraLinea = r + 1
      const lineas = asiento.lineas || []
      const filasDebe = []
      const filasHaber = []
      lineas.forEach((l, i) => {
        const fila = primeraLinea + i
        if (l.debe) filasDebe.push(fila)
        if (l.haber) filasHaber.push(fila)
      })

      // Si una línea es la suma de varias del otro lado (ej. "a Caja" = suma de los gastos), va como fórmula
      const formulaSuma = (col, filas) => {
        const contiguas = filas.length > 1 && filas.every((f, k) => k === 0 || f === filas[k - 1] + 1)
        return contiguas ? `SUM(${col}${filas[0]}:${col}${filas[filas.length - 1]})` : null
      }

      lineas.forEach((l) => {
        r += 1
        usadas += 1
        const row = ws.getRow(r)
        row.getCell(1).value = l.cuenta
        bordesFila(row)
        if (l.debe) {
          const f = filasDebe.length === 1 ? formulaSuma('C', filasHaber) : null
          row.getCell(2).value = f ? { formula: f, result: l.debe } : l.debe
        }
        if (l.haber) {
          const f = filasHaber.length === 1 ? formulaSuma('B', filasDebe) : null
          row.getCell(3).value = f ? { formula: f, result: l.haber } : l.haber
        }
        if (l.obs) row.getCell(4).value = l.obs
      })
    }

    // Completar la hoja con filas vacías (mantiene las líneas verticales hasta el final de la hoja)
    for (; usadas < FILAS_POR_HOJA; usadas++) {
      r += 1
      bordesFila(ws.getRow(r))
    }
    ws.pageSetup.printArea = `A1:D${r}`
  })

  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.setAttribute('download', nombreArchivo)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
