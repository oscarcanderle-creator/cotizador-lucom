import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'
import * as comercial from '../lib/cotizador/origenComercial.ts'

const require = createRequire(import.meta.url)
const leer = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const env = { PGL_SHEETS_CRON_SECRET: 'x'.repeat(40), GOOGLE_SERVICE_ACCOUNT_JSON: '{}' }
function cargar(path, mocks) {
  const { outputText } = ts.transpileModule(leer(path), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } })
  const api = {}
  new Function('exports', 'require', 'process', outputText)(api, id => mocks[id] ?? require(id), { env })
  return api
}

test('Lista de precios y Flash con PostgreSQL aislado y transporte simulado', async t => {
  const pg = new PGlite()
  t.after(() => pg.close())
  await pg.exec('create role anon; create role authenticated; create role service_role;')
  await pg.exec(leer('supabase/migrations/20261220100000_sincronizacion_precios_sheet.sql'))
  await pg.exec(leer('supabase/migrations/20261222150000_sincronizacion_precios_sheet_where.sql'))
  await pg.exec('set role service_role')
  const tablas = {
    productos: [], promociones_flash: [], catalogo_modems_fwa: [{ precio: 150 }],
    reglas_comerciales: [2,3].map(n => ({ codigo: 'CONVERGENCIA_' + n, valor: n })),
  }
  function agregar(producto, origen, plan) {
    tablas.productos.push({ producto, origen, plan, precio_lista: 123.45, activo: true,
      descuento_normal: origen === 'TUENTI' ? 99 : 20 })
  }
  const planes = ['2GB','4GB','7GB','10GB','30GB','50GB']
  for (const plan of planes) {
    for (const origen of ['MOVISTAR','PERSONAL','TUENTI']) agregar('PORTABILIDAD', origen, plan)
    agregar('LINEA NUEVA','LINEA NUEVA',plan)
  }
  agregar('LINEA NUEVA','LINEA NUEVA','FWA 5G 400G')
  for (const plan of ['200M','500M','800M']) agregar('Internet Fibra optica','BAF',plan)
  agregar('CLARO TV')
  agregar('DECODIFICADOR TV ADICIONAL')
  for (const plan of ['FUTBOL','MAX','ADULT','UNIVERSAL']) agregar('PACK TV','',plan)
  for (const plan of ['10GB','15GB']) agregar('PACK DATOS','',plan)

  const db = {
    from(tabla) {
      return { data: tablas[tabla], select(){return this}, eq(){return this}, in(){return this},
        order(){return this}, limit(){return this} }
    },
    async rpc(fn, args = {}) {
      const values = Object.values(args)
      const params = values.map((_,i) => '$' + (i+1))
      return (await pg.query('select public.' + fn + '(' + params + ') as data', values)).rows[0]
    },
  }
  const estado = async () => (await db.rpc('pgl_sheet_consultar')).data
  let lote, fallo = false, durante, envios = 0
  async function batchUpdate({ requestBody }) {
    envios++
    if (fallo) throw Error('CREDENCIAL_PRIVADA')
    lote = requestBody
    if (durante) {
      const accion = durante
      durante = null
      await accion()
    }
  }
  const api = cargar('lib/preciosSheet.ts', {
    './cotizador/origenComercial': comercial,
    '../utils/supabase/admin': { createAdminClient: () => db },
    googleapis: { google: { auth: { GoogleAuth: class {} },
      sheets: () => ({ spreadsheets: { values: { batchUpdate } } }) } },
  })
  const cron = cargar('app/api/cron/precios/route.ts', { '../../../../lib/preciosSheet': api })
  const horario = (token = env.PGL_SHEETS_CRON_SECRET) =>
    cron.POST(new Request('https://test.invalid', { headers: { authorization: 'Bearer ' + token } }))
  let perfil = { activo: true, rol: 'ADMIN' }
  const manual = cargar('app/api/admin/precios/sincronizar-sheet/route.ts', {
    '../../../../../lib/preciosSheet': api,
    '../../../../../utils/supabase/server': { createClient: () => ({
      auth: { getUser: () => ({ data: { user: { id: 'a' } } }) },
      from: () => ({ select(){return this}, eq(){return this}, single: () => ({ data: perfil }) }),
    }) },
  })
  const descuentos = () => lote.data[0].values.flat()
  const precios = () => lote.data[1].values
  await t.test('acceso manual y horario, permisos y formato completo', async () => {
    assert.equal((await horario('z'.repeat(40))).status,401)
    perfil.activo = false
    assert.equal((await manual.POST()).status,403)
    perfil = { activo:true, rol:'VENDEDOR' }
    assert.equal((await manual.POST()).status,403)
    assert.equal(envios,0)
    perfil.rol = 'ADMIN'
    assert.equal((await manual.POST()).status,200)
    assert.equal(lote.valueInputOption,'USER_ENTERED')
    assert.deepEqual(lote.data.map(x => [x.range,x.majorDimension]),[['Precios!E2:E25','ROWS'],['Precios!H2:I22','ROWS']])
    assert.deepEqual(descuentos(),Array(24).fill(20))
    assert.deepEqual(precios().map(x => x[0]),[...planes,'200M','500M','800M','TVHD','DECO ADIC','FUTBOL','MAX','ADULT','UNIVERSAL','PACK 10GB','PACK 15GB','CONVERG1','CONVERG2','FWA 5G 400G','MODEM FWA 5G'])
    assert.deepEqual(precios().map(x => x[1]),[...Array(17).fill(123.45),2,3,123.45,150])
    const previo = lote
    assert.equal((await horario()).status,200)
    assert.deepEqual(lote,previo)
    assert.ok((await estado()).horario)
  })
  await t.test('precio y Flash creada, modificada, desactivada, programada y eliminada', async () => {
    tablas.productos[0].precio_lista = 200
    const promo = { activo:true, origen:'MOVISTAR', porcentaje:70, fecha_desde:'2020-01-01T10:00:00-03:00', fecha_hasta:'2099-01-01T10:00:00-03:00' }
    tablas.promociones_flash.push(promo)
    await api.sincronizarCambio()
    assert.equal(precios()[0][1],200)
    assert.deepEqual([0,6,12,18].map(i => descuentos()[i]),[70,20,70,20])
    promo.porcentaje = 80
    await api.sincronizarCambio()
    assert.equal(descuentos()[12],80)
    promo.activo = false
    await api.sincronizarCambio()
    assert.equal(descuentos()[0],20)
    promo.activo = true
    for (const [fecha, esperado] of [['2020-01-01T12:59:59Z',20],[promo.fecha_desde,80],[promo.fecha_hasta,20]]) {
      await api.publicarPrecios(db,undefined,() => new Date(fecha))
      assert.equal(descuentos()[0],esperado)
    }
    tablas.promociones_flash.pop()
    await api.sincronizarCambio()
    assert.equal(descuentos()[0],20)
  })
  await t.test('error seguro y recuperación horaria', async () => {
    fallo = true
    tablas.productos[0].precio_lista = 300
    await api.sincronizarCambio()
    assert.equal(precios()[0][1],200)
    assert.ok((await estado()).pendiente)
    assert.doesNotMatch((await estado()).error,/CREDENCIAL/)
    fallo = false
    assert.equal((await horario()).status,200)
    assert.equal(precios()[0][1],300)
    assert.equal((await estado()).error,null)
  })
  await t.test('cambio concurrente agrupado sin escrituras superpuestas', async () => {
    const antes = envios
    durante = async () => {
      tablas.productos[0].precio_lista = 400
      await api.sincronizarCambio()
      assert.equal(envios,antes+1)
    }
    assert.equal((await manual.POST()).status,200)
    assert.equal(envios,antes+2)
    assert.equal(precios()[0][1],400)
    assert.equal((await estado()).pendiente,false)
  })
})

