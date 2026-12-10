BEGIN;
ALTER TABLE public.grupos_comerciales
 ADD COLUMN IF NOT EXISTS permite_origenes_individuales boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles
 ADD COLUMN IF NOT EXISTS origenes_autorizados bigint[];
UPDATE public.grupos_comerciales SET permite_origenes_individuales=true WHERE sigla IN ('L1','LT');
-- El permiso individual histórico de Bot IA LC se convierte en configuración
-- individual para que los usuarios L1 habilitados conserven su acceso previo.
UPDATE public.profiles AS p
SET origenes_autorizados=ARRAY(
 SELECT DISTINCT x.id
 FROM (
  SELECT unnest(g.origenes_autorizados) AS id
  FROM public.grupos_comerciales AS g
  WHERE g.sigla='L1'
  UNION
  SELECT o.id::bigint
  FROM public.catalogo_origenes AS o
  WHERE o.activo AND upper(trim(o.nombre))='BOT IA LC'
 ) AS x
)
WHERE p.activo
  AND p.puede_origen_bot_ia_lc IS TRUE
  AND upper(split_part(trim(p.vendedor),' ',1))='L1'
  AND p.origenes_autorizados IS NULL;
COMMENT ON COLUMN public.profiles.origenes_autorizados IS
 'NULL hereda permisos del grupo; array vacío deniega todos; otros valores reemplazan permisos del grupo si este admite personalización.';
COMMIT;
