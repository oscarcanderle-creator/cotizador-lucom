import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { exclusionesConfirmadas, validarVocalcom } from '@/lib/reportes/vocalcom'

function error(mensaje: string, status = 400) {
  return Response.json({ error: mensaje }, { status })
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return error('Iniciá sesión.', 401)
  const { data: perfil } = await supabase.from('profiles').select('rol, activo')
    .eq('id', user.id).single()
  if (!perfil?.activo || !['ADMIN', 'SUPERVISOR', 'BBOO'].includes(perfil.rol)) {
    return error('Acceso denegado.', 403)
  }

  const form = await request.formData().catch(() => null)
  const archivo = form?.get('archivo')
  const accion = form?.get('accion')
  if (accion !== 'validar' && accion !== 'confirmar') return error('Acción inválida.')
  if (!(archivo instanceof File) || !/\.csv$/i.test(archivo.name) || !archivo.size ||
      archivo.size > 4 * 1024 * 1024) return error('Seleccioná un CSV de hasta 4 MB.')

  let resultado
  try {
    resultado = validarVocalcom(await archivo.arrayBuffer())
  } catch (e) {
    return error(e instanceof Error ? e.message : 'CSV inválido.')
  }
  const { filas, resumen } = resultado
  if (accion === 'validar') return Response.json(resumen)
  if (!filas.length) return error('No hay filas válidas.')

  if (!exclusionesConfirmadas(resumen.rechazados, form?.get('excluir') ?? null)) {
    return error('Confirmá la exclusión de filas rechazadas antes de importar. Total: ' + resumen.rechazados, 422)
  }

  const { data, error: fallo } = await createAdminClient().rpc('importar_vocalcom_chatbot', {
    p_usuario: user.id, p_archivo: archivo.name, p_filas: filas,
    p_duplicados: resumen.duplicados, p_rechazados: resumen.rechazados,
  })
  if (fallo || !data) return error('No se pudo verificar el resultado de la importación.', 500)
  if (data.estado === 'ocupado') return error('Ya hay una importación de Vocalcom Chatbot en curso.', 409)
  if (data.estado !== 'completado') return error('Falló la importación #' + data.id + '. Se revirtieron los cambios.', 500)
  const { id, nuevos, actualizados, sin_cambios } = data
  return Response.json({ ...resumen, id, nuevos, actualizados, sin_cambios })
}
