'use client'

import { useState } from 'react'

export default function AgendarSeguimiento({ productoId }: { productoId: number }) {
  const [abierto, setAbierto] = useState(false)
  const [fecha, setFecha] = useState('')
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [mensaje, setMensaje] = useState('')
  const [guardado, setGuardado] = useState(false)

  async function guardar() {
    if (ocupado || !fecha || !motivo.trim()) return
    setOcupado(true)
    setMensaje('')
    try {
      const res = await fetch('/api/agenda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'CREAR', id: productoId, fecha_hora: fecha, motivo }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) throw new Error(data.error || 'No se pudo agendar.')
      setGuardado(true)
      setAbierto(false)
      setFecha('')
      setMotivo('')
      window.dispatchEvent(new Event('pgl-agenda-actualizada'))
    } catch (error) {
      setMensaje(error instanceof Error ? error.message : 'No se pudo conectar.')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="mt-2 text-left">
      <button type="button" aria-expanded={abierto} disabled={ocupado}
        onClick={() => { setAbierto(!abierto); setGuardado(false); setMensaje('') }}
        className="rounded-lg border border-blue-300 dark:border-blue-700 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300">
        Agendar seguimiento
      </button>
      {guardado && <p role="status" className="mt-1 text-xs text-green-700 dark:text-green-300">Compromiso agendado.</p>}
      {abierto && (
        <div className="mt-2 min-w-64 max-w-sm rounded-xl border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 p-3">
          <label className="block text-xs font-semibold">Fecha y hora (Argentina)
            <input type="datetime-local" value={fecha} onChange={e => setFecha(e.target.value)} disabled={ocupado}
              className="mt-1 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-2 text-sm"/>
          </label>
          <label className="mt-3 block text-xs font-semibold">Motivo
            <textarea rows={3} maxLength={1000} value={motivo} onChange={e => setMotivo(e.target.value)} disabled={ocupado}
              placeholder="Ej.: rellamar al cliente o solicitar DNI"
              className="mt-1 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-2 text-sm"/>
          </label>
          {mensaje && <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">{mensaje}</p>}
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" disabled={ocupado} onClick={() => setAbierto(false)} className="px-2 py-1 text-xs">Cancelar</button>
            <button type="button" disabled={ocupado || !fecha || !motivo.trim()} onClick={guardar}
              className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
              {ocupado ? 'Guardando…' : 'Guardar compromiso'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
