'use client'

import { useMemo, useState } from 'react'

type Medio = {
  id: number
  nombre: string
}

function normalizar(v: string) {
  return v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
}

function etiquetaEstadoLogistico(codigo: string | null | undefined) {
  const valor = normalizar(String(codigo ?? ''))

  const etiquetas: Record<string, string> = {
    EN_PREPARACION: 'EN PREPARACIÓN',
    LISTA_PARA_ENTREGA: 'LISTA PARA ENTREGA',
    EN_DISTRIBUCION: 'EN DISTRIBUCIÓN',
    ENTREGADO: 'ENTREGADO',
    NO_ENTREGADO: 'NO ENTREGADO',
    REINGRESO_PENDIENTE: 'REINGRESO PENDIENTE',
    REINGRESADO: 'REINGRESADO',
  }

  return etiquetas[valor] ?? valor.replaceAll('_', ' ')
}

function clasesEstadoLogistico(codigo: string | null | undefined) {
  const valor = normalizar(String(codigo ?? ''))

  if (valor === 'ENTREGADO') {
    return 'border-green-300 bg-green-50 text-green-800 dark:border-green-700 dark:bg-green-950 dark:text-green-300'
  }

  if (valor === 'REINGRESO_PENDIENTE') {
    return 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200'
  }

  if (valor === 'EN_DISTRIBUCION') {
    return 'border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-700 dark:bg-blue-950 dark:text-blue-300'
  }

  if (valor === 'NO_ENTREGADO') {
    return 'border-red-300 bg-red-50 text-red-800 dark:border-red-700 dark:bg-red-950 dark:text-red-300'
  }

  if (valor === 'REINGRESADO') {
    return 'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950 dark:text-violet-300'
  }

  if (valor === 'LISTA_PARA_ENTREGA') {
    return 'border-slate-400 bg-slate-100 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100'
  }

  return 'border-gray-300 bg-gray-100 text-gray-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300'
}

export default function GestionLogisticaChip({
  medios,
  esEsim = false,
  medioInicial,
  seguimientoInicial,
  estadoLogistico,
  idEnvio,
  legajoEnviado,
  fechaLegajoEnviado,
  esBboo,
  puedeEditar,
}: {
  medios: Medio[]
  esEsim?: boolean
  medioInicial: number | string | null
  seguimientoInicial: string | null
  estadoLogistico?: string | null
  idEnvio: string | null
  legajoEnviado: boolean
  fechaLegajoEnviado?: string | null
  esBboo: boolean
  puedeEditar: boolean
}) {
  const [medio, setMedio] = useState(String(medioInicial ?? ''))
  const [legajo, setLegajo] = useState(Boolean(legajoEnviado))

  const nombre = useMemo(
    () =>
      normalizar(
        medios.find((m) => String(m.id) === medio)?.nombre ?? ''
      ),
    [medio, medios]
  )

  const esLogisticaLucom = !esEsim && ['CADETERIA', 'LUCOM TERRENO'].includes(nombre)
  const permiteSeguimiento =
    !esEsim && esBboo && ['ANDREANI', 'CADETERIA', 'LUCOM TERRENO'].includes(nombre)
  const generaId = esBboo && esLogisticaLucom

  const mostrarEstadoLogistico =
    esLogisticaLucom && Boolean(String(estadoLogistico ?? '').trim())

  return (
    <div className="contents">
      <div>
        <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
          Medio de despacho CHIP
        </label>

        <select
          name="medio_despacho_chip_id"
          value={medio}
          onChange={(e) => setMedio(e.target.value)}
          disabled={!puedeEditar || esEsim}
          className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100"
        >
          <option value="">Sin informar</option>
          {medios.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nombre}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
          Seguimiento
        </label>

        {esEsim ? (
          <div className={`flex min-h-10 items-center rounded-lg border px-3 py-2 text-sm font-bold ${clasesEstadoLogistico('ENTREGADO')}`}>
            ENTREGADO · eSIM sin despacho físico
          </div>
        ) : mostrarEstadoLogistico ? (
          <>
            <input
              type="hidden"
              name="numero_seguimiento"
              value={seguimientoInicial ?? ''}
            />

            <div
              className={`flex min-h-10 items-center rounded-lg border px-3 py-2 text-sm font-bold ${clasesEstadoLogistico(
                estadoLogistico
              )}`}
            >
              {etiquetaEstadoLogistico(estadoLogistico)}
            </div>
          </>
        ) : (
          <input
            name="numero_seguimiento"
            defaultValue={seguimientoInicial ?? ''}
            disabled={!puedeEditar || !permiteSeguimiento}
            className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-500 dark:disabled:text-slate-400 disabled:opacity-100"
          />
        )}

        {!esEsim && !esBboo && !mostrarEstadoLogistico && (
          <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
            Editable únicamente por BBOO.
          </p>
        )}
      </div>

      {esBboo && !esEsim && (
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
            ID Envío
          </label>

          <div className="rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-900 px-3 py-2 text-sm text-gray-700 dark:text-slate-300">
            {generaId
              ? idEnvio ||
                'Se generará cuando exista SDS y el estado sea CARGADO STL'
              : '-'}
          </div>
        </div>
      )}

      <div>
        <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
          Legajo Enviado
        </label>

        <label
          className={`flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 ${
            esBboo && puedeEditar
              ? 'border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800'
              : 'border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-900'
          }`}
        >
          <input
            type="checkbox"
            name="legajo_enviado"
            value="SI"
            checked={legajo}
            onChange={(e) => setLegajo(e.target.checked)}
            disabled={!esBboo || !puedeEditar || legajoEnviado}
            className="h-5 w-5 accent-red-600"
          />

          <span className="text-sm font-semibold text-gray-700 dark:text-slate-300">SI</span>
        </label>

        {legajoEnviado && fechaLegajoEnviado && (
          <p className="mt-1 text-xs font-medium text-green-700 dark:text-green-300">
            Enviado el{' '}
            {new Date(fechaLegajoEnviado).toLocaleString('es-AR')}
          </p>
        )}

        {!esBboo && (
          <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
            Editable únicamente por BBOO.
          </p>
        )}
      </div>
    </div>
  )
}
