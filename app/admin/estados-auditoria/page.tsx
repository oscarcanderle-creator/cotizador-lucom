import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient } from '../../../utils/supabase/server'
import AppHeader from '../../../components/AppHeader'
import MaestroEstados from '../../../components/admin/MaestroEstados'

const ruta = '/admin/estados-auditoria'
type Estado = { id: number; codigo: string; nombre: string; orden: number; activo: boolean }

async function validarAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: profile } = await supabase.from('profiles')
    .select('nombre,rol,activo').eq('id', user.id).single()
  if (!profile?.activo || profile.rol !== 'ADMIN') redirect('/ventas')
  return { supabase, user, profile }
}

function errorGuardado(mensaje: string): never {
  redirect(ruta + '?error=' + encodeURIComponent(mensaje))
}

async function guardarEstado(formData: FormData, nuevo: boolean) {
  const { supabase } = await validarAdmin()
  const codigo = nuevo ? String(formData.get('codigo') ?? '').trim().toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') : ''
  const nombre = String(formData.get('nombre') ?? '').trim()
  const ordenRaw = String(formData.get('orden') ?? '0')
  const orden = Number(ordenRaw)
  const id = nuevo ? null : Number(formData.get('id'))
  if (!nombre || nombre.length > 120 || (nuevo && !/^[A-Z][A-Z0-9_]{0,63}$/.test(codigo))
    || (!nuevo && (id === null || !Number.isSafeInteger(id) || id <= 0))
    || !/^\d+$/.test(ordenRaw) || !Number.isSafeInteger(orden) || orden > 2147483647) {
    errorGuardado('Revisá el código, el nombre y el orden del estado.')
  }
  // La RPC vuelve a verificar autenticación, rol ADMIN y restricciones.
  const { error } = await supabase.rpc('guardar_estado_auditoria', {
    p_id: id,
    p_codigo: nuevo ? codigo : null,
    p_nombre: nombre,
    p_orden: orden,
    p_activo: nuevo || formData.get('activo') === 'on',
  })
  if (error) {
    if (error.code === '23505') errorGuardado('Ya existe un estado con ese código o nombre.')
    console.error('Guardar estado de auditoría', error)
    errorGuardado('No se pudo guardar el estado de auditoría.')
  }
  revalidatePath(ruta)
  revalidatePath('/reportes/gestion-cancelaciones')
  redirect(ruta)
}

export default async function Page({ searchParams }: {
  searchParams: Promise<{ error?: string | string[] }>
}) {
  const { supabase, user, profile } = await validarAdmin()
  const params = await searchParams
  const mensajeError = typeof params.error === 'string' ? params.error : ''
  const { data, error } = await supabase.rpc('listar_estados_auditoria')
  const estados: Estado[] = Array.isArray(data) ? data : []

  async function crearEstado(formData: FormData) {
    'use server'
    await guardarEstado(formData, true)
  }

  async function actualizarEstado(formData: FormData) {
    'use server'
    await guardarEstado(formData, false)
  }

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-slate-950">
      <AppHeader rol={profile.rol} usuario={profile.nombre?.trim() || user.email || 'Administrador'} actual="ADMIN" />
      {(error || mensajeError) && (
        <div role="alert" className="pgl-contenedor mx-auto mt-4 max-w-7xl px-4">
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
            {error ? 'No se pudieron consultar los estados de auditoría. Verificá la instalación de la migración.' : mensajeError}
          </div>
        </div>
      )}
      {!error && <MaestroEstados tipo="AUDITORIA" descripcion="Estados compartidos para las auditorías de cancelaciones y ventas." estados={estados} crearEstado={crearEstado} actualizarEstado={actualizarEstado} />}
      {error && <div className="pgl-contenedor mx-auto max-w-7xl px-4 py-4"><a href="/admin" className="text-sm font-semibold text-red-600 dark:text-red-400">Volver a ADMIN</a></div>}
    </main>
  )
}
