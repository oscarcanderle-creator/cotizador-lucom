# Compatibilidad de correcciones con PGL

Revisión de la candidata sobre `feature/correccion-campos-movil`, base `8dac130`.
**Pendiente de aprobación.** La estructura permite instalar las RPC. La corrección compartida aplica la definición global aprobada. La adecuación de seguridad se propone por separado en [Escrituras directas](seguridad-escrituras-venta.md).

## Alcance de la comparación

El CSV remitido contiene 434 registros. Se cotejaron las definiciones aportadas con la candidata y se reprodujeron los casos relevantes en bases locales sintéticas. No se consultó Supabase. La réplica de pruebas es parcial. El informe de catálogo no prueba la calidad de los datos, las membresías completas de roles ni la configuración de PostgREST.

- Tres esquemas. En public, propiedad de pg_database_owner, postgres puede crear objetos. anon y authenticated solo tienen USAGE. auth pertenece a supabase_admin y permite uso a postgres. El nombre correccion_privada está disponible.
- Dieciocho entradas de tabla. Las 17 existentes pertenecen a postgres, son ordinarias y tienen RLS activa sin FORCE. La tabla privada intentos está prevista.
- De 219 columnas, 106 coincidían, dos tenían diferencias y 111 eran adicionales. estados_porta.id es bigint identity y gestion_producto_movil.estado_porta_id es bigint anulable. La unión compara columnas directamente. Se corrigieron la referencia y las pruebas sin ALTER TYPE. Se incorporó domicilios.cliente_id a la referencia por la nueva comprobación de pertenencia. Las 109 referencias resultantes concuerdan con los metadatos. Se ejecutó también el diagnóstico local en READ ONLY.
- Las 79 restricciones están validadas y son inmediatas. Los 66 índices son válidos. La tabla resume el efecto sobre ambas RPC. Las columnas adicionales obligatorias sin valor predeterminado de tablas que solo se leen o actualizan no exigen nuevas inserciones.

| Tabla | Restricciones / índices | Impacto |
|---|---:|---|
| bloqueos_gestion | 5 / 4 | Clave única por tipo y recurso no vacío, VENTA admitido, usuario de auth, token y vencimiento obligatorios. |
| catalogo_modems_fwa | 4 / 2 | Precio no negativo, máximo de 1 a 60, selección por activo, orden e id. |
| catalogo_planes_porta | 3 / 2 | MASIVO o PYME, nombre único por segmento. Los GB no identifican el plan. |
| clientes | 2 / 2 | DNI obligatorio con índice no único. Tipo anulable o DNI, CUIT, LC, LE. Sin deduplicación en la corrección. |
| domicilios | 2 / 2 | Cliente obligatorio con FK y borrado en cascada. Se valida contra el de la operación. |
| estados_baf | 2 / 2 | PK y código único. Sin modificación. |
| estados_porta | 2 / 2 | PK de 64 bits y código único. Se consulta el nombre con respaldo en código. |
| gestion_producto_baf | 7 / 10 | Producto único, estado y perfiles anulables, OT de ocho dígitos y unicidad parcial de OT y SDS. Sin escritura. |
| gestion_producto_movil | 9 / 9 | Producto único, FK de estado PORTA con SET NULL. Se preservan BBOO, responsables y despacho. |
| historial_correcciones_venta | 5 / 3 | Operación y actor de auth obligatorios. Producto y solicitud admiten SET NULL, valores anterior y nuevo anulables. Id y fecha con default. Eliminar la operación borra su historial por cascada. |
| operacion_producto_baf | 5 / 3 | PK vinculada al producto. TV y decos obligatorios, decos no negativos. Zona y tipo de domicilio intactos. |
| operacion_producto_movil | 7 / 3 | PK vinculada al producto. PRE/POS, ESIM/SIMCARD y pago admiten NULL en la tabla. Cuotas 1–60, precio no negativo, titular y es_fwa obligatorios. Índice NIM no único. |
| operacion_productos | 8 / 7 | FK a operación, producto RESTRICT y perfiles. Orden positivo único por venta, un BAF por operación. Producto, plan y precio de lista obligatorios en la copia comercial. |
| operaciones | 5 / 6 | Usuario de auth obligatorio. Tipo BAF, PORTA o FACTIBILIDAD. FK de cliente y domicilio independientes y anulables. Índice de cliente no único, sin índice específico de domicilio. |
| productos | 4 / 2 | Segmento restringido. Unicidad por negocio, producto, origen y plan con origen anulable. FK de catálogo opcional, validada al cambiar oferta móvil. |
| profiles | 4 / 4 | FK a auth, seis roles, DNI de vendedor con formato y unicidad parcial. Solo lectura. |
| solicitudes_correccion_venta | 5 / 3 | Operación y solicitante obligatorios. Resolutor de auth anulable. Transición de PENDIENTE a RESUELTA o RECHAZADA. |

