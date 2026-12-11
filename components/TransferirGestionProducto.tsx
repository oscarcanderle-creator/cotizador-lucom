'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

type Gestor = {
  id: string
  nombre: string
}

type Props = {
  productoOperacionId: number
  idOperacion: string
  recursoClave: string
  sesionToken: string | null
  responsableActualId: string
  gestores: Gestor[]
  circuito?: 'VENDEDOR' | 'BBOO'
}

export default function TransferirGestionProducto({
  productoOperacionId,
  idOperacion,
  recursoClave,
  sesionToken,
  responsableActualId,
  gestores,
  circuito = 'VENDEDOR',
}: Props) {
  const router = useRouter()
  const disponibles = gestores.filter((gestor) => gestor.id !== responsableActualId)
  const [abierto, setAbierto] = useState(false)
  const [destino, setDestino] = useState('')
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)

  if (disponibles.length === 0 || sesionToken) return null

  async function confirmar() {
    if (ocupado) return

    const razon = motivo.trim()
    if (!destino || !razon) {
      setMensaje('Seleccioná un destinatario e indicá el motivo.')
      return
    }

    const nombreDestino = disponibles.find((gestor) => gestor.id === destino)?.nombre || 'el nuevo gestor'
    if (!window.confirm(`¿Transferir la gestión de este producto a ${nombreDestino}? El gestor actual perderá acceso de edición a su circuito.`)) {
      return
    }

    setOcupado(true)
    setMensaje(null)

    try {
      const respuesta = await fetch('/api/gestion/transferencia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          circuito,
          producto_operacion_id: productoOperacionId,
          responsable_nuevo_id: destino,
          motivo: razon,
          recurso_clave: recursoClave,
          responsable_anterior_id: responsableActualId,
        }),
      })

      const resultado = await respuesta.json().catch(() => null)
      if (!respuesta.ok || resultado?.ok !== true) {
        setMensaje(resultado?.error || 'No se pudo completar la transferencia.')
        return
      }

      router.replace(`/gestion-ventas/${encodeURIComponent(idOperacion)}`)
      router.refresh()
    } catch {
      setMensaje('No se pudo conectar con el servidor.')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="mt-2 text-left">
      <button
        type="button"
        onClick={() => {
          setAbierto((valor) => !valor)
          setMensaje(null)
        }}
        disabled={ocupado}
        aria-expanded={abierto}
        className="rounded-lg border border-blue-300 dark:border-blue-700 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-50"
      >
        {circuito === 'BBOO' ? 'Reasignar BBOO' : 'Reasignar Responsable'}
      </button>

      {abierto && (
        <div className="mt-2 w-full min-w-64 max-w-sm rounded-xl border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 p-3 shadow-sm">
          <label className="block text-xs font-semibold text-gray-700 dark:text-slate-200">
            {circuito === 'BBOO' ? 'Nuevo BBOO' : 'Nuevo vendedor gestor'}
            <select
              value={destino}
              onChange={(evento) => setDestino(evento.target.value)}
              disabled={ocupado}
              className="mt-1 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
            >
              <option value="">Seleccionar gestor…</option>
              {disponibles.map((gestor) => (
                <option key={gestor.id} value={gestor.id}>{gestor.nombre}</option>
              ))}
            </select>
          </label>

          <label className="mt-3 block text-xs font-semibold text-gray-700 dark:text-slate-200">
            Motivo de transferencia
            <textarea
              value={motivo}
              onChange={(evento) => setMotivo(evento.target.value)}
              disabled={ocupado}
              maxLength={500}
              rows={2}
              placeholder="Ej.: continuidad por cambio de turno"
              className="mt-1 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
            />
          </label>

          <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">
            La transferencia queda registrada en el historial. No modifica al vendedor original.
          </p>

          {mensaje && (
            <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">{mensaje}</p>
          )}

          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              disabled={ocupado}
              onClick={() => setAbierto(false)}
              className="rounded-lg border border-gray-300 dark:border-slate-600 px-3 py-2 text-xs font-semibold text-gray-700 dark:text-slate-300"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={ocupado || !destino || !motivo.trim()}
              onClick={confirmar}
              className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {ocupado ? 'Transfiriendo…' : 'Confirmar transferencia'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
