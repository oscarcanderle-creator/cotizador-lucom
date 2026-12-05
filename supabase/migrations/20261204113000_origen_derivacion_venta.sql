-- Configuración de derivación comercial; sin activar reglas existentes.
alter table public.catalogo_origenes
  add column derivacion_venta text
  references public.grupos_comerciales(sigla) on update restrict on delete restrict;

comment on column public.catalogo_origenes.derivacion_venta is
  'Grupo de imputación comercial para ventas L1; NULL conserva la regla general.';
