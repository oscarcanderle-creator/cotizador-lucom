'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

export default function TablaGestionScroll({
  children,
}: {
  children: ReactNode
}) {
  const [posicion, setPosicion] = useState(0)
  const contenido = useRef<HTMLDivElement>(null)
  const [ancho, setAncho] = useState(0)
  const [anchoVisible, setAnchoVisible] = useState(0)
  const [altura, setAltura] = useState<number | undefined>(undefined)

  useEffect(() => {
    const actualizarAltura = () => {
      const tabla = contenido.current
      if (!tabla) return

      const superior = tabla.getBoundingClientRect().top
      setAltura(Math.max(280, window.innerHeight - superior - 70))
    }

    const observer = new ResizeObserver(actualizarAltura)
    observer.observe(document.body)

    window.addEventListener('resize', actualizarAltura)
    window.addEventListener('scroll', actualizarAltura, { passive: true })

    actualizarAltura()

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', actualizarAltura)
      window.removeEventListener('scroll', actualizarAltura)
    }
  }, [])


  useEffect(() => {
    const tabla = contenido.current
    if (!tabla) return

    const actualizar = () => {
      setAncho(tabla.scrollWidth)
      setAnchoVisible(tabla.clientWidth)
      setPosicion(tabla.scrollLeft)
    }

    const observer = new ResizeObserver(actualizar)

    observer.observe(tabla)

    const elementoTabla = tabla.querySelector('table')
    if (elementoTabla) observer.observe(elementoTabla)

    actualizar()

    return () => observer.disconnect()
  }, [])

  return (
    <div className="hidden min-w-0 overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-800 lg:block">
      <div className="flex items-center gap-3 border-b border-gray-200 bg-gray-100 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-900">
        <span className="text-xs text-gray-500 dark:text-slate-400">
          ←
        </span>
        <input
          type="range"
          min={0}
          max={Math.max(0, ancho - anchoVisible)}
          value={Math.min(posicion, Math.max(0, ancho - anchoVisible))}
          disabled={ancho <= anchoVisible}
          aria-label="Desplazamiento horizontal del listado"
          className="h-3 w-full cursor-ew-resize accent-slate-500 disabled:opacity-40"
          onChange={(e) => {
            const valor = Number(e.currentTarget.value)
            setPosicion(valor)
            if (contenido.current) {
              contenido.current.scrollLeft = valor
            }
          }}
        />
        <span className="text-xs text-gray-500 dark:text-slate-400">
          →
        </span>
      </div>

      <div
        ref={contenido}
        style={{ maxHeight: altura ?? '65dvh' }}
        className="overflow-auto [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-20"
        onScroll={(e) => {
          setPosicion(e.currentTarget.scrollLeft)
        }}
      >
        {children}
      </div>
    </div>
  )
}