## Seguridad y alcance de auditoría

Las 20 políticas se distribuyen entre módems (1), planes (2), clientes (3), domicilios (3), estados BAF y PORTA (1 cada uno), operaciones (4), productos (1) y perfiles (4). Cubren lectura de catálogos, administración de planes, acceso propio o supervisado, lectura del gestor, productos para perfiles activos y administración de perfiles. En las otras ocho tablas rige denegación por defecto para roles sujetos a RLS sin política aplicable.

En 16 tablas hay permisos amplios para anon, authenticated y service_role. bloqueos_gestion está restringida a postgres y service_role. Los permisos de tabla por sí solos no prueban acceso a filas. **RLS no cubre TRUNCATE**. Revisar aparte los privilegios efectivos de mantenimiento y truncado y qué rutas los exponen. Las políticas UPDATE de clientes, domicilios y operaciones permiten escrituras directas bajo ciertas condiciones. Esas rutas pueden eludir la auditoría de las RPC. No se modificaron ACL ni políticas existentes.

De las seis ACL predeterminadas, las de postgres y supabase_admin en public conceden ejecución de funciones y privilegios amplios de tabla a los tres roles de API. Las dos de supabase_auth_admin en auth no se aplican a esta instalación. Se revocan explícitamente los permisos de PUBLIC, anon y service_role sobre las dos entradas antes del COMMIT y se concede EXECUTE a authenticated. Se comprueban los permisos efectivos de anon y service_role sobre ambas entradas y los de anon, authenticated y service_role sobre el esquema privado, la tabla de intentos, sus columnas y las funciones auxiliares. Una concesión heredada incompatible aborta la instalación. No exponer el esquema privado en la API.

Las dos entradas SECURITY DEFINER usan pg_catalog, pg_temp y referencias calificadas. El propietario previsto postgres tiene BYPASSRLS. La autorización depende de auth.uid(), del perfil activo y de los controles del procedimiento, incluso ante invocación directa.

| Flujo | Autorización |
|---|---|
| Edición | ADMIN, SUPERVISOR o VENDEDOR habilitado para gestionar. Sesión propia vigente. Venta Validada bloquea al vendedor. |
| Resolución o rechazo | ADMIN, SUPERVISOR, BBOO o VENDEDOR habilitado. Solicitud pendiente de esa venta. Sin exigir token del editor. Rechazar solo cierra la solicitud y registra el intento. |

TERRENO, CADETERIA y perfiles inactivos quedan fuera. La creación de solicitudes y sus reglas de estados finales permanecen independientes.

**Datos compartidos.** En ambas RPC se modifica una vez cada fila maestra y se registra cada campo cambiado en todas las operaciones con esa FK, sin filtrar por estado, responsable ni cantidad. Cliente y domicilio se evalúan por separado. Cada copia conserva los valores anterior y nuevo, el actor, la fecha automática y la solicitud cuando existe. El motivo comienza con la operación de origen y se muestra en CorreccionesVentaPanel. Las condiciones comerciales y la gestión de las otras ventas quedan intactas. El recibo cuenta campos modificados, independientemente del número de copias. No se reconstruye historial anterior a la instalación.

La operación de origen se lee FOR SHARE bajo el bloqueo VENTA. La fila maestra se bloquea FOR UPDATE y las vinculaciones se estabilizan FOR SHARE en orden de id. Así, las FK inmediatas serializan nuevas referencias a la fila maestra y dos correcciones de ventas diferentes pueden compartir bloqueos de lectura sobre operaciones. Una inserción de auditoría fallida o suprimida aborta toda la llamada al contrastar ROW_COUNT con el número de operaciones esperado. Conviene medir en preproducción los tiempos con alta vinculación, en particular por la ausencia de índice de domicilio. Si falta un vínculo, el editor permite corregir los demás bloques disponibles. Se exige que el domicilio sea el vinculado a la operación y, si esta identifica al cliente, que pertenezca a ese cliente. No se crean entidades ausentes.

## Funciones, disparadores y concurrencia

