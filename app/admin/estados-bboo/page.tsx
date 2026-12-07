import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient } from '../../../utils/supabase/server'
import { createAdminClient } from '../../../utils/supabase/admin'
import AppHeader from '../../../components/AppHeader'
import MaestroEstados from '../../../components/admin/MaestroEstados'

async function validarAdmin() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('nombre, rol, activo')
    .eq('id', user.id)
    .single()

  if (
    !profile ||
    !profile.activo ||
    profile.rol !== 'ADMIN'
  ) {
    redirect('/ventas')
  }

  return {
    admin: createAdminClient(),
    user,
    profile,
  }
}

export default async function Page() {
  const { admin, user, profile } = await validarAdmin()

  const { data: estados, error } = await admin
    .from('estados_bboo')
    .select('id, codigo, nombre, activo, orden, notificar_bboo')
    .order('orden')
    .order('nombre')

  if (error) {
    throw new Error(error.message)
  }

  async function crearEstado(formData: FormData) {
    'use server'

    const { admin } = await validarAdmin()

    const codigo = String(formData.get('codigo') ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')

    const nombre = String(formData.get('nombre') ?? '').trim()
    const orden = Number(formData.get('orden') ?? 0)

    if (!codigo || !nombre) {
      throw new Error('Código y nombre son obligatorios.')
    }

    const { error } = await admin
      .from('estados_bboo')
      .insert({
        codigo,
        nombre,
        orden: Number.isFinite(orden) ? orden : 0,
        activo: true,
        notificar_bboo: formData.get('notificar_bboo') === 'on',
      })

    if (error) {
      throw new Error(error.message)
    }

    revalidatePath('/admin/estados-bboo')
    redirect('/admin/estados-bboo')
  }

  async function actualizarEstado(formData: FormData) {
    'use server'

    const { admin } = await validarAdmin()

    const id = Number(formData.get('id'))
    const nombre = String(formData.get('nombre') ?? '').trim()
    const orden = Number(formData.get('orden') ?? 0)
    const activo = formData.get('activo') === 'on'

    if (!Number.isFinite(id) || !nombre) {
      throw new Error('Datos de estado BBOO inválidos.')
    }

    const { error } = await admin
      .from('estados_bboo')
      .update({
        nombre,
        orden: Number.isFinite(orden) ? orden : 0,
        activo,
        notificar_bboo: formData.get('notificar_bboo') === 'on',
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)

    if (error) {
      throw new Error(error.message)
    }

    revalidatePath('/admin/estados-bboo')
    redirect('/admin/estados-bboo')
  }

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-slate-950">
      <AppHeader rol={profile.rol} usuario={profile.nombre?.trim() || user.email || 'Administrador'} actual="ADMIN" />
      <MaestroEstados tipo="BBOO" descripcion="Administrá los estados operativos utilizados por BBOO en Portabilidad y Línea Nueva." estados={estados ?? []} crearEstado={crearEstado} actualizarEstado={actualizarEstado} />
    </main>
  )
}
