# Lista de precios del chatbot

## Activación en producción

1. Confirmar con el responsable del chatbot que el archivo que ya usa el botón manual es el correcto. Comparar su ID con SPREADSHEET_ID en lib/preciosSheet.ts. El aviso anterior lo llamaba de prueba. Se sobrescriben únicamente Precios!E2:E25 y Precios!H2:I22 con USER_ENTERED. La cuenta de servicio necesita edición. Evitar cualquier ensayo sobre ese archivo.
2. Aplicar en orden `supabase/migrations/20261220100000_sincronizacion_precios_sheet.sql` y `supabase/migrations/20261222150000_sincronizacion_precios_sheet_where.sql` en el proyecto correspondiente. Agrega una tabla de control y tres funciones reservadas a service_role. Antes de instalarla solo está disponible el botón manual heredado sin coordinación distribuida. Instalar antes de habilitar la automatización.
3. En Supabase habilitar Cron (pg_cron) y pg_net. En Vault crear pgl_sheet_url con el origen HTTPS de producción sin barra final, sin redirecciones, y pgl_sheet_token con un secreto aleatorio exclusivo generado mediante openssl rand -hex 32. No pegar el secreto en consultas, tickets ni logs. Restringir Vault y las tablas internas de pg_net a administradores de confianza.
4. En Vercel verificar NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY y GOOGLE_SERVICE_ACCOUNT_JSON. Configurar PGL_SHEETS_CRON_SECRET solo en Production con el valor exacto de pgl_sheet_token. Volver a desplegar. Esto activa los envíos al guardar y el endpoint POST /api/cron/precios. El botón manual sigue limitado a ADMIN activo. Sin secreto o con menos de 32 caracteres la automatización queda deshabilitada.
5. Ejecutar docs/precios-sheet-cron.sql como postgres. El nombre fijo permite actualizar la programación con el mismo usuario. Se ejecuta al minuto cero de cada hora todos los días, sin sesión de PGL. El inicio de Flash es inclusivo y el fin exclusivo. Entre dos ejecuciones el desfase puede llegar a 60 minutos. Una promoción más corta que el intervalo podría no verse si no hay otra actualización durante su vigencia.
6. Tras la primera hora revisar Admin → Lista de Precios en horario argentino. Confirmar origen horaria, éxito y valores en el Sheet sin editar precios. El estado habilitado comprueba el secreto local y el trabajo activo con su frecuencia. El envío de pg_net es asíncrono, por lo que el éxito de cron.job_run_details por sí solo no confirma la escritura. Para diagnosticar revisar solo códigos HTTP y horas en net._http_response, sin imprimir cabeceras. Un 401 indica revisar el secreto y un 503 requiere revisar el estado de PGL y los registros del servidor.

## Corrección de SQLSTATE 21000 (UPDATE requires a WHERE clause)

Si la primera migración ya está instalada, ejecutar únicamente `20261222150000_sincronizacion_precios_sheet_where.sql` en el SQL Editor de Supabase. La corrección reemplaza las dos RPC de bloqueo sin recrear la tabla ni cambiar sus datos, permisos, Cron o secretos. No desactivar las protecciones de UPDATE. Verificar una ejecución horaria y su respuesta HTTP, el último éxito en Administración y los valores de la hoja.

## Recuperación y pausa

Un error de Google conserva el guardado. La próxima hora se relee el catálogo completo de MASIVO. Las solicitudes simultáneas marcan una nueva lectura, hasta tres pasadas por ejecución. Si quedan pendientes, se recuperan en el siguiente ciclo. Un bloqueo abandonado vence a los cinco minutos. El estado refleja el último intento y el último éxito al cargar la página. Los errores se registran sin volcar excepciones de los proveedores.

Para pausar únicamente la ejecución horaria ejecutar como propietario del trabajo:

```sql
select cron.unschedule('pgl-precios-hora');
```

Para desactivar además los envíos al guardar, quitar PGL_SHEETS_CRON_SECRET de Production y volver a desplegar. Conservar la migración para el bloqueo y el estado manual. Para reactivar repetir los pasos 4 y 5.

## Prueba sin servicios reales

Ejecutar `node --test scripts/precios-sheet.test.mjs scripts/precios-sheet-where.test.mjs`. Se usa PGlite en memoria, catálogo sintético y transporte de Google simulado. Los dobles de Vault, cron y pg_net verifican la construcción de la llamada, sin instalar extensiones ni realizar solicitudes de red.
