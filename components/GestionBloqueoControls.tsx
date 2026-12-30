'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

type Props = {
  tipoRecurso: 'VENTA' | 'CONSULTA' | 'PEDIDO'
  recursoClave: string
  idOperacion: string
  editando: boolean
  sesionToken: string | null
  bloqueado: boolean
  bloqueoPropio: boolean
  usuarioBloqueo: string | null
  bloqueadoDesde: string | null
  basePath?: string
  listPath?: string
  autoAsignarGestion?: boolean
  controlarSalida?: boolean
}

// Se mantiene sólo en este documento. Copiar la URL o duplicar la pestaña
// no otorga control sobre el bloqueo adquirido por otra pestaña.
let propia: { clave: string; token: string } | null = null

export function VolverGestionVentas({ editando }: { editando: boolean }) {
  const clase = 'text-sm font-medium text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white'
  return editando ? (
    <button type="button" className={clase} onClick={() =>
      window.alert('Antes de volver a Gestión de Ventas, debés guardar o cancelar la edición actual')
    }>Volver a Gestión de Ventas</button>
  ) : <a href="/gestion-ventas" className={clase}>Volver a Gestión de Ventas</a>
}

function abandonar(clave: string, token: string) {
  if (propia?.token !== token || propia.clave !== clave) return
  propia = null
  const url = '/api/gestion/bloqueo'
  const body = JSON.stringify({
    accion: 'LIBERAR', tipo_recurso: 'VENTA', recurso_clave: clave,
    sesion_token: token, motivo: 'CANCELADO',
  })
  try {
    if (navigator.sendBeacon?.(url, new Blob([body], { type: 'application/json' }))) return
  } catch {
    // El navegador puede rechazar el envío durante la descarga.
  }
  void fetch(url, { method: 'POST', body, keepalive: true,
    headers: { 'Content-Type': 'application/json' } }).catch(() => {
    // Sin conexión queda el vencimiento de cinco minutos.
  })
}

type SesionProps = {
  token: string | null
  recursoClave: string
  idOperacion: string
  liberacionPendiente: boolean
  children: React.ReactNode
}

export function SesionGestionVenta({ token, recursoClave, idOperacion, liberacionPendiente, children }: SesionProps) {
  const [confirmada, setConfirmada] = useState<string | null>(null)
  useEffect(() => {
    if (!token) {
      setConfirmada(null)
      return
    }
    const consulta = '/gestion-ventas/' + encodeURIComponent(idOperacion)
    if (propia?.token !== token || propia.clave !== recursoClave) {
      window.location.replace(consulta)
      return
    }
    setConfirmada(token)
    const avisar = (e: BeforeUnloadEvent) => {
      if (propia?.token !== token) return
      e.preventDefault()
      e.returnValue = true
    }
    const salir = () => abandonar(recursoClave, token)
    const cambioRuta = () => {
      if (new URLSearchParams(location.search).get('lock') !== token) salir()
    }
    const restaurar = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.replace(consulta)
    }
    const sesionCerrada = () => {
      if (propia?.token === token) propia = null
    }
    window.addEventListener('pgl:sesion-cerrada', sesionCerrada)
    window.addEventListener('beforeunload', avisar)
    window.addEventListener('pagehide', salir)
    window.addEventListener('popstate', cambioRuta)
    window.addEventListener('pageshow', restaurar)
    return () => {
      window.removeEventListener('pgl:sesion-cerrada', sesionCerrada)
      window.removeEventListener('beforeunload', avisar)
      window.removeEventListener('pagehide', salir)
      window.removeEventListener('popstate', cambioRuta)
      window.removeEventListener('pageshow', restaurar)
      // Next también desmonta efectos al refrescar la ficha tras una corrección.
      // Liberar sólo si la navegación efectivamente abandonó la sesión.
      window.setTimeout(cambioRuta, 0)
    }
  }, [token, recursoClave, idOperacion])

  if (token && confirmada !== token) return <p role="status">Verificando sesión de gestión…</p>
  return <main className="min-h-screen bg-gray-50 dark:bg-slate-950">
    {liberacionPendiente && <p role="alert" className="bg-amber-100 p-4 text-amber-950">
      La gestión se guardó. No se pudo confirmar la liberación del bloqueo. Actualizá la ficha antes de volver a gestionar.
    </p>}
    {children}
  </main>
}

