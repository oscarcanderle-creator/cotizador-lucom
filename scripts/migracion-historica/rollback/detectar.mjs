// Captura de referencia y comparación de rollback. Solo SELECT en Supabase.
import dotenv from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { readFile, writeFile } from 'node:fs/promises'
dotenv.config({path:'.env.local'})
const url=process.env.NEXT_PUBLIC_SUPABASE_URL
const key=process.env.SUPABASE_SECRET_KEY
if(!url || !key) throw Error('Falta configuración Supabase')
const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}})
const [modo,archivo,salida]=process.argv.slice(2)
if(!['capturar','comparar'].includes(modo)||!archivo||(modo==='comparar'&&!salida)) throw Error('Uso: capturar referencia.json | comparar referencia.json cambios.json')
async function leer(tabla,orden='id',campos='*'){
 const filas=[]
 for(let i=0;;i+=500){
  const {data,error}=await db.from(tabla).select(campos).order(orden).range(i,i+499)
  if(error) throw Error(tabla+': '+error.message)
  filas.push(...data)
  if(data.length<500)return filas
 }
}
const tablas=['operaciones','clientes','domicilios','operacion_productos','operacion_producto_baf','operacion_producto_movil','gestion_producto_baf','gestion_producto_movil','migracion_historica_registros']
const datos=Object.fromEntries(await Promise.all(tablas.map(async t=>[t,await leer(t,t==='operaciones'?'id_operacion':t.startsWith('operacion_producto_')?'producto_operacion_id':'id')])))
const mapa=(arr,c)=>new Map(arr.map(x=>[String(x[c]),x]))
const op=mapa(datos.operaciones,'id_operacion'),cli=mapa(datos.clientes,'id'),dom=mapa(datos.domicilios,'id'),traza=mapa(datos.migracion_historica_registros,'producto_operacion_id')
const detalles=Object.fromEntries(tablas.slice(4,8).map(t=>[t,mapa(datos[t],'producto_operacion_id')]))
const ignorar=new Set(['created_at','updated_at','created_by','updated_by'])
function estable(v){if(Array.isArray(v))return v.map(estable);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().filter(k=>!ignorar.has(k)).map(k=>[k,estable(v[k])]));return v}
const registros=[]
for(const p of datos.operacion_productos){
 const o=op.get(String(p.operacion_id)),t=traza.get(String(p.id))
 if(!o)throw Error('Producto sin operación: '+p.id)
 const clase=t?.datos_origen?._migracion?.clase
 if(t&&clase!=='SHEET_ACTIVO')continue
 if(!t&&String(o.id_operacion).startsWith('HIST-'))throw Error('Histórico sin trazabilidad: '+o.id_operacion)
 registros.push({id:String(p.id),tipo:p.tipo_producto,origen:t?.origen??null,fila:t?.fila_origen??null,traza:t??null,datos:estable({operacion:o,cliente:cli.get(String(o.cliente_id))??null,domicilio:dom.get(String(o.domicilio_id))??null,producto:p,...Object.fromEntries(Object.entries(detalles).map(([k,m])=>[k,m.get(String(p.id))??null]))})})
}
const actual={version:1,proyecto:url,fecha:new Date().toISOString(),registros}
if(modo==='capturar'){
 if(registros.some(r=>!r.traza))throw Error('La referencia debe capturarse antes de habilitar ventas nuevas')
 if(registros.length!==18157)throw Error('Referencia definitiva incompleta: '+registros.length+' de 18157')
 const claves=new Set(registros.map(r=>r.origen+':'+r.fila))
 if(claves.size!==registros.length)throw Error('Filas de origen duplicadas en referencia')
 await writeFile(archivo,JSON.stringify(actual,null,2),{flag:'wx',mode:0o600})
 console.log('Referencia capturada:',registros.length)
}else{
 const base=JSON.parse(await readFile(archivo,'utf8'))
 if(base.version!==1||base.proyecto!==url)throw Error('Referencia incompatible')
 const anterior=mapa(base.registros,'id'),presente=mapa(registros,'id')
 if(anterior.size!==base.registros.length)throw Error('Referencia con IDs duplicados')
 if(presente.size!==registros.length)throw Error('Productos actuales con IDs duplicados')
 const cambios=[],faltantes=[]
 for(const r of registros){
 const a=anterior.get(r.id)
 if(!a&&r.traza)throw Error('Histórico activo fuera de referencia: '+r.id)
 if(!a&&!r.traza&&!r.datos?.operacion?.fecha_hora)throw Error('Nueva operación sin fecha: '+r.id)
 if(!a||JSON.stringify(a.datos)!==JSON.stringify(r.datos))cambios.push({...r,accion:a?'ACTUALIZAR':'INSERTAR',anterior:a?.datos??null})
 }
 for(const a of base.registros)if(!presente.has(a.id))faltantes.push(a.id)
 const resumen={}
 for(const r of cambios){const k=r.accion+':'+r.tipo;resumen[k]=(resumen[k]??0)+1}
 await writeFile(salida,JSON.stringify({version:1,fecha:actual.fecha,resumen,faltantes,cambios},null,2),{flag:'wx',mode:0o600})
 console.table(resumen)
 console.log('Faltantes (requieren revisión):',faltantes.length)
 if(faltantes.length)process.exitCode=1
}
