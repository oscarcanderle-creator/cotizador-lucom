-- Candidata para revisión. Desplegar antes de las rutas que consumen estas RPC.
begin;
create schema correccion_privada;
revoke all on schema correccion_privada from public, anon, authenticated, service_role;

-- Sin datos del cliente en el registro de reintentos.
create table correccion_privada.intentos (
  actor uuid not null, clave uuid not null, huella bytea not null,
  resultado jsonb not null, creado_en timestamptz not null default clock_timestamp(),
  primary key (actor, clave)
);
revoke all on correccion_privada.intentos from public, anon, authenticated, service_role;

create function correccion_privada.aplicar(
  venta text, solicitud bigint, actor uuid, nombre_actor text, motivo_actor text,
  destino text, identificador bigint, cambios jsonb, esperados jsonb
) returns integer language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  antes jsonb;
  despues jsonb;
  permitidos text[];
  campo text;
  cantidad integer := 0;
  producto bigint;
  afectadas text[] := array[venta];
  registradas bigint;
begin
  if cambios = '{}' then return 0; end if;
  if jsonb_typeof(cambios) is distinct from 'object' then raise exception 'Cambios inválidos'; end if;
  case destino
    when 'clientes' then
      permitidos := array['tipo_documento', 'dni', 'nombre', 'apellido', 'fecha_nacimiento', 'email', 'telefono', 'telefono_alternativo'];
      select to_jsonb(t) into strict antes from public.clientes t where id = identificador for update;
    when 'domicilios' then
      permitidos := array['calle_nro', 'piso', 'dpto', 'entre_calles', 'barrio', 'localidad', 'coordenadas', 'datos_extras'];
      select to_jsonb(t) into strict antes from public.domicilios t where id = identificador for update;
    when 'operaciones' then
      permitidos := array['origen_dato'];
      select to_jsonb(t) into strict antes from public.operaciones t where id_operacion = venta for update;
    when 'operacion_producto_baf' then
      producto := identificador;
      permitidos := array['modalidad_plan', 'tv', 'cantidad_decos', 'horario_contacto'];
      select to_jsonb(t) into strict antes from public.operacion_producto_baf t where producto_operacion_id = identificador for update;
    when 'operacion_producto_movil' then
      producto := identificador;
      permitidos := array['numero_linea', 'nim', 'compania_actual', 'modalidad_actual', 'tipo_sim', 'linea_titular', 'forma_pago_modem', 'cuotas_modem'];
      select to_jsonb(t) into strict antes from public.operacion_producto_movil t where producto_operacion_id = identificador for update;
    when 'operacion_productos' then
      producto := identificador;
      permitidos := array['producto_id', 'producto_snapshot', 'origen_snapshot', 'plan_snapshot'];
      select to_jsonb(t) into strict antes from public.operacion_productos t where id = identificador for update;
    else raise exception 'Destino no permitido';
  end case;
  if destino='operacion_producto_baf' and upper(cambios->>'tv') in ('SI','NO') then
    cambios := cambios || jsonb_build_object('tv',upper(cambios->>'tv')='SI');
  end if;
  if cambios - permitidos <> '{}' then raise exception 'Campo no permitido'; end if;
  for campo in select jsonb_object_keys(cambios) loop
    if destino <> 'operacion_productos' then
      if solicitud is null then
        if (esperados->campo) is distinct from (antes->campo) then
          raise sqlstate 'PT409' using message = 'Cambió ' || campo || '. Actualizá la ficha.';
        end if;
      elsif btrim(coalesce(esperados->>campo,'')) <> btrim(coalesce(antes->>campo,'')) then
        raise sqlstate 'PT409' using message = 'El valor de la solicitud ya cambió.';
      end if;
      if antes->campo = cambios->campo then continue; end if;
      if jsonb_typeof(cambios->campo) in ('array','object') then raise exception 'Valor inválido'; end if;
      if jsonb_typeof(cambios->campo) = 'string' then
        cambios := cambios || jsonb_build_object(campo,nullif(btrim(cambios->>campo),''));
      end if;
    end if;
  end loop;
  case destino
    when 'clientes' then
      update public.clientes t set
        tipo_documento = (jsonb_populate_record(t, cambios)).tipo_documento,
        dni = (jsonb_populate_record(t, cambios)).dni,
        nombre = (jsonb_populate_record(t, cambios)).nombre,
        apellido = (jsonb_populate_record(t, cambios)).apellido,
        fecha_nacimiento = (jsonb_populate_record(t, cambios)).fecha_nacimiento,
        email = (jsonb_populate_record(t, cambios)).email,
        telefono = (jsonb_populate_record(t, cambios)).telefono,
        telefono_alternativo = (jsonb_populate_record(t, cambios)).telefono_alternativo
      where id = identificador returning to_jsonb(t) into strict despues;
    when 'domicilios' then
      update public.domicilios t set
        calle_nro = (jsonb_populate_record(t, cambios)).calle_nro,
        piso = (jsonb_populate_record(t, cambios)).piso,
        dpto = (jsonb_populate_record(t, cambios)).dpto,
        entre_calles = (jsonb_populate_record(t, cambios)).entre_calles,
        barrio = (jsonb_populate_record(t, cambios)).barrio,
        localidad = (jsonb_populate_record(t, cambios)).localidad,
        coordenadas = (jsonb_populate_record(t, cambios)).coordenadas,
        datos_extras = (jsonb_populate_record(t, cambios)).datos_extras
      where id = identificador returning to_jsonb(t) into strict despues;
    when 'operaciones' then
      update public.operaciones t set
        origen_dato = (jsonb_populate_record(t, cambios)).origen_dato
      where id_operacion = venta returning to_jsonb(t) into strict despues;
    when 'operacion_producto_baf' then
      update public.operacion_producto_baf t set
        modalidad_plan = (jsonb_populate_record(t, cambios)).modalidad_plan,
        tv = (jsonb_populate_record(t, cambios)).tv,
        cantidad_decos = (jsonb_populate_record(t, cambios)).cantidad_decos,
        horario_contacto = (jsonb_populate_record(t, cambios)).horario_contacto
      where producto_operacion_id = identificador returning to_jsonb(t) into strict despues;
    when 'operacion_producto_movil' then
      update public.operacion_producto_movil t set
        numero_linea = (jsonb_populate_record(t, cambios)).numero_linea,
        nim = (jsonb_populate_record(t, cambios)).nim,
        compania_actual = (jsonb_populate_record(t, cambios)).compania_actual,
        modalidad_actual = (jsonb_populate_record(t, cambios)).modalidad_actual,
        tipo_sim = (jsonb_populate_record(t, cambios)).tipo_sim,
        linea_titular = (jsonb_populate_record(t, cambios)).linea_titular,
        forma_pago_modem = (jsonb_populate_record(t, cambios)).forma_pago_modem,
        cuotas_modem = (jsonb_populate_record(t, cambios)).cuotas_modem
      where producto_operacion_id = identificador returning to_jsonb(t) into strict despues;
    when 'operacion_productos' then
      update public.operacion_productos t set
        producto_id = (jsonb_populate_record(t, cambios)).producto_id,
        producto_snapshot = (jsonb_populate_record(t, cambios)).producto_snapshot,
        origen_snapshot = (jsonb_populate_record(t, cambios)).origen_snapshot,
        plan_snapshot = (jsonb_populate_record(t, cambios)).plan_snapshot,
        updated_by = actor
      where id = identificador returning to_jsonb(t) into strict despues;
  end case;
  -- La fila maestra ya está bloqueada FOR UPDATE. Las FK impiden nuevas
  -- referencias concurrentes y FOR SHARE estabiliza las vinculaciones actuales.
  if destino in ('clientes','domicilios') then
    afectadas := array(
      select o.id_operacion from public.operaciones o
      where (destino='clientes' and o.cliente_id=identificador)
         or (destino='domicilios' and o.domicilio_id=identificador)
      order by o.id_operacion for share
    );
    if not (venta = any(afectadas)) then raise exception 'Falta la operación de origen'; end if;
  end if;
  -- Un trigger no debe alterar silenciosamente otro campo editable.
  foreach campo in array permitidos loop
    if not cambios ? campo and antes->campo is distinct from despues->campo then
      raise exception 'Modificación no solicitada en %.%', destino, campo;
    end if;
    if cambios ? campo and antes->campo = despues->campo
      and coalesce(antes->>campo,'') <> coalesce(cambios->>campo,'') then
      raise exception 'No se aplicó la corrección en %.%', destino, campo;
    end if;
    if antes->campo is distinct from despues->campo then
      insert into public.historial_correcciones_venta
        (operacion_id,producto_operacion_id,solicitud_id,tabla_origen,campo,
         valor_anterior,valor_nuevo,modificado_por,modificado_por_nombre,motivo)
      select id_venta,producto,solicitud,destino,campo,antes->>campo,despues->>campo,actor,nombre_actor,
        case when destino in ('clientes','domicilios')
          then concat_ws(' · ', 'Operación de origen ' || venta, motivo_actor)
          else motivo_actor end
      from unnest(afectadas) as ventas(id_venta);
      get diagnostics registradas = row_count;
      if registradas <> cardinality(afectadas) then raise exception 'No se pudo registrar el historial completo'; end if;
      cantidad := cantidad + 1;
    end if;
  end loop;
  return cantidad;
