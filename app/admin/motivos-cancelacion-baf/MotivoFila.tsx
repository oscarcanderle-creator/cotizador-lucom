'use client'

import { useState } from 'react'
import { actualizarMotivo } from './actions'

type Motivo = { id: number; motivo: string; clasificacion: string; categoria: string | null; observaciones: string | null; activo: boolean }
const campo = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100'

export default function MotivoFila({ motivo }: { motivo: Motivo }) {
  const inicial = { clasificacion: motivo.clasificacion, categoria: motivo.categoria ?? '', observaciones: motivo.observaciones ?? '', activo: motivo.activo }
  const [base, setBase] = useState(inicial)
  const [valor, setValor] = useState(inicial)
  const [guardando, setGuardando] = useState(false)
  const [guardado, setGuardado] = useState(false)
  const [error, setError] = useState('')
  const cambios = JSON.stringify(base) !== JSON.stringify(valor)
  function cambiar(nuevo: Partial<typeof valor>) {
    setValor(v => ({ ...v, ...nuevo }))
    setGuardado(false)
    setError('')
  }
  async function guardar() {
    if (!cambios || guardando) return
    setGuardando(true)
    setError('')
    const form = new FormData()
    form.set('id', String(motivo.id))
    form.set('clasificacion', valor.clasificacion)
    form.set('categoria', valor.categoria)
    form.set('observaciones', valor.observaciones)
    if (valor.activo) form.set('activo', 'on')
    try {
      await actualizarMotivo(form)
      const normalizado = { ...valor, categoria: valor.categoria.trim(), observaciones: valor.observaciones.trim() }
      setBase(normalizado)
      setValor(normalizado)
      setGuardado(true)
    } catch {
      setError('No se pudo guardar. Revisá la sesión o la conexión y volvé a intentar.')
    } finally {
      setGuardando(false)
    }
  }
  return <div className="p-4">
    <form onSubmit={e => { e.preventDefault(); void guardar() }} className="grid items-center gap-3 lg:grid-cols-[2fr_1fr_1fr_2fr_auto_auto]">
      <span className="text-sm font-medium text-gray-900 dark:text-slate-100">{motivo.motivo}</span>
      <select aria-label="Clasificación" disabled={guardando} value={valor.clasificacion} onChange={e => cambiar({ clasificacion: e.target.value })} className={campo}>
        <option value="SIN_CLASIFICAR">Sin clasificar</option><option value="CLARO">Claro</option><option value="LUCOM">Lucom</option>
      </select>
      <input aria-label="Categoría" placeholder="Categoría" disabled={guardando} value={valor.categoria} onChange={e => cambiar({ categoria: e.target.value })} className={campo} />
      <input aria-label="Observaciones" placeholder="Observaciones" disabled={guardando} value={valor.observaciones} onChange={e => cambiar({ observaciones: e.target.value })} className={campo} />
      <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-slate-200"><input type="checkbox" disabled={guardando} checked={valor.activo} onChange={e => cambiar({ activo: e.target.checked })} /> Activo</label>
      <button type="submit" disabled={!cambios || guardando} className={'rounded-lg px-4 py-2 text-sm font-semibold ' + (guardando || cambios ? 'bg-red-600 text-white' : guardado ? 'bg-green-700 text-white' : 'bg-gray-200 text-gray-500 dark:bg-slate-700 dark:text-slate-400')}>{guardando ? 'Guardando…' : guardado ? '✓ Guardado' : 'Guardar'}</button>
    </form>
    {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{error}</p>}
    {guardado && <p role="status" className="mt-2 text-xs text-green-700 dark:text-green-400">Cambios guardados correctamente.</p>}
  </div>
}