test('programación por hora con Vault y pg_net simulados, estado y permisos', async t => {
  const pg = new PGlite()
  t.after(() => pg.close())
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema cron; create schema vault; create schema net;
    create table cron.job(jobname text, schedule text, command text, active boolean default true);
    create table vault.decrypted_secrets(name text, decrypted_secret text);
    insert into vault.decrypted_secrets values ('pgl_sheet_url','https://test.invalid'), ('pgl_sheet_token',repeat('x',40));
    create function cron.schedule(text,text,text) returns void language sql as
      'insert into cron.job(jobname,schedule,command) values ($1,$2,$3)';
    create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int)
      returns jsonb language sql as 'select jsonb_build_array(url,headers,body,timeout_milliseconds)';
  `)
  await pg.exec(leer('supabase/migrations/20261220100000_sincronizacion_precios_sheet.sql'))
  await pg.exec(leer('supabase/migrations/20261222150000_sincronizacion_precios_sheet_where.sql'))
  await pg.exec(leer('docs/precios-sheet-cron.sql'))
  const [job] = (await pg.query('select * from cron.job')).rows
  assert.equal(job.schedule,'0 * * * *')
  assert.ok(!job.command.includes(env.PGL_SHEETS_CRON_SECRET))
  const [url, headers] = (await pg.query(job.command)).rows[0].http_post
  assert.equal(url,'https://test.invalid/api/cron/precios')
  assert.equal(headers.Authorization,'Bearer ' + env.PGL_SHEETS_CRON_SECRET)
  assert.equal((await pg.query('select public.pgl_sheet_consultar() as estado')).rows[0].estado.programada,true)
  await pg.exec('set role authenticated')
  await assert.rejects(pg.query('select public.pgl_sheet_consultar()'), /permission denied/)
  await assert.rejects(pg.query('select * from public.pgl_sheet_estado'), /permission denied/)
})

test('migración correctiva conserva estado, permisos y bloqueo de la sincronización', async t => {
  const pg = new PGlite()
  t.after(() => pg.close())
  await pg.exec('create role anon; create role authenticated; create role service_role;')
  await pg.exec(leer('supabase/migrations/20261220100000_sincronizacion_precios_sheet.sql'))
  const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const leerEstado = async () => (await pg.query('select * from public.pgl_sheet_estado')).rows[0]
  const permisos = async () => (await pg.query(`
    select rol, firma,
      has_function_privilege(rol, firma, 'EXECUTE') as ejecutar,
      has_table_privilege(rol, 'public.pgl_sheet_estado', 'UPDATE') as actualizar
    from unnest(array['anon','authenticated','service_role']) as r(rol)
    cross join unnest(array['public.pgl_sheet_iniciar(uuid,text)',
      'public.pgl_sheet_finalizar(uuid,text,boolean)', 'public.pgl_sheet_consultar()']) as f(firma)
    order by rol, firma
  `)).rows
  await pg.query(`update public.pgl_sheet_estado set propietario = $1,
    vence = now() + interval '5 minutes', pendiente = true,
    origen = 'manual', ultima = now(), exito = now() - interval '1 hour',
    horario = now() - interval '1 hour' where id = true`, [a])
  const previo = await leerEstado()
  const permisosPrevios = await permisos()
  const migracion = leer('supabase/migrations/20261222150000_sincronizacion_precios_sheet_where.sql')
  await pg.exec(migracion)
  await pg.exec(migracion)
  assert.deepEqual(await leerEstado(), previo)
  assert.deepEqual(await permisos(), permisosPrevios)
  for (const fila of permisosPrevios) {
    assert.equal(fila.ejecutar, fila.rol === 'service_role')
    assert.equal(fila.actualizar, false)
  }

  const iniciar = async (token, origen) => (await pg.query(
    'select public.pgl_sheet_iniciar($1,$2) as resultado', [token, origen])).rows[0].resultado
  const finalizar = async (token, error, repetir) => (await pg.query(
    'select public.pgl_sheet_finalizar($1,$2,$3) as resultado', [token,error,repetir])).rows[0].resultado
  await pg.exec('set role service_role')
  assert.equal(await iniciar(b,'horaria'), false)
  await assert.rejects(finalizar(b,null,true), /Bloqueo vencido/)
  assert.equal(await finalizar(a,null,true), true)
  assert.equal(await finalizar(a,null,true), false)
  assert.equal(await iniciar(b,'manual'), true)
  assert.equal(await finalizar(b,'error de prueba',true), false)
  await pg.exec('reset role')
  const fallido = await leerEstado()
  assert.equal(fallido.pendiente,true)
  assert.equal(fallido.propietario,null)
  assert.equal(fallido.error,'error de prueba')
  assert.ok(fallido.horario > previo.horario)
  await pg.query(`update public.pgl_sheet_estado set propietario = $1,
    vence = now() - interval '1 second' where id = true`, [a])
  await pg.exec('set role service_role')
  await assert.rejects(finalizar(a,null,true), /Bloqueo vencido/)
  assert.equal(await iniciar(b,'horaria'), true)
  assert.equal(await finalizar(b,null,true), false)
  await pg.exec('reset role')
  const recuperado = await leerEstado()
  assert.equal(recuperado.propietario,null)
  assert.equal(recuperado.vence,null)
  assert.equal(recuperado.pendiente,false)
  assert.equal(recuperado.error,null)
  assert.ok(recuperado.exito >= previo.exito)
  assert.equal(recuperado.id,true)
})