end $$;

create function correccion_privada.fwa(producto text, plan text)
returns boolean language sql immutable set search_path = pg_catalog, pg_temp as $$
  select upper(coalesce(producto,'') || ' ' || coalesce(plan,'')) like all(array['%FWA%','%5G%','%400%'])
$$;

create function correccion_privada.producto(
  venta text, solicitud bigint, actor uuid, nombre_actor text, motivo_actor text, item jsonb
) returns integer language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  contrato public.operacion_productos%rowtype;
  anterior public.productos%rowtype;
  elegido public.productos%rowtype;
  plan public.catalogo_planes_porta%rowtype;
  movil public.operacion_producto_movil%rowtype;
  nuevo public.operacion_producto_movil%rowtype;
  detalle jsonb := coalesce(item->'detalle','{}');
  id_nuevo bigint := (item->>'producto_id')::bigint;
  cambia boolean;
  tipo text;
  origen text;
  segmento text;
  es_fwa boolean;
  cambia_modem boolean;
  maximo int;
  cantidad int := 0;
begin
  select * into strict contrato from public.operacion_productos
    where operacion_id = venta and activo and id = (item->>'id')::bigint for update;
  tipo := upper(btrim(contrato.tipo_producto));
  if tipo is null or tipo not in ('BAF','PORTA','LINEA_NUEVA','FWA') or
     jsonb_typeof(detalle) <> 'object' then raise exception 'Producto o detalle inválido'; end if;
  if solicitud is not null and item->>'grupo' is distinct from 'producto' and item->>'grupo' is distinct from
    (case when tipo='BAF' then 'baf' else 'movil' end) then raise exception 'Detalle ajeno al servicio'; end if;
  if solicitud is null and item->'contratado' is distinct from to_jsonb(contrato)->'producto_id' then
    raise sqlstate 'PT409' using message = 'Cambió el producto contratado. Actualizá la ficha.';
  end if;
  cambia := id_nuevo is not null and id_nuevo is distinct from contrato.producto_id;
  if cambia then
    select * into strict elegido from public.productos where id = id_nuevo and activo for share;
    -- Verificar identidad del plan, sin volver a cotizar la contratación.
    if solicitud is not null then
      if item->>'seleccion' is distinct from concat_ws(' · ',elegido.id,elegido.plan,nullif(elegido.origen,'')) then
        raise sqlstate 'PT409' using message='El plan seleccionado cambió';
      end if;
    elsif jsonb_typeof(item->'oferta') is distinct from 'object' or exists (
      select 1 from unnest(array['id','producto','origen','plan','negocio','catalogo_plan_id']) as columna
      where coalesce(item->'oferta'->columna,'null'::jsonb) is distinct from to_jsonb(elegido)->columna
    ) then raise sqlstate 'PT409' using message='El plan cambió. Volvé a consultar el catálogo.'; end if;
    if tipo = 'BAF' and upper(btrim(elegido.producto))='CLARO TV' then
      raise exception 'Producto incompatible con BAF';
    end if;
    if tipo = 'BAF' and not (upper(coalesce(elegido.producto,'')) like '%INTERNET%' or
        upper(btrim(coalesce(elegido.origen,''))) = 'BAF') then raise exception 'Producto incompatible con BAF'; end if;
  end if;
  if tipo <> 'BAF' then
    select * into strict movil from public.operacion_producto_movil where producto_operacion_id = contrato.id for update;
    if solicitud is not null and cambia and tipo='PORTA' and elegido.origen is distinct from movil.compania_actual then
      -- La opción de plan de una solicitud incluye explícitamente la compañía donante.
      detalle := jsonb_build_object('compania_actual', elegido.origen);
      item := item || jsonb_build_object('esperados',jsonb_build_object('compania_actual',movil.compania_actual));
    end if;
    nuevo := jsonb_populate_record(movil, detalle);
    es_fwa := tipo = 'FWA' or movil.es_fwa is true or correccion_privada.fwa(contrato.producto_snapshot,contrato.plan_snapshot);
    if tipo <> 'PORTA' and detalle ?| array['compania_actual','modalidad_actual'] then
      raise exception 'Compañía y PRE / POS fijos en Línea Nueva y FWA';
    end if;
    if nuevo.compania_actual is distinct from movil.compania_actual and
       coalesce(nuevo.compania_actual,'') not in ('PERSONAL','MOVISTAR','TUENTI') then raise exception 'Compañía inválida'; end if;
    if nuevo.modalidad_actual is distinct from movil.modalidad_actual and
       coalesce(nuevo.modalidad_actual,'') not in ('PRE','POS') then raise exception 'PRE / POS inválido'; end if;
    if nuevo.tipo_sim is distinct from movil.tipo_sim and
       (coalesce(nuevo.tipo_sim,'') not in ('ESIM','SIMCARD') or (es_fwa and nuevo.tipo_sim is distinct from 'SIMCARD'))
       then raise exception 'Tipo de SIM inválido'; end if;
    if cambia or nuevo.compania_actual is distinct from movil.compania_actual then
      select * into anterior from public.productos where id = contrato.producto_id for share;
      origen := coalesce(nullif(btrim(contrato.origen_snapshot),''), anterior.origen);
      if cambia then
        origen := elegido.origen;
        if replace(upper(btrim(elegido.producto)),'Í','I') is distinct from
          (case when tipo = 'PORTA' then 'PORTABILIDAD' else 'LINEA NUEVA' end)
          or correccion_privada.fwa(elegido.producto,elegido.plan) <> es_fwa then
          raise exception 'Producto incompatible con el servicio contratado';
        end if;
        if not es_fwa and upper(elegido.plan) !~ '(^|[^0-9])(2|4|7|10|30|50)[[:space:]]*(GB|GIGAS?|G)\M' then
          raise exception 'Plan fuera de las opciones de alta';
        end if;
        segmento := upper(btrim(coalesce(anterior.negocio,'')));
        if segmento not in ('MASIVO','PYME') then raise exception 'No se pudo determinar el segmento contratado'; end if;
        select * into plan from public.catalogo_planes_porta where id = elegido.catalogo_plan_id for share;
        if not found or upper(btrim(coalesce(elegido.negocio,''))) not in ('MASIVO','PYME')
          or upper(btrim(plan.negocio)) is distinct from upper(btrim(elegido.negocio)) then
          raise exception 'Producto sin vinculación válida con el catálogo';
        end if;
        if segmento <> upper(btrim(elegido.negocio)) then raise exception 'Plan incompatible con el segmento %', segmento; end if;
        if plan.activo is not true or (tipo = 'PORTA' and (plan.disponible_porta is not true or plan.solo_linea_nueva is true))
          or (tipo <> 'PORTA' and plan.disponible_linea_nueva is not true) then raise exception 'Plan no habilitado'; end if;
      end if;
      if tipo = 'PORTA' and (nullif(btrim(origen),'') is null or
        upper(btrim(origen)) is distinct from upper(btrim(nuevo.compania_actual))) then raise exception 'Compañía incompatible con el origen del plan'; end if;
    end if;
    cambia_modem := nuevo.forma_pago_modem is distinct from movil.forma_pago_modem or nuevo.cuotas_modem is distinct from movil.cuotas_modem;
    if cambia_modem and not es_fwa then raise exception 'Módem exclusivo de FWA'; end if;
    if es_fwa and cambia_modem then
      select coalesce(max_cuotas_factura,24) into maximo from public.catalogo_modems_fwa
        where activo order by orden,id limit 1 for share;
      if not found or nuevo.tipo_sim is distinct from 'SIMCARD' or coalesce(nuevo.cuotas_modem,0) not between 1 and
        (case nuevo.forma_pago_modem when 'EFECTIVO' then 1 when 'TARJETA' then 60 when 'CONTRA_FACTURA' then maximo else 0 end)
        then raise exception 'SIM o pago de módem FWA inválido'; end if;
    end if;
  end if;

  if solicitud is not null and item->>'grupo'='producto' then
    -- Las solicitudes anteriores al selector sólo guardaban el nombre del plan.
    if item->>'actual' is null or (item->>'actual' is distinct from contrato.plan_snapshot and
       item->>'actual' is distinct from concat_ws(' · ',contrato.producto_id,nullif(contrato.plan_snapshot,''),
         case when tipo='PORTA' then nullif(movil.compania_actual,'') end)) then
      raise sqlstate 'PT409' using message='El plan de la solicitud ya cambió';
    end if;
  end if;
  if cambia then
    cantidad := correccion_privada.aplicar(venta,solicitud,actor,nombre_actor,motivo_actor,'operacion_productos',contrato.id,
      jsonb_build_object('producto_id',elegido.id,'producto_snapshot',elegido.producto,'origen_snapshot',elegido.origen,
        'plan_snapshot',elegido.plan),null);
  end if;
  cantidad := cantidad + correccion_privada.aplicar(venta,solicitud,actor,nombre_actor,motivo_actor,
    case when tipo='BAF' then 'operacion_producto_baf' else 'operacion_producto_movil' end,
    contrato.id,detalle,item->'esperados');

  -- Sólo controlar los campos que se corrigen, sin recalificar otras ventas.
  if tipo='BAF' and detalle ?| array['tv','cantidad_decos'] and exists (
    select 1 from public.operacion_producto_baf b where b.producto_operacion_id=contrato.id
      and (b.cantidad_decos is null or b.cantidad_decos not between 0 and 2
        or (b.tv is not true and b.cantidad_decos<>0))
  ) then raise exception 'Decos adicionales inválidos para la opción de TV'; end if;
  if tipo='PORTA' and detalle ? 'nim' and nuevo.nim is distinct from movil.nim
     and coalesce(btrim(nuevo.nim),'') !~ '^[1-46-9][0-9]{9}$' then
    raise exception 'El NIM debe tener diez dígitos y no comenzar con 0 ni 5';
  end if;
  if tipo<>'PORTA' and detalle ? 'linea_titular' then raise exception 'Línea titular exclusiva de PORTA'; end if;
  return cantidad;
