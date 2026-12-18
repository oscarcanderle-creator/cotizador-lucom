import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const leer = ruta => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const migracion = nombre => leer('../supabase/migrations/202612' + nombre + '.sql')
const hist = 'HIST-MOVIL-009539'
const nativo = '20260401-120000-123-12345678'
const baf = 'HIST-BAF-000123'

async function preparar(db, antesDeV9) {
  await db.exec(leer('./fixtures/gestion-v9.sql'))
  const base = migracion('03013210_gestion_ventas_filtros_estados')
  await db.exec(base.slice(base.indexOf('CREATE OR REPLACE FUNCTION public.gestion_ventas_avanzados_ids_v7'), base.lastIndexOf('COMMIT')))
  const ultima = migracion('03150000_ultima_gestion_ventas')
  await db.exec(ultima.slice(ultima.indexOf('CREATE OR REPLACE FUNCTION'), ultima.lastIndexOf('COMMIT')))
  for (const archivo of ['03160000_gestion_ventas_sds','03163000_gestion_ventas_condicion_sds',
    '03170000_gestion_ventas_avanzados_v8','03180000_gestion_ventas_busqueda_v6',
    '11010000_gestion_ventas_busqueda_v7','11190000_gestion_ventas_filtro_bboo']) {
    await db.exec(migracion(archivo))
  }
  const definicion = async () => (await db.query("select pg_get_functiondef(oid) as ddl from pg_proc where proname='gestion_ventas_busqueda_v8'")).rows[0].ddl
  if (antesDeV9) await antesDeV9()
  const antes = await definicion()
  await db.exec(migracion('19100000_gestion_ventas_busqueda_v9'))
  assert.equal(await definicion(), antes)
  await db.exec('set role service_role')
}

