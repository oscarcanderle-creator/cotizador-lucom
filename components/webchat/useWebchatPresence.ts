'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '../../utils/supabase/client'

// Presence tiene limite de canales por conexion. Reservamos capacidad para
// mensajes, canal propio y otras funciones de PGL; el resto usa HTTP.
const MAX_OBSERVADOS = 60

type PresenciaObservada = Record<string, boolean>

export function useWebchatPresence(
  habilitado: boolean,
  usuarioId: string,
  contactosIds: string[],
  contactoSeleccionadoId: string | null,
) {
  const [estados, setEstados] = useState<PresenciaObservada>({})

  const ids = useMemo(() => {
    const permitidos = new Set(contactosIds)
    const observados = contactosIds.slice(0, MAX_OBSERVADOS)
    if (
      contactoSeleccionadoId &&
      permitidos.has(contactoSeleccionadoId) &&
      !observados.includes(contactoSeleccionadoId)
    ) {
      observados.push(contactoSeleccionadoId)
    }
    return observados
  }, [contactosIds, contactoSeleccionadoId])

  const claveIds = ids.join(',')

  // Publicar la presencia propia una sola vez. Cambiar el contacto
  // seleccionado NO debe provocar una desconexion momentanea.
  useEffect(() => {
    if (
      process.env.NEXT_PUBLIC_PGL_WEBCHAT_PRESENCE !== '1' ||
      !habilitado || !usuarioId
    ) return

    const supabase = createClient()
    let cancelado = false
    let propio: ReturnType<typeof supabase.channel> | null = null

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (evento, sesion) => {
        if (sesion?.access_token) {
          supabase.realtime.setAuth(sesion.access_token)
        }
        if (evento === 'SIGNED_OUT' && propio) {
          void propio.untrack()
          void supabase.removeChannel(propio)
        }
      }
    )

    async function conectar() {
      const { data: { session } } = await supabase.auth.getSession()
      if (cancelado || !session || session.user.id !== usuarioId) return

      supabase.realtime.setAuth(session.access_token)
      propio = supabase.channel(`webchat:presencia:${usuarioId}`, {
        config: { private: true, presence: { key: usuarioId } },
      })

      propio.subscribe((estado) => {
        if (cancelado || !propio) return
        if (estado === 'SUBSCRIBED') {
          void propio.track({ disponible: true }).catch((error) => {
            console.error('Webchat: no se pudo publicar presencia', error)
          })
        }
      })
    }

    void conectar().catch((error) => {
      console.error('Webchat: error al conectar presencia propia', error)
    })

    return () => {
      cancelado = true
      subscription.unsubscribe()
      if (propio) {
        void propio.untrack()
        void supabase.removeChannel(propio)
      }
    }
  }, [habilitado, usuarioId])

  // Observacion limitada a contactos autorizados. En presencia de usuarios
  // de produccion sin Realtime, el indicador sigue usando la API HTTP.
  useEffect(() => {
    if (
      process.env.NEXT_PUBLIC_PGL_WEBCHAT_PRESENCE !== '1' ||
      !habilitado || !usuarioId
    ) return

    const supabase = createClient()
    let cancelado = false
    const canales: ReturnType<typeof supabase.channel>[] = []
    const previamentePresentes = new Set<string>()
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (evento, sesion) => {
        if (sesion?.access_token) {
          supabase.realtime.setAuth(sesion.access_token)
        }
        if (evento === 'SIGNED_OUT') {
          cancelado = true
          for (const canal of canales) void supabase.removeChannel(canal)
          setEstados({})
        }
      }
    )

    async function conectar() {
      const { data: { session } } = await supabase.auth.getSession()
      if (cancelado || !session || session.user.id !== usuarioId) return

      supabase.realtime.setAuth(session.access_token)

      for (const id of claveIds.split(',').filter(Boolean)) {
        if (id === usuarioId) continue

        const canal = supabase.channel(`webchat:presencia:${id}`, {
          config: { private: true },
        })
        canales.push(canal)

        canal.on('presence', { event: 'sync' }, () => {
          if (cancelado) return

          const activo = Object.values(canal.presenceState())
            .some((sesiones) => sesiones.length > 0)

          if (activo) previamentePresentes.add(id)

          if (previamentePresentes.has(id)) {
            setEstados((actuales) => (
              actuales[id] === activo
                ? actuales
                : { ...actuales, [id]: activo }
            ))
          }
        })

        canal.subscribe((estado) => {
          if (cancelado) return
          if (estado === 'CHANNEL_ERROR' || estado === 'CLOSED' || estado === 'TIMED_OUT') {
            setEstados((actuales) => {
              if (!(id in actuales)) return actuales
              const siguiente = { ...actuales }
              delete siguiente[id]
              return siguiente
            })
          }
        })
      }
    }

    void conectar().catch((error) => {
      console.error('Webchat: error al observar contactos', error)
    })

    return () => {
      cancelado = true
      subscription.unsubscribe()
      for (const canal of canales) void supabase.removeChannel(canal)
    }
  }, [habilitado, usuarioId, claveIds])

  return { estados }
}
