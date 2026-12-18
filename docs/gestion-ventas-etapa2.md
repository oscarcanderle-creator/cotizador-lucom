# Gestión de Ventas · Etapa 2

Base 923513c. Solo instrumentación y diagnóstico. No se aplicó SQL ni se cambió el orden de las consultas. Referencias de líneas sobre la base.

## Cómo medir

Activar PGL_PERF_GESTION=1 en el servidor con build de producción y conservar el motor V8. Buscar [PGL PERF GestionVentas]. El resumen anterior del listado se conserva. El nuevo registro por solicitud identifica listado, ficha, correcciones o dni. total_ms llega hasta el retorno previo al JSX o la respuesta GET. hitos_ms son tiempos acumulados desde el inicio. duraciones_ms mide de inicio a resolución, incluida lectura del resultado, para vistas (dos consultas), opciones, busqueda_v8 y filas_pagina (0 a 2). Pueden solaparse. operaciones_consultas no representa tiempo SQL puro y configuracion_vistas solo medía la espera residual.

llamadas muestra inicio y tiempo hasta cabeceras de cada fetch de los clientes instrumentados, sin URL, cuerpo, usuario ni filtros. solicitudes_supabase cuenta peticiones de transporte completadas, incluidos eventuales reintentos, no sentencias SQL. Las API posteriores al montaje no integran el total de la ficha. Comparar una apertura por vez con Network y hora del servidor, sin copiar datos personales. Los retornos anticipados de página no emiten resumen. Desactivar la variable al terminar.

## Evidencia y propuestas, por orden

1. Correcciones. CorreccionesVentaPanel.tsx 76–98 ejecuta un GET por montaje o cambio de operación en Gestión, Mis Ventas y Super. Tras solicitar o rechazar recarga y al resolver recarga la página (121, 176–178). En app/api/correcciones-venta/route.ts contexto, GET, tieneEstadoFinal y planesSolicitud hacen para gestor 7 llamadas (Auth, perfil, operación, solicitudes, detalle de la misma operación, productos activos e historial). Agregar 1–3 de catálogo si hay plan pendiente. Para vendedor propio no gestor se suman 1–5 de estado final y puede necesitar catálogo. Primero proponer 7 → 6 uniendo las proyecciones de operación sin exponer datos antes de autorizar. Después evaluar reutilizar productos para estado final, ahorrando otra lectura cuando aplica. Mantener comprobación fresca en POST y resolución atómica. No compartir entre usuarios ni diferir pendientes. No hay dos consumidores simultáneos por ficha. Evaluar refresco explícito del panel tras edición directa si sigue montado.
2. DNI. DocumentacionDni.tsx 59–90,121 se monta por producto no BAF en Gestión y Mis Ventas. GET en app/api/documentacion-dni/route.ts 39–193 hace Auth → perfil y producto en paralelo → operación → documentos. Para M productos son 5M llamadas. Proponer 5 por operación con productos y metadatos por lote, conservar validación de pertenencia y autorización de cada producto, excluidos eliminados. Para M=1 no ahorra viajes. Mantener actualización tras subir y firma bajo demanda. POST vuelve a leer operación para el cliente, posible ahorro de una consulta ampliando contexto. No diferir documentación visible.
3. Ficha. app/gestion-ventas/[id_operacion]/page.tsx DetalleVentaPage 514–715 hace Auth → perfil → 10 lecturas simultáneas (operación con relaciones, tres perfiles, entidades y cinco catálogos). Consulta asociada opcional añade hasta tres. Productos activos → clave y bloqueo → perfil opcional → entrega → estado o eSIM, medio y comprobante condicionales (775–1000). Multiproducto añade comprobación legacy si cambia clave → seis lecturas paralelas (detalles, gestiones, contexto e historial) → hasta dos referencias históricas → M habilitaciones PORTA/LN → tres lecturas de transferencias y destinos (1020–1160). Ejemplo sin extras con dos lecturas logísticas y una sola clave, 25 + M antes de los GET. Legacy tiene rama propia desde 1770.
   - Primero reutilizar perfiles de visualización ya leídos por admin para actores y titular del bloqueo (0–2 menos), verificando cobertura y límites de filas. No intercambiar lecturas RLS y admin para destinos BBOO. Medios y estados activos no cubren históricos inactivos.
   - Luego solapar entrega con productos tras autorizar la operación, sin ampliar el grupo de diez ni adelantar decisiones de bloqueo. Mismo número de llamadas. Medir antes de diferir historial, cuyo conteo se muestra incluso cerrado.
   - Evaluar M → 1 para M>1 con evaluar_habilitaciones_productos_moviles del listado (1033). Falta DDL en el repositorio para confirmar equivalencia. Comparar por ID, habilitado, motivo, OT, conexión full, nulos, filas ausentes, duplicadas y errores. Nunca habilitar por omisión.
