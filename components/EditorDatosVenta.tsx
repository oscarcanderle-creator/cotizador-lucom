"use client"

import { esCampoMovil, esPlanFwa, lineaNueva, opcionesPorta, origenCompatible } from '@/lib/camposMovil'
import { claveCorreccion, cambiosVenta, verificarGuardado } from '@/lib/correccionVenta'
import { useRouter } from 'next/navigation'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

const N=(v:any)=>String(v??"").trim().toUpperCase()
const input="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 dark:[color-scheme:dark]"

function etiquetaPlanMovil(p:any){
  if (!p) return null
  if(esPlanFwa(p.producto,p.plan)) return "FWA 5G 400G"

  const plan=String(p.plan ?? "").toUpperCase().trim()
  const m=plan.match(/(?:^|\D)(\d+)\s*(?:GB|GIGAS?|G)\b/)
  return m ? `${m[1]}Gb` : plan
}

function catalogoVisible(lista:any[],tipo:string){
  const vistos=new Set<string>()
  const salida:{producto:any;label:string}[]=[]

  for(const p of lista){
    const prod=N(p.producto)
    const origen=N(p.origen)

    if(tipo==="BAF"){
      if(!(prod.includes("INTERNET") || origen==="BAF")) continue

      const label=String(p.plan ?? "").trim()
      if(!label) continue

      const clave=N(label)
      if(vistos.has(clave)) continue
      vistos.add(clave)

      salida.push({producto:p,label})
      continue
    }

    // La API ya validó servicio, segmento, FWA y disponibilidad antes de agrupar.
    const label=etiquetaPlanMovil(p)
    if(!label) continue
    if(vistos.has(label)) continue
    vistos.add(label)

    salida.push({producto:p,label})
  }

  const orden=new Map([
    ["2Gb",1],
    ["4Gb",2],
    ["7Gb",3],
    ["10Gb",4],
    ["30Gb",5],
    ["50Gb",6],
    ["FWA 5G 400G",7],
  ])

  if(tipo==="PORTA" || tipo==="LINEA_NUEVA"){
    salida.sort((a,b)=>(orden.get(a.label)??99)-(orden.get(b.label)??99))
  }

  return salida
}

