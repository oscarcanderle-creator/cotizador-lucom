'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { guardarGestionCancelacion } from './actions'
import type { EstadoAuditoria, RegistroCancelacion } from './tipos'

const campo = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100'
const textoSec = 'text-gray-500 dark:text-slate-400'
const btnSec = 'rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700 disabled:opacity-50'
const btn = 'rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50'

function colorEstado(r: RegistroCancelacion) {
  if (r.estado_auditoria_id === null || r.estado_codigo === 'DOMICILIO_NO_VALIDADO')
    return 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
  if (r.estado_codigo === 'APROBADA')
    return 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
  if (r.estado_codigo === 'RECHAZADA')
    return 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300'
  return 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
}

function fechaCorta(fecha: string | null) {
  if (!fecha) return '—'
  const [y, m, d] = fecha.slice(0, 10).split('-')
  return y && m && d ? `${d}/${m}/${y}` : fecha
}

function fechaHora(fecha: string | null) {
  if (!fecha) return '—'
  const d = new Date(fecha)
  return Number.isNaN(d.getTime()) ? fecha : d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })
}

function Valor({ titulo, valor, ancho = false }: { titulo: string; valor: string | null; ancho?: boolean }) {
  return <div className={ancho ? 'sm:col-span-2' : ''}>
    <dt className={'text-xs font-semibold uppercase tracking-wide ' + textoSec}>{titulo}</dt>
    <dd className="mt-1 break-words whitespace-pre-wrap text-sm font-medium">{valor || '—'}</dd>
  </div>
}

