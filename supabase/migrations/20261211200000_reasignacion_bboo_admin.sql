BEGIN;
DO $migration$
DECLARE d text; a text := 'rol_actor NOT IN (''SUPERVISOR'',''BBOO'')';
BEGIN
 d:=pg_get_functiondef('public.transferir_bboo_producto(bigint,uuid,text,text,uuid)'::regprocedure);
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'No se encontró la regla de autorización esperada'; END IF;
 EXECUTE replace(d,a,'rol_actor NOT IN (''ADMIN'',''SUPERVISOR'',''BBOO'')');
END;
$migration$;
COMMIT;