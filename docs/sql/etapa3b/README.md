# Etapa 3B · Revisión previa de V9 para Supabase Nano

Base revisada `ed6b797`. No se modifican ni activan los motores. Los tres archivos SQL
se ejecutan por separado. Cada bloque abre una transacción de solo lectura, fija
`statement_timeout` en 15 segundos por sentencia y termina con `ROLLBACK`.
Usar una conexión autorizada con la misma configuración de sesión en todas las fases.
Si el editor interrumpe un bloque por error o timeout, ejecutar `ROLLBACK` antes de continuar.

## Antes de autorizar

Ejecutar únicamente [01_preinstalacion.sql](01_preinstalacion.sql). No invoca los
buscadores. Leer primero la fila de resumen y guardar de forma privada el resultado
completo, especialmente las filas SHA256_V8 y DDL_V8. Si el editor limita las filas,
ampliar el límite. La huella usa `encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex')`
sin extensión adicional. Mantener versión de PostgreSQL y search_path para evitar diferencias
de representación. La huella cubre la definición devuelta por PostgreSQL. Los permisos
y las funciones de las que depende se comprueban por separado.

| Estado | Decisión |
| --- | --- |
| BLOQUEO | Detener la instalación. Revisar la firma, objeto faltante, permiso, ancla o colisión indicada. |
| REVISAR | Resolver antes de autorizar. Puede haber un tipo convertible, una sobrecarga, una función con retorno compuesto o permisos heredados más amplios. |
| OK | Pasó el control estático. Requiere igualmente aprobación y validación funcional. |
| INFO | Evidencia para la comparación posterior. |

La migración obtiene V8 por la firma de 18 parámetros y genera otra función mediante
reemplazos y cortes de texto. Se comprueban literalmente y en orden el nombre cualificado,
el cierre de firma de p_bboo_asignado, el comentario de ruta 1, estados_especificos_ids,
el predicado de ventas, coincidencias y totales. Un cambio de espacios puede invalidar
una ancla aunque el SQL siga siendo equivalente. La migración original no exige unicidad
en todos los cortes. El diagnóstico sí la exige y bloquea ante cualquier función previa
con uno de los tres nombres V9, incluso si tiene otra firma.

Se inspeccionan 54 columnas, siete enlaces, la PK y 19 firmas contando V8 y auxiliares.
Los campos concatenados o convertidos explícitamente a texto admiten tipos diferentes.
Se comprueban los permisos SELECT de service_role y EXECUTE efectivo por rol, incluida
la herencia, además de la ACL de PUBLIC. La exposición de V8 a clientes bloquea.
Los permisos adicionales de auxiliares se señalan para revisión sin cambiarlos.
El control de catálogo no certifica RLS, SQL dinámico interno, equivalencias de tipos
personalizados, contenido de los datos ni la semántica completa de dependencias transitivas.
Si la definición instalada difiere del motor versionado, revisar el DDL antes de decidir.

## Después de una instalación expresamente autorizada

Mantener desactivado `PGL_GESTION_BUSQUEDA_V9`. Ejecutar [03_postinstalacion.sql](03_postinstalacion.sql)
por bloques antes de medir. No ejecutar el diagnóstico previo como prueba posterior,
porque detectaría correctamente las tres funciones V9 como colisiones.

1. En A, reemplazar PEGAR_SHA256_V8 en una copia local por los 64 caracteres guardados.
   Exigir OK en la huella, el contrato y los permisos de todas las funciones.
2. En B, exigir igualdad JSONB completa para listado y búsqueda general. La comparación
   incluye orden del array, fechas, IDs, clases, totales y paginación en la misma instantánea.
3. En C, comprobar ID exacto, parcial y negativo contra operaciones BAF y PORTA y consultas
   vinculadas visibles. Se comparan el total y la primera página ordenada de 50 registros.
   Una consulta vinculada puede incrementar el total aun con una única operación.
   SIN MUESTRA, DIFERENCIA o un negativo que devuelve registros requieren investigación.

No comparar la cantidad del texto general con la igualdad por ID como criterio de equivalencia.
Si falla un control, dejar V8 activo. Ningún bloque instala, corrige o elimina funciones.

## Protocolo de rendimiento

Usar [02_rendimiento.sql](02_rendimiento.sql) y [mediciones.csv](mediciones.csv).
Ejecutar cada bloque completo una vez por ronda, del 01 al 07, durante tres rondas
secuenciales sin concurrencia. La plantilla reserva una fila por escenario y ronda.
Usar la misma instancia, rol, parámetros y condiciones de actividad. No vaciar cachés.
Registrar la primera ejecución aunque sea más lenta.

- RPC con consultas incluidas, página 1 y 50 registros. Los bloques 01 y 02 usan el
  listado sin texto. Los bloques 03, 04 y 05 usan HIST-MOVIL-009539 completo. El 06 usa
  su fragmento 009539 con p_exacta=false para comprobar una búsqueda realmente parcial.
- El 07 reproduce el SELECT id_operacion del diagnóstico versionado en ed6b797.
  No hay captura de la sentencia original de Nano para confirmar la proyección inicial.
  La PK no incluye consultas, filtros, orden ni paginación.
- Copiar Execution Time en ms y los contadores Buffers del nodo raíz del plan.
  Registrar shared hit, read, dirtied, written y temp read, written. No sumar hijos
  ni Planning. En un plan completo, los contadores omitidos por ser cero valen 0.
  Ante timeout dejar métricas vacías y registrar el incidente en observaciones.
- Calcular la mediana por escenario y métrica solo con tres ejecuciones completas.
  Comparar 02 con 01, 04 con 03 y 05 con 03. Informar 06 por separado por su distinta
  selectividad y 07 como referencia aislada. Reducción porcentual = 100 × (base − nueva) / base
  solo con base positiva. No atribuir a un índice el tiempo total de una RPC PL/pgSQL.

## Resultado de la revisión local

`node --test scripts/gestion-etapa3b.test.mjs` ejecuta el protocolo sobre PGlite efímero.
Se comprobaron la línea base sintética compatible, una dependencia ausente, ACL amplias,
pérdida de EXECUTE, anclas ausentes y duplicadas, columna ausente y tipo inesperado,
colisiones posteriores, huella válida, faltante y alterada, las comparaciones funcionales
y las 21 ejecuciones de EXPLAIN. Las fuentes auxiliares simuladas no representan el catálogo
de Nano. El estado de compatibilidad, la huella y las mediciones de Nano siguen pendientes.
