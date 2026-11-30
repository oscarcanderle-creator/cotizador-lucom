'use client'
import { useEffect, useState } from 'react'

type Item = { id:string; nombre:string; total:number; claro:number; lucom:number; sin_clasificar:number }
type Opcion = { id:string; nombre:string }
type Fila = { reporte_fija_id:number; id_operacion:string|null; canal:string; fecha_instalacion:string; sds:string|null; ot:string|null; nombre_oficial:string; vendedor_pgl:string|null; entidad_ventas:string|null; grupo_nombre:string; motivo:string; clasificacion:string; resolucion_identidad:string }
type Respuesta = { resumen:Omit<Item,'id'|'nombre'>; canales:Item[]; vendedores:Item[]; grupos:Item[]; motivos:Item[]; diarios:Item[]; opciones:{canales:Opcion[]; vendedores:Opcion[]; grupos:Opcion[]; motivos:string[]}; detalle:Fila[]; totalPaginas:number }
const numero = new Intl.NumberFormat('es-AR')
const fecha = (v:string) => v.split('-').reverse().join('/')
export default function DashboardCancelacionesClient({desde,hasta,oscuro,onClose}:{desde:string;hasta:string;oscuro:boolean;onClose:()=>void}) {
  const [canal,setCanal]=useState('')
  const [grupo,setGrupo]=useState('')
  const [vendedor,setVendedor]=useState('')
  const [motivo,setMotivo]=useState('')
  const [clasificacion,setClasificacion]=useState('')
  const [perspectiva,setPerspectiva]=useState('claro')
  const [pagina,setPagina]=useState(1)
  const [orden,setOrden]=useState<'total'|'claro'|'lucom'>('total')
  const [datos,setDatos]=useState<Respuesta|null>(null)
  const [cargando,setCargando]=useState(true)
  const [error,setError]=useState('')
  const [intento,setIntento]=useState(0)
  useEffect(()=>{
    const abort=new AbortController()
    setCargando(true);setError('')
    const q=new URLSearchParams({desde,hasta,canal,grupo,vendedor,motivo,clasificacion,perspectiva,pagina:String(pagina),limite:'50'})
    fetch('/api/dashboard/cancelaciones-baf?'+q,{signal:abort.signal,cache:'no-store'})
      .then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||'Error de consulta');return d as Respuesta})
      .then(d=>{if(!abort.signal.aborted)setDatos(d)})
      .catch(e=>{if(!abort.signal.aborted){setError(String(e.message||e));setDatos(null)}})
      .finally(()=>{if(!abort.signal.aborted)setCargando(false)})
    return ()=>abort.abort()
  },[desde,hasta,canal,grupo,vendedor,motivo,clasificacion,perspectiva,pagina,intento])
  const cambiar=(setter:(v:string)=>void,v:string)=>{setter(v);setPagina(1)}
  const limpiar=()=>{setCanal('');setGrupo('');setVendedor('');setMotivo('');setClasificacion('');setPagina(1)}
  const borde=oscuro?'border-slate-600':'border-gray-200'
  const secundario=oscuro?'text-slate-300':'text-gray-500'
  const control='mt-1 w-full rounded-lg border px-2 py-2 text-sm '+(oscuro?'bg-slate-800 text-slate-100 border-slate-600':'bg-white text-gray-900 border-gray-300')
  const enlace=oscuro?'text-sky-300':'text-blue-700'
  const panel='rounded-xl border p-3 '+borde
  const ranking=(titulo:string,items:Item[],seleccionar:(v:string)=>void,seleccion:string)=>{
    const filas=[...items].sort((a,b)=>b[orden]-a[orden]||a.nombre.localeCompare(b.nombre,'es'))
    return <section className={panel}><h4 className="mb-2 font-bold">{titulo}</h4><div className="max-h-80 overflow-auto"><table className="w-full text-sm"><thead><tr className={'border-b text-left '+borde}><th>Nombre</th><th className="text-right">Claro</th><th className="text-right">Lucom</th><th className="text-right">Total</th></tr></thead><tbody>{filas.map(x=><tr key={x.id} className={'border-b '+borde+(seleccion===x.id?' bg-blue-500/10':'')}><td className="py-2 pr-2"><button type="button" className={'text-left hover:underline '+enlace} onClick={()=>seleccionar(seleccion===x.id?'':x.id)}>{x.nombre}</button></td><td className="text-right tabular-nums">{x.claro}</td><td className="text-right tabular-nums text-amber-600">{x.lucom}</td><td className="text-right font-bold tabular-nums">{x.total}</td></tr>)}</tbody></table>{!filas.length&&<p className={secundario+' py-3'}>Sin resultados.</p>}</div></section>
  }
  const resumen=datos?.resumen
  const maxDia=Math.max(1,...(datos?.diarios.map(d=>d.total)||[]))
  return <div id="detalle-cancelaciones-admin" className={'mb-4 space-y-4 rounded-xl border p-4 '+borde+' '+(oscuro?'bg-slate-900 text-slate-100':'bg-white text-gray-900')}>
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-lg font-bold">Análisis de Cancelaciones BAF</h3><p className={secundario+' text-xs'}>{fecha(desde)} al {fecha(hasta)} · Fecha de instalación · Agencia · REPFIJA</p></div><button type="button" onClick={onClose} className={enlace+' text-sm underline'}>Cerrar</button></div>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
      <label className="text-xs font-semibold">Perspectiva<select className={control} value={perspectiva} onChange={e=>{cambiar(setPerspectiva,e.target.value);setVendedor('')}}><option value="claro">Entidad de Venta Claro</option><option value="pgl">Vendedor PGL</option></select></label>
      <label className="text-xs font-semibold">Canal<select className={control} value={canal} onChange={e=>cambiar(setCanal,e.target.value)}><option value="">Todos</option>{datos?.opciones.canales.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
      <label className="text-xs font-semibold">Grupo titular<select className={control} value={grupo} onChange={e=>cambiar(setGrupo,e.target.value)}><option value="">Todos</option>{datos?.opciones.grupos.map(x=><option key={x.id} value={x.id}>{x.nombre} ({x.id})</option>)}</select></label>
      <label className="text-xs font-semibold">Vendedor<select className={control} value={vendedor} onChange={e=>cambiar(setVendedor,e.target.value)}><option value="">Todos</option>{datos?.opciones.vendedores.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
      <label className="text-xs font-semibold">Clasificación<select className={control} value={clasificacion} onChange={e=>cambiar(setClasificacion,e.target.value)}><option value="">Todas</option><option value="CLARO">Claro</option><option value="LUCOM">Lucom</option><option value="SIN_CLASIFICAR">Sin clasificar</option></select></label>
      <label className="text-xs font-semibold">Motivo<select className={control} value={motivo} onChange={e=>cambiar(setMotivo,e.target.value)}><option value="">Todos</option>{datos?.opciones.motivos.map(x=><option key={x} value={x}>{x}</option>)}</select></label>
    </div>
    <button type="button" onClick={limpiar} className={enlace+' text-sm underline'}>Limpiar filtros</button>
    {cargando&&<p role="status" className={secundario+' text-sm'}>Consultando cancelaciones...</p>}
    {error&&<p role="alert" className="text-sm text-red-600">{error} <button type="button" className="underline" onClick={()=>setIntento(v=>v+1)}>Reintentar</button></p>}
    {!cargando&&!error&&datos&&resumen&&<>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{([{n:'Canceladas',v:resumen.total,k:'',color:''},{n:'Claro',v:resumen.claro,k:'CLARO',color:'text-blue-500'},{n:'Lucom',v:resumen.lucom,k:'LUCOM',color:'text-amber-600'},{n:'Sin clasificar',v:resumen.sin_clasificar,k:'SIN_CLASIFICAR',color:secundario}]).map(x=><button type="button" key={x.n} onClick={()=>cambiar(setClasificacion,clasificacion===x.k?'':x.k)} className={panel+' text-left '+(clasificacion===x.k?'ring-1 ring-blue-500':'')}><div className={secundario+' text-xs'}>{x.n}</div><div className={'text-2xl font-bold tabular-nums '+x.color}>{numero.format(x.v)}</div><div className={secundario+' text-xs'}>{resumen.total?(x.v/resumen.total*100).toLocaleString('es-AR',{maximumFractionDigits:1}):0}% de la selección</div></button>)}</div>
      <section className={panel}><h4 className="font-bold">Evolución diaria</h4><div className="mt-3 flex h-28 items-end gap-1 overflow-x-auto">{datos.diarios.map(d=><div key={d.id} title={fecha(d.id)+': '+d.total+' (Claro '+d.claro+', Lucom '+d.lucom+')'} className="flex h-full min-w-2 flex-1 flex-col justify-end"><div className="bg-amber-500" style={{height:d.lucom/maxDia*100+'%'}}/><div className="bg-blue-500" style={{height:d.claro/maxDia*100+'%'}}/><div className="bg-gray-400" style={{height:d.sin_clasificar/maxDia*100+'%'}}/></div>)}</div><p className={secundario+' mt-2 text-xs'}>Días con cancelaciones · Azul: Claro · Ámbar: Lucom · Gris: sin clasificar</p></section>
      <label className="block text-xs font-semibold">Orden de rankings <select className={control+' max-w-xs'} value={orden} onChange={e=>setOrden(e.target.value as typeof orden)}><option value="total">Total</option><option value="claro">Claro</option><option value="lucom">Lucom</option></select></label>
      <div className="grid gap-3 xl:grid-cols-2">{ranking('Motivos de cancelación',datos.motivos,v=>cambiar(setMotivo,v),motivo)}{ranking(perspectiva==='claro'?'Ranking de entidades de venta':'Ranking de vendedores PGL',datos.vendedores,v=>cambiar(setVendedor,v),vendedor)}</div>
      {ranking('Canales comerciales',datos.canales,v=>cambiar(setCanal,v),canal)}
      {ranking('Grupos comerciales del titular',datos.grupos,v=>cambiar(setGrupo,v),grupo)}
      <section className={panel}><h4 className="mb-2 font-bold">Detalle de operaciones · {numero.format(resumen.total)}</h4><div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className={'border-b '+borde}>{['Fecha instalación','SDS / OT','Vendedor','Canal','Grupo','Motivo','Clasificación','Ficha'].map(x=><th key={x} className="p-2">{x}</th>)}</tr></thead><tbody>{datos.detalle.map(f=><tr key={f.reporte_fija_id} className={'border-b '+borde}><td className="p-2 whitespace-nowrap">{fecha(f.fecha_instalacion)}</td><td className="p-2">{f.sds||'—'}<div className={secundario}>{f.ot||'—'}</div></td><td className="p-2">{perspectiva==='claro'?f.nombre_oficial:(f.vendedor_pgl||'SIN IDENTIFICAR')}<div className={secundario}>{f.entidad_ventas}</div></td><td className="p-2">{f.canal}</td><td className="p-2">{f.grupo_nombre}</td><td className="p-2">{f.motivo}</td><td className="p-2">{f.clasificacion}</td><td className="p-2">{f.id_operacion?<a className={enlace+' underline'} href={'/gestion-ventas/'+encodeURIComponent(f.id_operacion)} target="_blank" rel="noopener noreferrer">Abrir</a>:<span className={secundario}>Sin ficha PGL</span>}</td></tr>)}</tbody></table></div><div className="mt-3 flex items-center justify-between text-sm"><button type="button" disabled={pagina<=1} onClick={()=>setPagina(p=>p-1)} className={enlace+' disabled:opacity-40'}>Anterior</button><span>{datos.totalPaginas?pagina:0} / {datos.totalPaginas}</span><button type="button" disabled={pagina>=datos.totalPaginas} onClick={()=>setPagina(p=>p+1)} className={enlace+' disabled:opacity-40'}>Siguiente</button></div></section>
      <p className={secundario+' text-xs'}>El grupo corresponde al titular registrado en el Maestro de Entidades Claro. La perspectiva PGL es complementaria y conserva las ventas sin ficha como sin identificar. Los porcentajes representan composición de cancelaciones, no tasas sobre ventas cargadas.</p>
    </>}
  </div>
}
