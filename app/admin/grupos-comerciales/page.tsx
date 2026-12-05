import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import AppHeader from '../../../components/AppHeader'
import { createClient } from '../../../utils/supabase/server'
import { createAdminClient } from '../../../utils/supabase/admin'

const LOTE = 500

function extraerSigla(valor: unknown): string | null {
  const sigla = String(valor ?? '').trim().split(/\s+/)[0]?.toUpperCase() ?? ''
  return /^[A-Z0-9]{2}$/.test(sigla) ? sigla : null
}

function validarSigla(valor: unknown): string {
  const sigla = String(valor ?? '').trim().toUpperCase()
  if (!/^[A-Z0-9]{2}$/.test(sigla)) throw new Error('Sigla inválida.')
  return sigla
}

function validarNombre(valor: unknown): string {
  const nombre = String(valor ?? '').trim().replace(/\s+/g, ' ').toUpperCase()
  if (!nombre || nombre.length > 120) throw new Error('Nombre comercial inválido.')
  return nombre
}

async function validarAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('nombre,rol,activo')
    .eq('id', user.id)
    .single()

  if (!profile || !profile.activo || profile.rol !== 'ADMIN') {
    redirect('/ventas')
  }
  return { user, profile }
}

async function crearGrupo(formData: FormData) {
  'use server'
  await validarAdmin()

  const sigla = validarSigla(formData.get('sigla'))
  const nombre = validarNombre(formData.get('nombre'))
  const admin = createAdminClient()

  const { error } = await admin
    .from('grupos_comerciales')
    .insert({ sigla, nombre, activo: true })

  if (error) throw new Error(`No se pudo registrar el grupo: ${error.message}`)
  revalidatePath('/admin/grupos-comerciales')
  revalidatePath('/reportes/dashboard')
}

async function actualizarGrupo(formData: FormData) {
  'use server'
  await validarAdmin()

  const sigla = validarSigla(formData.get('sigla'))
  const nombre = validarNombre(formData.get('nombre'))
  const activo = formData.get('activo') === 'on'
  const admin = createAdminClient()

  const { data, error } = await admin
    .from('grupos_comerciales')
    .update({ nombre, activo, updated_at: new Date().toISOString() })
    .eq('sigla', sigla)
    .select('sigla')
    .maybeSingle()

  if (error) throw new Error(`No se pudo actualizar el grupo: ${error.message}`)
  if (!data) throw new Error('El grupo ya no existe. Actualizá la página.')

  revalidatePath('/admin/grupos-comerciales')
  revalidatePath('/reportes/dashboard')
}