export default function GestionBloqueoControls(props: Props) {
  const router = useRouter()
  const [ocupado, setOcupado] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)

  const basePath = props.basePath || '/gestion-ventas'
  const listPath = props.listPath || basePath

  const volverConsulta = () => {
    router.replace(`${basePath}/${encodeURIComponent(props.idOperacion)}`)
    router.refresh()
  }

  const volverListado = () => {
    router.replace(listPath)
    router.refresh()
  }

  useEffect(() => {
    if (!props.editando || !props.sesionToken) return

    let activo = true
    let retorno: number | undefined
    const renovar = async () => {
      if (!activo || (props.controlarSalida && propia?.token !== props.sesionToken)) return
      try {
        const response = await fetch('/api/gestion/bloqueo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accion: 'RENOVAR',
            tipo_recurso: props.tipoRecurso,
            recurso_clave: props.recursoClave,
            sesion_token: props.sesionToken,
          }),
        })
        const data = await response.json().catch(() => null)
        if (!activo || (props.controlarSalida && propia?.token !== props.sesionToken)) return
        if (!response.ok || data?.renovado !== true) {
          setMensaje('El bloqueo de edición ya no pertenece a esta sesión. La pantalla volverá a modo consulta.')
          retorno = window.setTimeout(volverConsulta, 1800)
        }
      } catch {
        // Una interrupción breve de red no libera inmediatamente el bloqueo.
        // El siguiente heartbeat volverá a intentarlo; el TTL protege bloqueos abandonados.
      }
    }

    const timer = window.setInterval(renovar, 60_000)
    return () => {
      activo = false
      window.clearInterval(timer)
      window.clearTimeout(retorno)
    }
  }, [props.editando, props.sesionToken, props.tipoRecurso, props.recursoClave, props.idOperacion, props.controlarSalida])

  async function gestionar() {
    if (ocupado) return
    setOcupado(true)
    setMensaje(null)

    const token = crypto.randomUUID()

    try {
      const response = await fetch('/api/gestion/bloqueo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accion: 'ADQUIRIR',
          tipo_recurso: props.tipoRecurso,
          recurso_clave: props.recursoClave,
          sesion_token: token,
          autoasignar_gestion: props.autoAsignarGestion === true,
        }),
      })
      const data = await response.json().catch(() => null)

      if (!response.ok) {
        setMensaje(data?.error || 'No se pudo iniciar la gestión.')
        return
      }

      if (data?.adquirido !== true) {
        setMensaje(
          data?.motivo === 'MISMO_USUARIO_OTRA_SESION'
            ? 'Esta venta ya está siendo gestionada por vos en otra sesión o pestaña.'
            : 'La venta ya está siendo gestionada por otro usuario.'
        )
        router.refresh()
        return
      }

      if (props.controlarSalida) propia = { clave: props.recursoClave, token }
      router.replace(
        `${basePath}/${encodeURIComponent(props.idOperacion)}?editar=1&lock=${encodeURIComponent(token)}#gestion`
      )
      if (!props.controlarSalida) router.refresh()
    } catch {
      setMensaje('No se pudo comunicar con el servidor para iniciar la gestión.')
    } finally {
      setOcupado(false)
    }
  }

  async function cancelar() {
    if (!props.sesionToken || ocupado) return
    if (props.controlarSalida && propia?.token !== props.sesionToken) return
    const aviso = props.controlarSalida
      ? '¿Cancelar la gestión y liberar la venta? Se descartarán los cambios pendientes. Las correcciones ya guardadas se conservarán.'
      : '¿Cancelar la edición y liberar esta venta sin guardar los cambios?'
    if (!window.confirm(aviso)) return

    setOcupado(true)
    setMensaje(null)

    try {
      const response = await fetch('/api/gestion/bloqueo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accion: 'LIBERAR',
          tipo_recurso: props.tipoRecurso,
          recurso_clave: props.recursoClave,
          sesion_token: props.sesionToken,
          motivo: 'CANCELADO',
        }),
      })
      const data = await response.json().catch(() => null)

      if (!response.ok || data?.liberado !== true) {
        setMensaje(data?.error || 'No se pudo cancelar la edición ni liberar el bloqueo.')
        return
      }

      if (propia?.token === props.sesionToken) propia = null
      volverListado()
    } catch {
      setMensaje('No se pudo comunicar con el servidor para cancelar la edición.')
    } finally {
      setOcupado(false)
    }
  }

  const desde = props.bloqueadoDesde
    ? new Intl.DateTimeFormat('es-AR', {
        timeZone: 'America/Argentina/Buenos_Aires',
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
      }).format(new Date(props.bloqueadoDesde))
    : null

  return (
    <div className="mb-5 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          {props.editando ? (
            <>
              <div className="font-semibold text-green-700 dark:text-green-300">🔒 Estás gestionando esta venta</div>
              <div className="mt-1 text-xs text-gray-500 dark:text-slate-400">El bloqueo se renueva automáticamente mientras esta pantalla permanezca abierta.</div>
            </>
          ) : props.bloqueado ? (
            <>
              <div className="font-semibold text-amber-700 dark:text-amber-300">🔒 Venta en gestión</div>
              <div className="mt-1 text-sm text-gray-600 dark:text-slate-300">
                {props.bloqueoPropio ? 'La estás gestionando vos en otra sesión.' : `La está gestionando ${props.usuarioBloqueo || 'otro usuario'}`}
                {desde ? ` desde ${desde}.` : '.'} Podés consultarla, pero no editarla.
              </div>
            </>
          ) : (
            <>
              <div className="font-semibold text-gray-900 dark:text-slate-100">Modo consulta</div>
              <div className="mt-1 text-sm text-gray-500 dark:text-slate-400">Ver la venta no la bloquea. Para modificarla, iniciá una gestión exclusiva.</div>
            </>
          )}
        </div>

        <div className="flex gap-2">
          {props.editando ? (
            <button type="button" onClick={cancelar} disabled={ocupado} className="rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-semibold text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-50">
              {props.controlarSalida ? 'Cancelar gestión' : 'Cancelar edición'}
            </button>
          ) : !props.bloqueado ? (
            <button type="button" onClick={gestionar} disabled={ocupado} className="rounded-lg bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
              {ocupado ? 'Iniciando…' : 'Gestionar'}
            </button>
          ) : null}
        </div>
      </div>
      {mensaje && <div className="mt-3 rounded-lg bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">{mensaje}</div>}
    </div>
  )
}
