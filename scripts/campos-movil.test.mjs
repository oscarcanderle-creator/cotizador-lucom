import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lineaNueva, validarCamposMovil } from '../lib/camposMovil.ts'

const anterior = { compania_actual: 'PERSONAL', modalidad_actual: 'PRE' }

test('Portabilidad admite únicamente las compañías y modalidades vigentes al cambiar', () => {
  for (const compania_actual of ['PERSONAL', 'MOVISTAR', 'TUENTI']) {
    for (const modalidad_actual of ['POS', 'PRE']) {
      assert.equal(validarCamposMovil('PORTA', {}, { compania_actual, modalidad_actual }, compania_actual), null)
    }
  }
  for (const valor of ['CLARO', 'OTRA', '', null, ['PERSONAL'], 123]) {
    assert.ok(validarCamposMovil('PORTA', anterior, { compania_actual: valor }, valor))
    assert.ok(validarCamposMovil('PORTA', anterior, { modalidad_actual: valor }, 'PERSONAL'))
  }
})

test('Los valores históricos pueden conservarse sin habilitarlos para otras ventas', () => {
  const historico = { compania_actual: ' Otro ', modalidad_actual: 'Abono' }
  assert.equal(validarCamposMovil('PORTA', historico, historico, null), null)
  assert.equal(validarCamposMovil('PORTA', historico, { modalidad_actual: 'POS' }, null), null)
  assert.ok(validarCamposMovil('PORTA', anterior, historico, 'Otro'))
})

test('Cambiar compañía o plan exige un origen compatible', () => {
  const cambio = { compania_actual: 'TUENTI' }
  assert.ok(validarCamposMovil('PORTA', anterior, cambio, 'PERSONAL'))
  assert.ok(validarCamposMovil('PORTA', anterior, {}, 'TUENTI', true))
  assert.equal(validarCamposMovil('PORTA', anterior, cambio, ' tuenti ', true), null)
})

test('Línea Nueva y FWA tienen valores fijos, incluso con datos históricos vacíos', () => {
  assert.deepEqual(lineaNueva, { compania_actual: 'CLARO', modalidad_actual: 'POS' })
  for (const es_fwa of [false, true]) {
    const historico = { es_fwa, compania_actual: null, modalidad_actual: null }
    assert.equal(validarCamposMovil('LINEA_NUEVA', historico, {}, null), null)
    assert.equal(validarCamposMovil('LINEA_NUEVA', historico, lineaNueva, null), null)
    for (const cambio of [{ compania_actual: 'PERSONAL' }, { modalidad_actual: 'PRE' }, { modalidad_actual: null }]) {
      assert.ok(validarCamposMovil('LINEA_NUEVA', historico, cambio, null))
    }
  }
})

// Ejecutar los handlers reales con consultas locales en memoria. Registrar también
// las escrituras de auditoría para detectar efectos parciales ante un rechazo.
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as campos from '../lib/camposMovil.ts'

