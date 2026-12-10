BEGIN;
ALTER TABLE public.grupos_comerciales
 ADD COLUMN IF NOT EXISTS permite_origenes_individuales boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles
 ADD COLUMN IF NOT EXISTS origenes_autorizados bigint[];
UPDATE public.grupos_comerciales SET permite_origenes_individuales=true WHERE sigla IN ('L1','LT');
COMMENT ON COLUMN public.profiles.origenes_autorizados IS
 'NULL hereda permisos del grupo; array vacío deniega todos; otros valores reemplazan permisos del grupo si este admite personalización.';
COMMIT;