end $$;

-- La solicitud almacenada, nunca el cuerpo del PATCH, determina el destino.
create function correccion_privada.solicitud(s public.solicitudes_correccion_venta, valor text)
returns jsonb language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  clave text := btrim(s.campo_referido);
  partes text[];
  campo text;
  esperado jsonb;
  cambio jsonb;
begin
  if nullif(valor,'') is null then raise exception 'Falta el valor corregido'; end if;
  clave := case clave
    when 'Cliente — Tipo de documento' then 'cliente.tipo_documento'
    when 'Cliente — DNI' then 'cliente.dni'
    when 'Cliente — Nombre' then 'cliente.nombre'
    when 'Cliente — Apellido' then 'cliente.apellido'
    when 'Cliente — Fecha de nacimiento' then 'cliente.fecha_nacimiento'
    when 'Cliente — Correo electrónico' then 'cliente.email'
    when 'Cliente — Teléfono' then 'cliente.telefono'
    when 'Cliente — Teléfono alternativo' then 'cliente.telefono_alternativo'
    when 'Domicilio — Calle / número' then 'domicilio.calle_nro'
    when 'Domicilio — Piso' then 'domicilio.piso'
    when 'Domicilio — Departamento' then 'domicilio.dpto'
    when 'Domicilio — Entre calles' then 'domicilio.entre_calles'
    when 'Domicilio — Barrio' then 'domicilio.barrio'
    when 'Domicilio — Localidad' then 'domicilio.localidad'
    when 'Domicilio — Coordenadas' then 'domicilio.coordenadas'
    when 'Domicilio — Datos adicionales' then 'domicilio.datos_extras'
    when 'Operación — Origen del dato' then 'operacion.origen_dato'
    else clave end;
  partes := string_to_array(clave,'.');
  campo := partes[cardinality(partes)];
  cambio := jsonb_build_object(campo,valor);
  esperado := jsonb_build_object(campo,s.valor_actual);
  if cardinality(partes)=3 and partes[1]='producto' and campo='plan_snapshot' then
    if valor is null or valor !~ '^[0-9]+ · .+' then raise exception 'Seleccioná un plan del catálogo'; end if;
    return jsonb_build_object('productos',jsonb_build_array(jsonb_build_object(
      'id',partes[2]::bigint,'grupo','producto','actual',s.valor_actual,
      'producto_id',split_part(valor,' · ',1)::bigint,'seleccion',valor)));
  elsif cardinality(partes)=2 and partes[1] in ('cliente','domicilio','operacion') then
    return jsonb_build_object(partes[1],cambio,'esperados',jsonb_build_object(partes[1],esperado));
  elsif cardinality(partes)=3 and (partes[1]='baf' or (partes[1]='movil' and
    campo in ('numero_linea','nim','compania_actual','modalidad_actual','tipo_sim'))) then
    return jsonb_build_object('productos',jsonb_build_array(jsonb_build_object(
      'id',partes[2]::bigint,'grupo',partes[1],'detalle',cambio,'esperados',esperado)));
  end if;
  raise exception 'Campo de solicitud no editable';
