// Exportación de contingencia: JSON generado por detectar.mjs -> Excel.
// No modifica Supabase ni Google Sheets.
import ExcelJS from 'exceljs'
import {readFile,mkdir} from 'node:fs/promises'
import path from 'node:path'
const [archivo,carpeta]=process.argv.slice(2)
if(!archivo||!carpeta)throw Error('Uso: node exportar.mjs cambios.json carpeta-nueva')
const informe=JSON.parse(await readFile(archivo,'utf8'))
if(informe.version!==1||!Array.isArray(informe.cambios)||!Array.isArray(informe.faltantes))throw Error('Informe incompatible')
if(informe.faltantes.length)throw Error('Hay productos faltantes: revisar antes de exportar')
await mkdir(carpeta,{mode:0o700})
const grupos=new Map()
function aplanar(o,p='',r={}){
 for(const [k,v] of Object.entries(o??{})){
 const clave=p+k
 if(v!==null&&typeof v==='object'&&!Array.isArray(v))aplanar(v,clave+'.',r)
 else r[clave]=Array.isArray(v)?JSON.stringify(v):v
 }
 return r
}
for(const c of informe.cambios){
 if(!['BAF','FWA','PORTA','LINEA_NUEVA'].includes(c.tipo)||!['ACTUALIZAR','INSERTAR'].includes(c.accion))throw Error('Clasificacion desconocida: '+c.id)
 const destino=c.tipo==='BAF'||c.tipo==='FWA'?'BAF':'Movil'
 const nombre=destino+'_'+(c.accion==='ACTUALIZAR'?'Modificadas':'Nuevas')
 if(!grupos.has(nombre))grupos.set(nombre,[])
 grupos.get(nombre).push({id_producto:c.id,tipo:c.tipo,accion:c.accion,fila_original:c.fila,origen:c.origen,...aplanar(c.datos),...aplanar(c.anterior,'anterior.')})
}
for(const nombre of ['BAF_Modificadas','BAF_Nuevas','Movil_Modificadas','Movil_Nuevas']){
 const filas=grupos.get(nombre)??[]
 const libro=new ExcelJS.Workbook(),hoja=libro.addWorksheet('Recuperacion')
 const claves=[...new Set(['id_producto','tipo','accion','fila_original','origen',...filas.flatMap(Object.keys)])]
 hoja.columns=claves.map(k=>({header:k,key:k,width:Math.min(45,Math.max(15,k.length+2))}))
 for(const fila of filas)hoja.addRow(fila)
 hoja.views=[{state:'frozen',ySplit:1}]
 hoja.getRow(1).font={bold:true}
 await libro.xlsx.writeFile(path.join(carpeta,nombre+'.xlsx'))
 console.log(nombre,filas.length)
}
console.log('Total exportado:',informe.cambios.length)
