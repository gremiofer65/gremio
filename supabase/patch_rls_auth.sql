-- ==============================================================================
-- SEGURIDAD: EXIGIR USUARIO LOGUEADO PARA LEER O MODIFICAR DATOS
-- Ejecutar en Supabase Dashboard -> SQL Editor
--
-- Antes: las políticas usaban USING (true), o sea que cualquier persona con la clave
-- "anon" (que viaja dentro de la página web, es pública) podía leer, modificar y borrar
-- todos los movimientos, maestros y períodos SIN iniciar sesión.
--
-- Después: solo los usuarios autenticados con Supabase Auth (los que entran por la
-- pantalla de login del sistema) pueden acceder.
--
-- IMPORTANTE:
--  * Verificar antes que todos los usuarios del sistema tengan cuenta en
--    Authentication -> Users y que puedan iniciar sesión.
--  * Los scripts de la carpeta /scripts que usan la clave anon dejarán de funcionar;
--    para mantenimiento usar la clave service_role (NUNCA en el frontend ni en git).
--  * Desactivar el registro público de usuarios: Authentication -> Providers -> Email ->
--    "Allow new users to sign up" = OFF. Si queda activo, cualquiera podría crearse una
--    cuenta y pasar a estar "autenticado".
-- ==============================================================================

-- 1. Quitar las políticas abiertas
DROP POLICY IF EXISTS "Permitir lectura publica de periodos" ON periodos;
DROP POLICY IF EXISTS "Permitir insercion/actualizacion de periodos" ON periodos;
DROP POLICY IF EXISTS "Permitir lectura publica de maestros" ON maestros;
DROP POLICY IF EXISTS "Permitir insercion/actualizacion de maestros" ON maestros;
DROP POLICY IF EXISTS "Permitir lectura publica de movimientos" ON movimientos;
DROP POLICY IF EXISTS "Permitir insercion/actualizacion de movimientos" ON movimientos;

-- 2. Asegurar que RLS esté activo
ALTER TABLE periodos ENABLE ROW LEVEL SECURITY;
ALTER TABLE maestros ENABLE ROW LEVEL SECURITY;
ALTER TABLE movimientos ENABLE ROW LEVEL SECURITY;

-- 3. Acceso completo solo para usuarios autenticados
CREATE POLICY "Solo usuarios autenticados - periodos" ON periodos
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Solo usuarios autenticados - maestros" ON maestros
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Solo usuarios autenticados - movimientos" ON movimientos
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 4. Verificación: debe listar solo las 3 políticas nuevas, con roles = {authenticated}
SELECT tablename, policyname, roles, cmd FROM pg_policies
WHERE tablename IN ('periodos', 'maestros', 'movimientos');
