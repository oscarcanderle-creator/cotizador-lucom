BEGIN;
ALTER TABLE public.grupos_comerciales
 ADD COLUMN IF NOT EXISTS origenes_autorizados bigint[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN public.grupos_comerciales.origenes_autorizados IS
 'IDs de catalogo_origenes autorizados para nuevas ventas del grupo. Vacío no autoriza ningún origen.';
-- Mantener durante el despliegue los permisos previos: todos los orígenes activos
-- excepto aquellos que anteriormente estaban reservados para una sigla específica.
-- Después de aplicar la migración, Administración puede redefinir cualquier conjunto.
UPDATE public.grupos_comerciales AS g
SET origenes_autorizados=COALESCE((
 SELECT array_agg(o.id::bigint ORDER BY o.orden,o.nombre)
 FROM public.catalogo_origenes AS o
 WHERE o.activo
   AND (upper(trim(o.nombre)) <> 'VENTA TERRENO' OR g.sigla='LT')
   AND (upper(trim(o.nombre)) <> 'PSR' OR g.sigla='L1')
   AND (upper(trim(o.nombre)) NOT IN ('BOT IA LC','BOT DRIVE LC') OR g.sigla='L1')
), '{}'::bigint[])
WHERE cardinality(g.origenes_autorizados)=0;
COMMIT;
