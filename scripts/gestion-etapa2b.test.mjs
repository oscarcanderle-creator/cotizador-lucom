import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { perfGestion } from '../lib/perfGestion.ts'
import { ventaValidada, pinCerrado } from '../lib/gestionMovil.ts'
import { lineaNueva } from '../lib/camposMovil.ts'

const require = createRequire(import.meta.url)
const actor = '00000000-0000-4000-8000-000000000001'
function escenario({rol='ADMIN', tipo='PORTA', incompleto=false, pendiente=false}={}) {
  const lecturas=[]
  const perfil={id:actor, nombre:'Operador',activo:true,rol}
  const medio={id:3,nombre:'Retiro'}
  const db={
    auth:{getUser:async()=>({data:{user:{id:actor}}})},
    rpc:async nombre=>{
      lecturas.push(nombre)
      return {data:nombre==='obtener_bloqueo_gestion'?{bloqueado:true,usuario_id:actor}:{habilitado:true}}
    },
    from(tabla){
      let single=false, columnas=''
      const consulta={
        select(c){columnas=c;return this},
        single(){single=true;return this},maybeSingle(){return this.single()},
        not(){return this},eq(){return this},in(){return this},order(){return this},limit(){return this},
        then(resolve){
          lecturas.push(tabla)
          const filas={
            operaciones:[{id_operacion:'V',usuario_id:'otro',tipo:'PORTA',cliente:{nombre:'Nombre'},domicilio:{localidad:'Ciudad'}}],
            profiles:incompleto && columnas==='id, nombre, vendedor'?[]:[perfil],
            medios_despacho_chip:incompleto && columnas.includes('orden')?[]:[medio],
            operacion_productos:[{id:1,tipo_producto:tipo,activo:true}],
            gestiones_entrega:[{id:2,medio_despacho_chip_id:3}],
            historial_producto:[{producto_operacion_id:1,usuario_id:actor,campo:'medio_despacho_chip_id',valor_nuevo:'3'}],
            solicitudes_correccion_venta:pendiente?[{estado:'PENDIENTE'}]:[],
          }[tabla]??[]
          resolve({data:single?filas[0]??null:filas,error:null})
        },
      }
      return consulta
    },
  }
  function cargar(ruta){
    const fuente=readFileSync(new URL('../'+ruta,import.meta.url),'utf8')
    const js=ts.transpileModule(fuente,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}})
    const api={}
    const modulos={
      'react/jsx-runtime':require('react/jsx-runtime'),
      'next/server':{NextResponse:Response},'@/lib/perfGestion':{perfGestion},
      '@/lib/gestionMovil':{ventaValidada,pinCerrado},'@/lib/camposMovil':{lineaNueva},
      '../../../utils/supabase/server':{createClient:()=>db},
      '../../../utils/supabase/admin':{createAdminClient:()=>db},
    }
    new Function('exports','require',js.outputText)(api,id=>modulos[id]??{default:'div'})
    return api
  }
  return {
    lecturas,
    ficha:()=>cargar('app/gestion-ventas/[id_operacion]/page.tsx').default({params:{id_operacion:'V'},searchParams:{}}),
    consultar:()=>cargar('app/api/correcciones-venta/route.ts').GET({nextUrl:new URL('http://localhost/?operacion_id=V')}),
  }
}

test('Correcciones autoriza antes de leer solicitudes, productos e historial',async()=>{
  const ajena=escenario({rol:'VENDEDOR'})
  assert.equal((await ajena.consultar()).status,403)
  assert.deepEqual(ajena.lecturas,['profiles','operaciones'])
  const gestor=escenario({pendiente:true,tipo:'BAF'})
  const datos=await (await gestor.consultar()).json()
  assert.equal(datos.solicitudes[0].estado,'PENDIENTE')
  assert.equal(datos.puede_solicitar,false)
  assert.ok(datos.campos.some(c=>c.valor_actual==='Nombre'))
  assert.deepEqual(gestor.lecturas.sort(),['profiles','operaciones','solicitudes_correccion_venta','operacion_productos','historial_correcciones_venta'].sort())
})

for(const tipo of ['PORTA','LINEA_NUEVA','BAF']) test(tipo+' conserva la ficha con referencias presentes o recuperadas',async()=>{
  const completa=escenario({tipo})
  const parcial=escenario({tipo,incompleto:true})
  const vista=await completa.ficha()
  // Los medios inactivos deben seguir visibles en el historial, sin agregarse al selector.
  const texto = nodo => Array.isArray(nodo) ? nodo.map(texto).join(' ')
    : typeof nodo === 'string' ? nodo : nodo?.props ? texto(nodo.props.children) : ''
  const respaldo = await parcial.ficha()
  assert.equal(texto(respaldo),texto(vista))
  assert.match(texto(respaldo),/Retiro/)
  assert.match(texto(respaldo),/Operador/)
  const contar=(e,t)=>e.lecturas.filter(x=>x===t).length
  assert.equal(contar(completa,'profiles'),5)
  assert.equal(contar(completa,'medios_despacho_chip'),1)
  assert.equal(contar(parcial,'medios_despacho_chip'),2)
  assert.equal(contar(completa,'evaluar_habilitacion_producto_movil'),tipo==='BAF'?0:1)
  assert.equal(contar(completa,'obtener_bloqueo_gestion'),1)
  assert.equal(contar(completa,'historial_producto'),1)
})
