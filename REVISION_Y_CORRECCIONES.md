# Revisión del sistema y correcciones aplicadas

**Fecha:** 02/12/2026
**Alcance:** `src/App.jsx`, `src/components/*`, `src/utils/bankPdfParser.js`, `supabase/*.sql`, dependencias y configuración del repositorio.

Antes de los cambios, el sistema compilaba y el linter no marcaba errores. Los problemas están en la lógica: datos que no se cargaban, cambios que no se guardaban y una base de datos abierta a cualquiera. Después de los cambios, `npm run build` compila sin errores y `oxlint` muestra un solo aviso menor.

> ✅ **Los cambios en Supabase ya se aplicaron el 02/12/2026** (ver [Cambios aplicados en Supabase](#cambios-aplicados-en-supabase)). Falta publicar la nueva versión de la app.

---

## Índice

| # | Problema | Gravedad | Estado |
|---|----------|----------|--------|
| 1 | No se cargaban todos los movimientos (faltaban 141) | 🔴 Crítica | ✅ Corregido |
| 2 | Cualquiera podía leer y modificar los datos sin iniciar sesión | 🔴 Crítica | ✅ Corregido y aplicado en Supabase |
| 3 | Caja Diaria: algunos cambios no se guardaban | 🔴 Crítica | ✅ Corregido |
| 4 | Caja Diaria: la sincronización pisaba lo que se estaba cargando y los guardados simultáneos dañaban el día | 🔴 Crítica | ✅ Corregido |
| 5 | Cheques recibidos en Caja Diaria: el depósito no quedaba guardado | 🔴 Crítica | ✅ Corregido |
| 6 | Ingresos CFL, CENS y Billeteras no se guardaban | 🟠 Importante | ✅ Corregido |
| 7 | El cierre de períodos solo valía en una PC y no miraba el mes del comprobante | 🟠 Importante | ✅ Corregido |
| 8 | Los errores al guardar no se avisaban | 🟠 Importante | ✅ Corregido |
| 9 | Renombrar en catálogos afectaba otros catálogos y no actualizaba la sede en la base | 🟠 Importante | ✅ Corregido |
| 10 | Datos de demostración en Caja Diaria (ya estaban subidos a la base) | 🟠 Importante | ✅ Corregido y borrado de la base |
| 11 | El arqueo en un día sin datos perdía el saldo arrastrado | 🟠 Importante | ✅ Corregido |
| 12 | Al abrir el sistema se mostraban datos viejos de un archivo JSON | 🟡 Menor | ✅ Corregido |
| 13 | Credenciales y planillas con datos reales subidas a git | 🟡 Menor | ✅ Corregido (con salvedad) |
| 14 | Librería `xlsx` con vulnerabilidades conocidas | 🟡 Menor | ✅ Corregido |
| 15 | App pesada (3,4 MB en un solo archivo) | 🟡 Menor | ✅ Mejorado |
| 16 | Avisos del linter (imports sin usar, etc.) | 🟡 Menor | ✅ Corregido |

---

## 1. No se cargaban todos los movimientos

**Problema.** La carga pedía `.range(0, 49999)` para traer hasta 50.000 movimientos. Pero Supabase entrega **como máximo 1.000 filas por consulta**, sin importar el rango pedido, y no avisa cuando corta. Lo comprobé en la base: había **1.141 movimientos y el sistema recibía 1.000**. Como se ordenaban de la fecha más nueva a la más vieja, **los 141 más antiguos no aparecían en ningún lado**: cuentas corrientes, libro diario, dashboard, IVA compras ni cheques en cartera. Así, los saldos podían estar mal sin que nadie lo notara.

**Corrección** (`src/App.jsx`, `loadDataFromSupabase`):
- La carga ahora es **paginada**: pide de a 1.000 filas y sigue pidiendo hasta recibir una página incompleta.
- Se agregó un segundo criterio de orden (`id`) para que la paginación no repita ni saltee filas con la misma fecha.
- Si la carga falla, ahora se muestra un aviso en pantalla. Antes solo quedaba en la consola.
- La lectura de Caja Diaria también es paginada ahora, porque cada jornada ocupa varias filas.

---

## 2. Cualquiera podía leer y modificar los datos sin iniciar sesión

**Problema.** Las políticas de seguridad de la base (`supabase/schema.sql`) eran `USING (true)`, o sea que dejaban pasar a todos. La clave "anon" de Supabase va dentro de la página web, así que es pública por diseño. Con ella, **cualquier persona podía leer, modificar y borrar todos los movimientos, maestros y períodos sin usuario ni contraseña**. Lo comprobé leyendo la cantidad de registros sin iniciar sesión. La pantalla de login solo ocultaba la interfaz. Además, la app pedía los datos a la base **antes** de que el usuario iniciara sesión.

**Corrección:**
- `src/App.jsx`: los datos se cargan **recién después del login**, que es lo que exigen las nuevas reglas.
- Nuevo archivo **`supabase/patch_rls_auth.sql`**: reemplaza las políticas abiertas por otras que solo permiten acceso a usuarios autenticados (`TO authenticated`).
- `supabase/schema.sql` quedó actualizado con las mismas políticas, para instalaciones nuevas.

**✅ Aplicado en Supabase:** se ejecutó `patch_rls_auth.sql` y se desactivó el registro público de usuarios. Ver [Cambios aplicados en Supabase](#cambios-aplicados-en-supabase).

> Nota: los scripts de la carpeta `scripts/` usan la clave anon. Después del cambio dejarán de funcionar; para mantenimiento hay que usar la clave `service_role`, nunca en el frontend ni en git.

---

## 3. Caja Diaria: algunos cambios no se guardaban

**Problema.** En `updateCurrentCaja` (y también en el arqueo), el registro a guardar se armaba **dentro** de `setCajasData(prev => ...)` y se usaba justo después:

```js
let updatedRecord = null
setCajasData((prev) => { updatedRecord = {...}; return {...} })
if (updatedRecord) scheduleSaveToSupabase(...)   // ← muchas veces updatedRecord seguía en null
```

React no garantiza ejecutar esa función en el momento: a veces la deja para el siguiente render. Cuando pasaba eso, `updatedRecord` seguía vacío y **el guardado en Supabase nunca se programaba**. El cambio se veía en pantalla y quedaba en el navegador, pero no llegaba a la base ni a las otras PCs. Por eso algunos cambios se guardaban y otros no, y hubo que agregar un botón de guardado manual.

**Corrección** (`src/components/CajaDiaria.jsx`):
- Se agregó `cajasDataRef`, una copia siempre actualizada de las jornadas que se puede leer en cualquier momento.
- Nueva función `commitDay(fecha, registro)`: arma el registro **antes** de actualizar la pantalla, actualiza el estado y programa el guardado. Así el guardado se programa siempre.
- `updateCurrentCaja` y `handleSaveArqueo` ahora usan `commitDay`.

---

## 4. Caja Diaria: la sincronización pisaba lo que se estaba cargando, y los guardados simultáneos dañaban el día

**Problema A: se perdían cambios recién cargados.** Cada 4 segundos (y al volver a la ventana) se recargaban los datos de la base y **reemplazaban** los de la pantalla. Cada cambio se guarda con 600 ms de espera. Si la recarga llegaba antes de que terminara el guardado, la pantalla volvía a la versión anterior. El siguiente cambio partía de esa versión vieja, y **el movimiento anterior se perdía para siempre**. Existía un control para evitarlo (`isRemoteUpdateRef`), pero no se usaba en ningún lado.

**Problema B: dos PCs guardando el mismo día lo dañaban.** Cada jornada se guarda partida en pedazos ("chunks") en la tabla `maestros`. Para guardar, se **borraban** los pedazos viejos y después se **insertaban** los nuevos. Esto traía dos problemas:
- Entre el borrado y la inserción, otra PC podía leer el día vacío.
- Si dos PCs guardaban a la vez, los pedazos de una y otra se mezclaban. El JSON quedaba roto y ese día **dejaba de cargarse**.

**Corrección** (`src/components/CajaDiaria.jsx`):
- **Cambios pendientes protegidos:** la sincronización ya no pisa un día con cambios locales sin guardar (en espera, guardándose o reintentando). Se controla con `hasLocalPendingChanges` y `savesInFlightRef`.
- **Nuevo formato de guardado (v2):** `{fecha}__v2__{saveId}__{n}__{total}__{contenido}`. Cada guardado tiene un identificador propio (`saveId`), ordenado por hora.
  1. Primero se **insertan** los pedazos nuevos.
  2. Después se **borran** solo los de guardados **anteriores** de ese día.
  3. Al leer, se toma el **guardado completo más reciente**. Los incompletos o en curso se ignoran.
  Así nunca hay un momento sin datos, y los guardados simultáneos no se mezclan: gana el último completo.
- **Compatible con lo ya guardado:** se siguen leyendo los días guardados con el formato viejo. Se migran solos la próxima vez que se modifican.
- **Reintento automático:** si un guardado falla (por ejemplo, sin conexión), el cambio queda pendiente, se reintenta a los 5 segundos y no se pierde con la sincronización.

Esto se probó con un script aparte: formato viejo, formato nuevo, guardado incompleto, dos guardados simultáneos y largo máximo del campo (221 de 255 caracteres).

---

## 5. Cheques recibidos en Caja Diaria: el depósito no quedaba guardado

**Problema** (`handleRegistrarChequeDesdeCaja` en `src/App.jsx`):

```js
newMov.id = insertedChq[0].id                       // 1) se pisa el id provisorio con el real
setMovimientos(prev => prev.map(m =>
  m.id === newMov.id ? {...m, id: insertedChq[0].id} : m))  // 2) busca el id REAL → nunca lo encuentra
```

Como el id se reemplazaba antes de buscarlo, el cheque se quedaba en pantalla con su id provisorio (`chq-...`). Al depositarlo, la actualización buscaba ese id en la base, no lo encontraba y **fallaba sin avisar**. El cheque figuraba depositado, pero al recargar **volvía a aparecer en cartera**.

**Corrección:**
- Se guarda el id provisorio en `tempId` **antes** de reemplazarlo, y se busca por ese.
- `handleDepositarChequeDesdeCaja`:
  - Si el cheque todavía tiene id provisorio, avisa en lugar de fallar sin decir nada.
  - Revisa el error de la base y lo muestra.
  - Ahora también guarda en la base la nota "[Depositado el ... en ...]". Antes solo quedaba en pantalla.

---

## 6. Ingresos CFL, CENS y Billeteras no se guardaban

**Problema.** El formulario de ingresos tiene los campos CFL, CENS y Billeteras, y suman al total. Pero **no se enviaban a la base al guardar**, y la tabla no tiene columnas para ellos. Al recargar, el total estaba bien pero **el detalle de esos tres conceptos aparecía en $0**.

**Corrección** (`src/App.jsx`): se guardan dentro de los metadatos que el sistema ya usaba para los datos fiscales (`[TAX_METADATA:...]` en `observaciones`), con las claves `cfl`, `cens` y `bill`. Así no hace falta cambiar la estructura de la base. Al leer, se usa la columna dedicada si algún día se crea; si no, el valor de los metadatos.

> Los movimientos ya cargados antes de esta corrección no tienen ese detalle guardado (nunca llegó a la base). Solo su total es correcto.

---

## 7. El cierre de períodos solo valía en una PC

**Problema.**
- El estado "período cerrado" se guardaba solo en el navegador (`localStorage`). En otra PC, otro navegador o tras borrar el caché, **el período aparecía abierto**.
- El control miraba el mes **que se estaba viendo**, no el del comprobante. Se podía cargar un comprobante con fecha de un mes cerrado mientras se veía uno abierto.
- Eliminar y anular comprobantes no revisaban el cierre.

**Corrección** (`src/App.jsx`):
- Los cierres se guardan en Supabase (tabla `maestros`, categoría `__PERIODO_CERRADO__`) y valen en todas las PCs.
- **Migración automática:** la primera vez, si la base no tiene cierres pero la PC sí los tenía guardados, se suben.
- Si guardar el cierre falla, se avisa y se deshace el cambio en pantalla.
- Al **guardar**, se controlan el mes en pantalla, el período del comprobante y, si es una edición, su período original. No se puede meter ni sacar un comprobante de un mes cerrado.
- **Eliminar** y **anular** ahora revisan el período del comprobante.

> Si una PC cierra un período, las otras lo ven al recargar la página.

---

## 8. Los errores al guardar no se avisaban

**Problema.** Supabase no corta la ejecución cuando una operación falla: devuelve `{ error }`, y hay que revisarlo. En maestros (alta, edición, borrado, CUIT, categorías), órdenes de pago, depósito de cheques y creación de períodos **no se revisaba**. La pantalla mostraba el cambio aunque **no se hubiera guardado**, y al recargar desaparecía.

**Corrección** (`src/App.jsx`):
- Nueva función `reportDbError(acción, error)`: registra el error y muestra un aviso claro al usuario.
- Se aplicó en todas esas operaciones.
- Órdenes de pago: se actualizan todos los comprobantes en **una sola operación** (`.in('id', ...)`) en vez de uno por uno. Los que todavía tienen id provisorio se excluyen con un aviso.
- Períodos: el "buscar y después insertar o actualizar" pasó a ser un solo `upsert`.

---

## 9. Renombrar en catálogos

**Problemas:**
- Al renombrar, por ejemplo, un proveedor, se renombraban **todos** los movimientos con ese nombre, aunque fueran de un médico o empleado homónimo de otro catálogo.
- En pantalla se renombraban el concepto **y la sede** ("realizado en"), pero en la base solo el concepto. Al renombrar una sede, **al recargar volvía el nombre viejo**.
- Cada edición **borraba** el registro y lo **volvía a insertar**. Si fallaba entre medio, el ítem desaparecía. El CUIT se borraba con `LIKE 'nombre:::%'`, donde los caracteres `_` y `%` de un nombre funcionan como comodines y pueden borrar CUITs de otras entidades. Además, si se borraba el CUIT de una entidad, el viejo quedaba en la base.

**Corrección** (`src/App.jsx`):
- Si el nombre existe en otro catálogo, **se pregunta** si renombrar también los movimientos o solo el catálogo.
- La base se actualiza igual que la pantalla: concepto y sede.
- El renombrado usa `update` en lugar de borrar e insertar.
- Alta de ítems y categorías: `upsert` en lugar de borrar e insertar.
- Nueva función `saveCuitRecord`: primero guarda el CUIT nuevo y después borra los anteriores, comparando el texto exacto (sin comodines) y por id. También borra el CUIT viejo cuando se quita.

---

## 10. Datos de demostración en Caja Diaria

**Problema.** En una PC nueva, Caja Diaria arrancaba con una **jornada de ejemplo del 18/09/2025** (saldo $1.507.920, 7 movimientos inventados). Si la tabla estaba vacía, esa jornada se subía a la base como real. **Comprobé que ya está en la base** (8 pedazos de esa fecha). Además, podía arrastrarse como saldo inicial de días posteriores.

**Corrección** (`src/components/CajaDiaria.jsx`):
- Ya no hay datos de demostración: una PC nueva arranca vacía y toma los datos reales de la base.
- `removeDemoRecord` descarta esa jornada si sigue intacta (todos sus movimientos tienen id `demo-...`), tanto del navegador como de lo que llega de la base.
- La subida automática de datos locales también la excluye.

**✅ Borrada de la base:** antes de borrar se reconstruyó la jornada y se confirmó que eran exactamente los 7 movimientos `demo-1`…`demo-7` del código. Se eliminaron sus 8 pedazos. Las jornadas reales (24/09, 27/09, 27/10, 29/10 y 02/11 de 2026) quedaron intactas.

---

## 11. El arqueo en un día sin datos perdía el saldo arrastrado

**Problema.** Al hacer el arqueo en un día que todavía no tenía registro, se partía de `{}` (vacío). Se guardaba una jornada **sin saldo inicial y sin movimientos**, y el saldo que venía del día anterior **quedaba en $0**.

**Corrección:** el arqueo (y cualquier cambio en un día nuevo) parte de `currentCaja`, que ya trae el saldo arrastrado del día anterior.

---

## 12. Al abrir el sistema se mostraban datos viejos de un JSON

**Problema.** Los movimientos arrancaban con el contenido de `src/initialData.json`, una importación vieja. Se mostraban hasta que terminaba la carga desde la base, y **para siempre** si la carga fallaba o la base estaba vacía. Además, esos registros tienen ids que no existen en la base, así que cualquier acción sobre ellos fallaba.

**Corrección:** los movimientos arrancan vacíos y se llenan solo con datos de la base. Si la base no tiene movimientos, la lista queda vacía en lugar de mostrar los del JSON.

---

## 13. Credenciales y planillas con datos reales subidas a git

**Problema.** Estaban versionados `.env` (credenciales de Supabase) y planillas con datos reales: `CHEQUES EN CARTERA.xlsx`, `Ejemplo caja Diaria.xlsx`, `ffffffff.xlsx` y `Listado de ECheqs recibidos.csv`. El repositorio tiene remoto en GitHub.

**Corrección:**
- Se agregaron `.env`, `*.xlsx` y `*.csv` a `.gitignore`.
- Se sacaron del control de versiones con `git rm --cached`. **Los archivos siguen en tu disco**; solo dejan de subirse.
- Los cambios están en el índice de git, sin commit.

> **Salvedad:** siguen en el **historial** de git. Si el repositorio es o fue público, considerá que esos datos están expuestos. Borrarlos del historial requiere reescribirlo (`git filter-repo`) y forzar el push: es una decisión tuya. La clave "anon" es pública por diseño; lo que la protege es el punto 2.

---

## 14. Librería `xlsx` con vulnerabilidades

**Problema.** `xlsx@0.18.5` (la última versión publicada en npm) tiene vulnerabilidades conocidas (prototype pollution y ReDoS) al leer archivos. El sistema la usa para leer extractos bancarios subidos por el usuario.

**Corrección:** se actualizó a `xlsx@0.20.3` desde la distribución oficial de SheetJS (`cdn.sheetjs.com`), que es donde se publican ahora las versiones corregidas. Misma API, sin cambios en el código. También se aplicó `npm audit fix` (vite y source-map-js).

> Quedan 2 avisos "moderados" de `uuid`, que viene dentro de `exceljs`. Solo afectan funciones de `uuid` que `exceljs` no usa, y la única "solución" automática es bajar `exceljs` de versión. Se dejó así.

---

## 15. App pesada

**Problema.** Todo se entregaba en un solo archivo de **3,4 MB** (850 KB comprimido), incluido el lector de PDFs bancarios y Excel, aunque no se usaran.

**Corrección:** Caja Diaria y Bancos se cargan **solo al abrir su pestaña** (`React.lazy`). El archivo principal bajó a **1,7 MB** (345 KB comprimido). El resto se descarga cuando hace falta.

---

## 16. Avisos del linter

- Se quitaron 33 íconos importados sin usar en 5 archivos.
- Se corrigieron escapes innecesarios en expresiones regulares (el resultado es el mismo).
- Se corrigieron dependencias de `useMemo` en Caja Diaria.
- Queda un solo aviso menor (`selectedMes` de más en un `useMemo`), sin efecto en el funcionamiento.

---

## Cambios aplicados en Supabase

Aplicados el **02/12/2026** desde Claude Code, con la API de gestión de Supabase (proyecto `bktvvpsqjoibjyyuvhxi`).

**Verificación previa:** Auth tiene **un solo usuario** (`gremiofer65@gmail.com`, último ingreso 01/12/2026). Es la cuenta con la que ya se entraba al sistema, así que nadie quedó sin acceso.

| Paso | Resultado |
|---|---|
| Desactivar el registro público (`disable_signup = true`) | ✅ Intentar crear una cuenta nueva responde `signup_disabled` |
| Ejecutar `supabase/patch_rls_auth.sql` | ✅ Quedan solo 3 políticas, todas con rol `{authenticated}` |
| Probar acceso **sin** login (clave anon) | ✅ Lectura: devuelve `[]` en las 3 tablas. Escritura: rechazada (`42501 row-level security`) |
| Probar acceso **con** login (rol `authenticated`) | ✅ Ve 1.141 movimientos, 437 maestros y 15 períodos |
| Borrar la jornada de demostración (`cleanup_demo_caja.sql`) | ✅ 8 pedazos del 18/09/2025 eliminados, después de confirmar que eran solo datos `demo-` |

## Pasos pendientes

1. **Publicar la nueva versión de la app lo antes posible** (`npm run build` y subir `dist/`). La versión publicada hoy pide los datos **antes** del login. Ahora la base no le devuelve nada sin sesión, y después de iniciar sesión no los vuelve a pedir: puede quedar mostrando los datos viejos del JSON interno. **Mientras tanto: después de iniciar sesión, recargar la página (F5).** Con la sesión ya guardada carga bien.
2. Si más adelante otra persona necesita acceso, crearle el usuario desde Supabase → *Authentication → Users → Add user*. El registro público está desactivado.
3. Revocar el token de acceso usado para estos cambios (https://supabase.com/dashboard/account/tokens → *Revoke*) y borrar el archivo `%USERPROFILE%\.supabase\access-token`.
4. Hacer el commit de los cambios cuando los hayas revisado.

## Cómo verificar

- **Punto 1:** el libro diario debe mostrar los 1.141 movimientos, incluidos los más antiguos.
- **Puntos 3 y 4:** cargar varios movimientos seguidos en Caja Diaria y recargar: tienen que estar todos. Abrir la misma fecha en dos PCs y cargar en las dos: tiene que quedar la última versión y el día tiene que seguir cargando.
- **Punto 5:** registrar un cheque desde Caja Diaria, depositarlo y recargar: no tiene que volver a aparecer en cartera.
- **Punto 7:** cerrar un período en una PC y recargar en otra: tiene que aparecer cerrado.
- **Punto 2:** ya verificado (ver tabla de arriba).

## Archivos modificados

| Archivo | Cambios |
|---|---|
| `src/App.jsx` | Puntos 1, 2, 5, 6, 7, 8, 9, 12, 15 y 16 |
| `src/components/CajaDiaria.jsx` | Puntos 3, 4, 10, 11 y 16 |
| `src/components/LibroIvaCompras.jsx`, `ModuloBancos.jsx`, `OrdenesPagoModal.jsx`, `src/utils/bankPdfParser.js` | Punto 16 (imports y regex) |
| `supabase/schema.sql` | Punto 2 (políticas para instalaciones nuevas) |
| `supabase/patch_rls_auth.sql` *(nuevo)* | Punto 2 |
| `supabase/cleanup_demo_caja.sql` *(nuevo)* | Punto 10 |
| `.gitignore` | Punto 13 |
| `package.json`, `package-lock.json` | Punto 14 |
