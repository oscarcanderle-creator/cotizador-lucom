-- Requiere la comprobación previa de docs/sql/diagnostico_opciones_gestion.sql.
-- Revertir únicamente esta instalación con ALTER FUNCTION ... RESET work_mem.
BEGIN;
DO $check$
DECLARE
  objetivo regprocedure := 'public.gestion_ventas_opciones_v1(boolean)'::regprocedure;
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_proc
    WHERE oid = objetivo AND prokind = 'f'
      AND proargnames[1] = 'p_incluir_consultas'
      AND NOT proretset AND prorettype IN ('json'::regtype, 'jsonb'::regtype)
  ) OR EXISTS (
    SELECT FROM pg_proc WHERE pronamespace = 'public'::regnamespace
      AND proname = 'gestion_ventas_opciones_v1' AND oid <> objetivo
  ) THEN
    RAISE EXCEPTION 'Revisar la firma y sobrecargas de gestion_ventas_opciones_v1';
  END IF;
  -- RESET solo restaura el estado inicial si la función heredaba work_mem.
  IF EXISTS (
    SELECT FROM pg_proc p, unnest(p.proconfig) AS cfg(valor)
    WHERE p.oid = objetivo AND split_part(valor, '=', 1) = 'work_mem'
  ) THEN
    RAISE EXCEPTION 'La función ya tiene work_mem propio. Revisar antes de sustituirlo';
  END IF;
END;
$check$;
ALTER FUNCTION public.gestion_ventas_opciones_v1(boolean) SET work_mem = '8MB';
COMMIT;
