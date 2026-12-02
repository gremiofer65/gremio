-- ==============================================================================
-- LIBRO DIARIO (asientos para imprimir y pegar en el libro)
-- Ejecutar UNA VEZ en Supabase Dashboard -> SQL Editor -> New query -> Run
--
-- Cada fila es un asiento:
--   lineas = [{ "cuenta": "Serv. Farmacias", "debe": 17700, "haber": 0, "obs": "Tc.Vs." },
--             { "cuenta": "a Caja",          "debe": 0,     "haber": 17700, "obs": "" }]
--   hoja   = número de hoja impresa del libro (NULL = todavía no se imprimió)
--   clave  = identificador único para no duplicar:
--            'hist:<n>'                      asientos importados del Excel histórico
--            'caja:<AAAA-MM-DD>:ingresos'     / 'caja:<AAAA-MM-DD>:egresos'  generados desde la Caja Diaria
-- ==============================================================================

CREATE TABLE IF NOT EXISTS libro_diario (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    orden INTEGER NOT NULL,
    fecha DATE NOT NULL,
    origen VARCHAR(20) NOT NULL DEFAULT 'historico',
    clave VARCHAR(80) NOT NULL UNIQUE,
    lineas JSONB NOT NULL,
    hoja INTEGER,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_libro_diario_orden ON libro_diario(orden);
CREATE INDEX IF NOT EXISTS idx_libro_diario_hoja ON libro_diario(hoja);
CREATE INDEX IF NOT EXISTS idx_libro_diario_fecha ON libro_diario(fecha);

-- Seguridad: solo usuarios que iniciaron sesión en el sistema
ALTER TABLE libro_diario ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Solo usuarios autenticados - libro_diario" ON libro_diario;
CREATE POLICY "Solo usuarios autenticados - libro_diario" ON libro_diario
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
