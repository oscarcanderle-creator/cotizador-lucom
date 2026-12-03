'use client'

import { useEffect, useState } from 'react'

export default function AnchoToggle() {
  const [ampliado, setAmpliado] = useState(false)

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

  function alternar() {
    const siguiente =
      document.documentElement.dataset.ancho !== 'ampliado'

    document.documentElement.dataset.ancho =
      siguiente ? 'ampliado' : 'normal'

    setAmpliado(siguiente)

    try {
      localStorage.setItem(
        'pgl-ancho-global',
        siguiente ? 'ampliado' : 'normal'
      )
    } catch {}
  }

  return (
    <button
      type="button"
      onClick={alternar}
      aria-pressed={ampliado}
      aria-label={ampliado ? 'Vista normal' : 'Vista ampliada'}
      title={ampliado ? 'Restablecer ancho normal' : 'Ampliar pantalla'}
      className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/35 text-white transition hover:bg-white/15 lg:flex"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {ampliado ? (
          <path d="M3 9h6V3 M21 9h-6V3 M3 15h6v6 M21 15h-6v6" />
        ) : (
          <path d="M9 3H3v6 M15 3h6v6 M3 15v6h6 M21 15v6h-6" />
        )}
      </svg>
    </button>
  )
}
