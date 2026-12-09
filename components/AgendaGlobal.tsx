'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

type Compromiso = { id: number; operacion_id: string; producto: string; tipo_producto: string; fecha_hora: string; motivo: string }
const formato = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' })

export function AgendaBoton() {
  const [cantidad, setCantidad] = useState(0)
  useEffect(() => {
    const recibir = (e: Event) => setCantidad((e as CustomEvent<number>).detail)
    window.addEventListener('pgl-agenda-cantidad', recibir)
    window.dispatchEvent(new Event('pgl-agenda-actualizada'))
    return () => window.removeEventListener('pgl-agenda-cantidad', recibir)
  }, [])
  return <button data-pgl-agenda type="button" title="Mi Agenda" aria-label={`Mi Agenda: ${cantidad} pendientes`}
    onClick={() => window.dispatchEvent(new Event('pgl-agenda-abrir'))}
    className="relative shrink-0 rounded-lg border border-white/35 px-2 py-2 text-sm font-semibold hover:bg-white/10">
    <span aria-hidden="true">▦</span><span className="ml-1 hidden min-[1800px]:inline">Agenda</span>
    {cantidad > 0 && <span className="ml-1 rounded-full bg-white px-1.5 text-xs text-red-700">{cantidad}</span>}
  </button>
}

