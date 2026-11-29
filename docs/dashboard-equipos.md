# PGL — Dashboard de Equipos y optimización comercial

Fecha: 29/11/2026. Rama de desarrollo: feature/dashboard-equipos.

## Arquitectura
- DashboardClient.tsx comparte diseño, temas y períodos con la vista comercial original. L1 conserva su vista; vendedores de otras siglas y rol TERRENO utilizan la vista de equipo según su perfil.
- /api/dashboard/equipo deriva la sigla del vendedor autenticado, no de la URL. Devuelve agregados, composición, ranking y evolutivos individuales, sin datos personales de clientes.
- Maestro /admin/grupos-comerciales: ADMIN administra sigla inmutable, nombre y activo. La pertenencia se deriva de profiles.vendedor; el catálogo no concede permisos.
- Los equipos no consultan PDV. CALL/PGL y PDV mantienen fuentes independientes. Las consultas comerciales se ejecutan únicamente en su vista activa; se cancelan al cambiar de vista o período. Sin caché adicional.

## Indicadores
Equipo: BAF ingresadas por fecha_hora; cargadas por fecha_gestion con CARGADO y SDS; finalizadas/canceladas por fecha_cierre y estado Claro. ASIGNADA del período por fecha_gestion y backlog actual sin corte temporal. 2PLAY/3PLAY por sufijo FAE/TAE, AÑADIR TV separado. Productos activos.
PORTA ingresadas y activadas (ACTIVA_NRO_PORTADO, fecha_porta); LN ingresadas y activadas (LINEA_NUEVA_ACTIVA y variante S_LEGAJO, fecha_carga_stl). FWA separado. Total móvil excluye FWA. Planes normalizados en GB.
Ranking de cancelaciones por cantidad y ratio canceladas/cargadas del período; no es tasa de cohorte. Sin base si no hay cargadas. Vendedores activos sin ventas incluidos; identificadores históricos normalizados quitando correo final. Fechas Argentina.
Las vistas comerciales originales conservan sus propias reglas (planes móviles CARGADO STL; BAF comercial sin filtro de producto activo). Gestión BAF usa reporte_fija y dashboard_baf_historico, no el circuito de equipos.

## SQL y seguridad
Respaldo: sql/dashboard_equipos_v1.sql. Seis funciones extraídas de pg_get_functiondef, SECURITY INVOKER, STABLE, search_path public/pg_temp. EXECUTE reservado a service_role y propietario postgres en la instalación verificada. APIs validan sesión, rol y alcance antes de invocar RPC. BAF y equipo paginan resultados agregados. Cuatro índices btree sobre fechas de gestión/cierre BAF y porta/carga STL móvil.
Dependencias: operaciones, operacion_productos, gestion_producto_baf, gestion_producto_movil, operacion_producto_baf, operacion_producto_movil, estados_baf, estados_bboo, profiles, reporte_fija, dashboard_baf_historico; roles Supabase existentes.
El SQL es respaldo de esta etapa, no una instalación completa de PGL. No ejecutar nuevamente en la base operativa sin revisión. CREATE TABLE/INDEX IF NOT EXISTS no verifica equivalencia de objetos existentes. Los nueve grupos iniciales se insertan sin sobrescribir existentes; timestamps se generan al restaurar. No es un backup de datos transaccionales. Revisar propietario y permisos efectivos en destino. No se ha ensayado restauración independiente.

## Rendimiento observado en localhost
| Consulta | Antes | Después |
|---|---:|---:|
| Ranking propias octubre | 35 s | 1.038 s |
| Ranking referidas octubre | 75 s | 1.863 s |
| Planes móviles | 42 s | 0.684 s |
| Equipo LT octubre | 30.1 s | 2.3 s |
| Gestión BAF octubre | 2.4 s | 0.697 s |

Mediciones observadas, no benchmark controlado; concurrencia y rangos pueden variar. Gestión de Ventas filtrada N1 MACARENA: 0.683 s, sin comparación previa equivalente.

## Validaciones
- ADMIN, L1, LT, N1 y C1: pruebas funcionales reportadas correctas. C1 sin cargadas en octubre conserva cierres de otros períodos.
- N1 octubre: 26 BAF ingresadas, 9 cargadas, 2 finalizadas, 1 PORTA activa. LT octubre: 302 ingresadas, 372 cargadas, 268 finalizadas, 81 canceladas, 13 PORTA activas y 19 LN activas.
- API equipo rechaza L1 y ADMIN; N1 rechaza las cuatro APIs PDV y gestión/gestión-baf. Manipulación grupo=LT&sigla=LT con sesión N1 devuelve exclusivamente N1.
- Permisos de seis RPC e índices comprobados en catálogo SQL. Pruebas no exhaustivas para todos los períodos, roles y casos FWA; verificar rangos extensos de planes móviles por límite de filas RPC.
- Cambio de vistas reportado rápido y correcto por usuario; no se conservaron logs de red de esa última prueba.
- Componente DashboardEquipoClient.tsx eliminado tras git grep sin referencias externas (2f5ff9b).
- TypeScript y Next.js 16.4.2 build correctos, 93/93 páginas, en 2f5ff9b. Respaldo local .backup sin seguimiento, no incluir.
- Pendiente integración autorizada en main y verificación Vercel. No se ha publicado código de esta rama en producción; objetos SQL ya instalados en Supabase.