export default function EditorDatosVenta({operacionId,sesionToken}:{operacionId:string;sesionToken:string}) {
  const [habilitado,setHabilitado]=useState(false)
  const [data,setData]=useState<any>(null)
  const [mensaje,setMensaje]=useState("")
  const [guardando,setGuardando]=useState(false)

  const intento = useRef<{datos:string; clave:string} | null>(null)
  const router = useRouter()
  const [base, setBase] = useState<any>(null)
  const [error, setError] = useState("")
  const aviso = useRef<HTMLDivElement>(null)
  const dialogo = useRef<HTMLDialogElement>(null)
  const envio = useRef<{form: HTMLFormElement, boton: HTMLElement | null} | null>(null)
  const autorizado = useRef<HTMLFormElement | null>(null)
  const cambios = base && data ? cambiosVenta(base, data) : null
  const pendiente = !!cambios || !!(base && error)
  const url = `/api/gestion/datos-venta?operacion_id=${encodeURIComponent(operacionId)}&sesion_token=${encodeURIComponent(sesionToken)}`

  async function leer(url: string) {
    const r = await fetch(url, {cache:"no-store"})
    const j = await r.json()
    if (!r.ok) throw new Error(j.error || "No se pudieron consultar los datos originales.")
    return j
  }

  useEffect(()=>{
    if (!habilitado) return
    let vigente = true
    setMensaje("Cargando datos…")
    leer(url).then(j=>{
      if (vigente) { setBase(j); setData(j); setMensaje("") }
    }).catch(e=>{ if (vigente) { setError(e.message); setMensaje("") } })
    return ()=>{ vigente = false }
  },[habilitado,url])

  useLayoutEffect(()=>{
    if (!pendiente && !guardando) return
    function proteger(e: SubmitEvent) {
      const form = e.target
      if (!(form instanceof HTMLFormElement) || !form.matches("form[data-gestion-producto],form#gestion-unificada")) return
      if (autorizado.current === form) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (guardando) {
        aviso.current?.scrollIntoView({block:"center"})
        return
      }
      envio.current = {form, boton:e.submitter}
      dialogo.current?.showModal()
    }
    function salir(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true }
    document.addEventListener("submit", proteger, true)
    window.addEventListener("beforeunload", salir)
    return ()=>{
      document.removeEventListener("submit", proteger, true)
      window.removeEventListener("beforeunload", salir)
    }
  },[pendiente,guardando])

  function cerrar() {
    intento.current = null
    setHabilitado(false); setData(null); setBase(null); setError(""); setMensaje("")
  }

  function descartar() {
    const destino = envio.current
    dialogo.current?.close()
    cerrar()
    if (!destino) return
    autorizado.current = destino.form
    try { destino.form.requestSubmit(destino.boton) }
    finally { autorizado.current = null; envio.current = null }
  }

  const bafMap=useMemo(()=>new Map((data?.baf??[]).map((x:any)=>[Number(x.producto_operacion_id),x])),[data])
  const movMap=useMemo(()=>new Map((data?.movil??[]).map((x:any)=>[Number(x.producto_operacion_id),x])),[data])

  const setZona=(zona:string,campo:string,valor:any)=>setData((d:any)=>({...d,[zona]:{...d[zona],[campo]:valor}}))
  const setProd=(id:number,campo:string,valor:any)=>setData((d:any)=>({...d,productos:d.productos.map((p:any)=>Number(p.id)===id?{...p,[campo]:valor}:p)}))
  const setDetalle=(tipo:string,id:number,campo:string,valor:any)=>setData((d:any)=>{
    const zona=tipo==="BAF"?"baf":"movil"
    return {...d,[zona]:d[zona].map((x:any)=>Number(x.producto_operacion_id)===id?{...x,[campo]:valor}:x)}
  })

  async function guardar(){
    if (!cambios || guardando) return
    setGuardando(true); setMensaje(""); setError("")
    let resultadoIncierto = true
    try {
      const r=await fetch("/api/gestion/datos-venta",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({operacion_id:operacionId,sesion_token:sesionToken,clave:claveCorreccion(intento,[operacionId,cambios]),...cambios})})
      const j=await r.json()
      if (r.status >= 400 && r.status < 500) resultadoIncierto = false
      if (!r.ok || j.ok !== true) throw new Error(j.error || "El servidor no confirmó la corrección.")
      const ficha = await leer(url)
      if (!verificarGuardado(cambios, ficha)) throw new Error("Los datos leídos no coinciden con la corrección enviada.")
      intento.current = null
      setBase(ficha); setData(ficha)
      setMensaje("Corrección guardada y verificada. La gestión se guarda por separado.")
      router.refresh()
    } catch(e:any) {
      const detalle = e.message || "Error de comunicación con el servidor."
      setError(resultadoIncierto ? detalle + " Verificá la ficha antes de continuar. Algún cambio podría haberse aplicado." : detalle)
    } finally {
      setGuardando(false)
      requestAnimationFrame(()=>aviso.current?.scrollIntoView({block:"center"}))
    }
  }

  if(!habilitado) return <div className="rounded-2xl border border-blue-200 dark:border-slate-700 bg-blue-50 dark:bg-slate-800 p-4 text-gray-900 dark:text-slate-100">
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" className="mt-0.5 h-5 w-5 accent-red-600 dark:[color-scheme:dark]" checked={false} onChange={()=>setHabilitado(true)}/>
      <span><b className="block text-sm">Habilitar edición de datos de la venta</b>
      <small className="mt-1 block text-gray-600 dark:text-slate-400">Cliente, Domicilio y servicios originalmente contratados.</small></span>
    </label>
  </div>

  return <div className="space-y-4 rounded-2xl border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-slate-800 p-4 text-gray-900 dark:text-slate-100">
    <dialog ref={dialogo} className="m-auto max-w-md rounded-xl p-6 backdrop:bg-black/50" aria-labelledby="titulo-correccion">
      <h3 id="titulo-correccion" className="font-bold">Corrección sin confirmar</h3>
      <p className="my-4">Si continuás, se descartarán las ediciones pendientes y se enviará únicamente la gestión. Venta Validada puede bloquear la edición posterior.</p>
      <button type="button" className="rounded-lg border p-3" onClick={()=>{
        dialogo.current?.close(); envio.current=null; aviso.current?.scrollIntoView({block:"center"})
      }}>Volver a la corrección</button>
      <button type="button" className="mt-3 rounded-lg bg-red-700 p-3 text-white" onClick={descartar}>Descartar cambios y continuar con la gestión</button>
    </dialog>
    <label className="flex cursor-pointer gap-3"><input type="checkbox" checked disabled={guardando} onChange={()=>{
      if (!pendiente || window.confirm("¿Descartar los cambios pendientes de la corrección?")) cerrar()
    }} className="h-5 w-5 accent-red-600 dark:[color-scheme:dark]"/><b>Edición de datos de la venta habilitada</b></label>
    <div ref={aviso}>
      {error ? <div role="alert" className="rounded-lg bg-red-100 p-3 font-semibold text-red-900">
        {base ? "Corrección sin confirmar. Se conservan tus ediciones. " : "Error de lectura. "}{error}
      </div> : <div role="status" className="font-semibold">
        {guardando ? "Guardando y verificando la corrección…" : pendiente ? "Hay cambios sin guardar." : mensaje}
      </div>}
    </div>
    {data&&<fieldset disabled={guardando} className="min-w-0 space-y-4">
      <section className="rounded-xl bg-white dark:bg-slate-900 p-4"><h3 className="mb-3 font-semibold">Cliente</h3><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Nombre","nombre","text"],
          ["Apellido","apellido","text"],
          ["Documento","tipo_documento","text"],
          ["DNI","dni","text"],
          ["Fecha nacimiento","fecha_nacimiento","date"],
          ["Teléfono","telefono","text"],
          ["Contacto alternativo","telefono_alternativo","text"],
          ["Correo","email","email"],
        ].map(([label,campo,type])=>
          <label key={campo}>
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">{label}</span>
            <input type={type} className={input} value={data.cliente?.[campo]??""}
              onChange={e=>setZona("cliente",campo,e.target.value)}/>
          </label>
        )}
      </div></section>

      <section className="rounded-xl bg-white dark:bg-slate-900 p-4"><h3 className="mb-3 font-semibold">Domicilio</h3><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Calle / número","calle_nro"],
          ["Entre calles","entre_calles"],
          ["Piso","piso"],
          ["Dpto","dpto"],
          ["Barrio","barrio"],
          ["Localidad","localidad"],
          ["Coordenadas","coordenadas"],
          ["Datos extras","datos_extras"],
        ].map(([label,campo])=>
          <label key={campo}>
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">{label}</span>
            <input className={input} value={data.domicilio?.[campo]??""}
              onChange={e=>setZona("domicilio",campo,e.target.value)}/>
          </label>
        )}
      </div></section>

      {(data.productos??[]).map((p:any)=>{
        const id=Number(p.id),tipo=N(p.tipo_producto),detalle:any=tipo==="BAF"?bafMap.get(id):movMap.get(id)
        const original=base.movil.find((m:any)=>Number(m.producto_operacion_id)===id)
        const esLineaNueva=tipo==="LINEA_NUEVA" || tipo==="FWA"
        const esFwa=tipo==="FWA" || original?.es_fwa===true || esPlanFwa(p.producto_snapshot,p.plan_snapshot)
        const opciones=data.opciones[id]
        const catalogo=catalogoVisible(tipo==="BAF" ? data.catalogo : data.catalogo.filter((c:any)=>
          opciones?.ids.includes(Number(c.id)) && (tipo!=="PORTA" || origenCompatible(detalle?.compania_actual,c.origen))
        ),tipo)
        const productoSeleccionado=(data.catalogo??[]).find((c:any)=>Number(c.id)===Number(p.producto_id))
        const contratado=base.productos.find((item:any)=>Number(item.id)===id)
        const origen=p.producto_id===contratado.producto_id
          ? opciones?.origen : productoSeleccionado?.origen
        const incompatible=tipo==="PORTA" && !origenCompatible(detalle?.compania_actual,origen)
        return <section key={id} className="rounded-xl bg-white dark:bg-slate-900 p-4">
          <h3 className="mb-3 font-semibold">{tipo==="BAF"?"Internet":tipo==="PORTA"?"Portabilidad":"Línea Nueva"} #{p.orden}</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="sm:col-span-2"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Producto / Plan contratado</span>
              <select disabled={tipo!=="BAF" && !opciones?.segmento} className={input} value={p.producto_id??""} onChange={e=>{
                const productoId=e.target.value ? Number(e.target.value) : contratado.producto_id
                const elegido=(data.catalogo??[]).find((c:any)=>Number(c.id)===productoId)
                setProd(id,"producto_id",productoId)
                if(tipo==="LINEA_NUEVA" && etiquetaPlanMovil(elegido)==="FWA 5G 400G"){
                  setDetalle(tipo,id,"tipo_sim","SIMCARD")
                }
              }}>
                {!catalogo.some(c=>Number(c.producto.id)===Number(contratado.producto_id)) &&
                  <option value={contratado.producto_id??""}>{contratado.plan_snapshot ?? "Plan contratado"} · {opciones?.origen}</option>}
                {p.producto_id!==contratado.producto_id && !catalogo.some(c=>Number(c.producto.id)===Number(p.producto_id)) &&
                  <option disabled value={p.producto_id}>{productoSeleccionado?.plan} · Revisá la selección</option>}
                {catalogo.map((c:any)=><option key={c.producto.id} value={c.producto.id}>{c.label}</option>)}
              </select>
              {tipo!=="BAF" && <small className="block">{opciones?.segmento
                ? `Segmento ${opciones.segmento}${catalogo.length ? "" : " · Sin planes compatibles disponibles"}`
                : "Segmento indeterminado. Se conserva el plan original."}</small>}
              {incompatible && <small className="text-amber-700 dark:text-amber-300">El origen del producto no coincide con la compañía. Revisá el plan antes de cambiarla.</small>}
            </label>
            {(tipo==="BAF"
              ? [
                  ["Modalidad","modalidad_plan"],
                  ["TV","tv"],
                  ["Cantidad decos","cantidad_decos"],
                  ["Horario contacto","horario_contacto"],
                ]
              : [
                  ["Número línea","numero_linea"],
                  ["NIM","nim"],
                  ["Compañía actual","compania_actual"],
                  ["PRE / POS","modalidad_actual"],
                  ["Tipo SIM","tipo_sim"],
                  ...(tipo==="PORTA" ? [["Línea Titular (SI/NO)","linea_titular"]] : []),
                ]
            ).map(([label,campo])=>
              <label key={campo}>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">{label}</span>
                {esCampoMovil(campo) && esLineaNueva ? (
                  <input className={input} value={lineaNueva[campo]} readOnly />
                ) : esCampoMovil(campo) && tipo==="PORTA" ? (
                  <select className={input} value={detalle?.[campo]??""}
                    onChange={e=>setDetalle(tipo,id,campo,e.target.value)}>
                    <option value="" disabled>Seleccionar...</option>
                    {original?.[campo] && !opcionesPorta[campo].includes(original[campo]) &&
                      <option value={original[campo]}>{original[campo]} (histórico)</option>}
                    {opcionesPorta[campo].map(valor=><option key={valor} value={valor}>{valor}</option>)}
                  </select>
                ) : campo==="tipo_sim" ? (
                  <select
                    className={input}
                    value={esFwa ? "SIMCARD" : N(detalle?.[campo])}
                    disabled={esFwa}
                    onChange={e=>setDetalle(tipo,id,campo,e.target.value)}
                  >
                    {esFwa ? (
                      <option value="SIMCARD">SIMCARD</option>
                    ) : (
                      <>
                        <option value="">Seleccionar...</option>
                        <option value="SIMCARD">SIMCARD</option>
                        <option value="ESIM">eSIM</option>
                      </>
                    )}
                  </select>
                ) : (campo==="tv" || campo==="linea_titular") ? (
                  <select
                    className={input}
                    value={
                      detalle?.[campo] === true ||
                      N(detalle?.[campo]) === "SI" ||
                      N(detalle?.[campo]) === "TRUE"
                        ? "SI"
                        : "NO"
                    }
                    onChange={e=>
                      setDetalle(
                        tipo,
                        id,
                        campo,
                        (campo==="linea_titular" || campo==="tv")
                          ? e.target.value==="SI"
                          : e.target.value
                      )
                    }
                  >
                    <option value="NO">NO</option>
                    <option value="SI">SI</option>
                  </select>
                ) : (
                  <input
                    className={input}
                    value={detalle?.[campo]??""}
                    onChange={e=>setDetalle(tipo,id,campo,e.target.value)}
                  />
                )}
              </label>
            )}
          </div>
        </section>
      })}
      <div className="flex justify-end"><button type="button" onClick={guardar} disabled={guardando || !cambios} className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{guardando?"Guardando...":"Guardar corrección de datos"}</button></div>
    </fieldset>}
  </div>
}
