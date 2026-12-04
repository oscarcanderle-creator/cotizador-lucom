-- Lectura comercial restringida al grupo autenticado por el servidor.
create or replace function public.ventas_grupo_imputadas_v1(p_sigla text)
returns table(id_operacion text,tipo text,fecha_hora timestamptz,vendedor text,origen_dato text,cliente_id bigint,domicilio_id bigint,grupo_operacion text,computa_vendedor boolean)
language sql stable security invoker
set search_path = public, pg_temp
as $$
 select o.id_operacion,o.tipo,o.fecha_hora,o.vendedor,o.origen_dato,o.cliente_id,o.domicilio_id,o.grupo_operacion,r.computa_vendedor
 from public.operaciones o
 cross join lateral public.resolver_imputacion_comercial(o.vendedor,o.origen_dato) r
 where p_sigla ~ '^[A-Z0-9]{2}$' and p_sigla <> 'L1'
 and o.tipo in ('BAF','PORTA') and r.grupo_comercial = p_sigla;
$$;
revoke all on function public.ventas_grupo_imputadas_v1(text) from public, anon, authenticated;
grant execute on function public.ventas_grupo_imputadas_v1(text) to service_role;