test('V9 sobre las migraciones V5–V8 con PostgreSQL en memoria', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await preparar(db)
  async function buscar(campo, q, exacta = false, extras = {}, version = 9) {
    const args = { p_q: q, ...extras }
    if (version === 9) Object.assign(args, { p_campo: campo, p_exacta: exacta })
    const params = Object.keys(args).map((k, i) => k + ' => $' + (i + 1)).join(',')
    return (await db.query('select gestion_ventas_busqueda_v' + version + '(' + params + ') as r', Object.values(args))).rows[0].r
  }
  const ids = async (...args) => (await buscar(...args)).registros.map(r => r.id)
  await t.test('Igualdad, parciales, normalización, procedencia y ausencia de fallback', async () => {
    for (const [campo, termino, parcial, esperados] of [
      ['id', ' hist-movil-009539 ', 'MOVIL-00', [hist]],
      ['id', nativo, '120000-12', [nativo]],
      ['dni', '20123456783', '3456', [baf,hist]],
      ['telefono', '11 5555 1234', '5555', [baf,hist]],
      ['linea', '1112345678', '11234', [nativo]],
      ['linea', '1177777777', '7777', [hist]],
      ['linea', '1199999999', '99999', [nativo]],
      ['nombre', '  PEREZ   Jose ', 'jos pér', [baf,hist]],
      ['domicilio', 'Calle Sur 55 Cordoba', 'cór sur', [hist]],
      ['sds', 's-123', 'S-123', [nativo]],
      ['sds', 'S-126', '126', [hist]],
      ['ot', 'ot-1', 'T-1', [nativo]],
      ['ot', 'OT-2', 'T-2', [baf]],
      ['ge', 'ge-123', 'ge-12', [hist]],
    ]) {
      assert.deepEqual(await ids(campo, termino, true), esperados, campo)
      assert.deepEqual(await ids(campo, parcial), esperados, campo)
      assert.deepEqual(await ids(campo, 'inexistente'), [])
    }
    assert.deepEqual(await ids('id','HIST',true), [])
    assert.deepEqual(await ids('id','%'), [])
    assert.deepEqual(await ids('linea','888',true), [])
    assert.deepEqual(await ids('linea','999',true), [])
    assert.deepEqual(await ids('telefono','1112345678'), [])
    assert.deepEqual(await ids('id','GE-123'), [])
    assert.deepEqual(await ids('sds','S-12'), [nativo,baf,hist])
    await assert.rejects(buscar('otro','V'), /inválid/)
  })
  await t.test('General y vacía reproducen V8', async () => {
    for (const q of ['HIST', 'ge-12', 's-123', 'jose sur', '   ', 'inexistente']) {
      const esperado = await buscar('general', q, false, {}, 8)
      assert.deepEqual(await buscar('general',q), esperado)
      if (!q.trim()) assert.deepEqual(await buscar('id',q), esperado)
    }
  })
  await t.test('Consultas y pedidos solo cuando su fuente, rol y filtros los permiten', async () => {
    const incluir = { p_incluir_consultas: true }
    for (const [campo, q] of [['dni','12345678'], ['nombre','perez'], ['telefono','5555'],
      ['domicilio','sur'], ['id','009539']]) {
      assert.ok(!(await ids(campo,q)).includes('C'))
      assert.deepEqual(await ids(campo,q,false,{ ...incluir,p_registro:'CONSULTA' }), ['C'])
    }
    assert.deepEqual(await ids('id',hist,true,incluir), ['C',hist])
    assert.deepEqual(await ids('id',hist,true,{...incluir,p_sds:'126'}), [hist])
    assert.deepEqual(await ids('id',hist,true,{...incluir,p_tipo:'PEDIDO'}), ['C'])
    assert.deepEqual(await ids('sds','S-12',false,{...incluir,p_registro:'CONSULTA'}), [])
  })
  await t.test('Filtros simples, avanzados, estado y asignación BBOO sobre candidatos', async () => {
    const filtrar = extras => ids('sds','S-12',false,extras)
    assert.deepEqual(await filtrar({p_tipo:'LN',p_vendedor:'V',p_responsable:'R',p_estado:'Abierta'}), [nativo])
    assert.deepEqual(await filtrar({p_bboo_asignado:'Operador',p_estado_vendedor:'Vendido'}), [nativo])
    assert.deepEqual(await filtrar({p_estado_baf:'Otro'}), [])
    assert.deepEqual(await filtrar({p_dni:'12345678',p_telefono:'5555'}), [baf,hist])
    const filtros = JSON.stringify([{campo:'sds',condicion:'es',valor:'S-126'}])
    assert.deepEqual(await filtrar({p_filtros:filtros,p_vendedor:'V'}), [hist])
    assert.deepEqual(await ids('ot','OT',false,{p_filtros:filtros}), [])
    assert.deepEqual(await filtrar({p_orden_ultima_gestion:'asc'}), [nativo,baf,hist])
  })
  await t.test('Referencia independiente por campo, con IDs de producto y operación', async () => {
    for (const [campo, valor, sql] of [
      ['id',hist,'select id_operacion as id from operaciones where id_operacion=$1'],
      ['dni','00000999','select o.id_operacion as id from operaciones o join clientes c on o.cliente_id=c.id where c.dni=$1'],
      ['telefono','1100000000','select o.id_operacion as id from operaciones o join clientes c on o.cliente_id=c.id where c.telefono=$1'],
      ['nombre','Otra Persona',"select o.id_operacion as id from operaciones o join clientes c on o.cliente_id=c.id where c.nombre||' '||c.apellido=$1"],
      ['domicilio','Norte 7','select o.id_operacion as id from operaciones o join domicilios d on d.id=o.domicilio_id where d.calle_nro=$1'],
      ['linea','1199999999','select p.operacion_id as id from operacion_productos p join operacion_producto_movil m on m.producto_operacion_id=p.id where p.activo and m.numero_linea=$1'],
      ['sds','S-123','select operacion_id as id from gestion_ventas_sds_v1() where $1=any(sds)'],
      ['ot','OT-1','select p.operacion_id as id from operacion_productos p join gestion_producto_baf b on b.producto_operacion_id=p.id where p.activo and b.orden_trabajo=$1'],
      ['ge','GE-123','select operacion_id as id from gestiones_entrega where codigo_gestion=$1'],
    ]) {
      const referencia = await db.query(sql, [valor])
      assert.deepEqual((await ids(campo,valor,true)).sort(), referencia.rows.map(r => r.id).sort(), campo)
    }
  })
  await t.test('Diagnósticos EXPLAIN ANALYZE en transacciones de solo lectura', async () => {
    await db.exec(leer('../docs/sql/diagnostico_gestion_etapa3b.sql'))
  })
  if (process.env.PGL_BENCH_V9 === '1') {
    await t.test('Medición opcional, solo en la base sintética', async () => {
      await db.exec(`reset role;
        insert into operaciones select 'HIST-X-'||n,'BAF',null,null,'V',now() from generate_series(1,10000) n;
        analyze operaciones; set role service_role`)
      const pruebas = {
        generalV8: "gestion_ventas_busqueda_v8(p_q=>'HIST-MOVIL-009539')",
        generalV9: "gestion_ventas_busqueda_v9(p_q=>'HIST-MOVIL-009539')",
        idExacto: "gestion_ventas_busqueda_v9(p_q=>'HIST-MOVIL-009539',p_campo=>'id',p_exacta=>true)",
        idParcial: "gestion_ventas_busqueda_v9(p_q=>'009539',p_campo=>'id',p_exacta=>false)",
      }
      const series = {}
      for (let i = 0; i < 8; i++) {
        const orden = Object.entries(pruebas)
        for (const [nombre, sql] of (i % 2 ? orden.reverse() : orden)) {
          const plan = await db.query('explain (analyze,buffers,timing off,format json) select ' + sql)
          if (i > 0) (series[nombre] ??= []).push(plan.rows[0]['QUERY PLAN'][0]['Execution Time'])
        }
      }
      for (const [nombre, serie] of Object.entries(series)) {
        t.diagnostic(nombre + ' mediana ms: ' + serie.sort((a,b) => a-b)[3])
      }
    })
  }
  await t.test('No ejecuta texto general ni avanzados al buscar un ID sin filtros', async () => {
    await db.exec(`reset role;
      create or replace function gestion_ventas_texto_busqueda_v1(boolean) returns table(id text,registro text,texto text)
        language plpgsql stable as $$begin raise exception 'texto global'; end$$;
      revoke execute on function gestion_ventas_avanzados_ids_v8(boolean,jsonb) from service_role;
      set role service_role;`)
    assert.deepEqual(await ids('id',hist,true), [hist])
    assert.deepEqual(await ids('id','inexistente',true), [])
    await db.exec('reset role; grant execute on function gestion_ventas_avanzados_ids_v8(boolean,jsonb) to service_role; set role service_role')
  })
  await t.test('Orden estable, total y página sobre 51 coincidencias', async () => {
    await db.exec(`reset role;
      insert into operaciones select 'PAG-'||lpad(n::text,3,'0'),'BAF',null,null,'V','2026-01-01'
      from generate_series(1,51) n; set role service_role`)
    for (const pagina of [1,2,3,4]) {
      const r = await buscar('id','pag-',false,{p_pagina:pagina,p_por_pagina:25})
      const ref = await db.query("select id_operacion from operaciones where id_operacion like 'PAG-%' order by fecha_hora desc,id_operacion desc limit 25 offset $1", [(pagina-1)*25])
      assert.deepEqual([r.total,r.total_paginas,r.pagina,r.por_pagina], [51,3,pagina,25])
      assert.deepEqual(r.registros.map(x => x.id), ref.rows.map(x => x.id_operacion))
    }
  })
  await t.test('Sin acceso directo para anon ni authenticated', async () => {
    for (const rol of ['anon','authenticated']) {
      await db.exec('set role ' + rol)
      await assert.rejects(buscar('id',hist,true), /permission denied/)
      await assert.rejects(db.query("select * from gestion_ventas_candidatos_v9('id','x',true,true,true)"), /permission denied/)
    }
  })
})

