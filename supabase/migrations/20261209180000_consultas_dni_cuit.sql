BEGIN;
ALTER TABLE public.consultas ADD COLUMN IF NOT EXISTS tipo_documento text;
ALTER TABLE public.consultas ADD CONSTRAINT consultas_tipo_documento_check CHECK (tipo_documento IN ('DNI','CUIT'));
UPDATE public.consultas SET tipo_documento = CASE WHEN dni ~ '^[0-9]{11}$' OR tipo_consulta_id IN (SELECT id FROM public.tipos_consulta WHERE codigo='ESTADO_CUIT') THEN 'CUIT' ELSE 'DNI' END WHERE tipo_documento IS NULL;
CREATE OR REPLACE FUNCTION public.consultas_normalizar_documento()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v_tipo text;
BEGIN
 SELECT codigo INTO v_tipo FROM public.tipos_consulta WHERE id=NEW.tipo_consulta_id;
 IF TG_OP='UPDATE' THEN
   IF NEW.dni IS NOT DISTINCT FROM OLD.dni AND NEW.tipo_documento IS NOT DISTINCT FROM OLD.tipo_documento AND NEW.tipo_consulta_id IS NOT DISTINCT FROM OLD.tipo_consulta_id THEN RETURN NEW; END IF;
   IF NEW.tipo_documento IS NOT DISTINCT FROM OLD.tipo_documento AND NEW.dni IS DISTINCT FROM OLD.dni THEN
     NEW.tipo_documento := CASE WHEN NEW.dni ~ '^[0-9]{11}$' THEN 'CUIT' ELSE 'DNI' END;
   END IF;
 END IF;
 NEW.tipo_documento := coalesce(NEW.tipo_documento, CASE WHEN NEW.dni ~ '^[0-9]{11}$' THEN 'CUIT' ELSE 'DNI' END);
 IF v_tipo IN ('DEUDA_CLIENTE','DOMICILIO_DEUDA') THEN
   IF NEW.dni IS NULL OR (NEW.tipo_documento='CUIT' AND NEW.dni !~ '^[0-9]{11}$') OR (NEW.tipo_documento='DNI' AND NEW.dni !~ '^[0-9]{7,8}$') THEN
     RAISE EXCEPTION 'Documento inválido para el tipo seleccionado';
   END IF;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER consultas_normalizar_documento BEFORE INSERT OR UPDATE OF dni,tipo_documento,tipo_consulta_id ON public.consultas FOR EACH ROW EXECUTE FUNCTION public.consultas_normalizar_documento();
UPDATE public.tipos_consulta SET activo=false WHERE codigo='ESTADO_CUIT';
CREATE OR REPLACE FUNCTION public.auditar_consulta()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor_id uuid;
  v_actor_nombre text;
  v_actor_rol text;

  v_campo text;
  v_anterior text;
  v_nuevo text;

  v_campos text[] := array[
    'tipo_consulta_id',
    'vendedor_id',
    'responsable_id',
    'cliente_id',
    'cliente',
    'dni',
    'tipo_documento',
    'telefono',
    'tipo_domicilio',
    'domicilio',
    'entrecalles',
    'localidad',
    'observaciones',
    'fecha_gestion'
  ];

begin

  select
    actor_user_id,
    actor_nombre,
    actor_rol
  into
    v_actor_id,
    v_actor_nombre,
    v_actor_rol
  from public.obtener_actor_auditoria();


  -- -------------------------------------------------------
  -- CREACION
  -- -------------------------------------------------------

  if tg_op = 'INSERT' then

    insert into public.historial_consultas (
      consulta_id,
      evento,
      campo,
      valor_anterior,
      valor_nuevo,
      actor_user_id,
      actor_nombre,
      actor_rol
    )
    values (
      new.id,
      'CREACION',
      null,
      null,
      null,
      v_actor_id,
      v_actor_nombre,
      v_actor_rol
    );

    return new;

  end if;


  -- -------------------------------------------------------
  -- CAMBIOS DE CAMPOS
  -- -------------------------------------------------------

  foreach v_campo in array v_campos
  loop

    v_anterior := to_jsonb(old) ->> v_campo;
    v_nuevo    := to_jsonb(new) ->> v_campo;

    if v_anterior is distinct from v_nuevo then

      insert into public.historial_consultas (
        consulta_id,
        evento,
        campo,
        valor_anterior,
        valor_nuevo,
        actor_user_id,
        actor_nombre,
        actor_rol
      )
      values (
        new.id,
        'CAMBIO',
        v_campo,
        v_anterior,
        v_nuevo,
        v_actor_id,
        v_actor_nombre,
        v_actor_rol
      );

    end if;

  end loop;

  return new;

end;
$function$;
COMMIT;