De 17 entradas de función, las dos RPC están libres. auth.uid y auth.jwt son ejecutables por postgres. Las seis funciones preexistentes de administración, adquisición, liberación, consulta, renovación y validación de bloqueos conceden EXECUTE a anon. Conviene revisar su autorización interna por separado. Las cinco funciones de trigger corresponden a seis disparadores activos. Las correcciones no escriben las gestiones BAF o móvil, por lo que no activan registro de fecha, validación de responsable en ambas ni protección de BBOO. Tampoco incluyen responsable_id en SET de operacion_productos ni escriben dni_vendedor en profiles. En pruebas se instalaron disparadores que fallan si se activan en esos eventos. No se reprodujeron sus cuerpos de producción.

Las dos funciones restantes se cargaron desde 20261214210000_gestion_compartida_ventas.sql. Coincidieron los SHA-256 de pg_get_functiondef con el CSV.

| Función | SHA-256 | Orden relevante |
|---|---|---|
| guardar_gestion_producto_atomica | ca8b27124ab8ee88bc3da5125f69cd821f1fc64734e6555864ceb01b6e9f3875 | VENTA por operación, sesión vigente FOR UPDATE, producto, gestión |
| transferir_gestion_producto | 4d791e55d65b048f8e544aa9b36d747477ff9075ae671502c3b1011096a3594a | VENTA por operación, grupo legado si corresponde, comprobación de bloqueos, producto, gestión |

La corrección toma perfil FOR SHARE, clave de reintento por actor y UUID, y el mismo bloqueo transaccional hashtextextended de VENTA con semilla cero. Sigue con sesión en edición directa, operación, solicitud si corresponde, productos activos por id ascendente y gestión móvil para el control del vendedor. Después procesa cliente, domicilio y detalles comerciales. Revalida vencimiento antes de terminar. No toma el grupo legado en orden inverso. El recibo se guarda junto a los cambios y la auditoría. La misma clave con carga distinta se rechaza.

En PostgreSQL aislado, pg_blocking_pids confirmó la espera de guardado y transferencia durante la corrección. Tras liberarse se aplicaron sus verificaciones de responsable y sesión. Esto cubre la misma operación y los escenarios ensayados. El guardado habitual conserva variables integer de estado, riesgo independiente si sus identificadores excedieran int32. No se alteró esa función.

## Reglas de edición

- BAF conserva la categoría de Internet BAF. Al editar TV o decos se exigen 0 a 2 adicionales y cero sin TV.
- PORTA permite PERSONAL, MOVISTAR o TUENTI y exige origen compatible al cambiar compañía o producto. PRE/POS independiente conserva la cotización. Al editar NIM se validan diez dígitos, inicio distinto de 0 y 5 y ausencia de duplicados activos en la venta. Se comprueba una única titular al editar titularidad sobre el conjunto final. El alta suele igualar numero_linea y nim. La corrección conserva campos independientes.
- Línea Nueva mantiene CLARO y POS fijos sin reescribir registros previos. No hay conversión entre tipos. Al cambiar el plan móvil se conserva el segmento del producto original, incluso inactivo, y se comprueban disponibilidad, vínculo y categoría. TV, PACK y DECO independientes quedan fuera.
- FWA conserva SIMCARD y el régimen de módem. Efectivo en una cuota, tarjeta hasta 60 y contra factura según el primer módem activo ordenado por orden e id. No se exige completar campos históricos ajenos a la edición.

La selección compartida distingue la naturaleza del servicio de la referencia de catálogo. El editor conserva la opción de origen histórica aunque ya no pueda contratarse. Los cambios de plan solo actualizan la referencia, las descripciones y el actor. Los importes y beneficios originales no sirven como comprobante de precios vigentes. El Cotizador carga los datos corregidos y realiza el cálculo independientemente. Se mantiene el precio registrado del módem FWA.

En solicitudes nuevas de plan se guardan la referencia y la descripción en los campos de texto existentes. En PORTA se incluye la compañía para que el usuario pueda solicitar el par compatible en una sola resolución. Las solicitudes antiguas que solo conservan el nombre anterior permiten elegir una referencia vigente al resolver. No se interpreta una sugerencia de texto libre como un identificador.

Se cotejaron reglas de código y restricciones. El CSV no contiene ofertas, precios ni parámetros comerciales vigentes para validar sus valores concretos.

## Evidencia reproducible

