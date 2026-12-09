BEGIN;
ALTER TABLE public.pedidos ADD COLUMN IF NOT EXISTS ticket_claro text;

CREATE OR REPLACE FUNCTION public.auditar_pedido()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor_id uuid;
  v_actor_nombre text;
  v_actor_rol text;

  v_campo text;
  v_anterior text;
  v_nuevo text;

  v_campos text[] := array[
    'vendedor_id',
    'responsable_id',
    'tipo_pedido_id',
    'dni',
    'telefono',
    'domicilio',
    'tipo_domicilio',
    'nombre_edificio',
    'cant_unidades_f',
    'cant_pisos',
    'cant_torres',
    'administrador',
    'telefono_adm',
    'correo_adm',
    'encargado',
    'telefono_enc',
    'correo_enc',
    'observaciones_vendedor',
    'permisos_acceso',
    'planos',
    'cant_preventas',
    'wo',
    'observaciones_gestion',
    'fecha_ok',
    'fecha_gestion',
    'ticket_claro'
  ];

begin

  select
    actor_user_id,
    actor_nombre,
    actor_rol
  into
    v_actor_id,
    v_actor_nombre,
    v_actor_rol
  from public.obtener_actor_auditoria();


  -- -------------------------------------------------------
  -- CREACION
  -- -------------------------------------------------------

  if tg_op = 'INSERT' then

    insert into public.historial_pedidos (
      pedido_id,
      evento,
      campo,
      valor_anterior,
      valor_nuevo,
      actor_user_id,
      actor_nombre,
      actor_rol
    )
    values (
      new.id,
      'CREACION',
      null,
      null,
      null,
      v_actor_id,
      v_actor_nombre,
      v_actor_rol
    );

    return new;

  end if;


  -- -------------------------------------------------------
  -- CAMBIOS
  -- -------------------------------------------------------

  foreach v_campo in array v_campos
  loop

    v_anterior := to_jsonb(old) ->> v_campo;
    v_nuevo    := to_jsonb(new) ->> v_campo;

    if v_anterior is distinct from v_nuevo then

      insert into public.historial_pedidos (
        pedido_id,
        evento,
        campo,
        valor_anterior,
        valor_nuevo,
        actor_user_id,
        actor_nombre,
        actor_rol
      )
      values (
        new.id,
        'CAMBIO',
        v_campo,
        v_anterior,
        v_nuevo,
        v_actor_id,
        v_actor_nombre,
        v_actor_rol
      );

    end if;

  end loop;

  return new;

end;
$function$;

CREATE OR REPLACE FUNCTION public.gestionar_pedido_completo(p_pedido_id bigint, p_domicilio text, p_entre_calles text, p_barrio text, p_telefono text, p_coordenadas text, p_acronimo_olt_proxima text, p_nombre_edificio text, p_torre text, p_cant_unidades_f text, p_administrador text, p_telefono_adm text, p_encargado text, p_telefono_enc text, p_notas_anexas text, p_id_venta_cargada text, p_observaciones_vendedor text, p_observaciones_gestion text, p_estado_pedido_id bigint, p_ticket_claro text)
 RETURNS pedidos
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pedido public.pedidos;
  v_estado public.estados_pedido;

  v_domicilio text;
  v_entre_calles text;
  v_barrio text;
  v_telefono text;
  v_coordenadas text;
  v_acronimo_olt text;
  v_nombre_edificio text;
  v_torre text;
  v_cant_unidades text;
  v_administrador text;
  v_telefono_adm text;
  v_encargado text;
  v_telefono_enc text;
  v_notas_anexas text;
  v_id_venta_cargada text;
  v_observaciones_vendedor text;
  v_observaciones_gestion text;

  v_hay_cambios boolean := false;