export default async function GruposComercialesPage() {
  const { user, profile } = await validarAdmin()
  const admin = createAdminClient()
  const { data: grupos, error } = await admin
    .from('grupos_comerciales')
    .select('sigla,nombre,activo')
    .order('sigla')

  if (error) throw new Error(`No se pudieron consultar los grupos: ${error.message}`)

  const cantidades = new Map<string, { activos: number; inactivos: number }>()

  // Los grupos se detectan por la sigla inicial; no hay asignaciones manuales.
  for (let offset = 0; ; offset += LOTE) {
    const { data, error: perfilesError } = await admin
      .from('profiles')
      .select('id,vendedor,activo')
      .not('vendedor', 'is', null)
      .order('id')
      .range(offset, offset + LOTE - 1)

    if (perfilesError) throw new Error(`No se pudieron contar vendedores: ${perfilesError.message}`)

    for (const perfil of data ?? []) {
      const sigla = extraerSigla(perfil.vendedor)
      if (!sigla) continue
      const conteo = cantidades.get(sigla) ?? { activos: 0, inactivos: 0 }
      if (perfil.activo) conteo.activos++
      else conteo.inactivos++
      cantidades.set(sigla, conteo)
    }
    if (!data || data.length < LOTE) break
  }

  const registrados = new Map((grupos ?? []).map(g => [g.sigla, g]))
  const siglas = [...new Set([...registrados.keys(), ...cantidades.keys()])]
    .sort((a, b) => a.localeCompare(b, 'es'))
  const sinRegistrar = siglas.filter(sigla => !registrados.has(sigla)).length
  const totalActivos = [...cantidades.values()].reduce((sum, c) => sum + c.activos, 0)
  const nombreUsuario = profile.nombre?.trim() || user.email || 'Administrador'

  const campo = 'w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100'
  const boton = 'rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700'

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-slate-900">
      <AppHeader rol={profile.rol} usuario={nombreUsuario} actual="ADMIN" />

      <div className="pgl-contenedor mx-auto max-w-6xl px-4 py-6 sm:p-8">
        <div className="mb-6">
          <a href="/admin" className="text-sm font-semibold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300">
            ← Volver a ADMIN
          </a>
          <h1 className="mt-3 text-2xl font-bold text-gray-900 dark:text-slate-100">Grupos Comerciales</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
            Administrá los nombres comerciales. Cada vendedor pertenece al grupo
            indicado por la sigla inicial de su campo Vendedor.
          </p>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
          {[
            ['Grupos detectados', siglas.length],
            ['Registrados', registrados.size],
            ['Sin registrar', sinRegistrar],
            ['Usuarios activos', totalActivos],
          ].map(([titulo, valor]) => (
            <div key={titulo} className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-sm">
              <div className="text-sm text-gray-500 dark:text-slate-400">{titulo}</div>
              <div className="mt-1 text-3xl font-bold text-gray-900 dark:text-slate-100">{valor}</div>
            </div>
          ))}
        </div>

        <section className="mb-6 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">Nuevo grupo comercial</h2>
          <form action={crearGrupo} className="grid grid-cols-1 gap-3 sm:grid-cols-[100px_1fr_auto]">
            <input
              name="sigla"
              required
              maxLength={2}
              minLength={2}
              pattern="[A-Za-z0-9]{2}"
              placeholder="Sigla"
              className={`${campo} uppercase`}
            />
            <input name="nombre" required maxLength={120} placeholder="Nombre comercial"
              className={`${campo} uppercase`} />
            <button type="submit" className={boton}>Agregar grupo</button>
          </form>
        </section>

        <section className="overflow-hidden rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm">
          <div className="border-b border-gray-200 dark:border-slate-700 px-5 py-4">
            <h2 className="font-semibold text-gray-900 dark:text-slate-100">Maestro de Grupos Comerciales</h2>
          </div>
          <div className="hidden gap-3 bg-gray-100 dark:bg-slate-700 px-5 py-3 text-xs font-semibold uppercase text-gray-600 dark:text-slate-300 md:grid md:grid-cols-[70px_1fr_80px_80px_125px_100px]">
            <span>Sigla</span><span>Nombre comercial</span><span>Activos</span>
            <span>Inactivos</span><span>Estado</span><span>Acción</span>
          </div>

          <div className="divide-y divide-gray-200 dark:divide-slate-700">
            {siglas.map(sigla => {
              const grupo = registrados.get(sigla)
              const cantidad = cantidades.get(sigla) ?? { activos: 0, inactivos: 0 }
              return (
                <form
                  key={sigla}
                  action={grupo ? actualizarGrupo : crearGrupo}
                  className="grid grid-cols-1 items-center gap-3 px-5 py-4 md:grid-cols-[70px_1fr_80px_80px_125px_100px]"
                >
                  <input type="hidden" name="sigla" value={sigla} />
                  <div className="font-bold text-gray-900 dark:text-slate-100">{sigla}</div>
                  <input
                    name="nombre"
                    defaultValue={grupo?.nombre ?? ''}
                    placeholder="Definir nombre"
                    maxLength={120}
                    required
                    className={`${campo} uppercase`}
                  />
                  <div className="text-sm font-semibold text-green-700 dark:text-green-400">
                    <span className="md:hidden">Activos: </span>{cantidad.activos}
                  </div>
                  <div className="text-sm text-gray-500 dark:text-slate-400">
                    <span className="md:hidden">Inactivos: </span>{cantidad.inactivos}
                  </div>
                  {grupo ? (
                    <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-slate-200">
                      <input name="activo" type="checkbox" defaultChecked={grupo.activo}
                        className="h-4 w-4" />
                      Activo
                    </label>
                  ) : (
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-400">Sin registrar</span>
                  )}
                  <button type="submit" className={grupo
                    ? 'rounded-lg border border-gray-300 dark:border-slate-600 px-3 py-2 text-sm font-semibold text-gray-800 dark:text-slate-100 hover:bg-gray-50 dark:hover:bg-slate-700'
                    : boton}>
                    {grupo ? 'Guardar' : 'Registrar'}
                  </button>
                </form>
              )
            })}
            {siglas.length === 0 && (
              <div className="px-5 py-8 text-sm text-gray-500 dark:text-slate-400">
                Todavía no existen grupos ni vendedores con siglas válidas.
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}
