import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
const leer = ruta => readFileSync(new URL(ruta,import.meta.url),'utf8')

// Réplica parcial desechable. Sin conexiones remotas, triggers de producción ni Auth.
export async function probar(db,catalogos) {
  const pg = new PGlite()
  await pg.exec(leer('./esquema-test.sql'))
  await pg.exec(`
    CREATE UNIQUE INDEX traza ON migracion_historica_registros(origen,fila_origen);
    CREATE UNIQUE INDEX operacion ON operaciones(id_operacion);
    CREATE INDEX cliente ON clientes(tipo_documento,regexp_replace(coalesce(dni,''),'[^0-9]','','g'));
    CREATE UNIQUE INDEX sds_baf ON gestion_producto_baf(trim(sds));
    CREATE UNIQUE INDEX ot_baf ON gestion_producto_baf(trim(orden_trabajo));
    INSERT INTO migracion_historica_lotes(id,codigo) VALUES (1,'TEST');
  `)
  await pg.query('INSERT INTO productos SELECT * FROM jsonb_populate_recordset(NULL::productos,$1::jsonb)',[JSON.stringify(catalogos.productos)])
  await pg.exec(leer('../../supabase/migrations/20261214000000_fecha_cargado_baf_historico.sql'))
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;')
  await pg.exec(leer('../../supabase/migrations/20270102090000_migracion_historica_reglas.sql'))
  const version = await pg.query("SELECT importar_operacion_historica(NULL,'VERIFICAR_VERSION',NULL,'{}')->>'version' v")
  if (version.rows[0].v !== '20270102090000') throw new Error('Versión SQL incorrecta')
  const permisos = await pg.query(`SELECT rol FROM (VALUES ('anon'),('authenticated'),('service_role')) AS roles(rol)
    WHERE has_function_privilege(rol,'public.importar_operacion_historica(bigint,text,integer,jsonb)','EXECUTE')`)
  if (permisos.rows.length !== 1 || permisos.rows[0].rol !== 'service_role') throw new Error('Permisos de RPC incorrectos')
  await pg.exec(`CREATE FUNCTION probar(o text,f integer,p jsonb) RETURNS text LANGUAGE plpgsql AS $$
  BEGIN
    IF (importar_operacion_historica(1,o,f,p)->>'omitido')::boolean THEN RETURN 'omitido'; END IF;
    RETURN 'insertado';
  EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE;
  END $$`)
  const consulta=db.prepare("SELECT origen,fila,datos FROM ensayo WHERE clase='FINAL' AND replace(replace(replace(replace(problemas,'sinVendedor',''),'sinResponsable',''),'sinBboo',''),',','')='' ORDER BY origen,fila LIMIT 200 OFFSET ?")
  const esperados = db.prepare("SELECT origen,count(*) n FROM ensayo WHERE clase='FINAL' GROUP BY origen").all()
  let fallo = !esperados.length
  for(const vuelta of [1,2]) {
    const totales={}
    for(let i=0;;i+=200) {
      const lote=consulta.all(i)
      if (!lote.length) break
      const {rows}=await pg.query(`SELECT origen,probar(origen,fila,datos::jsonb) resultado FROM jsonb_to_recordset($1::jsonb) AS r(origen text,fila int,datos text)`,[JSON.stringify(lote)])
      for(const r of rows) {
        const clave=r.origen+' '+r.resultado
        totales[clave]=(totales[clave]||0)+1
      }
    }
    console.log('Pasada',vuelta,totales)
    for (const {origen,n} of esperados) {
      if (totales[origen+(vuelta===1?' insertado':' omitido')] !== n) fallo=true
    }
  }
  console.log((await pg.query(`select (select count(*) from operaciones) operaciones,
    (select count(*) from operacion_productos) productos,
    (select count(*) from migracion_historica_registros) trazas,
    (select count(*) from gestion_producto_baf where orden_trabajo is null) sin_ot,
    (select count(*) from gestion_producto_movil g join operacion_productos p on p.id=g.producto_operacion_id where p.tipo_producto in ('PORTA','LINEA_NUEVA') and g.estado_porta_id is null and g.sds is not null) sin_validar,
    (select count(*) from operaciones o join clientes c on o.cliente_id=c.id join operacion_productos p on p.operacion_id=o.id_operacion join operacion_producto_movil m on m.producto_operacion_id=p.id where m.nim is not null and c.telefono is distinct from m.nim) nim_distinto`)).rows)
  console.log((await pg.query(`select p.tipo_producto,count(*) filas,
    count(*) filter(where p.responsable_id is null) sin_responsable,
    count(*) filter(where m.nim is not null and regexp_replace(c.telefono,'[^0-9]','','g') is distinct from regexp_replace(m.nim,'[^0-9]','','g')) distinto,
    count(*) filter(where p.tipo_producto='BAF' and b.sds is null) sin_sds_baf
    from operaciones o join clientes c on o.cliente_id=c.id join operacion_productos p on p.operacion_id=o.id_operacion
    left join operacion_producto_movil m on m.producto_operacion_id=p.id
    left join gestion_producto_baf b on b.producto_operacion_id=p.id group by 1`)).rows)
  console.log((await pg.query(`select count(*) filter(where upper(trim(r.responsable_original)) in ('BAFLUCOM','CALLPORTA') and p.responsable_id=$1) call_lucom,
    count(*) filter(where upper(trim(r.bboo_original))='ROLANDO' and g.bboo_id=$2) rolando,
    count(*) filter(where upper(trim(r.bboo_original))='CAROLINA' and g.bboo_id is null) carolina
    from migracion_historica_registros r join operacion_productos p on p.id=r.producto_operacion_id
    left join gestion_producto_movil g on g.producto_operacion_id=p.id`,
    ["CALL LUCOM","ROLANDO RIVERO"].map(nombre => catalogos.profiles.find(p=>p.nombre?.toUpperCase()===nombre)?.id))).rows)
  if (process.env.REVISION_LOCAL) {
    const {writeFileSync} = await import('node:fs')
    const {rows} = await pg.query(`select r.origen,r.fila_origen fila,c.telefono,m.nim,b.id is not null and b.orden_trabajo is null ot,
    m.nim is not null and c.telefono is distinct from m.nim diferencia
    from migracion_historica_registros r join operacion_productos p on p.id=r.producto_operacion_id join operaciones o on o.id_operacion=p.operacion_id join clientes c on c.id=o.cliente_id
    left join operacion_producto_movil m on m.producto_operacion_id=p.id left join gestion_producto_baf b on b.producto_operacion_id=p.id`)
    writeFileSync(process.env.REVISION_LOCAL,JSON.stringify([db.prepare("select * from ensayo where clase='FINAL'").all(),rows]),{mode:0o600,flag:'wx'})
  }
  const control = (await pg.query(`SELECT
    count(*) FILTER (WHERE m.es_fwa) fwa,
    count(*) FILTER (WHERE (r.datos_origen #>> '{_migracion,es_fwa}')::boolean IS DISTINCT FROM coalesce(m.es_fwa,false)
      OR (m.es_fwa AND p.tipo_producto <> 'LINEA_NUEVA')) errores_fwa,
    count(*) FILTER (WHERE r.origen='MOVIL' AND
      (m.nim IS DISTINCT FROM r.datos_origen #>> '{_migracion,telefono_1}' OR g.estado_porta_id IS NULL)) errores_linea,
    count(*) FILTER (WHERE c.nombre IS DISTINCT FROM r.datos_origen #>> '{_migracion,nombre_homologado}') nombres_distintos
    FROM migracion_historica_registros r
    JOIN operacion_productos p ON p.id=r.producto_operacion_id
    JOIN clientes c ON c.id=r.cliente_id
    LEFT JOIN operacion_producto_movil m ON m.producto_operacion_id=p.id
    LEFT JOIN gestion_producto_movil g ON g.producto_operacion_id=p.id`)).rows[0]
  console.log(control)
  await pg.close()
  if (fallo || control.errores_fwa || control.errores_linea || control.nombres_distintos)
    throw new Error('Falló la conciliación de datos históricos')
}
