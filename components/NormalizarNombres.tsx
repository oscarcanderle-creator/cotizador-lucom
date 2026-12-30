'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { cambiosDeNombre } from '../lib/nombreUsuario'

export default function NormalizarNombres({ cambios, aplicarAction }: {
  cambios: ReturnType<typeof cambiosDeNombre>
  aplicarAction: (ids: string[]) => Promise<number>
}) {
  const router = useRouter()
  const [avance, setAvance] = useState<number | null>(null)
  if (!cambios.length) return null

  async function aplicar(form: FormData) {
    const ids = form.getAll('usuario').map(String)
    if (!ids.length || avance !== null || !window.confirm(
      `¿Aplicar el formato de nombre a ${ids.length} usuarios seleccionados?`
    )) return
    let aplicados = 0
    setAvance(0)
    try {
      for (let i = 0; i < ids.length; i += 10) {
        aplicados += await aplicarAction(ids.slice(i, i + 10))
        setAvance(Math.min(i + 10, ids.length))
      }
    } catch {
      // Recargar los perfiles para poder reintentar las filas aún pendientes.
    } finally {
      window.alert(`Cambios confirmados: ${aplicados} de ${ids.length}.` +
        (aplicados < ids.length ? ' Revisá los pendientes antes de reintentar.' : ''))
      router.refresh()
      setAvance(null)
    }
  }

  return (
    <details className="mb-6 rounded-xl border border-gray-200 bg-white p-5 text-gray-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
      <summary className="cursor-pointer font-semibold">Normalizar nombres ({cambios.length})</summary>
      <p className="my-3 text-sm">Desmarcá las excepciones antes de aplicar. Se conserva el vendedor operativo.</p>
      <form onSubmit={e => { e.preventDefault(); void aplicar(new FormData(e.currentTarget)) }}>
        <fieldset disabled={avance !== null}>
          <div className="max-h-80 overflow-auto">
            {cambios.map(c => (
              <label key={c.id} className="flex items-center gap-3 py-2 text-sm">
                <input type="checkbox" name="usuario" value={c.id} defaultChecked />
                <span className="whitespace-pre-wrap">{c.anterior}</span> → <strong>{c.nuevo}</strong>
              </label>
            ))}
          </div>
          <button type="submit" className="mt-4 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {avance === null ? 'Aplicar a seleccionados' : `Procesando… ${avance}`}
          </button>
        </fieldset>
      </form>
    </details>
  )
}
