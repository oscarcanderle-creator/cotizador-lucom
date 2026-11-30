'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '../../../utils/supabase/server'
import { createAdminClient } from '../../../utils/supabase/admin'

export async function validarAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: profile } = await supabase.from('profiles')
    .select('nombre, rol, activo').eq('id', user.id).single()
  if (!profile || !profile.activo || profile.rol !== 'ADMIN') redirect('/ventas')
  return { user, profile }
}

function campos(form: FormData) {
  const clasificacion = String(form.get('clasificacion') ?? '')
  if (!['CLARO', 'LUCOM', 'SIN_CLASIFICAR'].includes(clasificacion)) {
    throw new Error('Clasificación inválida.')
  }
  return {
    clasificacion,
    categoria: String(form.get('categoria') ?? '').trim() || null,
    observaciones: String(form.get('observaciones') ?? '').trim() || null,
  }
}

export async function crearMotivo(form: FormData) {
  const { user } = await validarAdmin()
  const motivo = String(form.get('motivo') ?? '').trim()
  if (!motivo) throw new Error('El motivo es obligatorio.')
  const { error } = await createAdminClient().from('motivos_cancelacion_baf')
    .insert({ motivo, ...campos(form), activo: true, created_by: user.id, updated_by: user.id })
  if (error) throw new Error('No se pudo crear el motivo: ' + error.message)
  revalidatePath('/admin/motivos-cancelacion-baf')
}

export async function actualizarMotivo(form: FormData) {
  const { user } = await validarAdmin()
  const id = Number(form.get('id'))
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Identificador inválido.')
  const { error } = await createAdminClient().from('motivos_cancelacion_baf')
    .update({ ...campos(form), activo: form.get('activo') === 'on', updated_by: user.id })
    .eq('id', id).select('id').single()
  if (error) throw new Error('No se pudo actualizar el motivo: ' + error.message)
  revalidatePath('/admin/motivos-cancelacion-baf')
}
