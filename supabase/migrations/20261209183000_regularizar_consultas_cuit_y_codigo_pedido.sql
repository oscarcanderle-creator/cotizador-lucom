BEGIN;

CREATE OR REPLACE FUNCTION public.generar_codigo_pedido()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_telefono text;
BEGIN
  IF NEW.marca_temporal IS NULL THEN
    NEW.marca_temporal := now();
  END IF;
  v_telefono := CASE
    WHEN NEW.tipo_pedido_id = 5 THEN NEW.telefono
    ELSE NEW.telefono_adm
  END;
  IF v_telefono IS NULL OR v_telefono !~ '^[0-9]{10}$' THEN
    RAISE EXCEPTION 'El teléfono de referencia del Pedido debe contener exactamente 10 dígitos.';
  END IF;
  IF NEW.codigo IS NULL OR btrim(NEW.codigo) = '' THEN
    NEW.codigo := to_char(NEW.marca_temporal AT TIME ZONE 'America/Argentina/Buenos_Aires','YYYYMMDDHH24MISSMS') || '-' || v_telefono;
  END IF;
  RETURN NEW;
END;
$function$;
COMMIT;
