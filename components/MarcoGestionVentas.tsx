'use client'

import { useEffect, useState, type ReactNode } from 'react'

export default function MarcoGestionVentas({
  children,
}: {
  children: ReactNode
}) {
  const [ampliado, setAmpliado] = useState(false)
  const [ocultarFiltros, setOcultarFiltros] = useState(false)

  useEffect(() => {
    const actualizar = () => {
      setAmpliado(
        document.documentElement.dataset.ancho === 'ampliado'
      )
    }

    const observer = new MutationObserver(actualizar)

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-ancho'],
    })

    actualizar()

    return () => observer.disconnect()
  }, [])

  return (
    <div
      className={`pgl-contenedor mx-auto min-w-0 max-w-7xl p-4 sm:p-8 ${
        ampliado && ocultarFiltros
          ? 'lg:[&_[data-panel-filtros]]:hidden'
          : ''
      }`}
    >
      {ampliado && (
        <div className="mb-3 hidden items-center justify-end lg:flex">
          <button
            type="button"
            aria-expanded={!ocultarFiltros}
            onClick={() => setOcultarFiltros(!ocultarFiltros)}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
          >
            {ocultarFiltros ? 'Mostrar filtros' : 'Ocultar filtros'}
          </button>
        </div>
      )}

      {children}
    </div>
  )
}
