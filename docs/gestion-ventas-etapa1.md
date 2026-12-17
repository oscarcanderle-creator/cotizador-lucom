# Gestión de Ventas · Etapa 1

Base 7acacd7. Candidata para revisión. No ejecutar en producción sin aprobación.

## Opciones

La llamada en app/gestion-ventas/page.tsx (275–281, 379–383, 1845–1859)
usa el cliente administrativo y p_incluir_consultas. Solo el vendedor gestor
envía true. El contrato de salida son cinco listas de texto. El repositorio
no contiene el DDL de la RPC. Confirmar en el proyecto destino su cuerpo,
firma, seguridad, permisos y proconfig con docs/sql/diagnostico_opciones_gestion.sql.
La prueba local usa una función sintética, con permisos restringidos y search_path propio.

En los diagnósticos recibidos con 2184 kB hubo 855 bloques temporales leídos
y 171 escritos. Desde 4 MB desaparecieron, con 4459 accesos compartidos.
8 MB dio 219 y 130 ms aproximadamente. 16 MB dio 130 ms una vez. Las rondas
no controlan el calentamiento de caché. 8 MB ofrece margen, sin evidencia
de una ventaja estable de 16 MB. Comparar también 4 MB bajo concurrencia en réplica.

work_mem no reserva un bloque fijo. Para un proceso sin paralelismo, un ordenamiento
puede usar alrededor de 8 MiB y un hash 16 MiB con multiplicador 2.
Si coinciden ambos, estimar 24 MiB por ejecución, 120 MiB para 5, 240 para 10
y 480 para 20. Con un trabajador adicional y nodos privados duplicados podría
duplicarse el escenario. No son límites totales ni una predicción del plan real.
Considerar otros nodos, consultas anidadas, memoria de procesos, conexiones y sistema.
60 conexiones no implican 60 ejecuciones. effective_cache_size es una estimación
del planificador. Revisar RAM libre, temporales y p95 antes de aprobar.

## Comparación y reversión

1. Guardar bloque 1 del diagnóstico. Comprobar una única firma boolean con nombre
   p_incluir_consultas, retorno escalar json/jsonb, cuerpo de lectura y ausencia de
   work_mem propio. Si difiere detenerse. La migración rechaza overrides incluso de 8 MB.
2. En copia estable ejecutar bloques 2 y 3 antes y después de la migración
   20261218100000_gestion_ventas_opciones_work_mem.sql. Misma identidad y datos.
   No incluir el tiempo de generar huellas en el benchmark. Comparar diez filas,
   cantidades, huellas, propiedad, ACL, argumentos, seguridad y cuerpo. Solo proconfig
   y la cláusula SET en el DDL deben cambiar. Investigar cualquier diferencia de orden.
   El bloque 2 detecta listas ausentes por cantidad nula.
3. Medir individualmente en réplica con el mismo calentamiento y orden alternado.
   Separar primera ejecución. Registrar mediana, p95, buffers y temporales.
   Comprobar por UI ADMIN, SUPERVISOR y BBOO (false), VENDEDOR gestor (true).
   El booleano no simula permisos. Controlar bandejas y opciones por cada sesión.
   Bloque 4 para ambos booleanos, sin filtro, DNI parcial, teléfono, SDS, texto,
   páginas 1 y 100 y orden vacío/asc/desc por separado. Comparar total y secuencia
   de identificadores en la aplicación. Opciones no recibe filtros del listado.
4. Si hay diferencias, presión de memoria o regresión, verificar que el único cambio
   desde el diagnóstico original siga siendo work_mem=8MB. Tras esa comprobación
   y solo para esta instalación aprobada, revertir en una transacción.

```sql
BEGIN;
ALTER FUNCTION public.gestion_ventas_opciones_v1(boolean) RESET work_mem;
COMMIT;
```

Repetir bloques 1–3. RESET devuelve la herencia original incluso si cambió la memoria
de sesión. No usar RESET ALL ni fijar 2184 kB. El registro rpc_v8 es independiente.

## Última gestión · solo diagnóstico

En supabase/migrations, 20261203013210 (1311–1417) cuenta coincidencias y pagina.
20261203180000 (244–309) agrega ultimas materializada antes de LIMIT, con todos
los IDs de venta coincidentes al ordenar y un array vacío en el caso básico.
20261211010000 y 20261211190000 amplían filtros. La función de 20261203150000
(35–70) recorre productos de esas operaciones, busca por LATERAL el último evento
admitido por producto y agrupa por MAX. El índice (producto_operacion_id, fecha_hora DESC)
facilita el primer evento, pero tipo_accion y rol_actor pueden descartar entradas.
No agregar filtros de activo ni alterar criterios de auditoría.

91388 / 1626 = 56,2. Los 89762 accesos adicionales equivaldrían a 4,94 por producto
si participaran los 18162. No son páginas distintas ni lecturas físicas comprobadas.
El LATERAL es una hipótesis fuerte. Verificar loops, buffers, filas descartadas y
estimaciones en el bloque 5 (aproximación de todo el universo). En réplica contrastar
con el subconjunto real de coincidencias y la definición instalada.
La agregación JSON repite el orden para la página, no necesariamente la búsqueda
de eventos. El JSON proyecta id, registro y fecha_ingreso. Si se muestra la columna,
page.tsx:2225–2243 vuelve a consultar fechas en lotes de 200 tras la búsqueda.
Esa llamada adicional no explica los buffers del EXPLAIN aislado de V8.

Primero evaluar devolver la fecha ya calculada para la página ordenada. Conservar
el cálculo por página sin orden, los nulos y desempates. Después comparar en réplica
LATERAL frente a agregación por conjunto para filtros amplios y selectivos.
No se cambian V8, índices, guardado ni roles en esta etapa.