end $$;

create function correccion_privada.procesar(
  venta text, clave_intento uuid, token uuid, solicitud bigint, datos jsonb
) returns jsonb language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  actor_id uuid := auth.uid();
  perfil public.profiles%rowtype;
  op public.operaciones%rowtype;
  s public.solicitudes_correccion_venta%rowtype;
  previo correccion_privada.intentos%rowtype;
  firma bytea := sha256(convert_to(jsonb_build_array(venta,solicitud,datos)::text,'UTF8'));
  nombre_actor text;
  motivo_actor text;
  cambios jsonb := datos;
  cantidad integer := 0;
  item jsonb;
  resultado jsonb;
  rechazar boolean := false;
  vencimiento timestamptz;
begin
  if actor_id is null then raise insufficient_privilege; end if;
  if clave_intento is null or nullif(btrim(venta),'') is null or jsonb_typeof(datos) is distinct from 'object'
    then raise exception 'Faltan datos o clave de idempotencia'; end if;
  select * into perfil from public.profiles where id=actor_id and activo for share;
  if not found or perfil.rol is null or not (perfil.rol in ('ADMIN','SUPERVISOR')
    or (perfil.rol='VENDEDOR' and perfil.puede_gestionar_ventas is true)
    or (solicitud is not null and perfil.rol='BBOO')) then
    raise insufficient_privilege using message='Sin permiso para corregir esta venta';
  end if;
  nombre_actor := coalesce(nullif(btrim(perfil.vendedor),''),nullif(btrim(perfil.nombre),''),auth.jwt()->>'email','Usuario');

  -- Una repetición confirmada sólo devuelve el recibo, incluso si ya cerró la solicitud.
  perform pg_advisory_xact_lock(hashtextextended(actor_id::text || ':' || clave_intento::text,0));
  select * into previo from correccion_privada.intentos where actor=actor_id and clave=clave_intento;
  if found then
    if previo.huella <> firma then raise sqlstate 'PT409' using message='Clave de reintento reutilizada con otros datos'; end if;
    return previo.resultado;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('VENTA:' || venta,0));
  if solicitud is null then
    select vence_en into vencimiento from public.bloqueos_gestion
      where tipo_recurso='VENTA' and recurso_clave=venta and usuario_id=actor_id
      and sesion_token=token and vence_en>clock_timestamp() for update;
    if not found then raise sqlstate 'PT409' using message='Bloqueo de Gestión vencido o ajeno'; end if;
    if datos - array['cliente','domicilio','productos','esperados'] <> '{}' then raise exception 'Destino no permitido'; end if;
    motivo_actor := 'Corrección directa por ' || case when perfil.rol='VENDEDOR' then 'Vendedor Gestor' else perfil.rol::text end;
  end if;
  -- FOR SHARE permite que dos ventas del mismo cliente se auditen mutuamente
  -- sin invertir bloqueos. La clave VENTA serializa los cambios de la propia venta.
  select * into strict op from public.operaciones where id_operacion=venta for share;
  if solicitud is not null then
    select * into strict s from public.solicitudes_correccion_venta where id=solicitud and operacion_id=venta for update;
    if s.estado is distinct from 'PENDIENTE' then raise sqlstate 'PT409' using message='Solicitud ya procesada'; end if;
    if coalesce(datos->>'accion','') not in ('RESOLVER','RECHAZAR') then raise exception 'Acción inválida'; end if;
    rechazar := datos->>'accion'='RECHAZAR';
    motivo_actor := coalesce(nullif(btrim(datos->>'motivo'),''),s.observacion,'Corrección solicitada por vendedor');
    cambios := case when rechazar then '{}'::jsonb else
      correccion_privada.solicitud(s,btrim(coalesce(datos->>'valor_nuevo',s.valor_sugerido))) end;
  end if;

  -- Seguir el orden de guardar_gestion_producto_atomica bajo la misma clave VENTA.
  perform 1 from public.operacion_productos where operacion_id=venta and activo order by id for update;
  if solicitud is null and perfil.rol='VENDEDOR' then
    perform 1 from public.gestion_producto_movil g join public.operacion_productos p on p.id=g.producto_operacion_id
      where p.operacion_id=venta and p.activo order by p.id for update of g;
    if exists(select 1 from public.operacion_productos p
      join public.gestion_producto_movil g on g.producto_operacion_id=p.id
      join public.estados_porta e on e.id=g.estado_porta_id
      where p.operacion_id=venta and p.activo and upper(btrim(coalesce(nullif(e.nombre,''),e.codigo)))='VENTA VALIDADA')
    then raise sqlstate 'PT409' using message='Venta Validada. La carga original está bloqueada.'; end if;
  end if;
  if cambios ? 'operacion' then
    cantidad := correccion_privada.aplicar(venta,solicitud,actor_id,nombre_actor,motivo_actor,
      'operaciones',null,cambios->'operacion',cambios#>'{esperados,operacion}');
  end if;
  if cambios ? 'cliente' and cambios->'cliente' <> '{}' then
    if solicitud is null and (cambios#>>'{esperados,cliente,id}')::bigint is distinct from op.cliente_id then
      raise sqlstate 'PT409' using message='Cambió el cliente'; end if;
    cantidad := cantidad + correccion_privada.aplicar(venta,solicitud,actor_id,nombre_actor,motivo_actor,
      'clientes',op.cliente_id,cambios->'cliente',cambios#>'{esperados,cliente}');
  end if;
  if cambios ? 'domicilio' and cambios->'domicilio' <> '{}' then
    if solicitud is null and (cambios#>>'{esperados,domicilio,id}')::bigint is distinct from op.domicilio_id then
      raise sqlstate 'PT409' using message='Cambió el domicilio'; end if;
    -- Las FK de operaciones son independientes. Verificar también el vínculo entre ambas.
    perform 1 from public.domicilios where id=op.domicilio_id and (op.cliente_id is null or cliente_id=op.cliente_id) for update;
    if not found then raise sqlstate 'PT409' using message='El domicilio no corresponde al cliente de la venta'; end if;
    cantidad := cantidad + correccion_privada.aplicar(venta,solicitud,actor_id,nombre_actor,motivo_actor,
      'domicilios',op.domicilio_id,cambios->'domicilio',cambios#>'{esperados,domicilio}');
  end if;
  if exists(select 1 from jsonb_array_elements(cambios->'productos') x group by (x->>'id')::bigint having count(*)>1)
    then raise exception 'Producto repetido'; end if;
  for item in select value from jsonb_array_elements(cambios->'productos') order by (value->>'id')::bigint loop
    if solicitud is null and item - array['id','contratado','producto_id','oferta','detalle','esperados'] <> '{}'
      then raise exception 'Campo de producto inválido'; end if;
    cantidad := cantidad + correccion_privada.producto(venta,solicitud,actor_id,nombre_actor,motivo_actor,item);
  end loop;
  -- Evaluar el conjunto final para permitir intercambiar la titular en un solo envío.
  if exists (select from jsonb_array_elements(cambios->'productos') x where x->'detalle' ? 'linea_titular')
     and (select count(*) from public.operacion_productos p join public.operacion_producto_movil m
          on m.producto_operacion_id=p.id where p.operacion_id=venta and p.activo
          and p.tipo_producto='PORTA' and m.linea_titular) <> 1 then
    raise exception 'Debe haber exactamente una línea titular';
  end if;
  if exists (select from jsonb_array_elements(cambios->'productos') x
    join public.operacion_productos p on p.id=(x->>'id')::bigint and p.tipo_producto='PORTA'
    join public.operacion_producto_movil m on p.id=m.producto_operacion_id
    join public.operacion_productos otra on otra.operacion_id=p.operacion_id and otra.activo
      and otra.id<>p.id and otra.tipo_producto='PORTA'
    join public.operacion_producto_movil otro on otro.producto_operacion_id=otra.id
    where x->'detalle' ? 'nim' and btrim(m.nim)=btrim(otro.nim)) then
    raise exception 'NIM repetido en la operación';
  end if;
  if not rechazar and cantidad=0 then raise sqlstate 'PT409' using message='No hay cambios efectivos'; end if;
  if solicitud is not null then
    update public.solicitudes_correccion_venta set
      estado=case when rechazar then 'RECHAZADA' else 'RESUELTA' end,
      resuelto_por=actor_id,resuelto_por_nombre=nombre_actor,
      resolucion_observacion=nullif(btrim(datos->>'motivo'),''),resolved_at=clock_timestamp()
      where id=solicitud and operacion_id=venta and estado='PENDIENTE' returning * into strict s;
    if s.estado::text is distinct from (case when rechazar then 'RECHAZADA' else 'RESUELTA' end) then
      raise exception 'No se confirmó el cierre de la solicitud';
    end if;
  elsif vencimiento <= clock_timestamp() then
    raise sqlstate 'PT409' using message='Venció el bloqueo de Gestión';
  end if;
  resultado := jsonb_build_object('ok',true,'cambios',cantidad,'clave',clave_intento);
  insert into correccion_privada.intentos(actor,clave,huella,resultado) values(actor_id,clave_intento,firma,resultado);
  if not found then raise exception 'No se pudo confirmar el intento'; end if;
  return resultado;
end $$;

create function public.corregir_datos_venta(p_operacion_id text,p_clave uuid,p_sesion_token uuid,p_datos jsonb)
returns jsonb language sql security definer set search_path = pg_catalog, pg_temp as $$
  select correccion_privada.procesar(p_operacion_id,p_clave,p_sesion_token,null,p_datos)
$$;
create function public.resolver_correccion_venta(p_operacion_id text,p_clave uuid,p_solicitud_id bigint,p_datos jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if p_solicitud_id is null then raise exception 'Falta la solicitud'; end if;
  return correccion_privada.procesar(p_operacion_id,p_clave,null,p_solicitud_id,p_datos);
end $$;
revoke all on all functions in schema correccion_privada from public, anon, authenticated, service_role;
revoke all on function public.corregir_datos_venta(text,uuid,uuid,jsonb),public.resolver_correccion_venta(text,uuid,bigint,jsonb) from public, anon, service_role;
grant execute on function public.corregir_datos_venta(text,uuid,uuid,jsonb),public.resolver_correccion_venta(text,uuid,bigint,jsonb) to authenticated;
-- Los REVOKE directos no eliminan concesiones heredadas de otros roles.
-- Si el entorno no queda aislado, abortar toda la instalación.
do $verificar$
begin
  if exists (select from pg_roles r where r.rolname in ('anon','service_role') and (
      has_function_privilege(r.oid,'public.corregir_datos_venta(text,uuid,uuid,jsonb)','EXECUTE')
      or has_function_privilege(r.oid,'public.resolver_correccion_venta(text,uuid,bigint,jsonb)','EXECUTE')))
    or exists (select from pg_roles r where r.rolname in ('anon','authenticated','service_role') and (
      has_schema_privilege(r.oid,'correccion_privada','USAGE,CREATE')
      or has_table_privilege(r.oid,'correccion_privada.intentos','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_any_column_privilege(r.oid,'correccion_privada.intentos','SELECT,INSERT,UPDATE,REFERENCES')
      or (current_setting('server_version_num')::int >= 170000
          and has_table_privilege(r.oid,'correccion_privada.intentos','MAINTAIN'))
      or exists (select from pg_proc f where f.pronamespace='correccion_privada'::regnamespace
        and has_function_privilege(r.oid,f.oid,'EXECUTE'))))
  then raise exception 'Privilegios efectivos incompatibles con el aislamiento de las correcciones'; end if;
end
$verificar$;
commit;
