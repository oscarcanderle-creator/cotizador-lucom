'use client'

import { useState } from 'react'
import { liberarVentasAlSalir } from './liberarVentasAlSalir'
import { createBrowserClient } from '@supabase/ssr'

export default function CerrarSesion() {

  const [cerrando, setCerrando] = useState(false)

  async function cerrarSesion() {
    if (cerrando) return
    if (new URLSearchParams(window.location.search).has('lock') &&
        !window.confirm('¿Cerrar sesión y liberar la venta? Se perderán los cambios sin guardar.')) return
    setCerrando(true)

    const supabase = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
    )

    try {
      const liberado = await liberarVentasAlSalir().catch(() => false)
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      window.dispatchEvent(new Event('pgl:sesion-cerrada'))
      if (!liberado) {
        window.alert('Sesión cerrada. No se pudo confirmar la liberación de todas las ventas. Los bloqueos pendientes vencerán automáticamente.')
      }
      window.location.replace('/login')
    } catch {
      setCerrando(false)
      window.alert('No se pudo cerrar la sesión. Volvé a intentarlo.')
    }
  }

  return (
    <button
      type="button"
      disabled={cerrando}
      onClick={cerrarSesion}
      className="text-sm text-gray-500 hover:text-red-600 transition"
    >
      {cerrando ? 'Cerrando…' : 'Cerrar sesión'}
    </button>
  )
}
