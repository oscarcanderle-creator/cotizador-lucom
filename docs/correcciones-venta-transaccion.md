# Propuesta de guardado atómico de correcciones

Estado pendiente de aprobación. Este documento no instala funciones ni cambia el esquema.

## Alcance y riesgo actual

Cada llamada REST a Supabase tiene su propia transacción. En el POST de
`app/api/gestion/datos-venta/route.ts` el cliente, el domicilio, los productos,
los detalles y cada fila de `historial_correcciones_venta` se escriben por separado.
Una excepción posterior puede dejar cambios confirmados sin auditoría completa.
La relectura del editor detecta diferencias visibles, pero no garantiza atomicidad.

El PATCH de `app/api/correcciones-venta/route.ts` resuelve un campo de una
solicitud. Si falla el historial intenta restaurar el valor anterior sin comprobar
el resultado de la compensación. Esa escritura puede sobrescribir otra edición.
Si falla el cierre de la solicitud o el filtro PENDIENTE afecta cero filas,
pueden quedar el cambio y su historial con la solicitud abierta o ya resuelta
por otra persona. El rechazo de una solicitud también debe comprobar que la
transición afectó exactamente una fila.

## Diseño propuesto

1. Exponer dos RPC específicas, una para corrección directa con token de gestión
   y otra para resolver una solicitud por ID. Compartir una función interna de
   aplicación de cambios y auditoría en un esquema privado. Cada petición
   invoca una sola RPC. El guardado de gestión permanece independiente.
2. Usar el JWT autenticado y obtener el actor con `auth.uid()`. Revocar ejecución
   pública y anónima, restringir privilegios y fijar el search_path. Si se
   requieren privilegios elevados, usar propietario de privilegios mínimos y
   nombres de esquema explícitos. Revalidar dentro de la RPC las reglas de
   cada ruta, perfil activo, permisos, pertenencia y estado. En edición directa
   comprobar el bloqueo vigente y las restricciones por Venta Validada.
   En la otra ruta derivar el campo desde la solicitud pendiente, respetando su
   alcance de un solo campo y sus permisos actuales.
3. Bloquear con FOR UPDATE en orden estable la operación, solicitud si existe,
   bloqueo aplicable, cliente, domicilio, productos ordenados por ID, detalles
   y gestiones afectadas. Coordinar el orden con las RPC de gestión existentes.
   Comparar los valores originales esperados con las filas bloqueadas para
   detectar ediciones simultáneas, incluso en clientes compartidos. Si difieren,
   devolver conflicto y conservar el borrador.
4. Aceptar solo campos de una lista explícita y usar sentencias estáticas.
   Revalidar tipo de servicio, segmento, origen, disponibilidad, SIM y FWA.
   Bloquear en lectura las referencias comerciales necesarias. Calcular los
   importes desde el producto elegido en el servidor únicamente si cambia
   el producto. Conservar los valores omitidos y las referencias históricas.
5. Usar UPDATE RETURNING y exigir exactamente una fila por destino esperado.
   Comparar con IS DISTINCT FROM y registrar por campo sus valores anterior
   y persistido, operación, producto, actor, motivo y solicitud. Resolver la
   solicitud con estado PENDIENTE y verificar RETURNING. Todo error debe
   propagarse como excepción y revertir la llamada completa.
6. Asociar una clave de idempotencia al actor, operación y contenido del intento
   para recuperar el resultado de un reintento tras una desconexión. Registrar
   esa clave y el resultado dentro de la misma transacción. Rechazar su uso con
   otro contenido. Devolver valores confirmados y cantidad de cambios. Mantener
   la verificación posterior de la ficha y distinguir rechazo de respuesta incierta.

## Validación antes del despliegue

Probar en PostgreSQL aislado con datos sintéticos ambas rutas y ambos roles
autorizados y no autorizados. Forzar un fallo después de cada escritura,
incluidos el historial intermedio y el cierre de solicitud. Comparar antes y
después todas las filas afectadas y exigir cero cambios en cada rechazo.
Probar dos resoluciones concurrentes, cliente compartido, bloqueo vencido,
validación simultánea, catálogo modificado y reintento tras pérdida de respuesta.
Verificar un único historial por cambio efectivo y ninguna recotización de PRE/POS.
Revisar permisos y pruebas con los responsables antes de aprobar cualquier
migración. Activar ambas rutas únicamente con las RPC instaladas y verificadas.
