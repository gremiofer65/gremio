// Formato de fecha único del sistema: Día/Mes/Año (dd/mm/aaaa).
// Acepta fechas ISO ("2026-10-30" o "2026-10-30T12:00:00Z") y deja tal cual las que ya vienen como dd/mm/aaaa.
export const formatDateDMY = (dateStr) => {
  if (!dateStr) return '-'
  const str = String(dateStr).trim()
  if (!str) return '-'
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(str)) return str
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (isoMatch) {
    const [, y, m, d] = isoMatch
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`
  }
  return str
}

// Igual que formatDateDMY pero devuelve '' en vez de '-' (para exportaciones y textos opcionales)
export const formatDateDMYOrEmpty = (dateStr) => (dateStr ? formatDateDMY(dateStr) : '')
