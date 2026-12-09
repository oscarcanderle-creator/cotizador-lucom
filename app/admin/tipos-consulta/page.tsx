import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'

import { createClient } from '../../../utils/supabase/server'
import { createAdminClient } from '../../../utils/supabase/admin'
import AppHeader from '../../../components/AppHeader'
import ConsultasPedidosNav from '../../../components/admin/ConsultasPedidosNav'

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

function normalizarCodigo(valor: FormDataEntryValue | null) {
  return String(valor ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export default async function Page() {
  const { admin, user, profile } = await validarAdmin()

  const { data: registros, error } = await admin
    .from('tipos_consulta')
    .select('id, codigo, nombre, activo, orden')
    .order('orden')
    .order('nombre')

  if (error) {
    throw new Error(error.message)
  }

  async function crearRegistro(formData: FormData) {
    'use server'

    const { admin } = await validarAdmin()

    const codigo = normalizarCodigo(formData.get('codigo'))
    const nombre = String(formData.get('nombre') ?? '').trim()
    const orden = Number(formData.get('orden') ?? 0)

    if (!codigo || !nombre) {
      throw new Error('Código y nombre son obligatorios.')
    }

    const { error } = await admin
      .from('tipos_consulta')
      .insert({
        codigo,
        nombre,
        orden: Number.isFinite(orden) ? orden : 0,
        activo: true,
      })

    if (error) {
      throw new Error(error.message)
    }

    revalidatePath('/admin/tipos-consulta')
    redirect('/admin/tipos-consulta')
  }

  async function actualizarRegistro(formData: FormData) {
    'use server'

    const { admin } = await validarAdmin()

    const id = Number(formData.get('id'))
    const nombre = String(formData.get('nombre') ?? '').trim()
    const orden = Number(formData.get('orden') ?? 0)
    const activo = formData.get('activo') === 'on'

    if (!Number.isFinite(id) || !nombre) {
      throw new Error('Datos inválidos.')
    }

    const { error } = await admin
      .from('tipos_consulta')
      .update({
        nombre,
        orden: Number.isFinite(orden) ? orden : 0,
        activo,
      })
      .eq('id', id)

    if (error) {
      throw new Error(error.message)
    }

    revalidatePath('/admin/tipos-consulta')
    redirect('/admin/tipos-consulta')
  }

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900 dark:bg-slate-900 dark:text-slate-100">
      <AppHeader rol={profile.rol} usuario={profile.nombre?.trim() || user.email || 'Administrador'} actual="ADMIN" />
      <div className="pgl-contenedor mx-auto max-w-6xl px-4 py-6 sm:p-8">
        <ConsultasPedidosNav actual="tipos-consulta" />
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-red-600 dark:text-red-400">Tipos de Consulta</h1>
          <span className="text-sm text-gray-500 dark:text-slate-400">{(registros ?? []).length} registros</span>
        </div>
        <details className="mb-5 rounded-xl border border-gray-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
          <summary className="cursor-pointer text-sm font-semibold">+ Nuevo tipo</summary>
          <form action={crearRegistro} className="mt-4 grid gap-3 sm:grid-cols-[180px_1fr_90px_auto] sm:items-end">
            <label className="text-xs text-gray-500 dark:text-slate-400">Código
              <input name="codigo" required placeholder="CODIGO" className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />
            </label>
            <label className="text-xs text-gray-500 dark:text-slate-400">Nombre visible
              <input name="nombre" required className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />
            </label>
            <label className="text-xs text-gray-500 dark:text-slate-400">Orden
              <input type="number" name="orden" defaultValue={0} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />
            </label>
            <button type="submit" className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700">Agregar</button>
          </form>
        </details>
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-800">
          <table className="w-full min-w-[540px] text-sm">
            <thead className="bg-gray-100 text-left text-xs text-gray-500 dark:bg-slate-900 dark:text-slate-400">
              <tr><th className="p-3">Código / Nombre</th><th className="p-3">Orden</th><th className="p-3">Activo</th><th className="p-3 text-right">Acción</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-slate-700">
              {(registros ?? []).map((registro) => (
                <tr key={registro.id} className="hover:bg-gray-50 dark:hover:bg-slate-700/50">
                  <td colSpan={4} className="p-0">
                    <details className="group">
                      <summary className="grid cursor-pointer grid-cols-[minmax(0,1fr)_80px_80px_85px] items-center gap-3 p-3 marker:content-none [&::-webkit-details-marker]:hidden">
                        <span className="min-w-0"><span className="mr-2 font-mono text-xs text-gray-500 dark:text-slate-400">{registro.codigo}</span><span className="font-medium">{registro.nombre}</span></span>
                        <span className="tabular-nums">{registro.orden ?? 0}</span>
                        <span className={registro.activo ? 'text-emerald-700 dark:text-emerald-400' : 'text-gray-500 dark:text-slate-400'}>{registro.activo ? 'Sí' : 'No'}</span>
                        <span className="text-right font-medium text-red-600 dark:text-red-400">Editar</span>
                      </summary>
                      <form action={actualizarRegistro} className="grid gap-3 border-t border-gray-200 bg-gray-50 p-3 dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-[minmax(0,1fr)_90px_auto_auto] sm:items-end">
                        <input type="hidden" name="id" value={registro.id} />
                        <label className="text-xs text-gray-500 dark:text-slate-400">Nombre
                          <input name="nombre" defaultValue={registro.nombre} required className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" />
                        </label>
                        <label className="text-xs text-gray-500 dark:text-slate-400">Orden
                          <input type="number" name="orden" defaultValue={registro.orden ?? 0} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" />
                        </label>
                        <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="activo" defaultChecked={registro.activo} /> Activo</label>
                        <button type="submit" className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700">Guardar</button>
                      </form>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(registros ?? []).length === 0 && <p className="p-6 text-sm text-gray-500 dark:text-slate-400">No hay registros cargados.</p>}
        </div>
      </div>
    </main>
  )
}
