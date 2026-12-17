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
    '@/lib/perfGestion': cargar('lib/perfGestion.ts', {}),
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
  e.contrato.producto_snapshot = 'PORTABILIDAD'
  e.contrato.precio_cliente_snapshot = 250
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
  assert.equal(ficha.productos[0].precio_cliente_snapshot,250)
  assert.equal(ficha.productos[0].plan_snapshot,'7GB')
  assert.equal(cambiosVenta(ficha,await e.leer()),null)
})

test('Alta y editor agrupan los mismos GB después de separar segmento, compañía y disponibilidad',()=>{
  const fila={producto:'PORTABILIDAD',negocio:'MASIVO',origen:'PERSONAL',catalogo_plan_id:1}
  const lista=['30 GB','7GB','7 GIGAS','12GB','4G'].map((plan,id)=>({...fila,plan,id:id+1}))
  const alta=campos.opcionesPlanesMoviles(lista)
  assert.deepEqual(alta.map(x=>x.label),['4Gb','7Gb','30Gb'])
  const contrato={tipo_producto:'PORTA'}
  const plan={activo:true,disponible_porta:true,negocio:'MASIVO'}
  const candidatas=[{...lista[1],id:90,negocio:'PYME'},{...lista[1],id:91,origen:'TUENTI'},...lista]
  const compatibles=candidatas.filter(p=>!edicion.validarPlan(contrato,false,'MASIVO',p,plan))
  assert.deepEqual(campos.opcionesPlanVenta(compatibles,'PORTA','PERSONAL'),alta)
  assert.deepEqual(campos.opcionesPlanVenta(compatibles,'PORTA','TUENTI'),[{value:'91',label:'7Gb'}])
})

test('Sin cliente ni domicilio se puede editar SIM sin enviar importes ni normalizar otros datos',async()=>{
  const e=entorno()
  e.filas.operaciones.cliente_id=null
  e.filas.operaciones.domicilio_id=null
  const ficha=await e.leer()
  assert.equal(ficha.cliente,null)
  assert.equal(ficha.domicilio,null)
  const borrador=structuredClone(ficha)
  borrador.movil[0].tipo_sim='ESIM'
  const datos=cambiosVenta(ficha,borrador)
  assert.deepEqual(datos.productos[0].detalle,{tipo_sim:'ESIM'})
  assert.equal((await e.editar(datos.productos[0].detalle)).status,200)
  assert.equal(verificarGuardado(datos,borrador),true)
})

const consultarFila=async sql=>(await db.query(sql)).rows[0]
const contratoActual=()=>consultarFila(`select p.*,to_jsonb(m) movil,jsonb_build_object('negocio',c.negocio) producto
  from operacion_productos p join operacion_producto_movil m on m.producto_operacion_id=p.id
  join productos c on c.id=p.producto_id where p.id=1`)

async function escenarioPlan(prueba){
  await db.exec(`begin;
    update operacion_productos set plan_snapshot='4GB',precio_lista_snapshot=100,
      descuento_snapshot=30,precio_cliente_snapshot=70,beneficios_snapshot='Original';
    update solicitudes_correccion_venta set campo_referido='producto.1.plan_snapshot',
      valor_actual='2 · 4GB · PERSONAL',valor_sugerido='3 · 7GB · MOVISTAR';`)
  try {await prueba()} finally {await db.exec('rollback')}
}

const aplicarPlan=(datos)=>ejecutar(db,'corregir_datos_venta',{
  p_operacion_id:'venta',p_sesion_token:token,p_clave:crypto.randomUUID(),p_datos:datos
})
const resolverPlan=()=>ejecutar(db,'resolver_correccion_venta',{
  p_operacion_id:'venta',p_solicitud_id:1,p_clave:crypto.randomUUID(),p_datos:{accion:'RESOLVER'}
})

for (const activa of [false,true]) test('Cambio de compañía y plan preserva importes con referencia '+(activa?'PGL activa':'histórica inactiva'),()=>escenarioPlan(async()=>{
  await db.exec('update productos set activo='+activa+' where id=2')
  const oferta=await consultarFila('select * from productos where id=3')
  const base={cliente:null,domicilio:null,productos:[await contratoActual()],movil:[(await contratoActual()).movil],catalogo:[oferta]}
  const editado=structuredClone(base)
  editado.productos[0].producto_id=3
  editado.movil[0].compania_actual='MOVISTAR'
  const datos=cambiosVenta(base,editado)
  assert.doesNotMatch(JSON.stringify(datos),/precio|descuento|beneficios/)
  await db.exec("update productos set precio_lista=900,precio_cliente=850,descuento_normal=5,beneficios='Nuevo' where id=3")
  await aplicarPlan(datos)
  const p=await contratoActual()
  assert.ok(verificarGuardado(datos,{...base,productos:[p],movil:[p.movil]}))
  assert.deepEqual([p.plan_snapshot,p.origen_snapshot,p.precio_lista_snapshot,p.descuento_snapshot,
    p.precio_cliente_snapshot,p.beneficios_snapshot],['7GB','MOVISTAR','100','30','70','Original'])
  assert.equal((await consultarFila("select count(*)::int n from historial_correcciones_venta where campo ~ 'precio|beneficio|descuento'")).n,0)
}))

