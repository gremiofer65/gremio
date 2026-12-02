-- ==============================================================================
-- LIMPIEZA: borrar la jornada de DEMOSTRACIÓN de Caja Diaria (18/09/2025)
-- Las versiones anteriores del sistema traían una jornada de ejemplo que se subió a la base.
-- Ejecutar en Supabase Dashboard -> SQL Editor. Revisar primero el SELECT.
-- ==============================================================================

-- 1. Ver qué se va a borrar (deben aparecer los chunks de 2025-09-18 que contienen "demo-")
SELECT id, left(nombre, 80) AS inicio
FROM maestros
WHERE categoria = '__CAJA_DATA__' AND nombre LIKE '2025-09-18%';

-- 2. Borrar (solo si el SELECT anterior muestra únicamente la jornada de demostración)
-- DELETE FROM maestros WHERE categoria = '__CAJA_DATA__' AND nombre LIKE '2025-09-18%';
