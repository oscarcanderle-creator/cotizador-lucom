# Correcciones de venta con integridad transaccional

Rama `feature/correccion-campos-movil`, base `8dac130`. Candidata para revisión.
Las pruebas usan datos sintéticos. La migración no se ha aplicado a Supabase.

## Cambios propuestos

La única migración es
`supabase/migrations/20261215110000_correcciones_venta_atomicas.sql`.
Crea dos RPC, un esquema privado con sus auxiliares y una tabla de recibos.
No transforma datos existentes ni cambia las funciones de gestión.

| Entrada | RPC | Alcance |
| --- | --- | --- |
| POST /api/gestion/datos-venta | public.corregir_datos_venta(text,uuid,uuid,jsonb) | Operación, clave de intento, token de edición y cambios con valores previos |
| PATCH /api/correcciones-venta | public.resolver_correccion_venta(text,uuid,bigint,jsonb) | Operación, clave de intento, solicitud y acción con valor y motivo |

El servidor usa la sesión autenticada. La función devuelve `ok`, `clave` y
`cambios`. Una excepción revierte datos, auditoría, resolución y recibo. No
hay una ruta de escritura alternativa cuando la RPC falla. La creación de
solicitudes sigue su circuito previo. El editor vuelve a consultar la ficha
y compara lo enviado antes de confirmar y refrescarla. Una desconexión tras
el COMMIT puede impedir que el navegador reciba el resultado.

## Controles

- Las funciones públicas usan SECURITY DEFINER con search_path restringido
  y referencias calificadas. Se revoca ejecución pública y anónima y se
  concede a authenticated. Las funciones internas y los recibos quedan en
  un esquema sin acceso para esos clientes. El actor es auth.uid().
- Se comprueba el perfil activo. ADMIN, SUPERVISOR y VENDEDOR con gestión
  habilitada pueden corregir directamente con bloqueo vigente propio. Venta
  Validada impide la edición directa del vendedor gestor. BBOO puede resolver
  solicitudes, sin adquirir por ello edición directa. La restricción de estado
  final para nuevas solicitudes se mantiene en la ruta de creación.
- Se deriva el campo de la solicitud almacenada y se exige PENDIENTE.
  Una resolución contrasta el valor actual con el registrado en la solicitud.
  Rechazar sólo cierra la solicitud. El selector de plan utiliza las mismas
  opciones de catálogo de la edición directa. La RPC verifica la referencia
  y la compañía seleccionadas bajo bloqueo y conserva el tipo y el segmento.
- Las escrituras usan listas de campos y SQL estático. Se leen las filas
  bloqueadas y los valores devueltos por UPDATE RETURNING para auditar
  diferencias por campo. Se preservan campos omitidos. Se conservan
  precio_lista_snapshot, descuento_snapshot, precio_cliente_snapshot y
  beneficios_snapshot incluso si el catálogo cambia durante la edición.
  La RPC aplica las reglas de tipo, segmento, origen, disponibilidad, SIM
  y módem. Guardar no requiere generar una propuesta.
- El bloqueo asesor VENTA por operación coincide con el de la gestión habitual.
  Los bloqueos de fila y la comparación de valores anteriores protegen también
  a clientes compartidos entre varias ventas. Se comprueba el vencimiento al
  tomar el bloqueo y antes de confirmar la edición directa.
- Se serializa cada clave UUID por usuario. La huella SHA-256 incluye operación,
  solicitud y datos en JSONB. Una repetición idéntica obtiene el recibo guardado
  sin repetir escrituras. Reutilizar la clave para otro contenido genera conflicto.
  La tabla guarda actor, clave, huella, recibo y fecha, sin conservar el cuerpo
  del formulario. La UI retiene la clave durante el reintento del mismo borrador
  en memoria. Tras recargar, se debe consultar el estado antes de editar de nuevo.
  No se incluye purga automática. Definir retención antes de eliminar recibos.

## Selección y verificación de datos

