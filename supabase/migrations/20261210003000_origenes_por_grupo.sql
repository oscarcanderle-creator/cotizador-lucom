BEGIN;
ALTER TABLE public.grupos_comerciales
 ADD COLUMN IF NOT EXISTS origenes_autorizados bigint[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN public.grupos_comerciales.origenes_autorizados IS
 'IDs de catalogo_origenes autorizados para nuevas ventas del grupo. Vacío no autoriza ningún origen.';
COMMIT;
