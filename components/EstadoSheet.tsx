import { automatizacion } from '../lib/preciosSheet'
import { createAdminClient } from '../utils/supabase/admin'

const formato = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'medium',
})

async function consultar() {
  try {
    const { data, error } = await createAdminClient().rpc('pgl_sheet_consultar')
    if (!error) return data
  } catch { /* No impedir la administración si falta configuración. */ }
  return null
}

export default async function EstadoSheet({ soloError = false }: { soloError?: boolean }) {
  const inmediata = Boolean(automatizacion())
  if (soloError && !inmediata) return null
  const estado = await consultar()
  const horaria = inmediata && estado?.programada
  const ahora = Date.parse(estado?.ahora)
  const proxima = (Math.floor(ahora / 3600000) + 1) * 3600000
  const enCurso = estado?.vence && Date.parse(estado.vence) > ahora
  const pendiente = estado?.error || (estado?.vence && !enCurso && 'Ejecución interrumpida.') ||
    (estado?.pendiente && 'Hay cambios pendientes de sincronizar.')
  const alerta = !estado ? 'Estado de Google Sheets no disponible.' :
    pendiente || (horaria && estado.horario && ahora - Date.parse(estado.horario) > 3900000 &&
      'No se recibió la última llamada horaria.')
  if (soloError && !alerta) return null
  return (
    <div className="max-w-md text-xs leading-5 text-gray-600 dark:text-slate-300">
      {!soloError && <>
        <p>Automática cada 60 min · {horaria ? 'Habilitada' : 'Deshabilitada'}</p>
        <p>Al guardar · {inmediata ? 'Habilitada' : 'Deshabilitada'}</p>
        <p>Último éxito · {estado?.exito ? formato.format(new Date(estado.exito)) : 'Sin registro'}</p>
        <p>Última ejecución · {estado?.ultima ? formato.format(new Date(estado.ultima)) : 'Sin registro'}
          {estado?.ultima && ` · ${estado.origen} · ${enCurso ? 'En curso' : estado.error || estado.vence ? 'Fallida' : 'Exitosa'}`}</p>
        {horaria && <p>Próxima · {formato.format(proxima)} (Argentina)</p>}
        {horaria && !estado.horario && <p>Primera llamada horaria pendiente de verificar.</p>}
      </>}
      {alerta && <p role="alert" className="font-medium text-red-700 dark:text-red-400">Google Sheets · {alerta}</p>}
    </div>
  )
}