test('Solicitud de plan y donante actualiza la referencia y audita en una sola resolución',()=>escenarioPlan(async()=>{
  await resolverPlan()
  const p=await contratoActual()
  assert.deepEqual([p.producto_id,p.plan_snapshot,p.movil.compania_actual,p.precio_cliente_snapshot],[3,'7GB','MOVISTAR','70'])
  assert.equal((await consultarFila('select estado from solicitudes_correccion_venta')).estado,'RESUELTA')
  assert.equal((await consultarFila("select count(*)::int n from historial_correcciones_venta where solicitud_id=1 and campo in ('plan_snapshot','producto_id','compania_actual')")).n,3)
}))

for (const [caso,sql] of [
  ['segmento incompatible',"update productos set negocio='PYME' where id=3; update catalogo_planes_porta set negocio='PYME'"],
  ['cambio de naturaleza',"update productos set producto='LINEA NUEVA' where id=3"],
  ['referencia desactualizada',"update operacion_productos set plan_snapshot='10GB'"],
  ['texto libre',"update solicitudes_correccion_venta set valor_sugerido='7GB'"]
]) test('La solicitud rechaza '+caso+' sin modificaciones',()=>escenarioPlan(async()=>{
  await db.exec(sql)
  const antes=await contratoActual()
  await db.exec('savepoint intento')
  await assert.rejects(resolverPlan())
  await db.exec('rollback to intento')
  assert.deepEqual(await contratoActual(),antes)
  assert.equal((await consultarFila('select estado from solicitudes_correccion_venta')).estado,'PENDIENTE')
}))

test('Cotizador sincroniza plan, segmento, compañía y PRE/POS persistidos sin generar una propuesta',()=>escenarioPlan(async()=>{
  await resolverPlan()
  const tablas={profiles:{activo:true,rol:'VENDEDOR'},operaciones:{usuario_id:'actor'},
    operacion_productos:[await contratoActual()],cliente_servicios:[]}
  const cliente={auth:{getUser:()=>({data:{user:{id:'actor'}}})},from(tabla){
    assert.ok(tabla in tablas,tabla)
    return {data:tablas[tabla],select(){return this},eq(){return this},order(){return this},
      maybeSingle(){return this},single(){return this}}
  }}
  const {GET}=cargar('app/api/cotizador/sincronizar/route.ts',{
    'next/server':{NextResponse:Response},
    '../../../../utils/supabase/admin':{createAdminClient:()=>cliente},
    '../../../../utils/supabase/server':{createClient:()=>cliente}
  })
  const respuesta=await GET({nextUrl:new URL('http://localhost/?operacion=venta')})
  const {negocio,lineas:[linea]}=await respuesta.json()
  assert.deepEqual([negocio,linea.plan,linea.tipo,linea.portabilidades[0].origen],['MASIVO','7GB','MOVISTAR','PRE'])
}))

test('Domicilio vinculado sin cliente en la operación permite corregir piso sin crear clientes',()=>escenarioPlan(async()=>{
  await db.exec("update operaciones set cliente_id=null")
  await aplicarPlan({domicilio:{piso:'5'},esperados:{domicilio:{id:7,piso:'1'}}})
  assert.deepEqual(await consultarFila('select piso,o.cliente_id from operaciones o join domicilios d on d.id=o.domicilio_id'),
    {piso:'5',cliente_id:null})
}))

test('Línea nueva cambia GB sin regularizar compañía o PRE/POS históricos',()=>escenarioPlan(async()=>{
  await db.exec(`update operacion_productos set tipo_producto='LINEA_NUEVA';
    update operacion_producto_movil set compania_actual=null,modalidad_actual=null;
    update productos set producto='LINEA NUEVA',origen=null`)
  const oferta=await consultarFila('select * from productos where id=3')
  await aplicarPlan({productos:[{id:1,contratado:2,producto_id:3,oferta,detalle:{}}]})
  const p=await contratoActual()
  assert.deepEqual([p.plan_snapshot,p.movil.compania_actual,p.movil.modalidad_actual],['7GB',null,null])
}))

test('Cambiar los GB manteniendo la compañía conserva un PRE/POS histórico vacío',()=>escenarioPlan(async()=>{
  await db.exec("update productos set origen='PERSONAL' where id=3; update operacion_producto_movil set modalidad_actual=null")
  const oferta=await consultarFila('select * from productos where id=3')
  await aplicarPlan({productos:[{id:1,contratado:2,producto_id:3,oferta,detalle:{}}]})
  const p=await contratoActual()
  assert.deepEqual([p.plan_snapshot,p.movil.compania_actual,p.movil.modalidad_actual],['7GB','PERSONAL',null])
}))