export default function AgendaGlobal() {
  const pathname = usePathname()
  const [items, setItems] = useState<Compromiso[]>([])
  const [abierto, setAbierto] = useState(false)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [reprogramar, setReprogramar] = useState<number | null>(null)
  const [fecha, setFecha] = useState('')
  const [ahora, setAhora] = useState(Date.now())
  const [avisados, setAvisados] = useState<string[]>([])

  useEffect(() => {
    let vigente = true
    let solicitud = 0
    const cargar = async () => {
      const turno = ++solicitud
      if (!document.querySelector('[data-pgl-agenda]')) {
        setItems([]); setAbierto(false); setAvisados([]); return
      }
      try {
        const res = await fetch('/api/agenda', { cache: 'no-store' })
        if (!vigente || turno !== solicitud) return
        if (!res.ok) { setItems([]); setAbierto(false); setError('No se pudo consultar la agenda.'); return }
        const data = await res.json()
        if (!vigente || turno !== solicitud) return
        setItems(data.compromisos ?? [])
        setError('')
      } catch { if (vigente && turno === solicitud) setError('No se pudo conectar con la agenda.') }
    }
    const abrir = () => { setAbierto(true); void cargar() }
    const actualizar = () => { void cargar() }
    window.addEventListener('pgl-agenda-abrir', abrir)
    window.addEventListener('pgl-agenda-actualizada', actualizar)
    window.addEventListener('focus', actualizar)
    const intervalo = window.setInterval(actualizar, 60000)
    void cargar()
    return () => {
      vigente = false
      window.clearInterval(intervalo)
      window.removeEventListener('pgl-agenda-abrir', abrir)
      window.removeEventListener('pgl-agenda-actualizada', actualizar)
      window.removeEventListener('focus', actualizar)
    }
  }, [pathname])
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('pgl-agenda-cantidad', { detail: items.length }))
  }, [items, pathname])
  useEffect(() => {
    const timer = window.setInterval(() => setAhora(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  async function resolver(id: number, accion: string) {
    if (ocupado) return
    setOcupado(true); setError('')
    try {
      const res = await fetch('/api/agenda', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, accion, fecha_hora: fecha }) })
      const data = await res.json()
      if (!res.ok || !data.ok) throw new Error(data.error || 'No se pudo actualizar.')
      setItems(prev => accion === 'REPROGRAMADO'
        ? prev.map(item => item.id === id ? { ...item, fecha_hora: data.compromiso.fecha_hora } : item).sort((a,b) => Date.parse(a.fecha_hora)-Date.parse(b.fecha_hora))
        : prev.filter(item => item.id !== id))
      setReprogramar(null); setFecha('')
      window.dispatchEvent(new Event('pgl-agenda-actualizada'))
    } catch (e) { setError(e instanceof Error ? e.message : 'Error de conexión.') }
    finally { setOcupado(false) }
  }
  const vencidos = items.filter(item => Date.parse(item.fecha_hora) <= ahora)
  const proximos = items.filter(item => Date.parse(item.fecha_hora) > ahora)
  const aviso = vencidos.find(item => !avisados.includes(item.id + ':' + item.fecha_hora))
  function cerrarAviso() {
    if (aviso) setAvisados(prev => [...prev, aviso.id + ':' + aviso.fecha_hora])
  }
  return <>
  {aviso && !abierto && <section role="alert" className="fixed bottom-24 right-4 z-[60] w-[min(390px,calc(100vw-32px))] rounded-xl border border-amber-400 bg-white p-4 text-gray-900 shadow-xl dark:bg-slate-900 dark:text-slate-100">
    <div className="flex justify-between gap-2"><h2 className="font-bold text-amber-700 dark:text-amber-300">Recordatorio de gestión</h2><button type="button" aria-label="Cerrar aviso" onClick={cerrarAviso}>✕</button></div>
    <p className="mt-2 text-xs">{formato.format(new Date(aviso.fecha_hora))} · Venta {aviso.operacion_id}</p>
    <p className="mt-1 font-semibold text-sm">{aviso.producto}</p>
    <p className="mt-1 whitespace-pre-wrap break-words text-sm">{aviso.motivo}</p>
    <div className="mt-3 flex flex-wrap gap-2 text-xs">
      <Link href={`/gestion-ventas/${encodeURIComponent(aviso.operacion_id)}`} onClick={cerrarAviso} className="rounded bg-blue-700 px-3 py-2 text-white">Ir a la venta</Link>
      <button type="button" onClick={()=>{cerrarAviso();setReprogramar(aviso.id);setFecha('');setAbierto(true)}} className="rounded border px-2 py-2">Posponer</button>
      <button type="button" disabled={ocupado} onClick={()=>{setAbierto(true);void resolver(aviso.id,'REALIZADO')}} className="rounded border px-2 py-2">Marcar realizado</button>
    </div>
  </section>}
  {abierto && <aside aria-label="Mi Agenda" className="fixed right-3 top-20 z-50 w-[min(420px,calc(100vw-24px))] max-h-[80vh] overflow-y-auto rounded-2xl border border-gray-200 bg-white p-4 text-gray-900 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
    <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Mi Agenda</h2><button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar agenda">✕</button></div>
    {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    {!items.length && <p className="mt-4 text-sm">No tenés compromisos pendientes.</p>}
    {[{titulo:'Vencidos',lista:vencidos},{titulo:'Próximos compromisos',lista:proximos}].map(grupo => grupo.lista.length > 0 && <section key={grupo.titulo} className="mt-4">
      <h3 className={`text-sm font-bold ${grupo.titulo==='Vencidos'?'text-red-600 dark:text-red-400':''}`}>{grupo.titulo} ({grupo.lista.length})</h3>
      {grupo.lista.map(item => <article key={item.id} className="mt-2 rounded-xl border border-gray-200 p-3 dark:border-slate-700">
        <p className="text-xs font-semibold">{formato.format(new Date(item.fecha_hora))}</p>
        <p className="mt-1 text-sm font-bold">{item.producto} · {item.tipo_producto}</p>
        <p className="text-xs opacity-70">Venta {item.operacion_id}</p>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm">{item.motivo}</p>
        <Link href={`/gestion-ventas/${encodeURIComponent(item.operacion_id)}`} onClick={() => setAbierto(false)} className="mt-2 inline-block text-sm font-semibold text-blue-700 dark:text-blue-300">Ir a la venta</Link>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          <button disabled={ocupado} type="button" onClick={() => void resolver(item.id,'REALIZADO')} className="rounded border px-2 py-1">Realizado</button>
          <button disabled={ocupado} type="button" onClick={() => {setReprogramar(item.id);setFecha('')}} className="rounded border px-2 py-1">Reprogramar</button>
          <button disabled={ocupado} type="button" onClick={() => {if(window.confirm('¿Cancelar este compromiso?')) void resolver(item.id,'CANCELADO')}} className="rounded border px-2 py-1">Cancelar</button>
        </div>
        {reprogramar === item.id && <div className="mt-2 flex flex-wrap gap-2"><input aria-label="Nueva fecha y hora de Argentina" type="datetime-local" value={fecha} onChange={e=>setFecha(e.target.value)} className="rounded border bg-transparent p-1 text-sm"/><button type="button" disabled={!fecha||ocupado} onClick={()=>void resolver(item.id,'REPROGRAMADO')} className="rounded bg-blue-700 px-2 text-xs text-white">Guardar</button></div>}
      </article>)}
    </section>)}
  </aside>}
  </>
}