4. V8. La base en 20261203013210_gestion_ventas_filtros_estados.sql 950–1072 y los parches V6–V8 distinguen ruta directa, simple y avanzada. Estado vendedor fuerza la tercera. estados_especificos_ids y responsables_ids materializan conjuntos separados antes de filtrar. gestion_ventas_estados_especificos_v1 (5–170) procesa productos, históricos, joins, agregados y evaluación lateral de habilitación para conexión full. Dos resultados no implican dos evaluaciones. Posible coste dominante, sin evidencia todavía para modificar V8. Ejecutar docs/sql/diagnostico_gestion_etapa2.sql por bloques y repetir con inclusión de consultas según rol. Revisar tiempo, buffers y temporales, sin sumar planes independientes.
5. app/layout.tsx 37–38 mantiene Agenda y WebChat. AgendaGlobal.tsx 36–68 consulta al cambiar pathname con marcador, foco, apertura, actualización y cada 60 s. El control de turno descarta respuestas antiguas, no evita peticiones. WebchatPGL.tsx 265–271 carga contactos por pathname. 330–340, 446–505 consulta conversaciones al habilitar, conciliar SUBSCRIBED y cambiar realtimeConectado. El chat abierto tiene otro efecto. Cerrado usa 10 s o 180 s conectado. Estas causas existen en producción, sin confirmar qué eventos coincidieron en la captura. Sin cambios propuestos hasta correlacionar iniciadores, foco y suscripción.

## Comparación y regresión

Chromium aislado con los dos componentes reales, StrictMode y fetch interceptado dio dos GET por componente en desarrollo y uno en producción por montaje. Esto explica la duplicación observada sin demostrar que no haya remontajes reales. No sumar 1,58–1,93 s y 1,1 s de desarrollo al tiempo del servidor. Las referencias aportadas son 2,14–2,90 s de listado en producción, 3,2–4,2 s de ficha en desarrollo y 4,508 s con filtro combinado (2,627 s en operaciones_consultas). Los ahorros anteriores son estimaciones de viajes, sin proyección de latencia.

Medir en entorno aislado con la misma compilación, rol, operación, página de 50 y filtros. Separar primera carga de cinco repeticiones secuenciales calientes, comparar mediana, rango, solicitudes y tiempo hasta disponibilidad. Cambiar una cosa por vez. Comprobar listado general, responsable solo, estado solo y ambos con y sin consultas. Comparar IDs, orden, totales y bandejas. Cubrir BAF, PORTA, LN, multiproducto, legacy, vendedor propio y ajeno, gestor, supervisor, admin y BBOO. Verificar pendientes, rechazos, resolución, edición directa, historial, documentos y acceso cruzado, estados finales, bloqueo ajeno, reapertura y navegación. Revertir cada intervención si altera resultados o empeora el tiempo de uso.

## Etapa 2B · Comparación contra ec0ee54

GET Correcciones conserva Auth → perfil activo → operación con propietario, cliente y domicilio. Tras validar acceso, solicitudes, historial y productos activos se leen en paralelo. El catálogo sigue condicionado por solicitudes y permisos. El vendedor propio reutiliza los productos para validar estados finales. POST conserva lecturas frescas. En el caso habitual del gestor se pasa de 7 a 6 solicitudes y de 7 a 4 rondas de red. Con latencias homogéneas, ahorrar tres rondas sobre 1621–1794 ms equivaldría a unos 695–769 ms. Es una estimación.

Ficha multiproducto. Tras el bloqueo principal se solapan las seis lecturas de detalle con logística (siete en paralelo, frente a diez del bloque inicial). La comprobación legacy sigue condicionando las transferencias. Las tres lecturas de transferencias y destinos se solapan con las habilitaciones individuales. Se conserva la consulta administrativa de destinos BBOO porque el selector inicial usa RLS. No se reutilizan perfiles para tomar decisiones de permisos. Titular del bloqueo, actores y medios se resuelven con datos de la misma solicitud o se consultan si faltan. El historial incluye medios inactivos sin habilitarlos para nuevas selecciones.