Las opciones de documento, SIM, compañía, modalidad y plan se comparten en
`lib/camposMovil.ts`. El alta conserva su selección de segmento. Las correcciones
usan el segmento del producto previo aunque esté inactivo. La API filtra por
naturaleza y disponibilidad antes de agrupar los GB por compañía. El plan de
origen se conserva si el segmento es desconocido. Los bloques sin datos quedan
fuera de la edición. Al releer se verifican el identificador, plan, producto y
origen seleccionados, además de los campos modificados.

La resolución de una solicitud de plan requiere una selección explícita del
catálogo. El valor sugerido identifica la referencia, plan y origen. Un cambio
de donante asociado se audita en la misma transacción. Los historiales de
cliente y domicilio se escriben por cada operación vinculada, incluidas las
finalizadas. Ver [compatibilidad y SHA-256](compatibilidad-correcciones-pgl.md).

## Reproducción

Usar Node con soporte para TypeScript nativo y el lockfile del proyecto.
Playwright 1.62.1 queda fijado como dependencia de desarrollo. La prueba
prioriza CHROMIUM_PATH, luego Chromium de Playwright y por último las rutas
habituales de Linux o macOS. En Linux se probaron autodetección y ruta explícita.

```bash
npm ci
npx playwright install chromium
node --test scripts/campos-movil.test.mjs scripts/correcciones-transaccion.test.mjs scripts/editor-datos-venta.test.mjs scripts/correcciones-compatibilidad.test.mjs
npm run test:vocalcom
npx tsc --noEmit
npm run build
git diff --check
```

El build local utilizó URL de loopback y clave de prueba. El navegador monta
componentes reales con respuestas simuladas. Los controladores se prueban con
un adaptador de sesión y RPC contra PGlite. Los disparadores de fallo sólo
existen en el ensayo. Se comparan todas las tablas afectadas antes y después
de cada excepción, incluida la tabla de recibos.

La prueba concurrente requiere PostgreSQL local con initdb y pg_ctl y el
cliente pg. Para mantener el cliente fuera de las dependencias del proyecto
se puede instalar temporalmente en un directorio externo. Ejecutar sin root.

```bash
auxiliar=$(mktemp -d)
npm install --prefix "$auxiliar" pg@8.23.1
NODE_PATH="$auxiliar/node_modules" PG_BIN="$(pg_config --bindir)" node --test scripts/correcciones-concurrencia.test.mjs
```

El ensayo crea un clúster vacío en un directorio temporal, sólo con socket
Unix, y lo elimina al terminar. No acepta una URL de base de datos. Sin
PG_BIN se omite explícitamente. Dos conexiones escriben y una tercera comprueba
la espera mediante pg_blocking_pids. Las pruebas verifican idempotencia,
cliente compartido, doble resolución y Venta Validada concurrente.

## Resultados y límites

- 77 pruebas aprobadas en la suite completa, incluidas concurrencia en
  PostgreSQL 17, reversión de auditorías, privilegios heredados y Chromium.
- La ruta de sincronización del Cotizador se ejecutó con sesión simulada y datos
  corregidos en PGlite. Se comprobaron segmento, plan, donante y modalidad.
  No se generó una propuesta ni se conectó una instancia real.
- Vocalcom tuvo 8 aprobadas y 3 omitidas por falta de archivos CSV opcionales.
  TypeScript, build de 100 páginas y comprobación de espacios pasaron.

Antes de autorizar el despliegue, cotejar los tipos reales, disparadores,
políticas RLS, permisos del propietario de las RPC y disponibilidad del
esquema privado con una instancia de ensayo equivalente a Supabase. El DDL
completo de producción no está en el repositorio. Las pruebas locales simulan
auth.uid() y auth.jwt(). Queda por validar el recorrido real de PostgREST con
una sesión autenticada, incluido macOS.

Desplegar primero la migración en un entorno de ensayo aprobado y después
las rutas y los clientes juntos. Recargar pestañas antiguas. Evitar que sigan
atendiendo solicitudes versiones con escrituras separadas. Si falla la
verificación, suspender las correcciones y mantener las tablas de auditoría
y recibos. No borrar el esquema para intentar revertir ventas ya confirmadas.
