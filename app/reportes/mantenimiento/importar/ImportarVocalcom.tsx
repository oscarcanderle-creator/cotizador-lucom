'use client'

import type { TipoVocalcom } from '@/lib/reportes/vocalcom'
import { useState } from 'react'

type Resumen = {
  leidos: number
  validos: number
  duplicados: number
  rechazados: number
  errores: number[]
  id?: number
  nuevos?: number
  actualizados?: number
  sin_cambios?: number
}

type Props = {
  tipo: TipoVocalcom
  archivo: File | null
  ocupado: boolean
  procesar: (valor: boolean) => void
  quitarArchivo: () => void
}

export default function ImportarVocalcom(props: Props) {
  if (!props.archivo) return (
    <div className="mt-6 text-right text-sm text-gray-500">Seleccioná un CSV para validarlo sin guardar datos.</div>
  )
  return <Validacion {...props} archivo={props.archivo} />
}

function Validacion({ tipo, archivo, ocupado, procesar, quitarArchivo }: Props & { archivo: File }) {
  const [resultado, mostrar] = useState<Resumen>()
  const [error, informar] = useState('')

  const [aceptaExcluir, aceptarExclusion] = useState(false)
  const requiereExclusion = (resultado?.rechazados ?? 0) > 0
  const faltaConfirmar = requiereExclusion && !aceptaExcluir

  async function enviar(accion: 'validar' | 'confirmar') {
    if (!archivo || ocupado || faltaConfirmar) return
    procesar(true)
    informar('')
    try {
      const form = new FormData()
      form.set('tipo', tipo)
      form.set('archivo', archivo)
      form.set('accion', accion)
      if (accion === 'confirmar' && resultado && aceptaExcluir) {
        form.set('excluir', String(resultado.rechazados))
      }
      const respuesta = await fetch('/api/reportes/importar/vocalcom', { method: 'POST', body: form })
      const datos = await respuesta.json()
      if (!respuesta.ok) informar(datos.error)
      else mostrar(datos)
    } catch {
      informar('No se pudo comprobar el resultado. Revisá la conexión.')
    } finally {
      procesar(false)
    }
  }

  return (
    <div className="mt-6 space-y-4 border-t border-gray-100 pt-5 text-sm text-gray-800">
      <div aria-live="polite">
        {resultado && (
          <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
            <p className="font-bold text-gray-900">
              {resultado.id ? 'Importación #' + resultado.id + ' completada' : 'Validación finalizada. Todavía no se guardaron datos.'}
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['Registros leídos', resultado.leidos], ['Válidos únicos', resultado.validos],
                ['Duplicados', resultado.duplicados], ['Rechazados', resultado.rechazados],
                ['Nuevos', resultado.nuevos], ['Actualizados', resultado.actualizados],
                ['Sin cambios', resultado.sin_cambios],
              ].map(([titulo, valor]) => (
                <div key={titulo} className="rounded-lg bg-white p-3">
                  <div className="text-xs font-semibold uppercase text-gray-500">{titulo}</div>
                  <div className="mt-1 text-xl font-bold text-gray-900">{valor ?? '—'}</div>
                </div>
              ))}
            </div>
            {!resultado.id && <p>Los nuevos, actualizados y sin cambios se calculan al importar.</p>}
            {resultado.duplicados > 0 && <p>Se conserva la última fila válida de cada clave.</p>}
            {resultado.rechazados > 0 && <p>Filas excluidas por errores: <strong>{resultado.rechazados}</strong>. Revisá fechas, claves y columnas en los registros {resultado.errores.join(', ')} (hasta 10).</p>}
          </div>
        )}
        {error && <p role="alert" className="text-red-700">{error}</p>}
      </div>
      {resultado && !resultado.id && resultado.validos > 0 && requiereExclusion && (
        <label className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
          <input type="checkbox" className="mt-1" checked={aceptaExcluir} disabled={ocupado}
            onChange={e => aceptarExclusion(e.target.checked)} />
          <span>Confirmo que se excluirán {resultado.rechazados} filas rechazadas y se importarán solo los {resultado.validos} registros válidos únicos.</span>
        </label>
      )}
      <div className="flex justify-end">
        {resultado?.id ? (
          <button type="button" onClick={quitarArchivo} disabled={ocupado}
            className="rounded-lg border border-gray-300 bg-white px-5 py-2.5 font-bold text-gray-700">
            Importar otro archivo
          </button>
        ) : (
          <button type="button" disabled={ocupado || faltaConfirmar || resultado?.validos === 0}
            className="rounded-lg bg-red-600 px-5 py-2.5 font-bold text-white hover:bg-red-700 disabled:bg-gray-200 disabled:text-gray-400"
            onClick={() => enviar(resultado ? 'confirmar' : 'validar')}>
            {ocupado ? 'Procesando…' : resultado ? 'Confirmar importación' : 'Validar archivo'}
          </button>
        )}
      </div>
    </div>
  )
}
