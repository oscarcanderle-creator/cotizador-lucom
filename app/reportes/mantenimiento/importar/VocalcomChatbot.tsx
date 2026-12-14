'use client'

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

export default function VocalcomChatbot() {
  const [archivo, seleccionar] = useState<File>()
  const [resultado, mostrar] = useState<Resumen>()
  const [ocupado, procesar] = useState(false)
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
    <section className="pgl-contenedor mx-auto max-w-6xl px-4 pb-8 sm:px-8">
      <div className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 text-gray-800">
        <h2 className="text-xl font-bold">Vocalcom Chatbot</h2>
        <p className="text-sm">CSV UTF-8 separado por punto y coma, hasta 4 MB. La validación no guarda datos.</p>
        <input type="file" accept=".csv" aria-label="CSV Vocalcom Chatbot" disabled={ocupado}
          className="block w-full text-sm file:mr-3 file:rounded-lg file:bg-gray-100 file:p-3"
          onChange={e => {
            seleccionar(e.target.files?.[0])
            aceptarExclusion(false)
            mostrar(undefined)
            informar('')
          }} />
        <div aria-live="polite" className="text-sm">
          {resultado && <>
            <p>Leídos {resultado.leidos} · Válidos únicos {resultado.validos} · Duplicados {resultado.duplicados} · Rechazados {resultado.rechazados}</p>
            {resultado.duplicados > 0 && <p>Se conserva la última fila válida de cada clave.</p>}
            {resultado.rechazados > 0 && <p>Filas excluidas por errores: <strong>{resultado.rechazados}</strong>. Revisá fecha, clave y columnas en los registros {resultado.errores.join(', ')} (hasta 10).</p>}
            {resultado.id && <p className="font-semibold text-green-800">Importación #{resultado.id} completada · Nuevos {resultado.nuevos} · Actualizados {resultado.actualizados} · Sin cambios {resultado.sin_cambios}</p>}
          </>}
          {error && <p role="alert" className="text-red-700">{error}</p>}
        </div>
        {resultado && !resultado.id && resultado.validos > 0 && requiereExclusion && (
          <label className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
            <input type="checkbox" className="mt-1" checked={aceptaExcluir} disabled={ocupado}
              onChange={e => aceptarExclusion(e.target.checked)} />
            <span>Confirmo que se excluirán {resultado.rechazados} filas rechazadas y se importarán solo los {resultado.validos} registros válidos únicos.</span>
          </label>
        )}
        {!resultado?.id && <button type="button" disabled={!archivo || ocupado || faltaConfirmar || resultado?.validos === 0}
          className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
          onClick={() => enviar(resultado ? 'confirmar' : 'validar')}>
          {ocupado ? 'Procesando…' : resultado ? 'Confirmar importación de filas válidas' : 'Validar archivo'}
        </button>}
      </div>
    </section>
  )
}
