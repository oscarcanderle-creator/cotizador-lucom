-- PELIGRO. LIMPIEZA DEFINITIVA E IRREVERSIBLE UNA VEZ CONFIRMADO EL COMMIT.
-- Elimina los datos de las 43 tablas operativas y las notificaciones vinculadas.
-- Verificar destino y respaldo recuperable. Mantener suspendidas las escrituras
-- de la aplicación y los procesos automáticos, incluso al liberar los bloqueos.
-- Cerrar sesiones de edición (renuevan bloqueos cada minuto) y revisar tareas
-- programadas, importadores y escrituras en espera que podrían continuar tras el COMMIT.
-- Ejecutar el archivo completo una sola vez en una sesión sin transacción abierta.
-- Para simular la operación usar ensayo-limpieza.sql.
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
-- Fallar si RLS ocultaría filas al rol que ejecuta la limpieza.
SET LOCAL row_security = off;
SET LOCAL client_min_messages = notice;

-- Bloquear antes del DO y de la primera instantánea de REPEATABLE READ.
-- Impide escrituras concurrentes hasta el fin de la transacción y permite lecturas.
-- La lista debe coincidir con los destinos de DELETE, incluida la limpieza parcial.
LOCK TABLE
 public.notificaciones,
 public.agenda_gestion_historial,
 public.agenda_gestion,
 public.evidencias_entrega,
 public.gestion_entrega_impresiones,
 public.gestion_entrega_items,
 public.historial_reasignaciones_entrega,
 public.lote_despacho_gestiones,
 public.lotes_despacho,
 public.gestiones_entrega,
 public.historial_consultas,
 public.historial_estados_consultas,
 public.historial_pedidos,
 public.historial_estados_pedidos,
 public.historial_correcciones_venta,
 public.solicitudes_correccion_venta,
 public.historial_estados_producto,
 public.historial_producto,
 public.transferencias_bboo_producto,
 public.transferencias_gestion_producto,
 public.documentos_producto_movil,
 public.historial_estados_operacion,
 public.historial_operacion,
 public.historial_bloqueos_gestion,
 public.bloqueos_gestion,
 public.operacion_contexto_comercial,
 public.gestion_producto_baf,
 public.gestion_producto_movil,
 public.operacion_producto_baf,
 public.operacion_producto_movil,
 public.gestion_baf,
 public.gestion_porta,
 public.operaciones_baf,
 public.operaciones_porta,
 public.operaciones_factibilidad,
 public.consultas,
 public.pedidos,
 public.migracion_historica_registros,
 public.migracion_historica_lotes,
 public.operacion_productos,
 public.operaciones,
 public.cliente_servicios,
 public.domicilios,
 public.clientes
 IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
 tablas text[] := ARRAY['agenda_gestion_historial',
'agenda_gestion',
'evidencias_entrega',
'gestion_entrega_impresiones',
'gestion_entrega_items',
'historial_reasignaciones_entrega',
'lote_despacho_gestiones',
'lotes_despacho',
'gestiones_entrega',
'historial_consultas',
'historial_estados_consultas',
'historial_pedidos',
'historial_estados_pedidos',
'historial_correcciones_venta',
'solicitudes_correccion_venta',
'historial_estados_producto',
'historial_producto',
'transferencias_bboo_producto',
'transferencias_gestion_producto',
'documentos_producto_movil',
'historial_estados_operacion',
'historial_operacion',
'historial_bloqueos_gestion',
'bloqueos_gestion',
'operacion_contexto_comercial',
'gestion_producto_baf',
'gestion_producto_movil',
'operacion_producto_baf',
'operacion_producto_movil',
'gestion_baf',
'gestion_porta',
'operaciones_baf',
'operaciones_porta',
'operaciones_factibilidad',
'consultas',
'pedidos',
'migracion_historica_registros',
'migracion_historica_lotes',
'operacion_productos',
'operaciones',
'cliente_servicios',
'domicilios',
'clientes'];
 t text;
 -- Conteos del informe aprobado. NULL indica un dato pendiente y bloquea la limpieza.
 -- Nunca sustituir un faltante por cero ni por el conteo de la propia ejecución.
 aprobados CONSTANT jsonb := '{
   "public.agenda_gestion_historial": null,
   "public.agenda_gestion": null,
   "public.evidencias_entrega": null,
   "public.gestion_entrega_impresiones": null,
   "public.gestion_entrega_items": null,
   "public.historial_reasignaciones_entrega": null,
   "public.lote_despacho_gestiones": null,
   "public.lotes_despacho": null,
   "public.gestiones_entrega": null,
   "public.historial_consultas": null,
   "public.historial_estados_consultas": null,
   "public.historial_pedidos": null,
   "public.historial_estados_pedidos": null,
   "public.historial_correcciones_venta": null,
   "public.solicitudes_correccion_venta": null,
   "public.historial_estados_producto": null,
   "public.historial_producto": null,
   "public.transferencias_bboo_producto": null,
   "public.transferencias_gestion_producto": null,
   "public.documentos_producto_movil": null,
   "public.historial_estados_operacion": null,
   "public.historial_operacion": null,
   "public.historial_bloqueos_gestion": null,
   "public.bloqueos_gestion": null,
   "public.operacion_contexto_comercial": null,
   "public.gestion_producto_baf": 6240,
   "public.gestion_producto_movil": 6139,
   "public.operacion_producto_baf": null,
   "public.operacion_producto_movil": null,
   "public.gestion_baf": null,
   "public.gestion_porta": null,
   "public.operaciones_baf": null,
   "public.operaciones_porta": null,
   "public.operaciones_factibilidad": null,
   "public.consultas": null,
   "public.pedidos": null,
   "public.migracion_historica_registros": 12045,
   "public.migracion_historica_lotes": null,
   "public.operacion_productos": 12379,
   "public.operaciones": 12369,
   "public.cliente_servicios": null,
   "public.domicilios": null,
   "public.clientes": 8984
 }'::jsonb;
 diferencias text;
 v_conteo bigint;
 dependencia record;
 fila record;
 fase integer;
 filtro text;
 v_huella bytea;
