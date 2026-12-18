import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { setImmediate as turno } from 'node:timers/promises'
import ts from 'typescript'
import { perfGestion } from '../lib/perfGestion.ts'
import * as busqueda from '../lib/busquedaGestion.ts'
import { lineaNueva } from '../lib/camposMovil.ts'

const require = createRequire(import.meta.url)
const esim = 'operaciones_esim_entregadas'
const ultima = 'gestion_ventas_ultima_gestion_v1'
const relaciones = 'gestion_ventas_relaciones_v1'
const opciones = 'gestion_ventas_opciones_v1'
const vista = 'vistas_gestion_ventas'
const fuente = readFileSync(new URL('../app/gestion-ventas/page.tsx', import.meta.url), 'utf8')
const js = ts.transpileModule(fuente, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
} })
const cargar = new Function('exports', 'require', 'process', js.outputText)

// El simulador solo cuenta una solicitud al consumir el thenable, como PostgREST.
function escenario({
  ids = ['A', 'B', 'C', 'D'], visible = true, pausas = {}, errores = {}, legacy = false,
  perfil = { activo: true, rol: 'ADMIN' }, v9, params = {},
} = {}) {
  const llamadas = []
  const productos = ['BAF', 'PORTA', 'LINEA_NUEVA', 'BAF', 'PORTA'].map((tipo_producto, i) => ({
    tipo_producto, operacion_id: ids[Math.min(i, 3)], id: i + 1, activo: true,
  })).filter(p => p.operacion_id)
  const datos = {
    profiles: perfil,
    [vista]: ['tipo', 'estado_logistico', ...(visible ? ['ultima_gestion'] : [])].map(campo => ({ campo })),
    gestion_ventas_busqueda_v8: { total: ids.length, pagina: 1, por_pagina: 50, total_paginas: 1,
      registros: ids.map(id => ({ id, registro: 'VENTA' })) },
    [opciones]: { vendedores: [], responsables: [], estados: [], companias: [], bboo_asignados: [] },
    operaciones: ids.map(id_operacion => ({ id_operacion, tipo: id_operacion === 'A' ? 'BAF' : 'PORTA' })),
    [relaciones]: { productos, clientes: [], detalle_baf: [], detalle_movil: [], gestion_baf: [],
      gestion_movil: [], documentos_dni: [], historico_baf: [], historico_porta: [],
      gestion_historica: { baf: [], porta: [] } },
    estados_entrega: [{ id: 1, codigo: 'EN_RUTA' }],
    gestiones_entrega: [{ id: 1, operacion_id: 'B', estado_entrega_id: 1 }],
    [esim]: [{ operacion_id: 'B' }, { operacion_id: 'C' }],
    [ultima]: [{ operacion_id: 'C', ultima_gestion: '2026-01-02T12:00:00Z' }],
  }

  datos.gestion_ventas_busqueda_v9 = datos.gestion_ventas_busqueda_v8

  function consulta(nombre, args) {
    let individual = false
    return {
      select() { return this }, eq() { return this }, order() { return this },
      in() { return this }, not() { return this }, limit() { return this },
      range() { return this }, single() { individual = true; return this },
      then(resolver, rechazar) {
        llamadas.push({ nombre, args })
        Promise.resolve(pausas[nombre]).then(() => {
          const error = errores[nombre]
          if (error instanceof Error) throw error
          const data = nombre === 'profiles' && !individual ? [] : datos[nombre] ?? []
          return { data, error }
        }).then(resolver, rechazar)
      },
    }
  }
  const db = {
    auth: { getUser: async () => {
      llamadas.push({ nombre: 'auth' })
      return { data: { user: { id: 'actor' } } }
    } },
    from: consulta, rpc: consulta,
  }
  const modulos = {
    '@/lib/busquedaGestion': busqueda,
    'next/navigation': { redirect: ruta => { throw new Error('redirect ' + ruta) } },
    'react/jsx-runtime': require('react/jsx-runtime'),
    '@/lib/perfGestion': { perfGestion }, '@/lib/camposMovil': { lineaNueva },
    '../../utils/supabase/server': { createClient: () => db },
    '../../utils/supabase/admin': { createAdminClient: () => db },
  }
  const api = {}
  cargar(api, id => modulos[id] ?? { default: id }, { env: { PGL_GESTION_BUSQUEDA_V9: v9, PGL_GESTION_MOTOR_SQL: legacy ? '0' : '1' } })
  return {
    llamadas,
    solicitudes: nombre => llamadas.filter(c => c.nombre === nombre).map(c => c.args),
    pagina: api.default({ searchParams: Promise.resolve(params) }),
  }
}

