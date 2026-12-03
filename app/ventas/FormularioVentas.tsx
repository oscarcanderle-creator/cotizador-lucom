'use client'

import { FormEvent, useMemo, useRef, useState, useTransition } from 'react'
import AppHeader from '../../components/AppHeader'

type ProductoCatalogo = { id:number; negocio:string; catalogo_plan_id:number|null; producto:string; origen:string|null; plan:string; precio_lista:number; descuento_normal:number|null; precio_cliente:number|null; beneficios:string|null }
type ResultadoGuardado = { ok:boolean; mensaje:string; idOperacion?:string }
type Props = { nombreUsuario:string; vendedor:string; rol:string; puedeGestionarVentas:boolean; puedeOrigenBotIaLc:boolean; origenes:string[]; zonas:string[]; tiposDomicilio:string[]; productos:ProductoCatalogo[]; guardarVenta:(formData:FormData)=>Promise<ResultadoGuardado>; buscarClientePorDocumento:(tipoDocumento:string,numeroDocumento:string)=>Promise<any> }
type ServicioNuevo = { id:number; tipo:'BAF'|'PORTA'|'LINEA_NUEVA'; tv:'NO'|'SI'; decos:'0'|'1'|'2' }
type ServicioExistente = { id:number; tipo:'BAF'|'LINEA_MOVIL'; modalidad:string }
type ClienteBuscado = { nombre:string|null; apellido:string|null; fecha_nacimiento:string|null; email:string|null; telefono:string|null; telefono_alternativo:string|null }
type DomicilioBuscado = { id:number; calle_nro:string|null; piso:string|null; dpto:string|null; entre_calles:string|null; barrio:string|null; localidad:string|null; coordenadas:string|null; datos_extras:string|null }
type OperacionBuscada = { domicilio_venta?:DomicilioBuscado|null; estado_historico?:string|null; id_operacion:string; fecha_hora:string|null; vendedor:string|null; origen_dato:string|null; operacion_productos?:Array<{id:number;tipo_producto:string|null;producto_snapshot:string|null;plan_snapshot:string|null;gestion_producto_baf?:({estado_claro:string|null;motivo_estado?:string|null;estados_baf?:{nombre:string|null}|null})|Array<{estado_claro:string|null;motivo_estado?:string|null;estados_baf?:{nombre:string|null}|null}>;gestion_producto_movil?:Array<{estados_porta?:{nombre:string|null}|null;estados_bboo?:{nombre:string|null}|null}>}> }


const companias=['PERSONAL','MOVISTAR','TUENTI']
const tiposDocumento=['DNI','CUIT','LC','LE']
const inputClass='w-full min-h-11 border border-gray-300 dark:border-slate-600 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 outline-none transition focus:border-red-500 focus:ring-2 focus:ring-red-100'

function Campo({label,name,type='text',required=false,placeholder,inputMode,maxLength,pattern,defaultValue}:{label:string;name:string;type?:string;required?:boolean;placeholder?:string;inputMode?:'text'|'numeric'|'tel'|'email';maxLength?:number;pattern?:string;defaultValue?:string}){
 return <label className="block"><span className="block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400 mb-1">{label}{required?' *':''}</span><input className={inputClass} name={name} type={type} required={required} placeholder={placeholder} inputMode={inputMode} maxLength={maxLength} pattern={pattern} defaultValue={defaultValue}/></label>
}

