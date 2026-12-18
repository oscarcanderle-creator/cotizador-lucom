# Gestión de Ventas · Etapa 3B

Base `399d9a2`. La versión predeterminada del motor SQL sigue siendo V8.
El interruptor previo `PGL_GESTION_MOTOR_SQL` conserva su comportamiento, incluido el listado legacy.

## Uso y contrato

Con V9 habilitado, el formulario GET usa `buscar_por`, `coincidencia` y `q`.
Enter y «Aplicar filtros» envían el formulario. «Limpiar búsqueda» borra q y envía los
filtros presentes desde la primera página. «Limpiar» sigue restableciendo el formulario completo.
Paginación y orden conservan los parámetros. El navegador recuerda solo el campo por ID de
usuario en localStorage. La URL explícita tiene prioridad. Sin preferencia, se ofrece ID exacto.
Los enlaces anteriores con q sin selector siguen abriendo la búsqueda general.
En navegación sin almacenamiento se puede buscar igualmente.

La selección es explícita. El cliente no interpreta el formato para decidir el campo.
La opción «Exacta» compara el dato completo. «Contiene» busca fragmentos literales sin
comodines SQL. Los campos ID, SDS, OT y GE empiezan en exacta y los otros dirigidos en contiene.
No se amplía la búsqueda a otros campos al obtener cero resultados. La búsqueda vacía
conserva los filtros y se resuelve por V8, igual que la opción general.

| buscar_por | Origen verificado | Exacta y parcial |
| --- | --- | --- |
| id | operaciones.id_operacion y consultas.operacion_id vinculada | Igualdad con clave canónica en mayúsculas o subcadena del ID. No busca el ID propio de la consulta. |
| dni | clientes.dni, consultas.dni | DNI y CUIT en el mismo campo, dígitos completos o fragmento. |
| nombre | clientes.apellido y nombre, consultas.cliente | En ventas se admite cualquiera de los dos órdenes completos. En consultas se usa la cadena almacenada. Parcial exige todas las palabras en cualquier orden. |
| telefono | clientes.telefono, consultas.telefono | Dígitos completos o fragmento del contacto principal. No incluye teléfono alternativo ni NIM. |
| linea | operacion_producto_movil y operaciones_porta | Dígitos completos o fragmento de nim o numero_linea, sin fusionar líneas. |
| sds | gestion_producto_baf, gestion_producto_movil, gestion_baf, gestion_porta | Igualdad o subcadena de una SDS individual. |
| ot | gestion_producto_baf y gestion_baf | Igualdad o subcadena de orden_trabajo de BAF. |
| domicilio | domicilios por operaciones.domicilio_id y consultas | Cadena completa o palabras en cualquier orden. Venta usa calle_nro, piso, dpto, entre_calles, barrio, localidad. Consulta usa domicilio, entrecalles, localidad. |
| ge | gestiones_entrega.codigo_gestion | Igualdad o fragmento de cualquier gestión de la operación, como la fuente logística de V8. |
| general | gestion_ventas_busqueda_v8 | Sin modalidad exacta adicional. Conserva el texto libre y todos sus cruces. |

Formato nativo según app/ventas/page.tsx, fecha y hora con milisegundos y documento separados
por guiones. El importador histórico produce HIST-BAF y HIST-MOVIL con seis dígitos.
Se mantiene el mismo predicado sobre la clave para ambos. Los identificadores externos
con mayúsculas no canónicas requieren auditoría antes de habilitar la igualdad en otro origen.
Se ignoran mayúsculas, espacios exteriores, secuencias de espacios y acentos de vocales
en los textos normalizados. No se equiparan ñ y n. En búsqueda numérica se permiten
separadores de presentación y se conservan ceros iniciales. Una entrada sin dígitos o
con letras no coincide. No se infieren prefijos telefónicos.

En relaciones por producto se leen productos activos. Sin ellos se usa el histórico,
siguiendo gestion_ventas_sds_v1. Una operación aparece una vez aunque coincidan múltiples
productos o gestiones. A diferencia del texto libre V8 no se mezclan palabras del domicilio
con las del cliente ni se incorporan coincidencias de notas, vendedor u otros campos.
Los filtros independientes de la vista siguen aplicándose a la operación completa.

## Diseño, límites e índices

El listado autentica y autoriza antes de usar el cliente servidor. Solo el vendedor gestor
incluye consultas. Sus registros deben seguir presentes en gestion_ventas_consultas_v1.
La aplicación hace una RPC de búsqueda. No hay reintento automático en otro motor.
V9 comparte la firma de V8 más p_campo y p_exacta. La migración deriva una función nueva
de la definición instalada de V8, siguiendo el patrón V6–V8. Comprueba anclas y aborta
la transacción ante incompatibilidades. Conserva los predicados de estados, BBOO, tipo,
responsable, vendedor y filtros simples, el cálculo de última gestión, el orden y el JSON.
No modifica V8. Los auxiliares son invoker y se revoca EXECUTE a PUBLIC, anon y authenticated.