77 pruebas aprobadas sin omisiones, incluidas las 60 anteriores y 17 casos adicionales de edición y sincronización. Usar Chromium local o CHROMIUM_PATH y PG_BIN apuntando a los binarios de PostgreSQL 17 en un entorno de pruebas sin credenciales reales.

```sh
node --test scripts/campos-movil.test.mjs scripts/correcciones-transaccion.test.mjs scripts/correcciones-concurrencia.test.mjs scripts/editor-datos-venta.test.mjs scripts/correcciones-compatibilidad.test.mjs
```

Se cubrieron estado 4294967297 y NULL, FK, permisos heredados, perfiles, fallos inducidos, reversión de escrituras y auditoría, datos compartidos, reintentos, concurrencia, catálogo y editor. También se ensayó en PGlite retirar las entradas preservando intentos.

## Procedimiento sujeto a autorización

1. Revisar la propuesta independiente sobre vías directas. Verificar respaldo restaurable, versión de aplicación compatible y ventana de mantenimiento. En una copia aislada repetir pruebas y diagnóstico. Antes de instalar, repetir docs/sql/diagnostico_correcciones_venta.sql en modo lectura, comprobar las 109 coincidencias, las dos huellas, ausencia de colisiones y rol postgres. Detenerse ante diferencias.
2. Mantener deshabilitadas las rutas de corrección y drenar peticiones. Ejecutar únicamente supabase/migrations/20261215110000_correcciones_venta_atomicas.sql completa como postgres con parada al primer error. SHA-256 de esta candidata `a5283b8d337261e4b1dbc6a2ab435cdce1f8517906f9984e1e10228aa85ba2aa`. Incluye BEGIN y COMMIT. Ante fallo hacer ROLLBACK si la sesión sigue en transacción y comprobar el catálogo antes de reintentar.
3. Repetir el diagnóstico. Comprobar propietario, SECURITY DEFINER, search_path y las dos firmas. Verificar que los permisos siguientes solo den ejecución pública de las RPC al rol authenticated entre los tres roles consultados y todos los accesos privados sean falsos. Si falla, mantener las rutas deshabilitadas.

```sql
SELECT rol,
 has_function_privilege(rol,'public.corregir_datos_venta(text,uuid,uuid,jsonb)','EXECUTE') AS editar,
 has_function_privilege(rol,'public.resolver_correccion_venta(text,uuid,bigint,jsonb)','EXECUTE') AS resolver,
 has_schema_privilege(rol,'correccion_privada','USAGE,CREATE') AS esquema,
 has_table_privilege(rol,'correccion_privada.intentos','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS recibos,
 has_any_column_privilege(rol,'correccion_privada.intentos','SELECT,INSERT,UPDATE,REFERENCES') AS columnas,
 (current_setting('server_version_num')::int >= 170000
   AND has_table_privilege(rol,'correccion_privada.intentos','MAINTAIN')) AS mantenimiento,
 EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace='correccion_privada'::regnamespace
         AND has_function_privilege(rol,p.oid,'EXECUTE')) AS auxiliares
FROM (VALUES ('anon'),('authenticated'),('service_role')) AS roles(rol);
```

4. Confirmar actualización de la caché de esquema de PostgREST y que solo se expone public para estas funciones. Probar con datos sintéticos en preproducción antes de habilitar la versión compatible. Vigilar errores de permisos, conflictos, esperas y auditoría. No habilitar una ruta alternativa de escrituras parciales.
5. Para contener un incidente después del COMMIT, deshabilitar las rutas y drenar llamadas. Revocar ejecución, verificar que los tres roles quedan sin acceso y conservar historial e intentos.

```sql
BEGIN;
REVOKE EXECUTE ON FUNCTION public.corregir_datos_venta(text,uuid,uuid,jsonb),
 public.resolver_correccion_venta(text,uuid,bigint,jsonb)
 FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
```

6. Solo si se aprueba retirar las entradas y tras revisar dependencias, ejecutar el siguiente bloque y verificar ambas firmas ausentes con to_regprocedure. Conservar el esquema privado y sus recibos. No usar CASCADE ni repetir la instalación inicial sobre el esquema existente. Para reinstalar preparar una migración incremental revisada. Retirar funciones no deshace correcciones ya confirmadas. Cualquier compensación requiere conciliación y aprobación aparte.

```sql
BEGIN;
DROP FUNCTION public.corregir_datos_venta(text,uuid,uuid,jsonb),
 public.resolver_correccion_venta(text,uuid,bigint,jsonb) RESTRICT;
COMMIT;
```
