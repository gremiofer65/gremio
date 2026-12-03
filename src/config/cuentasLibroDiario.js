// Cómo se llama en el Libro Diario cada concepto de la Caja Diaria.
// La comparación no distingue mayúsculas ni acentos (las tablas maestras están en MAYÚSCULAS).
// Si un concepto no figura acá, pasa al libro con el mismo nombre que tiene en la caja.
export const CUENTAS_LIBRO_DIARIO = {
  // Ingresos
  FAMS: 'FAMS',
  'Uso Natatorio': 'Uso Natatorio',
  'Venta Cantina': 'Venta Cantina',
  'Centro Cultural': 'Centro Cultural',
  'Loc. Policlinico': 'Loc. Policlinico',
  'Cuota Jubilados': 'Cuota Jubilados',
  'CENS (Centro Nivel Secundario)': 'CENS 451',
  'CFL (Centro Formación Laboral)': 'CFL',
  'Alquiler Campo de Deportes / Salón': 'Reserva Salon',
  // Egresos
  'Gastos Generales': 'Gastos Generales',
  'Gastos Gremiales': 'Gastos Gremiales',
  'Gastos Policlinico': 'Gastos Policlinico',
  Subsidios: 'Subsidios',
  'Imprenta y Utiles': 'Imprenta y Utiles',
  Publicidad: 'Publicidad',
  Sistemas: 'Sistemas',
  'Servicios de Farmacia': 'Serv. Farmacias',
  'Cta. Bco. 10551/45': 'Cta. Banco 10551/45',
  'Lubricantes y Combustibles': 'Lubricantes y Combustibles',
  'Serv. Cont. Y Aseso.': 'Serv. Cont. Y Asesoramiento',
  'Mejoras C. de Depor. (salón)': 'Mejoras Campo de Deportes',
  'Mantenimiento y Mejoras': 'Mant. Mejoras Sede Social',
  'Sueldos y Cs Sociales': 'Sueldos y Cs. Sociales'
}

// Conceptos de la caja que no generan asiento (movimientos internos)
export const CONCEPTOS_EXCLUIDOS_LIBRO = ['Caja', 'Transferencia entre cuentas', 'Valores a Depositar', 'Operaciones en Banco']
