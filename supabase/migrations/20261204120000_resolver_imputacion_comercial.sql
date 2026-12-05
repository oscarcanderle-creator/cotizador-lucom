-- Resolución comercial independiente de la responsabilidad operativa.
create or replace function public.resolver_imputacion_comercial(p_vendedor text, p_origen text)
returns table(grupo_comercial text, computa_vendedor boolean)
language sql stable security invoker
set search_path = public, pg_temp
as $$
  with base as (
    select upper(split_part(btrim(regexp_replace(coalesce(p_vendedor,''), '[[:space:]]+', ' ', 'g')), ' ', 1)) as sigla
  ), destino as (
    select min(c.derivacion_venta) as sigla
    from public.catalogo_origenes c
    where upper(btrim(regexp_replace(c.nombre, '[[:space:]]+', ' ', 'g'))) =
          upper(btrim(regexp_replace(coalesce(p_origen,''), '[[:space:]]+', ' ', 'g')))
    having count(distinct c.derivacion_venta) = 1
  )
  select case when b.sigla = 'L1' then coalesce(d.sigla,b.sigla) else b.sigla end,
         not (b.sigla = 'L1' and d.sigla is not null)
  from base b left join destino d on true;
$$;

revoke all on function public.resolver_imputacion_comercial(text,text) from public, anon, authenticated;
grant execute on function public.resolver_imputacion_comercial(text,text) to service_role;