begin

  if auth.uid() is null then
    raise exception 'Usuario no autenticado';
  end if;

  if not public.puede_gestionar_pedidos() then
    raise exception 'No tiene permisos para gestionar Pedidos';
  end if;

  select *
  into v_pedido
  from public.pedidos
  where id = p_pedido_id
  for update;

  if not found then
    raise exception 'Pedido no encontrado';
  end if;

  v_domicilio :=
    nullif(trim(coalesce(p_domicilio, '')), '');

  v_entre_calles :=
    nullif(trim(coalesce(p_entre_calles, '')), '');

  v_barrio :=
    nullif(trim(coalesce(p_barrio, '')), '');

  v_telefono :=
    nullif(trim(coalesce(p_telefono, '')), '');

  v_coordenadas :=
    nullif(trim(coalesce(p_coordenadas, '')), '');

  v_acronimo_olt :=
    nullif(trim(coalesce(p_acronimo_olt_proxima, '')), '');

  v_nombre_edificio :=
    nullif(trim(coalesce(p_nombre_edificio, '')), '');

  v_torre :=
    nullif(trim(coalesce(p_torre, '')), '');

  v_cant_unidades :=
    nullif(trim(coalesce(p_cant_unidades_f, '')), '');

  v_administrador :=
    nullif(trim(coalesce(p_administrador, '')), '');

  v_telefono_adm :=
    nullif(trim(coalesce(p_telefono_adm, '')), '');

  v_encargado :=
    nullif(trim(coalesce(p_encargado, '')), '');

  v_telefono_enc :=
    nullif(trim(coalesce(p_telefono_enc, '')), '');

  v_notas_anexas :=
    nullif(trim(coalesce(p_notas_anexas, '')), '');

  v_id_venta_cargada :=
    nullif(trim(coalesce(p_id_venta_cargada, '')), '');

  v_observaciones_vendedor :=
    nullif(trim(coalesce(p_observaciones_vendedor, '')), '');

  v_observaciones_gestion :=
    nullif(trim(coalesce(p_observaciones_gestion, '')), '');

  -- Teléfono del cliente, utilizado en Ampliación Cuadra Saturada.
  if v_telefono is not null
     and v_telefono !~ '^[1-46-9][0-9]{9}$' then
    raise exception
      'El teléfono del Cliente debe tener 10 dígitos y no comenzar con 0 ni 5';
  end if;

  if v_telefono_adm is not null
     and v_telefono_adm !~ '^[1-46-9][0-9]{9}$' then
    raise exception
      'El teléfono del Administrador debe tener 10 dígitos y no comenzar con 0 ni 5';
  end if;

  if v_telefono_enc is not null
     and v_telefono_enc !~ '^[1-46-9][0-9]{9}$' then
    raise exception
      'El teléfono del Encargado debe tener 10 dígitos y no comenzar con 0 ni 5';
  end if;

  if v_pedido.estado_pedido_id is not null
     and p_estado_pedido_id is null then
    raise exception 'No se puede quitar un Estado ya establecido';
  end if;

  if p_estado_pedido_id is not null then

    select *
    into v_estado
    from public.estados_pedido
    where id = p_estado_pedido_id;

    if not found then
      raise exception 'Estado de Pedido inexistente';
    end if;

    if v_estado.tipo_pedido_id
       is distinct from v_pedido.tipo_pedido_id then
      raise exception
        'El Estado seleccionado no corresponde al Tipo de Pedido';
    end if;

    if p_estado_pedido_id
       is distinct from v_pedido.estado_pedido_id
       and v_estado.activo = false then
      raise exception 'El Estado seleccionado está inactivo';
    end if;

  end if;

  v_hay_cambios :=
       v_pedido.domicilio
         is distinct from v_domicilio

    or v_pedido.entre_calles
         is distinct from v_entre_calles

    or v_pedido.barrio
         is distinct from v_barrio

    or v_pedido.telefono
         is distinct from v_telefono

    or v_pedido.coordenadas
         is distinct from v_coordenadas

    or v_pedido.acronimo_olt_proxima
         is distinct from v_acronimo_olt

    or v_pedido.nombre_edificio
         is distinct from v_nombre_edificio

    or v_pedido.torre
         is distinct from v_torre

    or v_pedido.cant_unidades_f
         is distinct from v_cant_unidades

    or v_pedido.administrador
         is distinct from v_administrador

    or v_pedido.telefono_adm
         is distinct from v_telefono_adm

    or v_pedido.encargado
         is distinct from v_encargado

    or v_pedido.telefono_enc
         is distinct from v_telefono_enc

    or v_pedido.notas_anexas
         is distinct from v_notas_anexas

    or v_pedido.id_venta_cargada
         is distinct from v_id_venta_cargada

    or v_pedido.observaciones_vendedor
         is distinct from v_observaciones_vendedor

    or v_pedido.observaciones_gestion
         is distinct from v_observaciones_gestion

    or v_pedido.ticket_claro is distinct from nullif(btrim(p_ticket_claro), '')
    or v_pedido.estado_pedido_id
         is distinct from p_estado_pedido_id;

  update public.pedidos
  set
    domicilio = v_domicilio,
    entre_calles = v_entre_calles,
    barrio = v_barrio,
    telefono = v_telefono,
    coordenadas = v_coordenadas,
    acronimo_olt_proxima = v_acronimo_olt,

    nombre_edificio = v_nombre_edificio,
    torre = v_torre,
    cant_unidades_f = v_cant_unidades,

    administrador = v_administrador,
    telefono_adm = v_telefono_adm,

    encargado = v_encargado,
    telefono_enc = v_telefono_enc,

    notas_anexas = v_notas_anexas,
    id_venta_cargada = v_id_venta_cargada,
    observaciones_vendedor = v_observaciones_vendedor,
    observaciones_gestion = v_observaciones_gestion,

    ticket_claro = nullif(btrim(p_ticket_claro), ''),
    estado_pedido_id = p_estado_pedido_id,

    fecha_gestion =
      case
        when v_hay_cambios then now()
        else v_pedido.fecha_gestion
      end,

    updated_at =
      case
        when v_hay_cambios then now()
        else v_pedido.updated_at
      end,

    updated_by =
      case
        when v_hay_cambios then auth.uid()
        else v_pedido.updated_by
      end

  where id = p_pedido_id

  returning *
  into v_pedido;

  return v_pedido;

end;
$function$;
COMMIT;
