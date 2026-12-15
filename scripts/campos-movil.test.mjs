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

import { iniciar, ejecutar, token } from './fixtures/correcciones-venta.mjs'
import { after } from 'node:test'
const db = await iniciar()
after(() => db.close())
const rpc = cargar('lib/rpcCorreccionVenta.ts', { 'next/server': { NextResponse: Response } })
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
  const original = { id: 2, origen: 'TUENTI', negocio: 'MASIVO', activo: false }
  const catalogo = [original, elegido]
  plan.id = 4
  detalle.producto_operacion_id = 1
  const solicitud = { estado: 'PENDIENTE' }
  const filas = {
    profiles: { rol: 'ADMIN', activo: true }, operaciones: { cliente_id: 6, domicilio_id: 7 },
    operacion_producto_baf: [], clientes: {}, domicilios: {}, operacion_productos: [contrato], operacion_producto_movil: detalle,
    solicitudes_correccion_venta: solicitud, catalogo_planes_porta: plan,
    catalogo_modems_fwa: { max_cuotas_factura: 12 },
  }
  const admin = {
    auth: { getUser: () => ({ data: { user: { id: 'usuario' } } }) },
    async rpc(nombre, args) {
      if (nombre==='validar_bloqueo_gestion') return {data:true}
      // Adaptador PostgREST local. Ejecutar la migración real sobre una copia
      // del escenario y observar los valores de auditoría persistidos.
      await db.exec('begin')
      try {
        for (const [tabla, datos] of Object.entries({
          productos:catalogo, catalogo_planes_porta:[plan],
          operacion_productos:[{...contrato, operacion_id:'venta', activo:true}],
          operacion_producto_movil:[detalle],
          solicitudes_correccion_venta:[{...solicitud,id:1,operacion_id:'venta',
            valor_actual:detalle[solicitud.campo_referido?.split('.')[2]]}],
        })) {
          await db.exec('delete from '+tabla)
          await db.query('insert into '+tabla+' select * from jsonb_populate_recordset(null::'+tabla+',$1)',[JSON.stringify(datos)])
        }
        const data = await ejecutar(db,nombre,args)
        const historial = (await db.query('select * from historial_correcciones_venta')).rows
        for (const tabla of new Set(historial.map(h=>h.tabla_origen))) {
          const fila = (await db.query('select * from '+tabla)).rows[0]
          const registros = historial.filter(h=>h.tabla_origen===tabla)
          escrituras.push([tabla,Object.fromEntries(registros.map(h=>[h.campo,h.campo === 'precio_cliente_snapshot' ? Number(fila[h.campo]) : fila[h.campo]]))])
          for (const registro of registros) escrituras.push(['historial_correcciones_venta',registro])
        }
        return {data}
      } catch (error) { return {error} }
      finally { await db.exec('rollback') }
    },
    from(tabla) {
      const filtros = {}
      let columnas
      return {
        select(valor) { columnas = valor; return this },
        eq(k, v) { filtros[k] = v; return this },
        in(k, ids) { filtros.lista = ids; return this },
        order() { return this }, limit() { return this },
        get data() {
          let fila = filas[tabla]
          if (tabla === 'productos') fila = filtros.id ? catalogo.find(p => p.id === filtros.id)
            : catalogo.filter(p => filtros.lista ? filtros.lista.includes(p.id) : p.activo)
          if (tabla === 'catalogo_planes_porta' && !filtros.id) fila = [plan, { ...plan, id:8, negocio:'PYME' }]
          if (tabla === 'operacion_producto_movil' && filtros.lista) fila = [detalle]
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
    '@/lib/validarEdicionMovil': edicion, '@/lib/rpcCorreccionVenta': rpc,
  }
  for (const prefijo of ['../../../', '../../../../']) {
    dependencias[prefijo + 'utils/supabase/admin'] = { createAdminClient: () => admin }
    dependencias[prefijo + 'utils/supabase/server'] = { createClient: () => admin }
  }
  const { GET, POST } = cargar('app/api/gestion/datos-venta/route.ts', dependencias)
  const { PATCH } = cargar('app/api/correcciones-venta/route.ts', dependencias)
  const req = body => ({ json: async () => ({ operacion_id: 'venta', sesion_token: token, clave: crypto.randomUUID(), ...body }) })
  const editar = (valores, producto_id = 2, cliente = {}) => {
    const { es_fwa, producto_operacion_id, ...cambios } = valores
    return POST(req({ productos: [{ id: 1, producto_id, oferta:elegido, contratado:2, detalle:cambios, esperados:detalle }],
      cliente, esperados:{cliente:{id:6,nombre:'Ana'}} }))
  }
  const corregir = (campo, valor_nuevo) => {
    solicitud.campo_referido = 'movil.1.' + campo
    return PATCH(req({ solicitud_id: 1, accion: 'RESOLVER', valor_nuevo }))
  }
  const leer = async () => {
    const r = await GET({ url: 'http://localhost/api/gestion/datos-venta?operacion_id=venta&sesion_token=token' })
    assert.equal(r.status, 200)
    return r.json()
  }
  return { leer, original, catalogo, editar, corregir, escrituras, contrato, detalle, elegido, plan, filas }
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

import { cambiosVenta, verificarGuardado } from '../lib/correccionVenta.ts'

test('Histórica con producto inactivo y 7GB repetidos conserva la opción del segmento correcto', async () => {
  const e = entorno()
  e.original.negocio = ' masivo '
  const pyme = { ...e.elegido, id: 8, negocio: 'PYME', catalogo_plan_id: 8 }
  e.catalogo.unshift(pyme, { ...e.elegido, id: 9, catalogo_plan_id: null })
  const ficha = await e.leer()
  assert.equal(ficha.catalogo[0].plan, '7GB')
  assert.equal(ficha.opciones[1].segmento, 'MASIVO')
  assert.deepEqual(ficha.opciones[1].ids, [3])
  e.plan.solo_linea_nueva = true
  assert.deepEqual((await e.leer()).opciones[1].ids, [])
  assert.equal((await e.editar({ compania_actual:'MOVISTAR' },3)).status,400)
  assert.deepEqual(e.escrituras, [])
})

test('Distingue segmento incompatible, indeterminado y vinculación inválida antes de escribir', async () => {
  const e = entorno()
  const intentar = async patron => {
    const r = await e.editar({ compania_actual: 'MOVISTAR' }, 3, { nombre:'Cambio' })
    assert.equal(r.status,400)
    assert.match((await r.json()).error,patron)
    assert.deepEqual(e.escrituras,[])
  }
  e.original.negocio = 'PYME'
  await intentar(/incompatible/)
  e.elegido.catalogo_plan_id = null
  await intentar(/vinculación/)
  e.original.negocio = null
  await intentar(/determinar/)
  assert.equal((await e.editar({ modalidad_actual:'POS' })).status,200)
})

test('Borrador histórico, rechazo, relectura, auditoría y reapertura sin cambios pendientes', async () => {
  const e = entorno()
  e.elegido.precio_cliente = 400
  e.filas.clientes.nombre = ' Original '
  const base = await e.leer()
  const edicion = structuredClone(base)
  assert.equal(cambiosVenta(base, edicion), null)
  edicion.movil[0].modalidad_actual = 'POS'
  edicion.movil[0].compania_actual = 'MOVISTAR'
  const intento = cambiosVenta(base, edicion)
  assert.equal((await e.editar(intento.productos[0].detalle)).status,400)
  assert.deepEqual(e.escrituras,[])
  assert.equal(verificarGuardado(intento, await e.leer()),false)
  edicion.productos[0].producto_id = 3
  const cambios = cambiosVenta(base, edicion)
  assert.deepEqual(cambios.cliente,{})
  const x = cambios.productos[0]
  assert.equal((await e.editar(x.detalle,x.producto_id)).status,200)
  const auditados = []
  for (const [tabla,datos] of e.escrituras) {
    if (tabla === 'historial_correcciones_venta') auditados.push(datos.campo)
    else Object.assign(tabla === 'operacion_productos' ? e.contrato : e.detalle, datos)
  }
  for (const campo of ['compania_actual','modalidad_actual','producto_id','plan_snapshot']) assert.ok(auditados.includes(campo))
  const ficha = await e.leer()
  assert.equal(verificarGuardado(cambios,ficha),true)
  assert.equal(ficha.productos[0].precio_cliente_snapshot,400)
  assert.equal(ficha.productos[0].plan_snapshot,'7GB')
  assert.equal(cambiosVenta(ficha,await e.leer()),null)
})
