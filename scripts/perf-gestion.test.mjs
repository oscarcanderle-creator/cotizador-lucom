import test from 'node:test'
import assert from 'node:assert/strict'
import { perfGestion } from '../lib/perfGestion.ts'

test('Métricas aisladas por solicitud, sin filtros ni contenido sensible', async t => {
  const previo = process.env.PGL_PERF_GESTION
  t.after(() => {
    if (previo === undefined) delete process.env.PGL_PERF_GESTION
    else process.env.PGL_PERF_GESTION = previo
  })
  const log = t.mock.method(console, 'info', () => {})
  process.env.PGL_PERF_GESTION = '0'
  const apagado = perfGestion('dni')
  assert.equal(apagado.fetch, undefined)
  apagado.finalizar()
  assert.equal(log.mock.callCount(), 0)
  process.env.PGL_PERF_GESTION = '1'
  const ficha = perfGestion('ficha')
  const dni = perfGestion('dni')
  const respuesta = new Response('privado')
  t.mock.method(globalThis, 'fetch', async () => respuesta)
  assert.equal(await ficha.tramo('vistas', ficha.fetch('https://local/profiles?dni=privado')), respuesta)
  await dni.fetch('https://local/privado')
  ficha.finalizar()
  dni.finalizar()
  const registros = log.mock.calls.map(c => JSON.parse(c.arguments[1]))
  assert.deepEqual(registros.map(r => r.solicitudes_supabase), [1, 1])
  assert.deepEqual(registros.map(r => r.llamadas[0].recurso), ['profiles', 'otra'])
  assert.ok(registros[0].duraciones_ms.vistas >= 0)
  assert.doesNotMatch(JSON.stringify(registros), /privado/)
})

test('El transporte conserva opciones, respuesta HTTP y errores de red', async t => {
  const previo = process.env.PGL_PERF_GESTION
  t.after(() => {
    if (previo === undefined) delete process.env.PGL_PERF_GESTION
    else process.env.PGL_PERF_GESTION = previo
  })
  delete process.env.PGL_PERF_GESTION
  const tarea = Promise.resolve(42)
  assert.equal(perfGestion('listado').tramo('vistas', tarea), tarea)
  process.env.PGL_PERF_GESTION = '1'
  const perf = perfGestion('ficha')
  const solicitud = new Request('https://local/rest/v1/operaciones')
  const opciones = {
    headers: { Authorization: 'Bearer prueba', Cookie: 'sesion=prueba' },
    cache: 'no-store', credentials: 'include', signal: new AbortController().signal,
    method: 'POST', body: '{}', next: { revalidate: 0 },
  }
  const respuesta = new Response('denegado', { status: 403 })
  const error = new Error('fallo simulado')
  const transporte = t.mock.method(globalThis, 'fetch', async () => respuesta)
  assert.equal(await perf.fetch(solicitud, opciones), respuesta)
  assert.equal(respuesta.bodyUsed, false)
  assert.equal(transporte.mock.calls[0].arguments[0], solicitud)
  assert.equal(transporte.mock.calls[0].arguments[1], opciones)
  transporte.mock.mockImplementation(async () => { throw error })
  await assert.rejects(perf.tramo('consulta', perf.fetch(solicitud, opciones)), e => e === error)
  assert.equal(transporte.mock.callCount(), 2)
})

test('Clientes SSR y admin mantienen cookies, autenticación y consultas con métricas', async t => {
  const { createRequire } = await import('node:module')
  const { readFileSync } = await import('node:fs')
  const { default: ts } = await import('typescript')
  const require = createRequire(import.meta.url)
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://local.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'publica-sintetica',
    SUPABASE_SECRET_KEY: 'privada-sintetica',
    PGL_PERF_GESTION: '0',
  }
  for (const [key, valor] of Object.entries(env)) {
    const previo = process.env[key]
    t.after(() => {
      if (previo === undefined) delete process.env[key]
      else process.env[key] = previo
    })
    process.env[key] = valor
  }
  const sesion = { access_token: 'token-sintetico', refresh_token: 'prueba',
    expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'prueba' } }
  const eventos = []
  const cookies = async () => ({
    getAll() {
      eventos.push('leer')
      return [{ name: 'sb-local-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(sesion)).toString('base64url') }]
    },
    set(...args) { eventos.push(['cookie', ...args]) },
  })
  function cargar(nombre) {
    const fuente = readFileSync(new URL('../utils/supabase/' + nombre + '.ts', import.meta.url), 'utf8')
    const js = ts.transpileModule(fuente, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
    const api = {}
    new Function('exports', 'require', js.outputText)(api, id => id === 'next/headers' ? { cookies } : require(id))
    return api
  }
  const { createClient } = cargar('server')
  const { createAdminClient } = cargar('admin')
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    eventos.push([String(url), init.method, Object.fromEntries(new Headers(init.headers)), init.cache])
    return Response.json(String(url).endsWith('/user') ? sesion.user : [])
  })
  async function ejecutar(flag) {
    process.env.PGL_PERF_GESTION = flag
    const perf = perfGestion('listado')
    const cliente = await createClient(perf.fetch)
    assert.equal((await cliente.auth.getUser()).data.user?.id, 'prueba')
    for (const db of [cliente, createAdminClient(perf.fetch)]) {
      assert.equal((await db.from('profiles').select('id')).error, null)
    }
    return eventos.splice(0)
  }
  const base = await ejecutar('0')
  assert.ok(base.includes('leer'))
  assert.deepEqual(base.filter(Array.isArray).map(e => e[2].authorization),
    ['Bearer token-sintetico', 'Bearer token-sintetico', 'Bearer privada-sintetica'])
  assert.deepEqual(await ejecutar('1'), base)
})
