'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { tamanoTanda } from '../lib/listasPorGrupo'

export default function MarcarGrupoListo({ titulo, total, aptas, confirmarAction }: {
  titulo: string
  total: number
  aptas: number
  confirmarAction: (inicio: number) => Promise<number>
}) {
  const router = useRouter()
  const [avance, setAvance] = useState<number | null>(null)

  async function marcar() {
    const omitidas = total - aptas
    const aviso = omitidas ? ` Quedarán pendientes ${omitidas} por datos incompletos.` : ''
    if (avance !== null || !window.confirm(
      `${titulo} · ¿Marcar como listas para entrega ${aptas} de ${total} gestiones? Se incluyen todas las páginas con los filtros actuales.${aviso}`
    )) return

    let listas = 0
    setAvance(0)
    try {
      for (let i = 0; i < aptas; i += tamanoTanda) {
        listas += await confirmarAction(i)
        setAvance(Math.min(i + tamanoTanda, aptas))
      }
      const pendientes = aptas - listas
      window.alert(`${titulo} · Se marcaron ${listas} de ${total} como listas para entrega.${aviso}` +
        (pendientes ? ` Revisá ${pendientes} gestiones que cambiaron o no pudieron confirmarse.` : ''))
    } catch {
      window.alert(`${titulo} · Proceso interrumpido. Se confirmaron ${listas}. Revisá la bandeja antes de volver a intentarlo.`)
    } finally {
      router.refresh()
      setAvance(null)
    }
  }

  return (
    <button type="button" onClick={marcar} disabled={!aptas || avance !== null}
      title={total && !aptas ? 'Faltan datos de entrega en todas las gestiones' : titulo}
      className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50">
      {avance === null ? `Marcar todas listas para entrega (${aptas})` : `Procesando ${avance} de ${aptas}…`}
    </button>
  )
}
