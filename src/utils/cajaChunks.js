// Lectura de las jornadas de Caja Diaria guardadas en Supabase (tabla maestros, categoría __CAJA_DATA__).
// Cada jornada se guarda partida en "chunks" de texto:
//   v2:    {fecha}__v2__{saveId}__{idx}__{total}__{contenido}
//   viejo: {fecha}__{idx}__{total}__{contenido}

export function parseCajaChunkName(nombre) {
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

// Reconstruye { 'AAAA-MM-DD': jornada } a partir de las filas de chunks (toma el guardado completo más reciente)
export function reconstruirCajas(filas = []) {
  const byDate = {}
  filas.forEach((item) => {
    const p = parseCajaChunkName(item.nombre)
    if (!p) return
    const key = p.saveId || '__legacy__'
    if (!byDate[p.date]) byDate[p.date] = {}
    if (!byDate[p.date][key]) byDate[p.date][key] = { total: p.total, saveId: p.saveId, parts: [] }
    byDate[p.date][key].parts.push({ idx: p.idx, content: p.content })
  })

  const reconstruido = {}
  Object.keys(byDate).forEach((d) => {
    const grupos = Object.values(byDate[d]).sort((a, b) => {
      if (a.saveId === b.saveId) return 0
      if (a.saveId === null) return 1
      if (b.saveId === null) return -1
      return a.saveId < b.saveId ? 1 : -1
    })
    for (const g of grupos) {
      g.parts.sort((a, b) => a.idx - b.idx)
      if (g.saveId !== null && g.parts.length !== g.total) continue
      try {
        reconstruido[d] = JSON.parse(g.parts.map((x) => x.content).join(''))
        break
      } catch {
        // guardado dañado: se prueba con el anterior
      }
    }
  })
  return reconstruido
}

// Lee todas las jornadas de caja desde Supabase (paginado: máximo 1000 filas por consulta)
export async function leerCajasDesdeSupabase(supabase) {
  const PAGE = 1000
  let filas = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('maestros')
      .select('nombre')
      .eq('categoria', '__CAJA_DATA__')
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    filas = filas.concat(data || [])
    if (!data || data.length < PAGE) break
  }
  return reconstruirCajas(filas)
}
