'use client'
import {useState} from 'react'

export default function SelectorOrigenes({origenes, inicial, individual=false}:{origenes:{id:number;nombre:string;activo:boolean}[];inicial:number[]|null;individual?:boolean}){
 const [hereda,setHereda]=useState(individual&&inicial===null)
 const [ids,setIds]=useState<number[]>(inicial??[])
 const [busqueda,setBusqueda]=useState('')
 return <div className="min-w-0">
  {individual&&<label className="flex gap-2 items-center text-sm mb-1"><input type="checkbox" name="hereda" checked={hereda} onChange={e=>setHereda(e.target.checked)}/> Heredar del grupo</label>}
  <input type="hidden" name="origenes" value={JSON.stringify(ids)}/>
  {!hereda&&<details className="relative rounded border border-gray-300 dark:border-slate-600">
   <summary className="cursor-pointer px-2 py-1.5 text-sm">
    {ids.length?origenes.filter(o=>ids.includes(o.id)).map(o=><span key={o.id} className="inline-block rounded bg-gray-100 dark:bg-slate-700 px-2 py-0.5 mr-1 mb-0.5">{o.nombre}{!o.activo?' (Inactivo)':''}</span>):'Seleccionar orígenes'}
   </summary>
   <div className="border-t p-2 space-y-1 dark:border-slate-700">
    <input value={busqueda} onChange={e=>setBusqueda(e.target.value)} placeholder="Buscar origen..." className="w-full rounded border bg-transparent px-2 py-1 text-sm dark:border-slate-600 dark:text-slate-100"/>
    <div className="max-h-48 overflow-y-auto">
    {origenes.filter(o=>o.nombre.toLowerCase().includes(busqueda.toLowerCase())).map(o=><label key={o.id} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" checked={ids.includes(o.id)} onChange={e=>setIds(prev=>e.target.checked?[...prev,o.id]:prev.filter(id=>id!==o.id))}/>{o.nombre}{!o.activo?' (Inactivo)':''}</label>)}
    </div>
   </div>
  </details>}
 </div>
}
