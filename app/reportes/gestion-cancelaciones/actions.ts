'use server'

import { revalidatePath } from 'next/cache'
import { obtenerAccesoCancelaciones } from './acceso'
import type { ResultadoGuardado } from './tipos'

export async function guardarGestionCancelacion(formData: FormData): Promise<ResultadoGuardado> {
  const acceso = await obtenerAccesoCancelaciones()
  if (!acceso.autorizado) return { ok: false, error: 'Sin permisos. Volvé a iniciar sesión.' }

  const id = String(formData.get('reporte_wfm_id') ?? '')
  const motivoReal = String(formData.get('motivo_real') ?? '')
  const observaciones = String(formData.get('observaciones_auditoria') ?? '')
  const estadoRaw = String(formData.get('estado_auditoria_id') ?? '')
  const esperado = String(formData.get('updated_at_esperado') ?? '')
  const estadoId = estadoRaw === '' ? null : Number(estadoRaw)

  if (!/^[1-9]\d{0,18}$/.test(id) || motivoReal.length > 20000 || observaciones.length > 20000
    || (estadoId !== null && (!/^[1-9]\d*$/.test(estadoRaw) || !Number.isSafeInteger(estadoId)))
    || (esperado !== '' && (!Number.isFinite(Date.parse(esperado)) || esperado.length > 50))) {
    return { ok: false, error: 'Revisá los datos ingresados antes de guardar.' }
  }

  const { data, error } = await acceso.supabase.rpc('guardar_gestion_cancelaciones_baf', {
    p_reporte_wfm_id: id,
    p_motivo_real: motivoReal,
    p_observaciones_auditoria: observaciones,
    p_estado_auditoria_id: estadoId,
    p_updated_at_esperado: esperado || null,
  })
  if (error) {
    if (error.code === '40001') return { ok: false, error: 'La gestión cambió en otra sesión. Copiá los textos pendientes si corresponde, cerrá la ficha y actualizá la página antes de volver a abrirla.' }
    if (error.code === '23514') return { ok: false, error: 'El Estado de Auditoría y el Auditor ya establecidos no se pueden modificar.' }
    if (error.code === '22023') return { ok: false, error: error.message }
    if (error.code === '42501') return { ok: false, error: 'Sin permisos para guardar esta auditoría.' }
    console.error('Guardar gestión cancelaciones BAF', error)
    return { ok: false, error: 'No se pudo guardar la auditoría. Revisá la conexión e intentá nuevamente.' }
  }
  if (!data?.ok) return { ok: false, error: 'No se confirmó el guardado. Actualizá la ficha antes de reintentar.' }
  revalidatePath('/reportes/gestion-cancelaciones')
  return { ok: true }
}
