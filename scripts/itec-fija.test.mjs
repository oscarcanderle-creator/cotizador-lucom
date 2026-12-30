import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as csv from '../lib/reportes/leerCsvClaro.ts'

function cargar(path, dependencias) {
  const source = readFileSync(new URL('../' + path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  })
  const api = {}
  new Function('exports', 'require', outputText)(api, id => dependencias[id.split('/').pop()])
  return api
}
const itecFija = cargar('lib/reportes/itecFija.ts', { leerCsvClaro: csv })
const venta = (campos = {}) => Object.assign(Array(44).fill(''), {
  0:'V', 2:'01/01/2026 9:15', 9:'123', 12:'00000001FAE', 13:'00000001', 15:'200 MB',
  19:'Apellido', 20:'Cliente', 22:'DNI', 23:'12345678', 27:'3511234567',
  28:'prueba@example.org', 29:'Calle', 30:'1', 36:'Ciudad', ...campos,
})

function entorno(registros = []) {
  const altas = []
  const admin = {
    from(tabla) {
      if (tabla === 'profiles') return {
        select: () => ({ not: () => ({data:[{id:'v', activo:true, dni_vendedor:'123'}]}) }),
      }
      assert.equal(tabla, 'gestion_producto_baf')
      return {
        select(){return this}, order(){return this}, limit(){return this},
        gt(_, id){this.after = id; return this},
        get data(){return registros?.filter(r => r.id > (this.after ?? 0)).slice(0,1)},
      }
    },
    rpc(nombre, {p}) {
      assert.equal(nombre, 'importar_venta_itec_fija')
      altas.push(p)
      registros.push({id:registros.length+1, sds:p.sds, orden_trabajo:p.ot})
      return {data:{estado:'CREADA'}}
    },
  }
  const cliente = {
    auth:{getUser:()=>({data:{user:{id:'a'}}})},
    from:()=>({select:()=>({eq:()=>({single:()=>({data:{activo:true,rol:'ADMIN'}})})})}),
  }
  const ejecutar = async (accion, ...filas) => {
    const ruta = cargar('app/api/reportes/importar/itec-fija/'+accion+'/route.ts', {
      server:{ NextResponse:Response, createClient:()=>cliente },
      admin:{ createAdminClient:()=>admin }, itecFija,
    })
    const texto = [itecFija.headersItec,...filas].map(f=>f.join(';')).join('\r\n')
    const fd = new FormData()
    fd.set('archivo',new File([Buffer.from(texto,'latin1')],'itec.csv'))
    return (await ruta.POST({formData:async()=>fd})).json()
  }
  return {altas, ejecutar}
}

test('PV no reserva claves ni requiere datos de venta', async () => {
  const {altas, ejecutar} = entorno()
  const filas = [venta({0:'PV'}), venta({0:' pv ',12:'',13:''}), venta()]
  const previo = await ejecutar('validar', ...filas)
  assert.equal(previo.preventas_omitidas,2)
  assert.equal(previo.nuevas,1)
  assert.equal(altas.length,0)
  const resultado = await ejecutar('confirmar', ...filas)
  assert.equal(resultado.preventas_omitidas,2)
  assert.equal(resultado.cantidad_pendientes,0)
  assert.deepEqual(altas.map(p=>p.tipo_itec),['V'])
  assert.equal((await ejecutar('confirmar', ...filas)).sin_cambios,1)
  assert.equal(altas.length,1)
})

test('control independiente de SDS y OT en distintas páginas de PGL', async () => {
  const {altas, ejecutar} = entorno([
    {id:1,sds:' 00000001fae ',orden_trabajo:'00000001'},
    {id:2,sds:null,orden_trabajo:'00000002'},
  ])
  for (const accion of ['validar','confirmar']) {
    const r = await ejecutar(accion,venta(),venta({13:'00000003'}),venta({12:'00000002FAE',13:'00000002'}))
    assert.equal(r.existentes,1)
    assert.equal(r.cantidad_pendientes,2)
    assert.match(r.pendientes[0].motivos[0],/SDS/)
    assert.match(r.pendientes[1].motivos[0],/OT/)
  }
  assert.equal(altas.length,0)
})

test('confirmación directa controla ambas claves dentro del CSV', async () => {
  const {altas, ejecutar} = entorno()
  const r = await ejecutar('confirmar',venta(),venta(),venta({12:'00000002FAE'}),venta({13:'00000002'}))
  assert.equal(r.duplicados_archivo,1)
  assert.equal(r.cantidad_pendientes,2)
  assert.equal(altas.length,1)
})

test('la confirmación vuelve a consultar ventas posteriores a la validación', async () => {
  const registros = []
  const {altas, ejecutar} = entorno(registros)
  assert.equal((await ejecutar('validar',venta())).nuevas,1)
  registros.push({id:1,sds:'00000002FAE',orden_trabajo:'00000001'})
  assert.equal((await ejecutar('confirmar',venta())).cantidad_pendientes,1)
  assert.equal(altas.length,0)
})

test('sin acceso a las claves de PGL se impide el alta',async()=>{
  const {altas, ejecutar} = entorno(null)
  assert.match((await ejecutar('confirmar',venta())).error,/verificar/)
  assert.equal(altas.length,0)
})
