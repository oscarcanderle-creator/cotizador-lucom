import test from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'
import { readFileSync } from 'node:fs'
import { liberarBloqueoVenta } from '../lib/liberarBloqueoVenta.ts'

function escenario({ usuario = 'yo', fallo = false, reemplazo = false } = {}) {
  const filas = ['a','b','c','d','e'].map(clave => ({
    recurso_clave: clave, sesion_token: 'token-' + clave,
    usuario_id: clave === 'c' ? 'otro' : 'yo',
    tipo_recurso: clave === 'd' ? 'OTRO' : 'VENTA',
    vence_en: clave === 'e' ? '2000-01-01' : '2099-01-01',
  }))
  const liberadas = []
  let consultas = 0
  const admin = {
    from(tabla) {
      consultas++
      assert.equal(tabla,'bloqueos_gestion')
      let resultados = filas
      return {
        select(){return this}, order(){return this}, limit(){return this},
        eq(k,v){resultados = resultados.filter(r=>r[k]===v); return this},
        gt(k,v){resultados = resultados.filter(r=>r[k]>v); return this},
        get data(){return fallo ? null : resultados.map(r=>({...r}))},
      }
    },
  }
  const cliente = {
    auth:{getUser:()=>({data:{user:usuario ? {id:usuario} : null}})},
    rpc(nombre,args){
      const fila = filas.find(r=>r.recurso_clave===args.p_recurso_clave)
      if (reemplazo && fila.recurso_clave==='a') fila.sesion_token='nuevo'
      if (nombre==='validar_bloqueo_gestion') return {data:fila.sesion_token===args.p_sesion_token}
      assert.equal(nombre,'liberar_bloqueo_gestion')
      assert.equal(args.p_tipo_recurso,'VENTA')
      liberadas.push(fila.recurso_clave)
      return {data:{liberado:true}}
    },
  }
  const dependencias = {
    '@/utils/supabase/server':{createClient:()=>cliente},
    '@/utils/supabase/admin':{createAdminClient:()=>admin},
    '@/lib/liberarBloqueoVenta':{liberarBloqueoVenta},
  }
  const src = readFileSync(new URL('../app/liberarVentasAlSalir.ts',import.meta.url),'utf8')
  const js = ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}})
  const api = {}
  new Function('exports','require',js.outputText)(api,k=>dependencias[k])
  return {salir:api.liberarVentasAlSalir,liberadas,consultas:()=>consultas}
}

test('logout libera solo ventas vigentes propias, incluso desde otra sección',async()=>{
  const caso = escenario()
  assert.equal(await caso.salir(),true)
  assert.deepEqual(caso.liberadas,['a','b'])
})
test('un token renovado tras la lectura queda protegido',async()=>{
  const caso = escenario({reemplazo:true})
  assert.equal(await caso.salir(),true)
  assert.deepEqual(caso.liberadas,['b'])
})
test('sin identidad verificada no se consultan ni liberan bloqueos',async()=>{
  const caso = escenario({usuario:null})
  assert.equal(await caso.salir(),false)
  assert.equal(caso.consultas(),0)
})
test('el cierre detecta errores al consultar los bloqueos',async()=>{
  const caso = escenario({fallo:true})
  assert.equal(await caso.salir(),false)
  assert.deepEqual(caso.liberadas,[])
})