BEGIN
 -- Crear y consumir la tabla temporal dentro del mismo bloque.
 CREATE TEMP TABLE auditoria_preservacion (
  tabla text PRIMARY KEY,
  eliminar boolean NOT NULL DEFAULT false,
  registros_anteriores bigint NOT NULL,
  esperados bigint NOT NULL,
  huella_esperada bytea,
  registros_posteriores bigint,
  resultado text
 ) ON COMMIT DROP;

 -- Registrar los destinos en el orden aprobado. El primer conteo exige que existan.
 FOREACH t IN ARRAY tablas LOOP
   INSERT INTO pg_temp.auditoria_preservacion (tabla, registros_anteriores, esperados, eliminar)
   VALUES (format('public.%I', t), 0, 0, true);
 END LOOP;

 -- Sólo se admite la FK de notificaciones que corresponde al DELETE explícito.
 SELECT c.conrelid::regclass AS origen, c.confrelid::regclass AS destino, c.conname
 INTO dependencia
 FROM pg_constraint c
 WHERE c.contype = 'f'
   AND c.confrelid IN (SELECT tabla::regclass FROM pg_temp.auditoria_preservacion)
   AND c.conrelid NOT IN (SELECT tabla::regclass FROM pg_temp.auditoria_preservacion)
   AND NOT (
     c.conrelid = 'public.notificaciones'::regclass
     AND c.confrelid = 'public.operaciones'::regclass
     AND c.conkey = ARRAY[(SELECT attnum FROM pg_attribute
                           WHERE attrelid = c.conrelid AND attname = 'operacion_id')]
     AND c.confkey = ARRAY[(SELECT attnum FROM pg_attribute
                            WHERE attrelid = c.confrelid AND attname = 'id_operacion')]
   );
 IF FOUND THEN
   RAISE EXCEPTION 'Dependencia externa en % hacia % (FK %)',
     dependencia.origen, dependencia.destino, dependencia.conname;
 END IF;

 -- Incluir particiones físicas y raíces particionadas, excluir vistas y tablas externas.
 INSERT INTO pg_temp.auditoria_preservacion (tabla, registros_anteriores, esperados)
 SELECT format('public.%I', relname), 0, 0
 FROM pg_class
 WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
   AND relname::text <> ALL(tablas)
 UNION ALL SELECT 'auth.users', 0, 0;

 FOR fase IN 1..2 LOOP
   IF fase = 2 THEN
      -- Los bloqueos siguen activos. Comparar los 43 conteos exactos de la fase 1
      -- contra el informe independiente antes de borrar incluso las notificaciones.
      SELECT string_agg(format('%s (aprobado %s, encontrado %s)', a.tabla,
                               coalesce(aprobados ->> a.tabla, 'FALTANTE'),
                               a.registros_anteriores), ', ' ORDER BY a.tabla)
      INTO diferencias
      FROM pg_temp.auditoria_preservacion AS a
      WHERE a.eliminar
        AND (aprobados -> a.tabla) IS DISTINCT FROM to_jsonb(a.registros_anteriores);

      IF diferencias IS NOT NULL THEN
        RAISE EXCEPTION 'Limpieza cancelada por conteos iniciales: %', diferencias;
      END IF;

      DELETE FROM public.notificaciones WHERE operacion_id IN (SELECT id_operacion FROM public.operaciones);
      FOREACH t IN ARRAY tablas LOOP
        EXECUTE format('DELETE FROM public.%I',t);
        GET DIAGNOSTICS v_conteo = ROW_COUNT;
        RAISE NOTICE '%: % eliminados, pendientes de confirmación',t,v_conteo;
      END LOOP;
     SET CONSTRAINTS ALL IMMEDIATE;
   END IF;

   FOR fila IN SELECT * FROM pg_temp.auditoria_preservacion ORDER BY tabla LOOP
     IF fila.eliminar THEN
       EXECUTE format('SELECT count(*) FROM %s', fila.tabla) INTO v_conteo;
       v_huella := NULL;
     ELSE
       -- En notificaciones, ambos conteos informan sólo las filas protegidas.
       -- NOT EXISTS preserva también las notificaciones con operacion_id nulo.
       filtro := CASE WHEN fase = 1 AND fila.tabla = 'public.notificaciones'
         THEN 'NOT EXISTS (SELECT FROM public.operaciones o WHERE o.id_operacion = r.operacion_id)'
         ELSE 'true' END;
       -- SHA-256 sobre hashes binarios de longitud fija, ordenados y con duplicados.
       -- La representación de registro conserva NULL y el texto original de columnas JSON.
       EXECUTE format($sql$
         SELECT count(*), sha256(coalesce(string_agg(h, ''::bytea ORDER BY h), ''::bytea))
         FROM (
           SELECT sha256(convert_to((r.*)::text, 'UTF8')) AS h
           FROM %s AS r WHERE %s
         ) AS hashes
       $sql$, fila.tabla, filtro) INTO v_conteo, v_huella;
     END IF;

     IF fase = 1 THEN
       UPDATE pg_temp.auditoria_preservacion AS a
       SET registros_anteriores = v_conteo,
           esperados = CASE WHEN fila.eliminar THEN 0 ELSE v_conteo END,
           huella_esperada = v_huella
       WHERE a.tabla = fila.tabla;
     ELSE
       IF v_conteo <> fila.esperados OR v_huella IS DISTINCT FROM fila.huella_esperada THEN
         RAISE EXCEPTION 'Diferencia no autorizada en % (esperados %, posteriores %, huella distinta %)',
           fila.tabla, fila.esperados, v_conteo, v_huella IS DISTINCT FROM fila.huella_esperada;
       END IF;
       UPDATE pg_temp.auditoria_preservacion AS a
       SET registros_posteriores = v_conteo, resultado = CASE
         WHEN v_huella IS NULL THEN 'OK - vacía'
         WHEN fila.tabla = 'public.notificaciones' THEN 'OK - restantes preservadas'
         ELSE 'OK - preservada' END
       WHERE a.tabla = fila.tabla;
     END IF;
   END LOOP;
 END LOOP;

 -- Publicar sólo tras validar todas las tablas. Los avisos dependen del cliente.
 FOR fila IN SELECT tabla, registros_anteriores, registros_posteriores, resultado
             FROM pg_temp.auditoria_preservacion ORDER BY tabla LOOP
   RAISE NOTICE 'AUDITORÍA | % | antes % | después % | %',
     fila.tabla, fila.registros_anteriores, fila.registros_posteriores, fila.resultado;
 END LOOP;

 -- Pasar únicamente el informe al SELECT del editor, con alcance transaccional.
 PERFORM set_config('pgl.informe_limpieza', (
   SELECT jsonb_agg(to_jsonb(informe))::text
   FROM (
     SELECT tabla, registros_anteriores, registros_posteriores, resultado
     FROM pg_temp.auditoria_preservacion
   ) AS informe
 ), true);
END $$;

-- Último resultado con filas en SQL Editor. Ejecutar siempre el script completo.
SELECT *
FROM jsonb_to_recordset(current_setting('pgl.informe_limpieza')::jsonb)
  AS informe(tabla text, registros_anteriores bigint, registros_posteriores bigint, resultado text)
ORDER BY tabla;

-- Cualquier excepción previa aborta la transacción. El COMMIT es irreversible.
COMMIT;