test('Etapa 3B: comprobaciones y protocolo de Nano en PGlite aislado', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const sql = nombre => leer('../docs/sql/etapa3b/' + nombre + '.sql')
  const previo = async () => (await db.exec(sql('01_preinstalacion')))[2].rows
  let huella
  await preparar(db, async () => {
    const incompleto = await previo()
    assert.ok(incompleto.some(r => r.objeto.startsWith('simple_completa') && r.estado === 'BLOQUEO'))
    assert.ok(incompleto.some(r => r.estado === 'REVISAR' && r.detalle.includes('PUBLIC=t')))
    // Completar solo las firmas y permisos que faltan en la base de prueba.
    for (const nombre of ['movil_v1','movil_productos_v2','logistica_v1']) {
      await db.exec(`create function gestion_ventas_${nombre}() returns table(operacion_id text)
        language sql stable as $$select null::text where false$$`)
    }
    await db.exec(`create function gestion_ventas_base_v1() returns table(operacion_id text,servicios text,estado text,
        vendedor text,responsable text,dni text,telefono text)
        language sql stable as $$select '','','','','','','' where false$$;
      create function gestion_ventas_estados_fuente_v1() returns table(operacion_id text,estado text)
        language sql stable as $$select '','' where false$$;
      create function gestion_ventas_simple_completa_v2(boolean,text,text,text,text,text,text,text,integer,integer)
      returns jsonb language sql stable as $$select '{}'::jsonb$$;
      revoke execute on all functions in schema public from public;
      grant execute on all functions in schema public to service_role`)
    const correcto = await previo()
    assert.equal(correcto[0].estado, 'OK', JSON.stringify(correcto.filter(r => r.estado === 'BLOQUEO' || r.estado === 'REVISAR')))
    assert.equal(correcto.filter(r => r.grupo === '02 ancla').length, 7)
    huella = correcto.find(r => r.objeto === 'SHA256_V8').detalle
    assert.match(huella, /^[0-9a-f]{64}$/)
    const ddl = correcto.find(r => r.objeto === 'DDL_V8').detalle
    const ancla = '-- RUTA 1: Sin filtros.'
    for (const cambio of ['', ancla + '\n' + ancla]) {
      await db.exec(ddl.replace(ancla, cambio))
      const alterado = await previo()
      assert.ok(alterado.some(r => r.grupo === '02 ancla' && r.estado === 'BLOQUEO'))
      assert.notEqual(alterado.find(r => r.objeto === 'SHA256_V8').detalle, huella)
    }
    await db.exec(ddl)
    await db.exec('alter table clientes rename column apellido to oculta')
    assert.ok((await previo()).some(r => r.objeto === 'clientes.apellido' && r.estado === 'BLOQUEO'))
    await db.exec('alter table clientes rename column oculta to apellido')
    await db.exec('alter table clientes alter column apellido type integer using null::integer')
    assert.ok((await previo()).some(r => r.objeto === 'clientes.apellido' && r.estado === 'REVISAR'))
    await db.exec('alter table clientes alter column apellido type text')
    await db.exec('revoke execute on function gestion_ventas_sds_v1() from service_role')
    assert.ok((await previo()).some(r => r.objeto === 'sds_v1()' && r.estado === 'BLOQUEO'))
    await db.exec('grant execute on function gestion_ventas_sds_v1() to service_role')
  })
  assert.equal((await previo()).filter(r => r.grupo === '06 colisión' && r.estado === 'BLOQUEO').length, 3)
  const rendimiento = sql('02_rendimiento')
  assert.equal(rendimiento.match(/EXPLAIN \(ANALYZE, BUFFERS, TIMING OFF, SUMMARY ON\)/g).length, 7)
  for (let ronda = 1; ronda <= 3; ronda++) {
    const planes = (await db.exec(rendimiento)).filter(r => r.rows.length)
    assert.equal(planes.length, 7)
    for (const plan of planes) assert.match(JSON.stringify(plan.rows), /Execution Time/)
  }
  const posterior = sql('03_postinstalacion')
  const filas = (await db.exec(posterior.replace('PEGAR_SHA256_V8', huella))).flatMap(r => r.rows)
  assert.equal(filas.length, 10)
  for (const r of filas) assert.equal(r.estado, 'OK', JSON.stringify(r))
  const bloqueA = posterior.split('-- Bloque B')[0]
  assert.equal((await db.exec(bloqueA))[2].rows[0].estado, 'FALTA HUELLA PREVIA')
  assert.equal((await db.exec(bloqueA.replace('PEGAR_SHA256_V8', '0'.repeat(64))))[2].rows[0].estado, 'BLOQUEO')
})
