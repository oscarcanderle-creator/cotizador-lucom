'use client'

import { useRef, useState, useSyncExternalStore } from 'react'
import { camposBusqueda, esCampoBusqueda, modoInicial, type CampoBusqueda } from '@/lib/busquedaGestion'

type Props = {
  usuario: string
  campoInicial: CampoBusqueda | null
  valor: string
  exacta: boolean
}

const control = 'h-10 min-w-0 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-gray-900 dark:text-slate-100'
const etiqueta = 'mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400'

function suscribir(actualizar: () => void) {
  window.addEventListener('storage', actualizar)
  return () => window.removeEventListener('storage', actualizar)
}

export default function BuscadorGestionVentas({ usuario, campoInicial, valor, exacta }: Props) {
  const clave = 'pgl.gestion-ventas.buscar-por.' + usuario
  const entrada = useRef<HTMLInputElement>(null)
  const preferencia = useSyncExternalStore(
    suscribir,
    () => {
      try {
        const valor = localStorage.getItem(clave)
        if (esCampoBusqueda(valor)) return valor
      } catch { /* La preferencia es opcional en navegación privada. */ }
      return 'id'
    },
    () => 'id' as const,
  )
  const [eleccion, seleccionar] = useState<CampoBusqueda>()
  const campo = eleccion ?? campoInicial ?? preferencia
  const [eleccionModo, cambiarModo] = useState<string>()
  const modo = eleccionModo ?? (campoInicial ? (exacta ? 'exacta' : 'contiene') : modoInicial(campo))

  return (
    <div className="col-span-full grid min-w-0 items-end gap-3 sm:grid-cols-2 lg:flex">
      <label className="min-w-0 lg:w-60 lg:shrink-0">
        <span className={etiqueta}>Buscar por</span>
        <select className={control} name="buscar_por" value={campo} onChange={e => {
          const seleccionado = e.target.value
          if (!esCampoBusqueda(seleccionado)) return
          seleccionar(seleccionado)
          cambiarModo(modoInicial(seleccionado))
          try { localStorage.setItem(clave, seleccionado) } catch { /* Sin almacenamiento local. */ }
        }}>
          {Object.entries(camposBusqueda).map(([id, texto]) => <option key={id} value={id}>{texto}</option>)}
        </select>
      </label>
      {campo !== 'general' && (
        <label className="min-w-0 lg:w-36 lg:shrink-0">
          <span className={etiqueta}>Coincidencia</span>
          <select className={control} name="coincidencia" value={modo} onChange={e => cambiarModo(e.target.value)}>
            <option value="exacta">Exacta</option>
            <option value="contiene">Contiene</option>
          </select>
        </label>
      )}
      <div className="col-span-full min-w-0 lg:flex-1">
        <label className={etiqueta} htmlFor="gestion-busqueda">Valor de búsqueda</label>
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
          <input id="gestion-busqueda" ref={entrada} type="search" name="q" defaultValue={valor}
            placeholder={camposBusqueda[campo]} className={control} />
          <button type="button" className="shrink-0 text-sm font-semibold text-red-600 dark:text-red-400"
            onClick={() => {
              if (!entrada.current) return
              entrada.current.value = ''
              entrada.current.form?.requestSubmit()
            }}>Limpiar búsqueda</button>
        </div>
      </div>
    </div>
  )
}