test('Espera la vista y las filas. Solapa ambas RPC con relaciones y logística', async () => {
  const filas = Promise.withResolvers()
  const esperandoFilas = escenario({ pausas: { operaciones: filas.promise } })
  await turno()
  for (const k of [esim, ultima]) assert.equal(esperandoFilas.solicitudes(k).length, 0)
  filas.resolve()
  await esperandoFilas.pagina

  const puertas = [vista, 'operaciones', relaciones, 'gestiones_entrega', esim, ultima]
  const control = Object.fromEntries(puertas.map(k => [k, Promise.withResolvers()]))
  const pausas = Object.fromEntries(puertas.map(k => [k, control[k].promise]))
  const { pagina, solicitudes } = escenario({ pausas })
  await turno()
  for (const k of [esim, ultima]) assert.equal(solicitudes(k).length, 0)
  control.operaciones.resolve()
  await turno()
  for (const k of [esim, ultima]) assert.equal(solicitudes(k).length, 0)
  control[vista].resolve()
  await turno()
  for (const k of [esim, ultima, relaciones, 'gestiones_entrega']) assert.equal(solicitudes(k).length, 1, k)
  for (const k of [ultima, esim, relaciones, 'gestiones_entrega']) control[k].resolve()
  const salida = JSON.stringify(await pagina)
  assert.equal(solicitudes(relaciones).length, 1)
  for (const k of [esim, ultima]) assert.deepEqual(solicitudes(k), [{ p_operacion_ids: ['A','B','C','D'] }])
  assert.deepEqual(solicitudes('evaluar_habilitaciones_productos_moviles'), [{ p_producto_operacion_ids: [2,3,5] }])
  assert.match(salida, /EN_RUTA/)
  assert.match(salida, /ENTREGADO/)
  assert.match(salida, /2026-01-02T12:00:00Z/)
})

test('Página vacía, columna oculta y vista fallida no generan lecturas innecesarias', async () => {
  const vacia = escenario({ ids: [] })
  await vacia.pagina
  for (const k of [esim, ultima]) assert.equal(vacia.solicitudes(k).length, 0)
  const oculta = escenario({ visible: false })
  await oculta.pagina
  assert.equal(oculta.solicitudes(ultima).length, 0)
  assert.equal(oculta.solicitudes(esim).length, 1)
  const fallida = escenario({ errores: { [vista]: { message: 'vista' } } })
  await assert.rejects(fallida.pagina, /configuración de la vista/)
  for (const k of [esim, ultima]) assert.equal(fallida.solicitudes(k).length, 0)
})

test('Última gestión deduplica y mantiene lotes secuenciales de 200 en legacy', async () => {
  const ids = Array.from({ length: 201 }, (_, i) => String(i))
  const inicio = Promise.withResolvers()
  const caso = escenario({ ids: [...ids, '0'], legacy: true, pausas: { [ultima]: inicio.promise } })
  await turno()
  assert.equal(caso.solicitudes(ultima).length, 1)
  inicio.resolve()
  await caso.pagina
  assert.deepEqual(caso.solicitudes(ultima).map(a => a.p_operacion_ids), [ids.slice(0, 200), ['200']])
  const fallo = escenario({ ids, legacy: true, errores: { [ultima]: { message: 'lote' } } })
  await assert.rejects(fallo.pagina, /última gestión: lote/)
  assert.equal(fallo.solicitudes(ultima).length, 1)
})

