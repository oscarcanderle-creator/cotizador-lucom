BEGIN;

CREATE OR REPLACE FUNCTION public.gestion_ventas_condicion_sds_v1(
    p_valores text[],
    p_condicion text,
    p_valor text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $function$

WITH parametros AS (
    SELECT UPPER(BTRIM(COALESCE(p_valor, ''))) AS valor
),

valores AS (
    SELECT UPPER(BTRIM(v)) AS sds
    FROM UNNEST(
        COALESCE(p_valores, ARRAY[]::text[])
    ) AS t(v)
    WHERE BTRIM(COALESCE(v, '')) <> ''
)

SELECT CASE

    WHEN p_condicion = 'vacio'
    THEN NOT EXISTS (
        SELECT 1 FROM valores
    )

    WHEN p_condicion = 'no_vacio'
    THEN EXISTS (
        SELECT 1 FROM valores
    )

    WHEN valor = ''
    THEN false

    WHEN p_condicion = 'es'
    THEN EXISTS (
        SELECT 1 FROM valores
        WHERE sds = valor
    )

    WHEN p_condicion = 'no_es'
    THEN NOT EXISTS (
        SELECT 1 FROM valores
        WHERE sds = valor
    )

    WHEN p_condicion = 'contiene'
    THEN EXISTS (
        SELECT 1 FROM valores
        WHERE STRPOS(sds, valor) > 0
    )

    WHEN p_condicion = 'no_contiene'
    THEN NOT EXISTS (
        SELECT 1 FROM valores
        WHERE STRPOS(sds, valor) > 0
    )

    WHEN p_condicion = 'comienza_con'
    THEN EXISTS (
        SELECT 1 FROM valores
        WHERE LEFT(sds, LENGTH(valor)) = valor
    )

    WHEN p_condicion = 'termina_con'
    THEN EXISTS (
        SELECT 1 FROM valores
        WHERE RIGHT(sds, LENGTH(valor)) = valor
    )

    ELSE false

END
FROM parametros;

$function$;

REVOKE ALL ON FUNCTION
    public.gestion_ventas_condicion_sds_v1(
        text[], text, text
    )
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.gestion_ventas_condicion_sds_v1(
        text[], text, text
    )
TO service_role;

COMMIT;
