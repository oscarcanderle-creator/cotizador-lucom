'use client'

import { useEffect, useState } from 'react'
import { createClient } from '../../utils/supabase/client'

type EstadoPresencia = Record<string, boolean>
type Aviso = { usuario_id?: unknown; vence_en?: unknown }

// Los avisos se emiten mediante trigger SQL sobre canales privados.
// Nunca se confia en identidades publicadas por otros navegadores.
export function useWebchatPresence(
  habilitado: boolean,
  usuarioId: string,
  contactosIds: string[],
  _contactoSeleccionadoId: string | null,
  accesoGlobal: boolean,
) {
  const [estados, setEstados] = useState<EstadoPresencia>({})
  const [conectado, setConectado] = useState(false)
  const claveContactos = contactosIds.join(',')

  useEffect(() => {
    if (
      process.env.NEXT_PUBLIC_PGL_WEBCHAT_PRESENCE !== '1' ||
      !habilitado || !usuarioId
    ) {
      setConectado(false)
      setEstados({})
      return
    }

    const supabase = createClient()
    let cancelado = false
    const contactos = new Set(claveContactos.split(',').filter(Boolean))
    const vencimientos = new Map<string, number>()
    const canales: ReturnType<typeof supabase.channel>[] = []

    const publicar = () => {
      if (cancelado) return
      const ahora = Date.now()
      const actualizados: EstadoPresencia = {}
      for (const [id, vence] of vencimientos) {
        if (vence > ahora && contactos.has(id)) {
          actualizados[id] = true
        } else {
          vencimientos.delete(id)
        }
      }
      setEstados(actualizados)
    }

    const procesar = (payload: Aviso) => {
      if (cancelado || typeof payload.usuario_id !== 'string' ||
          !contactos.has(payload.usuario_id)) return
      const vencimiento = typeof payload.vence_en === 'string'
        ? Date.parse(payload.vence_en)
        : NaN
      if (!Number.isFinite(vencimiento)) return
      vencimientos.set(payload.usuario_id, vencimiento)
      publicar()
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (evento, sesion) => {
        if (sesion?.access_token) supabase.realtime.setAuth(sesion.access_token)
        if (evento === 'SIGNED_OUT') {
          setConectado(false)
          vencimientos.clear()
          setEstados({})
          for (const canal of canales) void supabase.removeChannel(canal)
        }
      },
    )

    async function conectar() {
      const { data: { session }, error } = await supabase.auth.getSession()
      if (cancelado || error || !session || session.user.id !== usuarioId) return
      supabase.realtime.setAuth(session.access_token)

      const temas = ['webchat:disponibilidad:gestores']
      if (accesoGlobal) temas.push('webchat:disponibilidad:global')
      const estadosCanales = new Map<string, boolean>()

      for (const tema of temas) {
        const canal = supabase.channel(tema, { config: { private: true } })
        canales.push(canal)
        canal.on('broadcast', { event: 'webchat_disponibilidad' }, ({ payload }) => {
          procesar(payload as Aviso)
        })
        canal.subscribe((estado) => {
          if (cancelado) return
          estadosCanales.set(tema, estado === 'SUBSCRIBED')
          const todos = temas.every((t) => estadosCanales.get(t))
          if (!todos) {
            vencimientos.clear()
            setEstados({})
          }
          setConectado(todos)
        })
      }
    }

    void conectar().catch((error) => {
      console.error('Webchat: error al observar disponibilidad', error)
    })

    const intervalo = window.setInterval(publicar, 5000)

    return () => {
      cancelado = true
      subscription.unsubscribe()
      window.clearInterval(intervalo)
      for (const canal of canales) void supabase.removeChannel(canal)
    }
  }, [habilitado, usuarioId, claveContactos, accesoGlobal])

  return { estados, conectado }
}