test('Conserva prioridad y mensajes aunque los fallos anticipados lleguen primero', async () => {
  const errores = { [esim]: { message: 'SIM' }, [ultima]: { message: 'fin' }, [opciones]: { message: 'opciones' } }
  await assert.rejects(escenario({ errores }).pagina, /entregas eSIM: SIM/)
  delete errores[esim]
  await assert.rejects(escenario({ errores }).pagina, /opciones globales: opciones/)
  delete errores[opciones]
  await assert.rejects(escenario({ errores }).pagina, /última gestión: fin/)
  for (const k of [esim, ultima]) {
    const demora = Promise.withResolvers()
    const caso = escenario({ pausas: { [relaciones]: demora.promise }, errores: { [k]: new Error('red') } })
    await turno()
    demora.resolve()
    await assert.rejects(caso.pagina, /red/)
  }
})

test('3B: permisos, activación, enlaces anteriores y reversión sin doble RPC', async () => {
  const v8 = 'gestion_ventas_busqueda_v8'
  const v9 = 'gestion_ventas_busqueda_v9'
  const params = { q: ' HIST-X ', buscar_por: 'id', coincidencia: 'exacta', pagina: '2', por_pagina: '25' }
  for (const rol of ['ADMIN', 'BBOO', 'SUPERVISOR', 'VENDEDOR']) {
    const perfil = { activo: true, rol, puede_gestionar_ventas: true }
    const caso = escenario({ perfil, v9: '1', params })
    const salida = JSON.stringify(await caso.pagina)
    assert.equal(caso.solicitudes(v8).length, 0)
    assert.equal(caso.solicitudes(v9).length, 1)
    const [args] = caso.solicitudes(v9)
    assert.equal(args.p_incluir_consultas, rol === 'VENDEDOR')
    assert.deepEqual([args.p_campo,args.p_q,args.p_exacta,args.p_pagina,args.p_por_pagina], ['id','hist-x',true,2,25])
    assert.match(salida, /buscar_por=id/)
    assert.match(salida, /coincidencia=exacta/)
  }
  for (const perfil of [{ activo: false, rol: 'ADMIN' }, { activo: true, rol: 'VENDEDOR' }, { activo: true, rol: 'OTRO' }]) {
    const caso = escenario({ perfil, v9: '1', params })
    await assert.rejects(caso.pagina, /redirect/)
    assert.deepEqual(caso.llamadas.map(c => c.nombre), ['auth','profiles'])
  }
  for (const v of [undefined, '0']) {
    const caso = escenario({ v9: v, params })
    await caso.pagina
    assert.equal(caso.solicitudes(v9).length, 0)
    assert.equal(caso.solicitudes(v8).length, 1)
    assert.equal('p_campo' in caso.solicitudes(v8)[0], false)
  }
  const enlace = escenario({ v9: '1', params: { q: 'hist' } })
  await enlace.pagina
  assert.equal(enlace.solicitudes(v9)[0].p_campo, 'general')
  const error = escenario({ v9: '1', params, errores: { [v9]: { message: 'motor' } } })
  await assert.rejects(error.pagina, /motor/)
  assert.equal(error.solicitudes(v8).length, 0)
})

test('V9 ignora filtros individuales heredados y V8 conserva sus controles y valores', async () => {
  const anteriores = { dni: '11112222', telefono: '55556666', sds: 'SDS-anterior' }
  const params = { ...anteriores, buscar_por: 'dni', q: '98765432', coincidencia: 'exacta' }
  const dirigido = escenario({ v9: '1', params })
  const paginaV9 = JSON.stringify(await dirigido.pagina)
  const [args] = dirigido.solicitudes('gestion_ventas_busqueda_v9')
  assert.deepEqual([args.p_campo, args.p_q, args.p_exacta], ['dni', '98765432', true])

  const anterior = escenario({ v9: '0', params: anteriores })
  const paginaV8 = JSON.stringify(await anterior.pagina)
  const [argsV8] = anterior.solicitudes('gestion_ventas_busqueda_v8')
  for (const [campo, valor] of Object.entries(anteriores)) {
    assert.equal(args['p_' + campo], '')
    assert.ok(!paginaV9.includes('"name":"' + campo + '"'))
    assert.ok(!paginaV9.includes(valor))
    assert.equal(argsV8['p_' + campo], valor)
    assert.ok(paginaV8.includes('"name":"' + campo + '"'))
  }
})