La rama dirigida obtiene pares distintos de ID y clase mediante una ruta de campo cerrada.
Evita el universo de texto libre, el agregado de SDS sin filtro SDS y los filtros avanzados
sin condiciones. Cuando hay avanzados se intersectan los candidatos con el resultado
de gestion_ventas_avanzados_ids_v8. Las funciones de estados, responsables, consultas y
avanzados pueden seguir evaluando conjuntos amplios cuando se requieren. El coste real
depende también del plan elegido para los joins. Se conserva la instrumentación con el
tramo busqueda_v9, recurso gestion_ventas_busqueda_v9 y fuente rpc_v9.

- Según el diagnóstico aportado, la igualdad sobre operaciones.id_operacion usa la clave
  primaria. V9 compara la columna sin aplicar funciones sobre ella en la ruta exacta.
- La migración 20260930_reporte_fija_sincronizacion_baf.sql declara índices únicos
  parciales en trim(sds) y trim(orden_trabajo) de gestion_producto_baf para valores no vacíos.
  La coincidencia normalizada no garantiza que el planificador use esos índices.
- Las subcadenas, la limpieza de dígitos y la concatenación de palabras pueden recorrer
  la fuente seleccionada. No se presupone cobertura de índices sobre las claves foráneas.
  No se crearon ni eliminaron índices. Consultar pg_indexes y medir antes de proponer DDL.

## Verificación y mediciones

Ejecutar desde la raíz con Node 24 y dependencias del lockfile.

```sh
node --test scripts/gestion-etapa2c.test.mjs scripts/gestion-etapa3b.test.mjs
PGL_BENCH_V9=1 node --test scripts/gestion-etapa3b.test.mjs
node --test --test-concurrency=1 scripts/*.test.mjs
npx tsc --noEmit
npm run build
git diff --check
```

Las pruebas de listado simulan el transporte. PGlite ejecuta las migraciones del buscador
V5 a V9, SDS, última gestión y los predicados avanzados. scripts/fixtures/gestion-v9.sql
sustituye fuentes auxiliares, entre ellas texto general, estados, consultas, ruta directa
y responsables. Es exclusivamente para una base efímera vacía. Las comparaciones con
consultas de referencia y V8 son locales. No demuestran paridad sobre todos los datos reales.
Se probó también el componente en DOM local con selección, persistencia por usuario,
limpieza de q con otro filtro y prioridad de la URL.

| Modalidad | Mediana local, ms |
| --- | ---: |
| V8 general | 26,249 |
| V9 general delegada | 26,538 |
| V9 ID exacto | 1,123 |
| V9 ID parcial | 3,295 |

EXPLAIN ANALYZE con BUFFERS en PGlite, 10.003 ventas sintéticas, una ejecución de
calentamiento y siete medidas por modalidad en orden alternado. La búsqueda parcial usa
009539 y la completa HIST-MOVIL-009539. No extrapolar estos números a Supabase.
El diagnóstico del solicitante en Nano registró 441,399 ms para listado V8, 3.306,867 ms
para texto libre V8 y 0,149 ms para la consulta aislada por clave primaria. Esta última
omite las reglas del motor. No hay tiempos V9 en Supabase.

## Instalación y reversión bajo autorización

1. En un entorno aislado compatible, comprobar firma y definición de V8, privilegios,
   tipos de columnas y catálogo de índices. Conservar los interruptores actuales.
2. Aplicar solo supabase/migrations/20261219100000_gestion_ventas_busqueda_v9.sql
   mediante el procedimiento autorizado. Verificar que PostgREST reconozca la nueva firma
   y que solo service_role tenga acceso entre los roles de aplicación.
3. Ejecutar individualmente los bloques de docs/sql/diagnostico_gestion_etapa3b.sql,
   con muestras autorizadas, primero sin consultas y luego con ellas. Verificar casos sin
   resultados, parciales amplios, filtros combinados, planes y temporales. El plan externo de
   PL/pgSQL no revela sus planes internos. No conservar información personal en los resultados.
4. Solo tras aprobación, con PGL_GESTION_MOTOR_SQL=1, establecer PGL_GESTION_BUSQUEDA_V9=1
   en servidor y reiniciar la aplicación. Validar listado, orden, páginas, enlaces y permisos.
5. Para volver a V8, quitar PGL_GESTION_BUSQUEDA_V9 o establecerlo en 0 y reiniciar
   manteniendo PGL_GESTION_MOTOR_SQL=1. Los enlaces dirigidos se interpretarán como texto
   general en V8. No se requiere borrar funciones ni modificar datos.