function CampoTelefono({label,name,required=false,defaultValue}:{label:string;name:string;required?:boolean;defaultValue?:string}){
 const permitido=/^(?:$|[1-46-9]\d{0,9})$/
 const teclasControl=new Set(['Backspace','Delete','ArrowLeft','ArrowRight','Tab','Home','End'])

 return <label className="block">
  <span className="block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400 mb-1">{label}{required?' *':''}</span>
  <input
   className={inputClass}
    name={name}
    defaultValue={defaultValue}
    type="tel"
   required={required}
   inputMode="numeric"
   maxLength={10}
   pattern="[1-46-9][0-9]{9}"
   title="Debe contener exactamente 10 dígitos y no comenzar con 0 ni 5."
   onKeyDown={(e)=>{
    if(e.ctrlKey||e.metaKey||e.altKey||teclasControl.has(e.key)) return
    if(!/^\d$/.test(e.key)){e.preventDefault();return}
    const input=e.currentTarget
    const inicio=input.selectionStart??input.value.length
    const fin=input.selectionEnd??inicio
    const resultado=input.value.slice(0,inicio)+e.key+input.value.slice(fin)
    if(!permitido.test(resultado)) e.preventDefault()
   }}
   onPaste={(e)=>{
    const input=e.currentTarget
    const pegado=e.clipboardData.getData('text')
    const inicio=input.selectionStart??input.value.length
    const fin=input.selectionEnd??inicio
    const resultado=input.value.slice(0,inicio)+pegado+input.value.slice(fin)
    if(!permitido.test(resultado)) e.preventDefault()
   }}
   onInput={(e)=>{
    if(!permitido.test(e.currentTarget.value)) e.currentTarget.value=''
   }}
  />
 </label>
}
function Selector({label,name,opciones,required=false,defaultValue='',value,onChange}:{label:string;name:string;opciones:{value:string;label:string}[];required?:boolean;defaultValue?:string;value?:string;onChange?:(value:string)=>void}){
 const controlado=value!==undefined
 return <label className="block"><span className="block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400 mb-1">{label}{required?' *':''}</span><select className={inputClass} name={name} required={required} {...(controlado?{value,onChange:(e:React.ChangeEvent<HTMLSelectElement>)=>onChange?.(e.target.value)}:{defaultValue})}><option value="">Seleccionar</option>{opciones.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label>
}
const opts=(xs:string[])=>xs.map(x=>({value:x,label:x}))

function etiquetaPlanMovil(p:ProductoCatalogo){
 const todo=`${p.producto ?? ''} ${p.plan ?? ''}`.toUpperCase().replace(/\s+/g,' ').trim()
 if(todo.includes('FWA') && todo.includes('5G') && /400\s*G/.test(todo)) return 'FWA 5G 400G'

 const plan=String(p.plan ?? '').toUpperCase().trim()
 const m=plan.match(/(?:^|\D)(2|4|7|10|30|50)\s*(?:GB|GIGAS?|G)\b/)
 return m ? `${m[1]}Gb` : null
}

function opcionesPlanesMoviles(lista:ProductoCatalogo[]){
 const vistos=new Set<string>()
 const opciones:{value:string;label:string}[]=[]
 for(const p of lista){
  const label=etiquetaPlanMovil(p)
  if(!label || vistos.has(label)) continue
  vistos.add(label)
  opciones.push({value:String(p.id),label})
 }
 const orden=new Map([['2Gb',1],['4Gb',2],['7Gb',3],['10Gb',4],['30Gb',5],['50Gb',6],['FWA 5G 400G',7]])
 return opciones.sort((a,b)=>(orden.get(a.label)??99)-(orden.get(b.label)??99))
}

export default function FormularioVentas({nombreUsuario,vendedor,rol,puedeGestionarVentas,puedeOrigenBotIaLc,origenes,zonas,tiposDomicilio,productos,guardarVenta,buscarClientePorDocumento}:Props){
  const [tipoBusqueda,setTipoBusqueda]=useState('DNI')
  const [documentoBusqueda,setDocumentoBusqueda]=useState('')
  const [buscandoCliente,setBuscandoCliente]=useState(false)
  const [mensajeBusqueda,setMensajeBusqueda]=useState('')
  const [consultaLista,setConsultaLista]=useState(false)
  const [clienteBuscado,setClienteBuscado]=useState<ClienteBuscado|null>(null)
  const [domiciliosBuscados,setDomiciliosBuscados]=useState<DomicilioBuscado[]>([])
  const [domicilioElegido,setDomicilioElegido]=useState('')
  const [operacionesBuscadas,setOperacionesBuscadas]=useState<OperacionBuscada[]>([])
  const secuenciaBusqueda=useRef(0)
  const domicilioActual=domiciliosBuscados.find(d=>String(d.id)===domicilioElegido)
  function invalidarBusqueda(){
    secuenciaBusqueda.current++
    setConsultaLista(false)
    setBuscandoCliente(false)
    setClienteBuscado(null)
    setDomiciliosBuscados([])
    setOperacionesBuscadas([])
    setDomicilioElegido('')
    setMensajeBusqueda('')
  }


  async function consultarDocumento(){
    const secuencia=++secuenciaBusqueda.current
    setBuscandoCliente(true)
    setConsultaLista(false)
    setMensajeBusqueda('')
    try {
      const respuesta=await buscarClientePorDocumento(tipoBusqueda,documentoBusqueda)
      if(secuencia!==secuenciaBusqueda.current) return
      setMensajeBusqueda(respuesta.mensaje)
      if(respuesta.ok){
        setClienteBuscado(respuesta.cliente??null)
        const domicilios:DomicilioBuscado[] = respuesta.domicilios??[]
        setDomiciliosBuscados(domicilios)
        setOperacionesBuscadas(respuesta.operaciones??[])
        const predeterminado = domicilios.find(
          d => Boolean(d.calle_nro?.trim())
        )
        setDomicilioElegido(predeterminado ? String(predeterminado.id) : '')
        setConsultaLista(true)
      }
    } catch {
      if(secuencia===secuenciaBusqueda.current) setMensajeBusqueda('No se pudo consultar el cliente. Intentá nuevamente.')
    } finally {
      if(secuencia===secuenciaBusqueda.current) setBuscandoCliente(false)
    }
  }

 const [nuevos,setNuevos]=useState<ServicioNuevo[]>([])
 const [existentes,setExistentes]=useState<ServicioExistente[]>([])
 const [cargaItec,setCargaItec]=useState(false)
 const [ultimoProducto,setUltimoProducto]=useState<'BAF'|'PORTA'|'LINEA_NUEVA'|null>(null)
 const [origenDato,setOrigenDato]=useState('')
 const [mostrarConfirmacionItec,setMostrarConfirmacionItec]=useState(false)
 const [companiasPorta,setCompaniasPorta]=useState<Record<number,string>>({})
  const [negocioMovil,setNegocioMovil]=useState<'MASIVO'|'PYME'>('MASIVO')
 const [portaTitularId,setPortaTitularId]=useState<number|null>(null)
 const [productosSeleccionados,setProductosSeleccionados]=useState<Record<number,string>>({})
 const [pagosModem,setPagosModem]=useState<Record<number,string>>({})
 const [cuotasModem,setCuotasModem]=useState<Record<number,string>>({})
 const formRef=useRef<HTMLFormElement>(null)
 const itecConfirmadoRef=useRef(false)
 const [guardando,iniciarGuardado]=useTransition(); const [resultado,setResultado]=useState<ResultadoGuardado|null>(null)
 const baf=useMemo(()=>{
  const vistos=new Set<string>()
  return productos
   .filter(p=>p.producto.toUpperCase().includes('INTERNET') || p.origen?.toUpperCase()==='BAF')
   .filter(p=>{
    const clave=[p.plan,p.origen].map(x=>String(x??'').trim().toUpperCase()).join('|')
    if(vistos.has(clave)) return false
    vistos.add(clave)
    return true
   })
 },[productos])
 const claroTv=useMemo(()=>productos.filter(p=>p.producto.trim().toUpperCase()==='CLARO TV').slice(0,1),[productos])
 const habilitaAnadirTv=existentes.some(s=>s.tipo==='BAF'&&s.modalidad==='2PLAY')
 const porta=useMemo(
  ()=>productos.filter(p=>p.negocio===negocioMovil).filter(p=>
   p.producto.toUpperCase()==='PORTABILIDAD' &&
   etiquetaPlanMovil(p)!==null &&
   etiquetaPlanMovil(p)!=='FWA 5G 400G'
  ),
  [productos,negocioMovil]
 )
 const ln=useMemo(
  ()=>productos.filter(p=>p.negocio===negocioMovil).filter(p=>{
   const producto=p.producto.toUpperCase()
   const label=etiquetaPlanMovil(p)
   const esLineaNueva=producto.includes('LINEA NUEVA') || producto.includes('LÍNEA NUEVA')
   const esFwa=label==='FWA 5G 400G'
   return label!==null && (esLineaNueva || esFwa)
  }),
  [productos,negocioMovil]
 )
 const tiposDomicilioInternet=useMemo(()=>{
  const buscar=(texto:string)=>tiposDomicilio.find(x=>x.toUpperCase().includes(texto))
  return [
   {value:buscar('CASA') ?? 'Casa (-3Pisos y -7UF)',label:'Casa (-3Pisos y -7UF)'},
   {value:buscar('EDIFICIO') ?? 'Edificio  (+3 Pisos o + 7UF)',label:'Edificio  (+3 Pisos o + 7UF)'},
  ]
 },[tiposDomicilio])
 const agregar=(tipo:ServicioNuevo['tipo'])=>{
  if(tipo==='BAF'&&nuevos.some(x=>x.tipo==='BAF')) return
  const id=Date.now()+Math.random()
  if(tipo==='PORTA' && !nuevos.some(x=>x.tipo==='PORTA')) setPortaTitularId(id)
  setNuevos(a=>[...a,{id,tipo,tv:'NO',decos:'0'}])
  window.setTimeout(()=>{
   document.getElementById(`servicio-nuevo-${id}`)?.scrollIntoView({behavior:'smooth',block:'start'})
  },0)
 }
 const agregarExistente=()=>setExistentes(a=>[...a,{id:Date.now()+Math.random(),tipo:'BAF',modalidad:'2PLAY'}])
 async function enviar(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
   const form=e.currentTarget
   if(!consultaLista || buscandoCliente){
    setResultado({ok:false,mensaje:'Primero consultá el documento del cliente.'})
    return
   }

  if(!form.checkValidity()){
   form.reportValidity()
   setResultado({ok:false,mensaje:'Completá todos los campos obligatorios antes de guardar.'})
   return
  }

  if(!nuevos.length){
   setResultado({ok:false,mensaje:'Agregá al menos un servicio nuevo a contratar.'})
   return
  }

  if(cargaItec && !itecConfirmadoRef.current){
   setMostrarConfirmacionItec(true)
   return
  }

  itecConfirmadoRef.current=false
  const fd=new FormData(form)
  fd.set('negocio_movil',negocioMovil)
   fd.set('servicios_nuevos_count',String(nuevos.length))
  fd.set('servicios_existentes_count',String(existentes.length))
  setResultado(null)

  iniciarGuardado(async()=>{
   const r=await guardarVenta(fd)
   setResultado(r)
   if(r.ok){
     form.reset()
     invalidarBusqueda()
     setDocumentoBusqueda('')
     setTipoBusqueda('DNI')
    setOrigenDato('')
    setNegocioMovil('MASIVO')
    setNuevos([])
    setExistentes([])
    setCargaItec(false)
    setPortaTitularId(null)
    setProductosSeleccionados({})
    setPagosModem({})
    setCuotasModem({})
   }
  })
 }
 const tituloProducto=(p:ProductoCatalogo)=>[p.plan,p.origen].filter(Boolean).join(' · ')
 return <main className="min-h-screen bg-gray-100 dark:bg-slate-900 text-gray-900 dark:text-slate-100"><AppHeader rol={rol} usuario={nombreUsuario} actual="VENTAS" puedeGestionarVentas={puedeGestionarVentas}/><form ref={formRef} onSubmit={enviar} className="pgl-contenedor max-w-6xl mx-auto px-2.5 py-3 sm:px-5 sm:py-5 pb-24">
   <section className="mb-3 rounded-2xl border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 p-4">
     <h2 className="mb-2 text-base font-bold">Identificación del cliente</h2>
     <p className="mb-3 text-sm text-gray-600 dark:text-slate-300">Consultá el documento antes de cargar la venta.</p>
     <div className="grid grid-cols-1 gap-3 sm:grid-cols-[180px_1fr_auto] sm:items-end">
       <label className="block">
         <span className="mb-1 block text-xs font-medium">Tipo de documento</span>
         <select className={inputClass} value={tipoBusqueda}
           onChange={e=>{setTipoBusqueda(e.target.value);invalidarBusqueda()}}>
           {tiposDocumento.map(t=><option key={t} value={t}>{t}</option>)}
         </select>
       </label>
       <label className="block">
         <span className="mb-1 block text-xs font-medium">Número de documento</span>
         <input className={inputClass} inputMode="numeric" value={documentoBusqueda}
           onChange={e=>{setDocumentoBusqueda(e.target.value);invalidarBusqueda()}}
           placeholder="Ingresá el número"/>
       </label>
       <button type="button" onClick={consultarDocumento} disabled={buscandoCliente}
         className="min-h-11 rounded-xl bg-red-600 px-5 font-bold text-white disabled:opacity-50">
         {buscandoCliente?'Buscando...':'Buscar cliente'}
       </button>
     </div>
     {mensajeBusqueda&&<p className="mt-3 text-sm font-medium">{mensajeBusqueda}</p>}
     {consultaLista&&<p className="mt-2 text-sm text-green-700 dark:text-green-300">{clienteBuscado?'Cliente encontrado. Revisá los datos antes de continuar.':'Cliente nuevo. Completá sus datos.'}</p>}
   </section>
  {consultaLista&&<>
  {domiciliosBuscados.length>0&&<section className="mb-3 rounded-xl border-2 border-blue-400 bg-blue-50 dark:bg-blue-950/35 p-4">
    <label className="block text-sm font-bold text-blue-950 dark:text-blue-200">📍 Domicilio para esta venta
      <select className={`${inputClass} border-2 border-blue-400 bg-white dark:bg-slate-800 font-semibold shadow-sm`} value={domicilioElegido} onChange={e=>setDomicilioElegido(e.target.value)}>
        <option value="">+ Cargar nuevo domicilio / completar manualmente</option>
        {domiciliosBuscados.map(d=><option key={d.id} value={String(d.id)}>{[d.calle_nro,d.barrio,d.localidad].filter(Boolean).join(' · ')}</option>)}
      </select>
    </label>
    <p className="mt-1 text-xs text-gray-600 dark:text-slate-300">Elegí un domicilio anterior solo si corresponde a esta venta. Todos los datos siguen siendo editables.</p>
  </section>}
  {clienteBuscado&&<section className="mb-3 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-bold text-gray-900 dark:text-slate-100 sm:text-base">Antecedentes comerciales</h3>
      <span className="rounded-full bg-gray-100 dark:bg-slate-900 px-3 py-1 text-xs font-semibold text-gray-600 dark:text-slate-300">
        {operacionesBuscadas.length} {operacionesBuscadas.length===1?'operación':'operaciones'} · últimas 10
      </span>
    </div>
    {operacionesBuscadas.length===0?<p className="mt-3 text-sm text-gray-600 dark:text-slate-300">No hay operaciones anteriores registradas.</p>:
    <div className="mt-3 space-y-3">{operacionesBuscadas.map(op=><article key={op.id_operacion} className="overflow-hidden rounded-xl border border-blue-300 dark:border-blue-800 bg-blue-100 dark:bg-blue-950/50">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-blue-300 dark:border-blue-800 bg-blue-200/80 dark:bg-slate-700 px-3 py-3">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Operación</div>
          <div className="break-all font-mono text-xs font-semibold text-gray-900 dark:text-slate-100 sm:text-sm">{op.id_operacion}</div>
        </div>
        <span className="rounded-lg bg-gray-100 dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold text-gray-700 dark:text-slate-300">
          {op.fecha_hora?new Date(op.fecha_hora).toLocaleDateString('es-AR'):'Sin fecha'}
        </span>
      </div>
      <div className="grid gap-2 px-3 py-3 text-xs text-gray-600 dark:text-slate-300 sm:grid-cols-2">
        <div><span className="font-semibold text-gray-700 dark:text-slate-300">Vendedor: </span><span className="break-words">{op.vendedor||'Sin dato'}</span></div>
        <div><span className="font-semibold text-gray-700 dark:text-slate-300">Origen: </span>{op.origen_dato||'Sin dato'}</div>
        <div className="sm:col-span-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-800 px-3 py-2">
          <span className="font-bold text-gray-800 dark:text-slate-200">📍 Domicilio de la venta: </span>
          <span className="break-words text-gray-800 dark:text-slate-200">
            {op.domicilio_venta
              ? [
                  op.domicilio_venta.calle_nro,
                  op.domicilio_venta.piso && `Piso ${op.domicilio_venta.piso}`,
                  op.domicilio_venta.dpto && `Dpto ${op.domicilio_venta.dpto}`,
                  op.domicilio_venta.barrio,
                  op.domicilio_venta.localidad
                ].filter(Boolean).join(' · ') || 'Sin domicilio registrado'
              : 'Sin domicilio registrado'}
          </span>
        </div>
      </div>
      {(op.operacion_productos??[]).length>0&&<div className="space-y-2 border-t border-blue-300 dark:border-blue-800 px-3 py-3">
        {(op.operacion_productos??[]).map(prod=>{
          const tipo=String(prod.tipo_producto??'').toUpperCase()
          const etiqueta=tipo==='LINEA_NUEVA'?'Línea Nueva':tipo==='PORTA'?'Portabilidad':tipo==='BAF'?'Internet / BAF':(prod.tipo_producto||'Producto').replaceAll('_',' ')
          const gestionBafRaw = prod.gestion_producto_baf
          const gestionBaf = Array.isArray(gestionBafRaw)
            ? gestionBafRaw[0]
            : gestionBafRaw
          const estadoOperativo=gestionBaf?.estados_baf?.nombre
            ||gestionBaf?.estado_claro
            ||prod.gestion_producto_movil?.[0]?.estados_porta?.nombre
            ||prod.gestion_producto_movil?.[0]?.estados_bboo?.nombre
          const esHistorico=!estadoOperativo&&Boolean(op.estado_historico)
          const estado=estadoOperativo
            ||(op.estado_historico ? `Histórico: ${op.estado_historico}` : 'Estado no asignado')
          const observacion=gestionBaf?.motivo_estado
          return <div key={prod.id} className="rounded-lg border border-blue-100 dark:border-blue-800 bg-white dark:bg-slate-800 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-md bg-red-50 dark:bg-red-950/35 px-2 py-1 text-xs font-semibold text-red-800 dark:text-red-200">{etiqueta}</span>
              <span className={`rounded-md px-2 py-1 text-xs font-medium ${estado==='Estado no asignado'?'bg-gray-100 dark:bg-slate-900 text-gray-600 dark:text-slate-300':esHistorico?'bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200':'bg-blue-50 dark:bg-blue-950/35 text-blue-800 dark:text-blue-200'}`}>Estado: {estado}</span>
            </div>
            {(prod.producto_snapshot||prod.plan_snapshot)&&<div className="mt-2 text-sm text-gray-800 dark:text-slate-200">
              {[prod.producto_snapshot,prod.plan_snapshot].filter(Boolean).join(' · ')}
            </div>}
            {observacion&&<div className="mt-2 rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-950 px-3 py-2 text-xs text-gray-700 dark:text-slate-300">
              <span className="font-semibold">Observación de gestión: </span>
              <span className="whitespace-pre-wrap break-words">{observacion}</span>
            </div>}
          </div>
        })}
      </div>}
    </article>)}</div>}
    <p className="mt-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200">Los estados reflejan la gestión comercial registrada, no necesariamente servicios activos hoy. Revisá posibles operaciones pendientes o repetidas.</p>
  </section>}
  <div className="mb-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"><b>PLATAFORMA LUCOM</b> · Nueva venta multiproducto. BAF y móviles se registran únicamente en Supabase.</div>
  <section className="mb-3 rounded-2xl border border-green-300 dark:border-green-800 bg-green-50 dark:bg-green-950/35 p-3">
   <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
    <Selector
     label="Origen del dato"
     name="origen_dato"
     opciones={opts(origenes.filter(o=>(o.trim().toUpperCase()!=='PSR' || vendedor.trim().toUpperCase().startsWith('L1 ')) && (o.trim().toUpperCase()!=='VENTA TERRENO' || vendedor.trim().toUpperCase().startsWith('LT ')) && (!['BOT IA LC','BOT DRIVE LC'].includes(o.trim().toUpperCase()) || (puedeOrigenBotIaLc && o.trim().toUpperCase()==='BOT IA LC'))))}
     value={origenDato}
     onChange={setOrigenDato}
     required
    />
    {origenDato === 'PSR' && (
     <Campo
      label="OBS · ID Prospecto Mis Referidos"
      name="obs"
      required
     />
    )}
   </div>
  </section>
  <section className="mb-3 rounded-xl border bg-white dark:bg-slate-800 px-3 py-2 text-xs text-gray-500 dark:text-slate-400">Usuario <b className="text-gray-800 dark:text-slate-200">{nombreUsuario}</b> · Vendedor <b className="text-gray-800 dark:text-slate-200">{vendedor}</b></section>
  <Seccion n="01" titulo="Cliente"><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
    <Campo label="Nombre" name="nombre" defaultValue={clienteBuscado?.nombre??''} required/>
    <Campo label="Apellido" name="apellido" defaultValue={clienteBuscado?.apellido??''} required/>
    <label className="block"><span className="block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400 mb-1">Documento</span><input className={inputClass} value={tipoBusqueda} readOnly/><input type="hidden" name="tipo_documento" value={tipoBusqueda}/></label>
    <label className="block"><span className="block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400 mb-1">Número</span><input className={inputClass} value={documentoBusqueda.replace(/\D/g,'')} readOnly/><input type="hidden" name="dni" value={documentoBusqueda.replace(/\D/g,'')}/></label>
    <Campo label="Fecha nacimiento" name="fecha_nacimiento" type="date" defaultValue={clienteBuscado?.fecha_nacimiento??''}/>
    <CampoTelefono label="Teléfono" name="telefono" defaultValue={clienteBuscado?.telefono??''} required/>
    <CampoTelefono label="Contacto alternativo" name="telefono_alternativo" defaultValue={clienteBuscado?.telefono_alternativo??''}/>
    <Campo label="Correo cliente" name="email" type="email" inputMode="email" defaultValue={clienteBuscado?.email??''} required/>
  </div></Seccion>
  <div key={domicilioElegido}>
    <Seccion n="02" titulo="Domicilio"><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
      <div className="sm:col-span-2"><Campo label="Calle y Nro" name="domicilio" defaultValue={domicilioActual?.calle_nro??''} required/></div>
      <Campo label="Entre calles" name="entre_calles" defaultValue={domicilioActual?.entre_calles??''}/>
      <Campo label="Piso" name="piso" defaultValue={domicilioActual?.piso??''}/>
      <Campo label="Dpto" name="dpto" defaultValue={domicilioActual?.dpto??''}/>
      <Campo label="Barrio" name="barrio" defaultValue={domicilioActual?.barrio??''}/>
      <Campo label="Localidad" name="localidad" defaultValue={domicilioActual?.localidad??''} required/>
      <Campo label="Coordenadas" name="coordenadas" defaultValue={domicilioActual?.coordenadas??''}/>
      <div className="sm:col-span-2"><Campo label="Datos extras" name="datos_extras" defaultValue={domicilioActual?.datos_extras??''}/></div>
    </div></Seccion>
  </div>
  <Seccion n="03" titulo="Servicios Existentes que Habilitan Convergencia"><p className="text-sm text-gray-600 dark:text-slate-300 mb-3">Registrá solamente servicios Claro que el cliente ya posee. No generan una nueva venta.</p><div className="space-y-3">{existentes.map((s,i)=><div key={s.id} className="rounded-xl border bg-gray-50 dark:bg-slate-950 p-3"><div className="flex justify-between mb-2"><b className="text-sm">Servicio existente {i+1}</b><button type="button" className="text-xs text-red-600 dark:text-red-300" onClick={()=>setExistentes(a=>a.filter(x=>x.id!==s.id))}>Quitar</button></div><div className="grid sm:grid-cols-3 gap-2">
 <label className="block">
  <span className="block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400 mb-1">Tipo *</span>
  <select
   className={inputClass}
   name={`existente_tipo_${i}`}
   value={s.tipo}
   required
   onChange={(e)=>{
    const tipo=e.target.value as ServicioExistente['tipo']
    setExistentes(a=>a.map(x=>x.id===s.id?{...x,tipo,modalidad:tipo==='BAF'?'2PLAY':'POS'}:x))
   }}
  >
   <option value="BAF">Internet Claro</option>
   <option value="LINEA_MOVIL">Línea móvil Claro</option>
  </select>
 </label>
 <Selector
  key={`${s.id}-${s.tipo}`}
  label={s.tipo==='BAF'?'Modalidad':'Tipo Línea'}
  name={`existente_modalidad_${i}`}
  opciones={s.tipo==='BAF'?opts(['2PLAY','3PLAY']):opts(['POS','PRE'])}
  value={s.modalidad}
  onChange={(modalidad)=>setExistentes(a=>a.map(x=>x.id===s.id?{...x,modalidad}:x))}
  required
 />
 {s.tipo==='BAF' ? (
  <Campo label="Observaciones" name={`existente_numero_${i}`}/>
 ) : (
  <CampoTelefono label="NUMERO" name={`existente_numero_${i}`} required/>
 )}
</div></div>)}<button type="button" onClick={agregarExistente} className="rounded-xl border border-dashed border-gray-400 px-4 py-2 text-sm font-semibold">+ Agregar servicio existente</button></div></Seccion>
  <Seccion n="04" titulo="Servicios Nuevos a Contratar">
    <div className="mb-4 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3">
      <label className="block max-w-xs">
        <span className="mb-1 block text-xs font-semibold uppercase text-gray-600 dark:text-slate-300">Segmento comercial móvil</span>
        <select className={inputClass} name="negocio_movil" value={negocioMovil}
          onChange={(e)=>{
            setNegocioMovil(e.target.value as 'MASIVO'|'PYME')
            setProductosSeleccionados({})
            setPagosModem({})
            setCuotasModem({})
          }}>
          <option value="MASIVO">MASIVO</option>
          <option value="PYME">PYME</option>
        </select>
      </label>
      <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Aplica a Portabilidad y Línea Nueva. Internet mantiene su selección actual.</p>
    </div>
   <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-4"><BotonProducto activo={ultimoProducto==='BAF'} onClick={()=>{setUltimoProducto('BAF');agregar('BAF')}} disabled={nuevos.some(x=>x.tipo==='BAF')}>+ Internet</BotonProducto><BotonProducto activo={ultimoProducto==='PORTA'} onClick={()=>{setUltimoProducto('PORTA');agregar('PORTA')}}>+ Portabilidad</BotonProducto><BotonProducto activo={ultimoProducto==='LINEA_NUEVA'} onClick={()=>{setUltimoProducto('LINEA_NUEVA');agregar('LINEA_NUEVA')}}>+ Línea Nueva</BotonProducto></div>
   {rol==='TERRENO'&&nuevos.some(x=>x.tipo==='BAF')&&!habilitaAnadirTv&&(
    <div className="mb-4 rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/35 p-3">
     <div className="flex items-center justify-between gap-4">
      <div>
       <div className="text-sm font-bold text-blue-900 dark:text-blue-200">Carga ITEC</div>
       <div className="text-xs text-blue-700 dark:text-blue-300 mt-0.5">Solo para Internet / BAF. Si está apagado, la venta sigue el circuito normal.</div>
      </div>
      <label className="relative inline-flex cursor-pointer items-center">
       <input type="checkbox" name="carga_itec" value="SI" checked={cargaItec} onChange={(e)=>setCargaItec(e.target.checked)} className="peer sr-only"/>
       <span className="h-7 w-12 rounded-full bg-gray-300 dark:bg-slate-600 transition peer-checked:bg-red-600 after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-5"></span>
      </label>
     </div>
    </div>
   )}
   <div className="space-y-3">{nuevos.map((s,i)=>{
    const companiaPorta=companiasPorta[s.id]??''
    const esAnadirTv=s.tipo==='BAF'&&habilitaAnadirTv
    const lista=s.tipo==='BAF'?(esAnadirTv?claroTv:baf):s.tipo==='PORTA'?(companiaPorta?porta.filter(p=>String(p.origen??'').trim().toUpperCase()===companiaPorta):[]):ln
    const productoSeleccionadoId=productosSeleccionados[s.id]??''
    const productoSeleccionado=lista.find(p=>String(p.id)===productoSeleccionadoId)
    const esFwa=s.tipo==='LINEA_NUEVA' && productoSeleccionado ? etiquetaPlanMovil(productoSeleccionado)==='FWA 5G 400G' : false
    const pagoModem=pagosModem[s.id]??''
    return <div id={`servicio-nuevo-${s.id}`} key={s.id} className="scroll-mt-24 rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/35 p-3"><div className="flex justify-between mb-3"><div><b>{s.tipo==='BAF'?'Internet / BAF':s.tipo==='PORTA'?'Portabilidad':'Línea Nueva'}</b><div className="text-[11px] text-gray-500 dark:text-slate-400">Servicio nuevo {i+1}</div></div><button type="button" onClick={()=>{
 const restantes=nuevos.filter(x=>x.id!==s.id)
 setNuevos(restantes)
 if(s.tipo==='PORTA'){
  const portas=restantes.filter(x=>x.tipo==='PORTA')
  if(portas.length===0) setPortaTitularId(null)
  else if(portaTitularId===s.id || portas.length===1) setPortaTitularId(portas[0].id)
 }
}} className="text-xs text-red-600 dark:text-red-300">Quitar</button></div><input type="hidden" name={`nuevo_tipo_${i}`} value={s.tipo}/>{s.tipo==='BAF'?<>{esAnadirTv?<><div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5"><Selector label="Plan" name={`nuevo_producto_${i}`} opciones={lista.map(p=>({value:String(p.id),label:'AÑADIR TV'}))} required/><Selector label="Modalidad" name={`nuevo_modalidad_${i}`} opciones={opts(['Masivo','Cuit Standard','Cuit BAFE'])} required/><Campo label="Observaciones" name={`nuevo_observaciones_${i}`} required/></div><input type="hidden" name={`nuevo_tipo_domicilio_${i}`} value=""/><input type="hidden" name={`nuevo_tv_${i}`} value="SI"/><input type="hidden" name={`nuevo_decos_${i}`} value="0"/><input type="hidden" name={`nuevo_zona_${i}`} value=""/></>:<><div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5"><Selector label="Plan" name={`nuevo_producto_${i}`} opciones={lista.map(p=>({value:String(p.id),label:tituloProducto(p)}))} required/><Selector label="Tipo domicilio" name={`nuevo_tipo_domicilio_${i}`} opciones={tiposDomicilioInternet} required/><Selector label="Modalidad" name={`nuevo_modalidad_${i}`} opciones={opts(['Masivo','Cuit Standard','Cuit BAFE'])} required/><label className="block">
 <span className="block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400 mb-1">TV *</span>
 <select className={inputClass} name={`nuevo_tv_${i}`} required value={s.tv}
  onChange={(e)=>{const tv=e.target.value as 'NO'|'SI';setNuevos(a=>a.map(x=>x.id===s.id?{...x,tv,decos:tv==='NO'?'0':x.decos}:x))}}>
  <option value="NO">NO</option><option value="SI">SI</option>
 </select>
</label>
<label className="block">
 <span className="block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400 mb-1">Decos adicionales</span>
 <select className={`${inputClass} disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-500 dark:disabled:text-slate-400`} name={`nuevo_decos_${i}`}
  value={s.decos} disabled={s.tv==='NO'}
  onChange={(e)=>{const decos=e.target.value as '0'|'1'|'2';setNuevos(a=>a.map(x=>x.id===s.id?{...x,decos}:x))}}>
  <option value="0">0</option><option value="1">1</option><option value="2">2</option>
 </select>
 {s.tv==='NO' && <input type="hidden" name={`nuevo_decos_${i}`} value="0"/>}
</label><Selector label="Zona" name={`nuevo_zona_${i}`} opciones={opts(zonas)}/><div className="sm:col-span-2"><Campo label="Horario contacto / observaciones" name={`nuevo_observaciones_${i}`} required/></div></div></>}
     {rol==='TERRENO'&&cargaItec&&!esAnadirTv&&(
      <div className="mt-3 rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-800 p-3">
       <div className="mb-3">
        <div className="text-sm font-bold text-blue-900 dark:text-blue-200">Datos de carga ITEC</div>
        <div className="text-xs text-gray-500 dark:text-slate-400">Al guardar, este BAF quedará registrado directamente con estado CARGADO.</div>
       </div>
       <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <Campo label="SDS" name="itec_sds" required pattern="[0-9]{8}[A-Za-z]{3}" maxLength={11} placeholder="8 números + 3 letras"/>
        <Campo label="Orden de Trabajo (OT)" name="itec_ot" required inputMode="numeric" pattern="[0-9]{8}" maxLength={8} placeholder="8 dígitos"/>
        <Campo label="Fecha de Instalación" name="itec_fecha_instalacion" type="date" required/>
        <Selector label="Turno" name="itec_turno" opciones={opts(['Turno Mañana','Turno Tarde'])} required/>
        <Selector label="CIA Celular" name="itec_cia_celular" opciones={opts(['CLARO','PERSONAL','MOVISTAR','TUENTI'])} required/>
       </div>
      </div>
     )}
    </>:<><div className={`grid sm:grid-cols-2 ${s.tipo==='PORTA'?'lg:grid-cols-6':'lg:grid-cols-5'} gap-2.5`}>
     {s.tipo==='PORTA'&&<Selector
      label="Compañía actual"
      name={`nuevo_compania_${i}`}
      opciones={opts(companias)}
      value={companiaPorta}
      onChange={(value)=>setCompaniasPorta(a=>({...a,[s.id]:value}))}
      required
     />}
     {s.tipo==='PORTA'&&<Selector
      label="PRE / POS"
      name={`nuevo_modalidad_actual_${i}`}
      opciones={opts(['POS','PRE'])}
      required
     />}
     {s.tipo==='PORTA'&&<div className="sm:col-span-2">
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
       <Campo label="NIM a portar" name={`nuevo_nim_${i}`} type="tel" inputMode="numeric" pattern="[1-46-9][0-9]{9}" maxLength={10} required/>
       <label className="flex min-h-11 items-center gap-2 rounded-xl border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2">
        <input
         type="checkbox"
         checked={portaTitularId===s.id}
         onChange={()=>setPortaTitularId(s.id)}
         className="h-5 w-5 accent-red-600"
        />
        <span className="whitespace-nowrap text-xs font-semibold text-gray-700 dark:text-slate-300">Línea Titular</span>
       </label>
      </div>
      <input type="hidden" name={`nuevo_linea_titular_${i}`} value={portaTitularId===s.id?'SI':'NO'}/>
     </div>}
     <Selector
      key={`${s.id}-${companiaPorta}`}
      label="Plan"
      name={`nuevo_producto_${i}`}
      opciones={opcionesPlanesMoviles(lista)}
      value={productoSeleccionadoId}
      onChange={(value)=>{
       setProductosSeleccionados(a=>({...a,[s.id]:value}))
       const elegido=lista.find(p=>String(p.id)===value)
       const ahoraFwa=s.tipo==='LINEA_NUEVA' && elegido ? etiquetaPlanMovil(elegido)==='FWA 5G 400G' : false
       if(!ahoraFwa){
        setPagosModem(a=>({...a,[s.id]:''}))
        setCuotasModem(a=>({...a,[s.id]:''}))
       }
      }}
      required
     />
     {esFwa ? (
     <div>
       <label className="block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400 mb-1">
         Tipo SIM
       </label>
       <input
         type="text"
         value="SIMCARD"
         readOnly
         className={`${inputClass} bg-gray-100 dark:bg-slate-900 font-semibold`}
       />
       <input type="hidden" name={`nuevo_sim_${i}`} value="SIMCARD" />
     </div>
   ) : (
     <Selector label="Tipo SIM" name={`nuevo_sim_${i}`} opciones={opts(['ESIM','SIMCARD'])} required/>
   )}

    </div>

    <div className="mt-3 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/35 px-3 py-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="min-w-0 sm:w-48">
          <div className="text-sm font-bold text-blue-900 dark:text-blue-200">CHIP-OK</div>
          <div className="mt-0.5 text-[11px] leading-4 text-blue-700 dark:text-blue-300">
            Opcional. Foto del CHIP utilizado para la línea.
          </div>
        </div>

        <label className="block flex-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-800 px-2.5 py-2">
          <span className="block text-[11px] font-semibold uppercase tracking-wide text-gray-600 dark:text-slate-300">
            CHIP-OK
          </span>
          <input
            type="file"
            name={`chip_ok_${i}`}
            accept="image/jpeg,image/png"
            className="mt-1 block w-full text-xs text-gray-600 dark:text-slate-300 file:mr-2 file:rounded-md file:border-0 file:bg-red-50 file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-red-700 hover:file:bg-red-100"
          />
          <span className="mt-1 block text-[10px] text-gray-500 dark:text-slate-400">
            JPG o PNG · Máx. 10 MB
          </span>
        </label>
      </div>
    </div>

    {esFwa&&(
     <div className="mt-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-3">
      <div className="mb-3">
       <div className="text-sm font-bold text-amber-900 dark:text-amber-200">AVISO · Módem FWA 5G obligatorio</div>
       <div className="mt-1 text-xs text-amber-800 dark:text-amber-200">
        Este Plan requiere la venta de un Módem FWA 5G con un costo por única vez.
       </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-2.5">
       <Selector
        label="Pago Módem"
        name={`nuevo_pago_modem_${i}`}
        opciones={[
         {value:'CONTRA_FACTURA',label:'Contra Factura en Cuotas (sujeto a scoring)'},
         {value:'EFECTIVO',label:'Pago Efectivo'},
         {value:'TARJETA',label:'Pago en Cuotas con tarjeta del Cliente'},
        ]}
        value={pagoModem}
        onChange={(value)=>{
         setPagosModem(a=>({...a,[s.id]:value}))
         setCuotasModem(a=>({...a,[s.id]:value==='EFECTIVO'?'1':''}))
        }}
        required
       />
       {pagoModem==='CONTRA_FACTURA'&&(
        <label className="block">
         <span className="block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400 mb-1">Cuotas contra factura *</span>
         <input className={inputClass} name={`nuevo_cuotas_modem_${i}`} type="number" min="1" max="24" step="1" required
          value={cuotasModem[s.id]??''} onChange={(e)=>setCuotasModem(a=>({...a,[s.id]:e.target.value}))}/>
         <div className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">Hasta 24 cuotas, sujeto a scoring del cliente.</div>
        </label>
       )}
       {pagoModem==='TARJETA'&&(
        <label className="block">
         <span className="block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400 mb-1">Cuotas tarjeta *</span>
         <input className={inputClass} name={`nuevo_cuotas_modem_${i}`} type="number" min="1" max="60" step="1" required
          value={cuotasModem[s.id]??''} onChange={(e)=>setCuotasModem(a=>({...a,[s.id]:e.target.value}))}/>
         <div className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">La financiación depende de la tarjeta del cliente.</div>
        </label>
       )}
       {pagoModem==='EFECTIVO'&&(
        <>
         <input type="hidden" name={`nuevo_cuotas_modem_${i}`} value="1"/>
         <div className="rounded-xl border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/35 px-3 py-2 text-sm text-green-800 dark:text-green-200">Pago único del módem.</div>
        </>
       )}
      </div>
     </div>
    )}
    </>}</div>})}</div>
  {nuevos.some(x=>x.tipo==='PORTA' || x.tipo==='LINEA_NUEVA') && (
   <section className="mt-3 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/35 px-3 py-2.5">
    <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
     <div className="min-w-0 lg:max-w-xs">
      <h3 className="text-sm font-bold text-blue-900 dark:text-blue-200">Documentación DNI del titular</h3>
      <p className="mt-0.5 text-[11px] leading-4 text-blue-700 dark:text-blue-300">Opcional. Podés adjuntar Frente y Dorso por separado o un único PDF que contenga ambas caras.</p>
     </div>
     <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
      <label className="block rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-800 px-2.5 py-2">
       <span className="block text-[11px] font-semibold uppercase tracking-wide text-gray-600 dark:text-slate-300">Frente</span>
       <input type="file" name="dni_frente" accept="image/jpeg,image/png" className="mt-1 block w-full text-xs text-gray-600 dark:text-slate-300 file:mr-2 file:rounded-md file:border-0 file:bg-red-50 file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-red-700 hover:file:bg-red-100"/>
       <span className="mt-1 block text-[10px] text-gray-500 dark:text-slate-400">JPG o PNG · Máx. 10 MB</span>
      </label>
      <label className="block rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-800 px-2.5 py-2">
       <span className="block text-[11px] font-semibold uppercase tracking-wide text-gray-600 dark:text-slate-300">Dorso</span>
       <input type="file" name="dni_dorso" accept="image/jpeg,image/png" className="mt-1 block w-full text-xs text-gray-600 dark:text-slate-300 file:mr-2 file:rounded-md file:border-0 file:bg-red-50 file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-red-700 hover:file:bg-red-100"/>
       <span className="mt-1 block text-[10px] text-gray-500 dark:text-slate-400">JPG o PNG · Máx. 10 MB</span>
      </label>
      <label className="block rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-800 px-2.5 py-2">
       <span className="block text-[11px] font-semibold uppercase tracking-wide text-gray-600 dark:text-slate-300">DNI completo</span>
       <input type="file" name="dni_completo" accept="application/pdf" className="mt-1 block w-full text-xs text-gray-600 dark:text-slate-300 file:mr-2 file:rounded-md file:border-0 file:bg-red-50 file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-red-700 hover:file:bg-red-100"/>
       <span className="mt-1 block text-[10px] text-gray-500 dark:text-slate-400">PDF con Frente + Dorso · Máx. 10 MB</span>
      </label>
     </div>
    </div>
   </section>
  )}
  </Seccion>
  {resultado&&<div className={`mb-3 rounded-xl border px-3 py-3 text-sm font-medium ${resultado.ok?'border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/35 text-green-700 dark:text-green-300':'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/35 text-red-700 dark:text-red-300'}`}>{resultado.mensaje}{resultado.idOperacion&&<div className="font-mono text-xs mt-1">ID: {resultado.idOperacion}</div>}</div>}
  <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-white/95 dark:border-slate-700 dark:bg-slate-800/95 p-2.5 sm:sticky sm:bg-gray-100/95 dark:sm:bg-slate-800/95"><button type="submit" disabled={guardando} className="mx-auto block w-full max-w-6xl sm:w-auto sm:min-w-56 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl px-6 py-3 disabled:opacity-50">{guardando?'Guardando...':'Guardar venta'}</button></div>

  </>}
  {mostrarConfirmacionItec && (
   <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
    <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-800 p-5 shadow-2xl">
     <div className="text-lg font-bold text-red-700 dark:text-red-300">AVISO!</div>
     <p className="mt-2 text-sm text-gray-800 dark:text-slate-200">El tipo venta ITEC no admite corrección posterior.</p>
     <p className="mt-1 text-sm font-semibold text-gray-900 dark:text-slate-100">GUARDAR para confirmar · REVISAR para volver a edición</p>
     <div className="mt-5 flex justify-end gap-2">
      <button type="button" className="rounded-xl border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-semibold text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700"
       onClick={()=>{itecConfirmadoRef.current=false;setMostrarConfirmacionItec(false)}}>
       REVISAR
      </button>
      <button type="button" className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
       onClick={()=>{itecConfirmadoRef.current=true;formRef.current?.requestSubmit();setMostrarConfirmacionItec(false)}}>
       GUARDAR
      </button>
     </div>
    </div>
   </div>
  )}
</form></main>
}
function Seccion({n,titulo,children}:{n:string;titulo:string;children:React.ReactNode}){return <section className="mb-3"><div className="flex items-center gap-2 mb-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-[11px] font-bold text-white">{n}</span><h2 className="font-bold text-sm sm:text-base">{titulo}</h2></div><div className="bg-blue-50 dark:bg-blue-950/35 border border-blue-200 dark:border-blue-800 rounded-2xl p-3 sm:p-4 shadow-sm">{children}</div></section>}
function BotonProducto({children,onClick,disabled=false,activo=false}:{children:React.ReactNode;onClick:()=>void;disabled?:boolean;activo?:boolean}){return <button type="button" disabled={disabled} onClick={onClick} className={`min-h-14 rounded-2xl border-2 px-4 font-bold transition ${activo?'border-red-600 bg-red-600 text-white hover:bg-red-700':'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/35 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900'} ${disabled&&!activo?'opacity-40':''}`}>{children}</button>}
