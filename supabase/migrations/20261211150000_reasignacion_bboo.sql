BEGIN;
CREATE TABLE public.transferencias_bboo_producto (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 producto_operacion_id bigint NOT NULL REFERENCES public.operacion_productos(id),
 bboo_anterior_id uuid NOT NULL REFERENCES public.profiles(id),
 bboo_nuevo_id uuid NOT NULL REFERENCES public.profiles(id),
 usuario_id uuid NOT NULL REFERENCES public.profiles(id),
 motivo text NOT NULL CHECK(length(btrim(motivo)) BETWEEN 1 AND 500),
 fecha_hora timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.transferencias_bboo_producto(producto_operacion_id,id);
ALTER TABLE public.transferencias_bboo_producto ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.transferencias_bboo_producto FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.transferir_bboo_producto(p_producto_operacion_id bigint,p_responsable_nuevo_id uuid,p_motivo text,p_recurso_clave text,p_responsable_anterior_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 actor uuid:=auth.uid(); rol_actor text; clave text; grupo text;
 g public.gestion_producto_movil%ROWTYPE;
 a public.agenda_gestion%ROWTYPE; nuevo public.agenda_gestion%ROWTYPE;
BEGIN
 SELECT rol INTO rol_actor FROM public.profiles WHERE id=actor AND activo;
 IF rol_actor IS NULL OR rol_actor NOT IN ('SUPERVISOR','BBOO') THEN RAISE EXCEPTION 'Sin permiso de reasignación BBOO'; END IF;
 IF length(btrim(coalesce(p_motivo,''))) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Motivo obligatorio'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_responsable_nuevo_id AND activo AND rol='BBOO') THEN RAISE EXCEPTION 'Seleccioná un BBOO activo'; END IF;
 SELECT operacion_id INTO clave FROM public.operacion_productos WHERE id=p_producto_operacion_id AND activo AND tipo_producto IN ('PORTA','LINEA_NUEVA');
 IF clave IS NULL OR clave IS DISTINCT FROM p_recurso_clave THEN RAISE EXCEPTION 'Producto inválido'; END IF;
 SELECT nullif(btrim(grupo_operacion),'') INTO grupo FROM public.operaciones WHERE id_operacion=clave AND upper(btrim(tipo))='PORTA';
 PERFORM pg_advisory_xact_lock(hashtextextended('VENTA:'||clave,0));
 IF grupo IS NOT NULL AND grupo<>clave THEN PERFORM pg_advisory_xact_lock(hashtextextended('VENTA:'||grupo,0)); END IF;
 IF EXISTS(SELECT 1 FROM public.bloqueos_gestion WHERE tipo_recurso='VENTA' AND recurso_clave IN (clave,grupo) AND vence_en>clock_timestamp()) THEN RAISE EXCEPTION 'Cerrá la sesión de edición antes de reasignar'; END IF;
 PERFORM 1 FROM public.operacion_productos WHERE id=p_producto_operacion_id AND activo FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Producto no disponible'; END IF;
 SELECT * INTO g FROM public.gestion_producto_movil WHERE producto_operacion_id=p_producto_operacion_id FOR UPDATE;
 IF NOT FOUND OR g.bboo_id IS NULL OR g.bboo_id IS DISTINCT FROM p_responsable_anterior_id OR g.bboo_id=p_responsable_nuevo_id THEN RAISE EXCEPTION 'Asignación inválida o modificada'; END IF;
 IF rol_actor='BBOO' AND g.bboo_id<>actor THEN RAISE EXCEPTION 'Solo el BBOO asignado puede transferir'; END IF;
 IF EXISTS(SELECT 1 FROM public.estados_bboo WHERE id=g.estado_bboo_id AND codigo IN ('ACTIVA_NRO_PORTADO','LINEA_NUEVA_ACTIVA','CANCELADO','FWA_CARGADO')) OR EXISTS(SELECT 1 FROM public.historial_estados_producto h JOIN public.estados_bboo e ON h.estado_nuevo=e.id::text OR replace(upper(btrim(h.estado_nuevo)),' ','_')=e.codigo WHERE h.producto_operacion_id=p_producto_operacion_id AND h.tipo_estado='BBOO' AND e.codigo IN ('ACTIVA_NRO_PORTADO','LINEA_NUEVA_ACTIVA','CANCELADO','FWA_CARGADO')) THEN RAISE EXCEPTION 'La gestión BBOO alcanzó un estado final'; END IF;
 PERFORM set_config('pgl.transferencia_bboo_autorizada','si',true);
 UPDATE public.gestion_producto_movil SET bboo_id=p_responsable_nuevo_id,updated_at=clock_timestamp(),updated_by=actor WHERE producto_operacion_id=p_producto_operacion_id;
 PERFORM set_config('pgl.transferencia_bboo_autorizada','no',true);
 INSERT INTO public.transferencias_bboo_producto(producto_operacion_id,bboo_anterior_id,bboo_nuevo_id,usuario_id,motivo) VALUES(p_producto_operacion_id,g.bboo_id,p_responsable_nuevo_id,actor,btrim(p_motivo));
 INSERT INTO public.historial_producto(producto_operacion_id,tipo_accion,campo,etiqueta,valor_anterior,valor_nuevo,usuario_id,rol_actor,observacion) VALUES(p_producto_operacion_id,'MODIFICACION','bboo_id','Reasignación BBOO',g.bboo_id::text,p_responsable_nuevo_id::text,actor,rol_actor,btrim(p_motivo));
 FOR a IN SELECT * FROM public.agenda_gestion WHERE producto_operacion_id=p_producto_operacion_id AND circuito='BBOO' AND estado='PENDIENTE' AND asignado_a=g.bboo_id ORDER BY id FOR UPDATE LOOP
 UPDATE public.agenda_gestion SET asignado_a=p_responsable_nuevo_id,actualizado_en=now() WHERE id=a.id RETURNING * INTO nuevo;
 INSERT INTO public.agenda_gestion_historial(compromiso_id,actor_id,accion,anterior,nuevo) VALUES(a.id,actor,'TRANSFERIDO',to_jsonb(a),to_jsonb(nuevo));
 END LOOP;
 RETURN jsonb_build_object('ok',true,'bboo_nuevo_id',p_responsable_nuevo_id);
END; $$;
REVOKE ALL ON FUNCTION public.transferir_bboo_producto(bigint,uuid,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.transferir_bboo_producto(bigint,uuid,text,text,uuid) TO authenticated;
CREATE FUNCTION public.proteger_bboo_asignado() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF OLD.bboo_id IS NOT NULL AND NEW.bboo_id IS DISTINCT FROM OLD.bboo_id AND coalesce(current_setting('pgl.transferencia_bboo_autorizada',true),'')<>'si' THEN RAISE EXCEPTION 'Usá Reasignar BBOO para cambiar la asignación'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER proteger_bboo_asignado_trg BEFORE UPDATE OF bboo_id ON public.gestion_producto_movil FOR EACH ROW EXECUTE FUNCTION public.proteger_bboo_asignado();
REVOKE ALL ON FUNCTION public.proteger_bboo_asignado() FROM PUBLIC;
COMMIT;