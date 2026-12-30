import test from 'node:test'
import assert from 'node:assert/strict'
import { confirmarTanda, seleccionarGrupo, tamanoTanda } from '../lib/listasPorGrupo.ts'

const gestion = (id, nombre = 'Cadetería', codigo = 'EN_PREPARACION') => ({
  id, medio: { nombre }, estado: { codigo }, estado_entrega_id: 1,
  medio_despacho_chip_id: nombre === 'Cadetería' ? 2 : 3, updated_at: 'original',
})

function entorno(filas, falla) {
  const llamadas = []
  const admin = {
    from(tabla) {
      assert.equal(tabla,'gestiones_entrega')
      return {select:()=>({in:(_, ids)=>({data:filas.filter(g=>ids.includes(g.id))})})}
    },
  }
  const sesion = {
    rpc(nombre,{p_gestion_entrega_id:id}) {
      assert.equal(nombre,'confirmar_gestion_entrega_lista')
      llamadas.push(id)
      return {error:id===falla ? {message:'Datos incompletos'} : null}
    },
  }
  return {sesion,admin,llamadas}
}

test('grupos independientes y solo en preparación',()=>{
  const filas = [gestion(1),gestion(2,'Lucom Terreno'),gestion(3,'Terreno'),
    gestion(4,'Andreani'),gestion(5,'Cadetería','LISTA_PARA_ENTREGA')]
  assert.deepEqual(seleccionarGrupo(filas,'CADETERIA').map(g=>g.id),[1])
  assert.deepEqual(seleccionarGrupo(filas,'LUCOM TERRENO').map(g=>g.id),[2,3])
  assert.deepEqual(seleccionarGrupo(filas,'OTROS'),[])
  assert.deepEqual(seleccionarGrupo([], 'CADETERIA'),[])
})

test('abarca varias páginas sin incluir gestiones fuera del filtro ni duplicarlas',async()=>{
  const filas = Array.from({length:40},(_,i)=>gestion(i+1))
  const grupo = seleccionarGrupo(filas.slice(5),'CADETERIA')
  const {sesion,admin,llamadas} = entorno(filas)
  let listas = 0
  for(let i=0;i<grupo.length;i+=tamanoTanda) listas+=await confirmarTanda(sesion,admin,grupo,i)
  assert.equal(listas,35)
  assert.deepEqual(llamadas,grupo.map(g=>g.id))
})

test('omite cambios de medio, estado, versión y bajas, y continúa tras un rechazo',async()=>{
  const inicial = [1,2,3,4,5,6].map(id=>gestion(id))
  const {sesion,admin,llamadas} = entorno([gestion(1,'Terreno'),{...gestion(2),estado_entrega_id:9},
    {...gestion(3),updated_at:'nueva'},gestion(5),gestion(6)],5)
  assert.equal(await confirmarTanda(sesion,admin,inicial,0),1)
  assert.deepEqual(llamadas,[5,6])
})

test('no acepta desplazamientos manipulados',async()=>{
  const {sesion,admin,llamadas} = entorno([])
  for(const i of [-1,1,10,null]) await assert.rejects(confirmarTanda(sesion,admin,[gestion(1)],i))
  assert.deepEqual(llamadas,[])
})