function Formulario({ registro, estados, cerrar, guardado }: {
  registro: RegistroCancelacion
  estados: EstadoAuditoria[]
  cerrar: () => void
  guardado: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [motivoReal, setMotivoReal] = useState(registro.motivo_real ?? '')
  const [observaciones, setObservaciones] = useState(registro.observaciones_auditoria ?? '')
  const [estado, setEstado] = useState(registro.estado_auditoria_id === null ? '' : String(registro.estado_auditoria_id))
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const fijo = registro.estado_auditoria_id !== null
  const w = registro.datos_wfm
  const v = registro.datos_venta
  const cambios = motivoReal !== (registro.motivo_real ?? '') || observaciones !== (registro.observaciones_auditoria ?? '')
    || estado !== (registro.estado_auditoria_id === null ? '' : String(registro.estado_auditoria_id))

  useEffect(() => {
    const elemento = dialog.current
    if (elemento && !elemento.open) elemento.showModal()
    return () => { if (elemento?.open) elemento.close() }
  }, [])

  useEffect(() => {
    if (!cambios) return
    const aviso = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', aviso)
    return () => window.removeEventListener('beforeunload', aviso)
  }, [cambios])

  function confirmarCierre() {
    return !ocupado && (!cambios || window.confirm('Hay cambios sin guardar. ¿Cerrar la ficha y descartarlos?'))
  }

  async function guardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (ocupado || !cambios) return
    if (!fijo && estado && !window.confirm('El Estado de Auditoría y el Auditor quedarán establecidos definitivamente. ¿Confirmar el resultado?')) return

    const formData = new FormData()
    formData.set('reporte_wfm_id', registro.reporte_wfm_id)
    formData.set('motivo_real', motivoReal)
    formData.set('observaciones_auditoria', observaciones)
    formData.set('estado_auditoria_id', estado)
    formData.set('updated_at_esperado', registro.gestion_updated_at ?? '')
    setOcupado(true)
    setError('')
    try {
      const resultado = await guardarGestionCancelacion(formData)
      if (resultado.ok) guardado()
      else setError(resultado.error)
    } catch {
      setError('No se confirmó el guardado. Cerrá y actualizá la ficha antes de reintentar si la conexión se interrumpió.')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="titulo-cancelacion"
      onCancel={e => { if (!confirmarCierre()) e.preventDefault(); else { e.preventDefault(); cerrar() } }}
      className="m-auto max-h-[92vh] w-[min(94vw,880px)] max-w-none overflow-y-auto rounded-2xl border border-gray-200 bg-white p-0 text-gray-900 shadow-2xl backdrop:bg-black/50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white px-5 py-4 dark:border-slate-700 dark:bg-slate-800">
        <div>
          <h2 id="titulo-cancelacion" className="text-lg font-semibold">Gestión Cancelación BAF · OT {w.ot}</h2>
          <p className={'text-xs ' + textoSec}>{registro.estado_nombre || 'Pendiente de auditoría'}</p>
        </div>
        <button type="button" disabled={ocupado} className={btnSec} onClick={() => { if (confirmarCierre()) cerrar() }}>Cerrar</button>
      </div>

      <form onSubmit={guardar} className="space-y-5 p-5">
        {!registro.cancelada_actual_wfm && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
          WFM ya no informa esta orden como cancelada. Se conserva la auditoría registrada.
        </p>}
        {v.vinculacion !== 'VINCULADA' && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
          {v.vinculacion === 'AMBIGUA' ? 'Hay más de una coincidencia con esta OT en PGL. No se asignaron datos de venta automáticamente.' : 'No se encontró una venta PGL vinculada por OT.'}
        </p>}
        <section aria-label="Información de la venta y de WFM" className="rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-slate-700 dark:bg-slate-900">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Valor titulo="Fecha Cierre" valor={fechaCorta(w.fecha_cierre)} />
            <Valor titulo="OT" valor={w.ot} />
            <Valor titulo="SDS" valor={v.sds} />
            <Valor titulo="Vendedor" valor={v.vendedor} />
            <Valor titulo="Responsable" valor={v.responsable || 'Sin validador registrado'} />
            <Valor titulo="Cliente" valor={w.cliente} />
            <Valor titulo="Domicilio" valor={w.domicilio} ancho />
            <Valor titulo="Contratista" valor={w.contratista} />
            <Valor titulo="Técnico" valor={w.tecnico} />
            <Valor titulo="Motivo Cierre · WFM" valor={w.motivo_cierre} ancho />
          </dl>
        </section>
        <label className="block text-sm font-semibold">
          Motivo Real de Cancelación
          <textarea name="motivo_real" rows={4} maxLength={20000} value={motivoReal}
            onChange={e => setMotivoReal(e.target.value)} disabled={ocupado} className={campo + ' mt-1 resize-y font-normal'} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-semibold">
            Estado Auditoría
            {fijo ? <div className="mt-1 rounded-lg border border-gray-200 bg-gray-100 px-3 py-2 text-sm font-medium dark:border-slate-700 dark:bg-slate-900">{registro.estado_nombre || 'Estado registrado'}</div>
              : <select name="estado_auditoria_id" value={estado} disabled={ocupado} onChange={e => setEstado(e.target.value)} className={campo + ' mt-1 font-normal'}>
                <option value="">Pendiente de auditoría</option>
                {estados.filter(e => e.activo).map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
              </select>}
          </label>
          <div>
            <span className="text-sm font-semibold">Auditor</span>
            <div className="mt-1 rounded-lg border border-gray-200 bg-gray-100 px-3 py-2 text-sm font-medium dark:border-slate-700 dark:bg-slate-900">{registro.auditor_nombre || 'Asignación automática al establecer el estado'}</div>
            {registro.fecha_auditoria && <p className={'mt-1 text-xs ' + textoSec}>{fechaHora(registro.fecha_auditoria)}</p>}
          </div>
        </div>
        {fijo ? <p className={'text-xs ' + textoSec}>El Estado de Auditoría y el Auditor no se pueden modificar. Podés complementar los textos.</p>
          : estado && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-300">Al guardar el resultado, el estado seleccionado y tu usuario como Auditor quedarán registrados de forma definitiva.</p>}
        <label className="block text-sm font-semibold">
          Observaciones Auditoría
          <textarea name="observaciones_auditoria" rows={4} maxLength={20000} value={observaciones}
            onChange={e => setObservaciones(e.target.value)} disabled={ocupado} className={campo + ' mt-1 resize-y font-normal'} />
        </label>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-gray-200 pt-4 dark:border-slate-700">
          <button type="button" disabled={ocupado} className={btnSec} onClick={() => { if (confirmarCierre()) cerrar() }}>Cancelar</button>
          <button type="submit" disabled={ocupado || !cambios} className={btn}>{ocupado ? 'Guardando…' : 'Guardar gestión'}</button>
        </div>
      </form>
    </dialog>
  )
}

export default function GestionCancelacionesClient({ registros, estados }: {
  registros: RegistroCancelacion[]
  estados: EstadoAuditoria[]
}) {
  const router = useRouter()
  const [seleccion, setSeleccion] = useState<RegistroCancelacion | null>(null)
  const [aviso, setAviso] = useState('')

  return (
    <>
      {aviso && <p role="status" className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">{aviso}</p>}
      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-800">
        <table className="min-w-[1120px] w-full text-left text-sm">
          <thead className="bg-gray-100 text-xs text-gray-600 dark:bg-slate-900 dark:text-slate-300">
            <tr>{['Fecha cierre', 'OT / SDS', 'Cliente', 'Vendedor', 'Motivo Cierre', 'Estado Auditoría', 'Auditor', 'Gestión'].map(t => <th key={t} scope="col" className="px-3 py-3">{t}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-gray-200 dark:divide-slate-700">
            {registros.map(r => <tr key={r.reporte_wfm_id} className="hover:bg-gray-50 dark:hover:bg-slate-700/40">
              <td className="whitespace-nowrap px-3 py-3">{fechaCorta(r.datos_wfm.fecha_cierre)}</td>
              <td className="px-3 py-3">
                <p className="font-semibold tabular-nums">{r.ot}</p>
                <p className={'text-xs ' + textoSec}>{r.datos_venta.sds || 'Sin SDS'}</p>
                {r.datos_venta.vinculacion !== 'VINCULADA' && <p className="text-xs text-amber-700 dark:text-amber-400">{r.datos_venta.vinculacion === 'AMBIGUA' ? 'Vínculo ambiguo' : 'Sin vincular'}</p>}
              </td>
              <td className="max-w-[200px] break-words px-3 py-3">{r.datos_wfm.cliente || '—'}</td>
              <td className="max-w-[160px] break-words px-3 py-3">{r.datos_venta.vendedor || '—'}</td>
              <td className="max-w-[200px] break-words px-3 py-3">
                {r.datos_wfm.motivo_cierre || '—'}
                {!r.cancelada_actual_wfm && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Cambio de estado WFM</p>}
              </td>
              <td className="px-3 py-3">
                <span className={'inline-flex rounded-full px-2 py-1 text-xs font-medium ' + colorEstado(r)}>
                  {r.estado_nombre || 'Pendiente'}
                </span>
              </td>
              <td className="max-w-[160px] break-words px-3 py-3">{r.auditor_nombre || '—'}</td>
              <td className="px-3 py-3">
                <button type="button" className={btn}
                  onClick={() => { setAviso(''); setSeleccion(r) }}>Gestionar</button>
              </td>
            </tr>)}
            {!registros.length && <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-gray-500 dark:text-slate-400">No hay cancelaciones para los filtros seleccionados.</td></tr>}
          </tbody>
        </table>
      </div>
      {seleccion && <Formulario key={seleccion.reporte_wfm_id} registro={seleccion} estados={estados}
        cerrar={() => setSeleccion(null)}
        guardado={() => { setSeleccion(null); setAviso('Gestión guardada correctamente.'); router.refresh() }} />}
    </>
  )
}