En pruebas sintéticas con bloqueo, historial y entrega con medio, contando Auth, BAF pasó de 28 a 24 y PORTA/LN de 29 a 25. Con referencias ausentes fueron 28 a 27 y 29 a 28. El árbol React serializado y el JSON del GET coincidieron frente a la base en los seis escenarios. No extrapolar esos totales a las fichas del iMac. Comparar total_ms y duraciones_ms de detalles_gestiones_historial, habilitaciones y transferencias. Los hitos acumulados de 2A incluyen ahora trabajo simultáneo. Revisar especialmente picos de concurrencia en ventas con varias líneas. Las lecturas HTTP independientes no garantizan una instantánea transaccional.

Listado sin cambios funcionales. En app/gestion-ventas/page.tsx, relaciones devuelve productos activos (1010–1039) y sus IDs móviles son necesarios para habilitaciones. La RPC eSIM (942) solo necesita IDs de operaciones. El constructor PostgREST es diferido hasta el await (1492), posterior a habilitaciones (1407). La aplicación de eSIM requiere conocer las entregas físicas para no sobrescribirlas. La consulta final gestion_ventas_ultima_gestion_v1 (2227–2242), antes sin etiqueta, solo necesita la columna visible y los IDs de operaciones en lotes de 200. Puede evaluarse adelantar ambas lecturas tras disponer de los IDs, respetando los filtros y midiendo concurrencia. Confirmar la etiqueta en la próxima captura, pues “otra” no identifica retrospectivamente una URL. También se etiquetan tipos_consulta y estados_consulta.

## Etapa 2C · Listado frente a 8580015

Antes, tras validar el acceso, las filas y la configuración, el listado construía la RPC eSIM.
El cliente PostgREST difería el envío hasta el `await` posterior a las entregas físicas.
Última gestión comenzaba después de resolver las opciones globales.

Ahora, con esos mismos requisitos cumplidos, se inicia la lectura de eSIM mediante
`Promise.resolve` y la de última gestión mediante una función asíncrona. Ambas pueden
solaparse con entregas, relaciones y catálogos. Se conserva la instrumentación de 2A.
Cada consumidor espera su promesa en la posición original, con la misma prioridad de errores.
La entrega física sigue prevaleciendo. Un fallo de otra lectura puede encontrar ya iniciadas
RPC que antes no se habrían alcanzado. No se reintentan ni se duplican al esperarlas.

Para N operaciones se mantiene una solicitud eSIM si N > 0. Con la columna visible se suman
ceil(U / 200) para U identificadores únicos de última gestión. Sus lotes son secuenciales
y se detienen ante el primer error. La búsqueda logística legacy con IDs nulos es independiente
de la lectura por página y queda intacta.

### Verificación local

Ejecutar `node --test scripts/gestion-etapa2c.test.mjs`. El simulador consume consultas
diferidas y retiene respuestas para comprobar dependencias sin depender de tiempos de reloj.
Comparación adicional de la página contra 8580015 con las mismas entradas sintéticas,
incluyendo autenticación y perfil en el conteo. Coincidieron el JSX serializado y las
llamadas registradas, independientemente de su orden de inicio.

| Caso | Antes | Después |
| --- | ---: | ---: |
| V8, cuatro operaciones con BAF, PORTA, Línea Nueva y multiproducto | 21 | 21 |
| Misma página sin última gestión visible | 20 | 20 |
| V8 sin filas | 14 | 14 |
| Legacy con cuatro operaciones | 19 | 19 |
| Legacy con 401 identificadores | 25 | 25 |

En el escenario mixto se simularon 60 ms para relaciones, 40 ms para eSIM y 30 ms para
última gestión. En siete ejecuciones por versión, tras una de calentamiento y alternando
el orden, la mediana local hasta el retorno de la página pasó de 136 ms (135–146) a
66 ms (65–67). Los 70 ms corresponden a esas demoras artificiales. El ahorro real depende
de la latencia, las opciones pendientes y la contención. Para medirlo, comparar el registro
de 2A en condiciones equivalentes, revisando inicios de las RPC, total_ms y solicitudes_supabase.
