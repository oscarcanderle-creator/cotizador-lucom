BEGIN;

-- Conserva las definiciones existentes y agrega una barrera antes de cualquier
-- modificación. Incluye todas las sobrecargas de las cuatro funciones.
DO $migration$
DECLARE
  f record;
  definicion text;
  nueva text;
  cantidad integer := 0;
BEGIN
  FOR f IN
    SELECT p.oid, p.oid::regprocedure AS firma, p.proname, p.proargnames
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'gestor_asignar_responsable_venta',
        'super_reasignar_venta',
        'super_guardar_gestion_baf',
        'super_guardar_gestion_porta'
      )
  LOOP
    IF NOT ('p_operacion_id' = ANY(f.proargnames)) THEN
      RAISE EXCEPTION 'Firma legacy inesperada: %', f.firma;
    END IF;
    definicion := pg_get_functiondef(f.oid);
    nueva := regexp_replace(
      definicion,
      E'\\mbegin\\M',
      E'BEGIN\n  IF EXISTS (SELECT 1 FROM public.operacion_productos WHERE operacion_id = p_operacion_id AND activo IS TRUE) THEN\n    RAISE EXCEPTION ''Esta operación requiere gestión multiproducto.'';\n  END IF;',
      'i'
    );
    IF nueva = definicion THEN
      RAISE EXCEPTION 'No se pudo proteger la función %', f.firma;
    END IF;
    EXECUTE nueva;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f.firma);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f.firma);
    cantidad := cantidad + 1;
  END LOOP;
  IF cantidad < 4 THEN
    RAISE EXCEPTION 'Funciones legacy incompletas: %', cantidad;
  END IF;
END;
$migration$;

COMMIT;