function cargar(ruta, dependencias) {
  const fuente = readFileSync(new URL('../' + ruta, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(fuente, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  const requerir = nombre => {
    assert.ok(Object.hasOwn(dependencias, nombre), nombre)
    return dependencias[nombre]
  }
  new Function('exports', 'require', outputText)(exports, requerir)
  return exports
}

const edicion = cargar('lib/validarEdicionMovil.ts', { './camposMovil': campos })

function entorno(tipo = 'PORTA', fwa = false) {
  const escrituras = []
  const contrato = { id: 1, tipo_producto: tipo, producto_id: 2, origen_snapshot: 'PERSONAL' }
  const detalle = {
    ...anterior, es_fwa: fwa, tipo_sim: 'SIMCARD',
    forma_pago_modem: fwa ? 'EFECTIVO' : null, cuotas_modem: fwa ? 1 : null,
  }
  const elegido = {
    id: 3, activo: true, negocio: 'MASIVO', catalogo_plan_id: 4,
    producto: tipo === 'PORTA' ? 'PORTABILIDAD' : 'LINEA NUEVA',
    origen: 'MOVISTAR', plan: fwa ? 'FWA 5G 400G' : '7GB',
  }
  const plan = { negocio: 'MASIVO', activo: true, disponible_porta: true, disponible_linea_nueva: true }
  const solicitud = { estado: 'PENDIENTE' }
  const filas = {
    profiles: { rol: 'ADMIN', activo: true }, operaciones: { cliente_id: 6, domicilio_id: 7 },
    clientes: {}, domicilios: {}, operacion_productos: [contrato], operacion_producto_movil: detalle,
    solicitudes_correccion_venta: solicitud, catalogo_planes_porta: plan,
    catalogo_modems_fwa: { max_cuotas_factura: 12 },
  }
  const admin = {
    auth: { getUser: () => ({ data: { user: { id: 'usuario' } } }) },
    rpc: () => ({ data: true }),
    from(tabla) {
      const filtros = {}
      let columnas
      return {
        select(valor) { columnas = valor; return this },
        eq(k, v) { filtros[k] = v; return this },
        order() { return this }, limit() { return this },
        get data() {
          const fila = tabla !== 'productos' ? filas[tabla] : filtros.id === 2
            ? { origen: 'TUENTI', negocio: 'MASIVO', activo: false } : elegido
          if (!fila || (filtros.activo && fila.activo === false)) return null
          const proyectar = f => columnas === '*' ? f :
            Object.fromEntries(columnas.split(',').map(k => [k.trim(), f[k.trim()]]))
          return Array.isArray(fila) ? fila.map(proyectar) : proyectar(fila)
        },
        single() { return { data: Array.isArray(this.data) ? this.data[0] : this.data } },
        maybeSingle() { return this.single() },
        update(datos) { escrituras.push([tabla, datos]); return this },
        insert(datos) { escrituras.push([tabla, datos]); return this },
      }
    },
  }
  const dependencias = {
    'next/server': { NextResponse: Response }, '@/lib/camposMovil': campos,
    '@/lib/validarEdicionMovil': edicion,
  }
  for (const prefijo of ['../../../', '../../../../']) {
    dependencias[prefijo + 'utils/supabase/admin'] = { createAdminClient: () => admin }
    dependencias[prefijo + 'utils/supabase/server'] = { createClient: () => admin }
  }
  const { POST } = cargar('app/api/gestion/datos-venta/route.ts', dependencias)
  const { PATCH } = cargar('app/api/correcciones-venta/route.ts', dependencias)
  const req = body => ({ json: async () => ({ operacion_id: 'venta', sesion_token: 'token', ...body }) })
  const editar = (detalle, producto_id = 2, cliente = {}) =>
    POST(req({ productos: [{ id: 1, producto_id, detalle }], cliente }))
  const corregir = (campo, valor_nuevo) => {
    solicitud.campo_referido = 'movil.1.' + campo
    return PATCH(req({ solicitud_id: 1, accion: 'RESOLVER', valor_nuevo }))
  }
  return { editar, corregir, escrituras, contrato, detalle, elegido, plan, filas }
}

test('Ambas APIs usan el origen del catálogo inactivo si falta el snapshot y auditan el cambio', async () => {
  for (const alternativa of [true, false]) {
    const e = entorno()
    e.contrato.origen_snapshot = '  '
    const cambiar = valor => alternativa ? e.corregir('compania_actual', valor) : e.editar({ compania_actual: valor })
    assert.equal((await cambiar('MOVISTAR')).status, 400)
    assert.deepEqual(e.escrituras, [])
    assert.equal((await cambiar('TUENTI')).status, 200)
    assert.deepEqual(e.escrituras[0], ['operacion_producto_movil', { compania_actual: 'TUENTI' }])
    assert.equal(e.escrituras[1][0], 'historial_correcciones_venta')
    assert.equal(e.escrituras[1][1].valor_anterior, 'PERSONAL')
  }
})

test('PRE ↔ POS conserva compañía histórica y no vuelve a cotizar ni reescribe el producto', async () => {
  for (const valor of ['PRE', 'POS']) {
    for (const alternativa of [true, false]) {
      const e = entorno()
      e.detalle.compania_actual = ' Histórica '
      e.detalle.modalidad_actual = valor === 'PRE' ? 'POS' : 'PRE'
      const res = await (alternativa ? e.corregir('modalidad_actual', valor)
        : e.editar({ ...e.detalle, modalidad_actual: valor }))
      assert.equal(res.status, 200)
      assert.deepEqual(e.escrituras[0], ['operacion_producto_movil', { modalidad_actual: valor }])
      assert.ok(!e.escrituras.some(([tabla]) => tabla === 'operacion_productos'))
    }
  }
})

test('Portabilidad permite cambiar compañía y producto juntos si son compatibles', async () => {
  const e = entorno()
  assert.equal((await e.editar({}, 3, { nombre: 'Cambio' })).status, 400)
  assert.deepEqual(e.escrituras, [])
  assert.equal((await e.editar({ compania_actual: 'MOVISTAR' }, 3)).status, 200)
  assert.equal(e.escrituras[0][1].producto_id, 3)
})

for (const fwa of [false, true]) {
  test((fwa ? 'FWA' : 'LN') + ' rechaza cambios de campos fijos en ambas APIs y productos incompatibles antes de escribir', async () => {
    const e = entorno('LINEA_NUEVA', fwa)
    for (const [campo, valor] of Object.entries({ compania_actual: 'TUENTI', modalidad_actual: 'PRE' })) {
      assert.equal((await e.editar({ [campo]: valor }, 2, { nombre: 'Cambio' })).status, 400)
      assert.equal((await e.corregir(campo, valor)).status, 400)
    }
    for (const producto of ['PORTABILIDAD', 'BAF', 'OTRO']) {
      e.elegido.producto = producto
      assert.equal((await e.editar({}, 3, { nombre: 'Cambio' })).status, 400)
    }
    e.elegido.producto = 'LINEA NUEVA'
    e.plan.disponible_linea_nueva = false
    assert.equal((await e.editar({}, 3)).status, 400)
    e.plan.disponible_linea_nueva = true
    e.elegido.negocio = e.plan.negocio = 'PYME'
    assert.equal((await e.editar({}, 3)).status, 400)
    assert.deepEqual(e.escrituras, [])
    e.elegido.negocio = e.plan.negocio = 'MASIVO'
    assert.equal((await e.editar({}, 3)).status, 200)
  })
}

test('FWA exige SIMCARD y aplica los límites de pago del módem antes de escribir', async () => {
  const e = entorno('LINEA_NUEVA', true)
  assert.equal((await e.corregir('tipo_sim', 'ESIM')).status, 400)
  for (const detalle of [{ tipo_sim: 'ESIM' }, { forma_pago_modem: 'OTRO' }, { cuotas_modem: 2 },
    { forma_pago_modem: 'TARJETA', cuotas_modem: 61 }, { forma_pago_modem: 'CONTRA_FACTURA', cuotas_modem: 13 }]) {
    assert.equal((await e.editar(detalle, 2, { nombre: 'Cambio' })).status, 400)
  }
  assert.deepEqual(e.escrituras, [])
  assert.equal((await e.editar({ forma_pago_modem: 'CONTRA_FACTURA', cuotas_modem: 12 })).status, 200)
})
