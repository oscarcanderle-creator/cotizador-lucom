'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { esAndreani } from '@/lib/simDespacho'

export default function SimDespacho({ children, medioInicial, esEsim }: {
  children: ReactNode
  medioInicial?: string
  esEsim: boolean
}) {
  const contenedor = useRef<HTMLSpanElement>(null)
  const [andreani, setAndreani] = useState(esAndreani(medioInicial))

  useEffect(() => {
    // Cada producto móvil tiene su propio formulario y selector de despacho.
    const selector = contenedor.current?.closest('form')?.elements.namedItem('medio_despacho_chip_id')
    if (!(selector instanceof HTMLSelectElement)) return
    const actualizar = () => setAndreani(esAndreani(selector.selectedOptions[0]?.text))
    actualizar()
    selector.addEventListener('change', actualizar)
    return () => selector.removeEventListener('change', actualizar)
  }, [medioInicial])

  return (
    <span ref={contenedor} className="contents">
      {andreani && !esEsim ? (
        <input disabled value="" placeholder="Sin asignar · Andreani" aria-label="SIM sin asignar por Andreani"
          className="w-full rounded-lg border border-gray-300 bg-gray-100 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900" />
      ) : children}
    </span>
  )
}
