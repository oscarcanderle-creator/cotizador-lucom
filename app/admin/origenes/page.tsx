import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import AppHeader from '../../../components/AppHeader'
import { createClient } from '../../../utils/supabase/server'
import { createAdminClient } from '../../../utils/supabase/admin'

async function validarAdmin() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('nombre, rol, activo')
    .eq('id', user.id)
    .single()

  if (!profile || !profile.activo || profile.rol !== 'ADMIN') {
    redirect('/ventas')
  }

  return { supabase, user, profile }
}

async function validarDerivacion(formData: FormData) {
  const sigla = String(formData.get('derivacion_venta') ?? '').trim()
  if (!sigla) return null
  const { data, error } = await createAdminClient()
    .from('grupos_comerciales').select('sigla').eq('sigla', sigla).maybeSingle()
  if (error || !data) throw new Error('Grupo de derivación inválido.')
  return sigla
}

async function crearOrigen(formData: FormData) {
  'use server'

  await validarAdmin()
  const supabase = createAdminClient()
  const nombre = String(formData.get('nombre') ?? '').trim()
  const orden = Number(formData.get('orden') ?? 0)
  const derivacion_venta = await validarDerivacion(formData)

  if (!nombre || !Number.isFinite(orden)) {
    throw new Error('Datos de origen inválidos.')
  }

  const { error } = await supabase.from('catalogo_origenes').insert({
    nombre,
    orden,
    activo: true,
    derivacion_venta,
  })

  if (error) {
    throw new Error(`No se pudo crear el Origen del Dato: ${error.message}`)
  }

  revalidatePath('/admin/origenes')
  revalidatePath('/ventas')
}

async function actualizarOrigen(formData: FormData) {
  'use server'

  await validarAdmin()
  const supabase = createAdminClient()
  const id = Number(formData.get('id'))
  const nombre = String(formData.get('nombre') ?? '').trim()
  const orden = Number(formData.get('orden') ?? 0)
  const derivacion_venta = await validarDerivacion(formData)
  const activo = formData.get('activo') === 'on'

  if (!Number.isFinite(id) || !nombre || !Number.isFinite(orden)) {
    throw new Error('Datos de origen inválidos.')
  }

  const { error } = await supabase
    .from('catalogo_origenes')
    .update({ nombre, orden, activo, derivacion_venta })
    .eq('id', id)

  if (error) {
    throw new Error(`No se pudo actualizar el Origen del Dato: ${error.message}`)
  }

  revalidatePath('/admin/origenes')
  revalidatePath('/ventas')
}

export default async function OrigenesPage() {
  const { user, profile } = await validarAdmin()
  const supabase = createAdminClient()

  const { data: origenes, error } = await supabase
    .from('catalogo_origenes')
    .select('id, nombre, orden, activo, derivacion_venta')
    .order('orden', { ascending: true })
    .order('nombre', { ascending: true })

  if (error) {
    throw new Error(`No se pudieron cargar los Orígenes del Dato: ${error.message}`)
  }

  const { data: grupos, error: gruposError } = await supabase
    .from('grupos_comerciales').select('sigla,nombre,activo').order('nombre')
  if (gruposError) throw new Error(gruposError.message)

  const selector = (actual: string | null = null) => (
    <select name="derivacion_venta" aria-label="Derivación Venta"
      defaultValue={actual ?? ''}
      className="min-w-0 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100">
      <option value="">Sin derivación</option>
      {(grupos ?? []).filter(g => g.activo || g.sigla === actual).map(g => (
        <option key={g.sigla} value={g.sigla}>
          {g.sigla} — {g.nombre}{g.activo ? '' : ' (Inactivo)'}
        </option>
      ))}
    </select>
  )

  const nombreUsuario = profile.nombre?.trim() || user.email || 'Administrador'

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-slate-900">
      <AppHeader rol={profile.rol} usuario={nombreUsuario} actual="ADMIN" />

      <div className="pgl-contenedor mx-auto max-w-5xl px-4 py-6 sm:p-8">
        <div className="mb-6">
          <a href="/admin" className="text-sm font-semibold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300">
            ← Volver a ADMIN
          </a>

          <h1 className="mt-3 text-2xl font-bold text-gray-900 dark:text-slate-100">
            ABM Origen del Dato
          </h1>

          <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
            Administrá los orígenes y su Derivación Venta (exclusiva para vendedores L1). La imputación comercial se habilitará al completar la integración de los reportes.
          </p>
        </div>

        <section className="mb-6 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">Nuevo origen</h2>

          <form action={crearOrigen} className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_100px_1fr_auto]">
            <input
              name="nombre"
              required
              placeholder="Ej.: Redes Sociales"
              className="rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
            />

            <input
              name="orden"
              type="number"
              defaultValue={0}
              required
              className="rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
            />

            {selector()}
            <button
              type="submit"
              className="rounded-lg bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700"
            >
              Agregar
            </button>
          </form>
        </section>

        <section className="overflow-hidden rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm">
          <div className="border-b border-gray-200 dark:border-slate-700 px-5 py-4">
            <h2 className="font-semibold text-gray-900 dark:text-slate-100">Orígenes configurados</h2>
          </div>

          <div className="divide-y divide-gray-200 dark:divide-slate-700">
            {(origenes ?? []).map((origen) => (
              <form
                key={origen.id}
                action={actualizarOrigen}
                className="grid grid-cols-1 items-center gap-3 px-5 py-4 lg:grid-cols-[1fr_80px_1fr_90px_auto]"
              >
                <input type="hidden" name="id" value={origen.id} />

                <input
                  name="nombre"
                  defaultValue={origen.nombre}
                  required
                  className="rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                />

                <input
                  name="orden"
                  type="number"
                  defaultValue={origen.orden ?? 0}
                  required
                  className="rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                />

                {selector(origen.derivacion_venta)}
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-slate-200">
                  <input
                    name="activo"
                    type="checkbox"
                    defaultChecked={Boolean(origen.activo)}
                    className="h-4 w-4"
                  />
                  Activo
                </label>

                <button
                  type="submit"
                  className="rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-semibold text-gray-800 dark:text-slate-100 hover:bg-gray-50 dark:hover:bg-slate-700"
                >
                  Guardar
                </button>
              </form>
            ))}

            {(origenes ?? []).length === 0 && (
              <div className="px-5 py-8 text-center text-sm text-gray-500 dark:text-slate-400">
                No hay Orígenes del Dato configurados.
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}