test('La API de solicitudes ofrece, valida y resuelve el plan elegido por referencia',()=>escenarioPlan(async()=>{
  const p=await contratoActual()
  const tablas={profiles:{activo:true,rol:'VENDEDOR'},operaciones:{usuario_id:'actor'},
    solicitudes_correccion_venta:[],operacion_productos:[p],productos:(await db.query('select * from productos')).rows,
    catalogo_planes_porta:(await db.query('select * from catalogo_planes_porta')).rows}
  const cliente={auth:{getUser:()=>({data:{user:{id:'actor'}}})},
    rpc:async(nombre,args)=>({data:await ejecutar(db,nombre,args)}),
    from(tabla){
      return {data:tablas[tabla]??[],select(){return this},eq(k,v){
        if(tabla==='productos') this.data=this.data.filter(p=>p[k]===v)
        return this
      },in(){return this},order(){return this},limit(){return this},maybeSingle(){return this},single(){return this},
      async insert(x){
        await db.query('update solicitudes_correccion_venta set campo_referido=$1,valor_actual=$2,valor_sugerido=$3',
          [x.campo_referido,x.valor_actual,x.valor_sugerido])
        return {}
      }}
    }}
  const {GET,POST,PATCH}=cargar('app/api/correcciones-venta/route.ts',{
    '@/lib/perfGestion': cargar('lib/perfGestion.ts', {}),
    'next/server':{NextResponse:Response},'@/lib/camposMovil':campos,'@/lib/validarEdicionMovil':edicion,
    '@/lib/rpcCorreccionVenta':rpc,'../../../utils/supabase/admin':{createAdminClient:()=>cliente},
    '../../../utils/supabase/server':{createClient:()=>cliente}
  })
  await db.exec("update solicitudes_correccion_venta set valor_sugerido=null,valor_actual=null")
  const r=await GET({nextUrl:new URL('http://localhost/?operacion_id=venta')})
  const campo=(await r.json()).campos.find(c=>c.clave==='producto.1.plan_snapshot')
  assert.deepEqual(campo.opciones,['3 · 7GB · MOVISTAR'])
  const req=datos=>({json:async()=>({operacion_id:'venta',campo_referido:campo.clave,valor_actual:campo.valor_actual,...datos})})
  assert.equal((await POST(req({valor_sugerido:'7GB'}))).status,409)
  assert.equal((await POST(req({valor_sugerido:campo.opciones[0]}))).status,200)
  tablas.profiles.rol='ADMIN'
  assert.equal((await PATCH(req({accion:'RESOLVER',solicitud_id:1,clave:crypto.randomUUID(),valor_nuevo:campo.opciones[0]}))).status,200)
  assert.equal((await contratoActual()).plan_snapshot,'7GB')
}))

test('Mismos GB con otra compañía cambian la referencia y conservan el precio registrado',()=>escenarioPlan(async()=>{
  await db.exec("update productos set plan='4GB' where id=3")
  const oferta=await consultarFila('select * from productos where id=3')
  await aplicarPlan({productos:[{id:1,contratado:2,producto_id:3,oferta,
    detalle:{compania_actual:'MOVISTAR'},esperados:{compania_actual:'PERSONAL'}}]})
  const p=await contratoActual()
  assert.deepEqual([p.producto_id,p.plan_snapshot,p.origen_snapshot,p.precio_cliente_snapshot],[3,'4GB','MOVISTAR','70'])
}))

test('Un cambio de referencia FWA conserva cuotas históricas vacías y SIMCARD',()=>escenarioPlan(async()=>{
  await db.exec(`update operacion_productos set tipo_producto='LINEA_NUEVA',plan_snapshot='FWA 5G 400G';
    update operacion_producto_movil set es_fwa=true,cuotas_modem=null,forma_pago_modem=null;
    update productos set producto='LINEA NUEVA',plan='FWA 5G 400G',origen=null`)
  const oferta=await consultarFila('select * from productos where id=3')
  await aplicarPlan({productos:[{id:1,contratado:2,producto_id:3,oferta,detalle:{}}]})
  const p=await contratoActual()
  assert.deepEqual([p.producto_id,p.movil.tipo_sim,p.movil.cuotas_modem,p.movil.forma_pago_modem],[3,'SIMCARD',null,null])
}))

test('BAF distingue planes con distinto origen y excluye la sustitución por TV',()=>{
  const base={producto:'INTERNET',plan:'300 MB',origen:'BAF',id:1}
  const lista=[base,{...base,id:2},{...base,id:3,origen:'Otro'},{...base,id:4,producto:'CLARO TV',plan:'TV'}]
  assert.deepEqual(campos.opcionesPlanVenta(lista,'BAF').map(o=>o.value),['1','3'])
})
