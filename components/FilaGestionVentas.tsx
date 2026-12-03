'use client'

import type { ReactNode } from 'react'
import { useRouter } from 'next/navigation'

export default function FilaGestionVentas({ href, className, children }: {
  href: string
  className: string
  children: ReactNode
}) {
  const router = useRouter()
  return (
    <tr
      className={className + ' cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500'}
      tabIndex={0}
      title="Doble clic o Enter para gestionar"
      onDoubleClick={(event) => {
        if (event.target instanceof Element && event.target.closest('a, button, input, select, textarea')) return
        router.push(href)
      }}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && event.key === 'Enter') {
          event.preventDefault()
          router.push(href)
        }
      }}
    >
      {children}
    </tr>
  )
}
