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

const AMBITOS = ['DEUDA', 'COBERTURA', 'RELLAMADO'] as const
const TIPOS_ESTADO = ['GESTIONADO', 'NO_GESTIONADO'] as const

function mostrarError(mensaje: string): never {
  redirect('/admin/estados-consulta?error=' + encodeURIComponent(mensaje))
}

function errorGuardado(error: { code?: string; message: string }): never {
  if (error.code === '23505') mostrarError('El código interno ya existe. Utilizá un código único para el nuevo estado.')
  console.error('Error al guardar estado de consulta', error)
  mostrarError('No se pudo guardar el estado. Revisá los datos ingresados e intentá nuevamente.')
}

export default async function Page({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error: mensajeError } = await searchParams
  const { admin, user, profile } = await validarAdmin()

  const { data: estados, error } = await admin
    .from('estados_consulta')
    .select('id, codigo, nombre, ambito, tipo_estado, activo, orden')
    .order('orden')
    .order('nombre')

  if (error) {
    throw new Error(error.message)
  }

  async function crearEstado(formData: FormData) {
    'use server'

    const { admin } = await validarAdmin()

    const codigo = normalizarCodigo(formData.get('codigo'))
    const nombre = String(formData.get('nombre') ?? '').trim()
    const ambito = String(formData.get('ambito') ?? '').trim().toUpperCase()
    const tipoEstado = String(formData.get('tipo_estado') ?? '').trim().toUpperCase()
    const orden = Number(formData.get('orden') ?? 0)

    if (!codigo || !nombre) {
      mostrarError('Código y nombre son obligatorios.')
    }

    if (!AMBITOS.includes(ambito as (typeof AMBITOS)[number])) {
      mostrarError('Ámbito de consulta inválido.')
    }

    if (!TIPOS_ESTADO.includes(tipoEstado as (typeof TIPOS_ESTADO)[number])) {
      mostrarError('Tipo de estado inválido.')
    }

    const { error } = await admin
      .from('estados_consulta')
      .insert({
        codigo,
        nombre,
        ambito,
        tipo_estado: tipoEstado,
        orden: Number.isFinite(orden) ? orden : 0,
        activo: true,
      })

    if (error) {
      errorGuardado(error)
    }

    revalidatePath('/admin/estados-consulta')
    redirect('/admin/estados-consulta')
  }

  async function actualizarEstado(formData: FormData) {
    'use server'

    const { admin } = await validarAdmin()

    const id = Number(formData.get('id'))
    const nombre = String(formData.get('nombre') ?? '').trim()
    const ambito = String(formData.get('ambito') ?? '').trim().toUpperCase()
    const tipoEstado = String(formData.get('tipo_estado') ?? '').trim().toUpperCase()
    const orden = Number(formData.get('orden') ?? 0)
    const activo = formData.get('activo') === 'on'

    if (!Number.isFinite(id) || !nombre) {
      mostrarError('Datos de estado de consulta inválidos.')
    }

    if (!AMBITOS.includes(ambito as (typeof AMBITOS)[number])) {
      mostrarError('Ámbito de consulta inválido.')
    }

    if (!TIPOS_ESTADO.includes(tipoEstado as (typeof TIPOS_ESTADO)[number])) {
      mostrarError('Tipo de estado inválido.')
    }

    const { error } = await admin
      .from('estados_consulta')
      .update({
        nombre,
        ambito,
        tipo_estado: tipoEstado,
        orden: Number.isFinite(orden) ? orden : 0,
        activo,
      })
      .eq('id', id)

    if (error) {
      errorGuardado(error)
    }

    revalidatePath('/admin/estados-consulta')
    redirect('/admin/estados-consulta')
  }

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900 dark:bg-slate-900 dark:text-slate-100">
      <AppHeader rol={profile.rol} usuario={profile.nombre?.trim() || user.email || 'Administrador'} actual="ADMIN" />
      <div className="pgl-contenedor mx-auto max-w-7xl px-4 py-6 sm:p-8">
        <ConsultasPedidosNav actual="estados-consulta" />
        {mensajeError && <div role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">{mensajeError}</div>}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-red-600 dark:text-red-400">Estados de Consulta</h1>
          <span className="text-sm text-gray-500 dark:text-slate-400">{(estados ?? []).length} registros</span>
        </div>
        <details open={!!mensajeError || undefined} className="mb-5 rounded-xl border border-gray-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
          <summary className="cursor-pointer text-sm font-semibold">+ Nuevo estado</summary>
          <form action={crearEstado} className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-[170px_1fr_160px_170px_80px_auto] xl:items-end">
            <label className="text-xs text-gray-500 dark:text-slate-400">Código
              <input name="codigo" required placeholder="NUEVO_ESTADO" className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />
            </label>
            <label className="text-xs text-gray-500 dark:text-slate-400">Nombre
              <input name="nombre" required className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />
            </label>
            <label className="text-xs text-gray-500 dark:text-slate-400">Ámbito
              <select name="ambito" defaultValue="DEUDA" className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
                {AMBITOS.map(a=><option key={a} value={a}>{a}</option>)}
              </select>
            </label>
            <label className="text-xs text-gray-500 dark:text-slate-400">Clasificación
              <select name="tipo_estado" defaultValue="NO_GESTIONADO" className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
                <option value="NO_GESTIONADO">NO_GESTIONADO</option><option value="GESTIONADO">GESTIONADO</option>
              </select>
            </label>
            <label className="text-xs text-gray-500 dark:text-slate-400">Orden
              <input name="orden" type="number" defaultValue={0} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />
            </label>
            <button type="submit" className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700">Agregar</button>
          </form>
        </details>
        <div className="space-y-4">
          {AMBITOS.map(ambito=>{
            const delAmbito=(estados ?? []).filter(e=>e.ambito===ambito)
            return (
              <section key={ambito} className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-800">
                <div className="flex items-center justify-between bg-gray-100 px-4 py-3 dark:bg-slate-900">
                  <h2 className="font-semibold">{ambito}</h2>
                  <span className="text-xs text-gray-500 dark:text-slate-400">{delAmbito.length} estados</span>
                </div>
                {delAmbito.map(estado=>(
                  <details key={estado.id} className="border-t border-gray-200 dark:border-slate-700">
                    <summary className="grid cursor-pointer grid-cols-[minmax(0,1fr)_115px_90px_55px] items-center gap-2 px-4 py-3 text-sm marker:content-none [&::-webkit-details-marker]:hidden hover:bg-gray-50 dark:hover:bg-slate-700/50">
                      <span className="min-w-0"><span className="mr-2 font-mono text-xs text-gray-500 dark:text-slate-400">{estado.codigo}</span><span className="font-semibold">{estado.nombre}</span></span>
                      <span className={estado.tipo_estado==='GESTIONADO'?'text-emerald-700 dark:text-emerald-400':'text-gray-500 dark:text-slate-400'}>{estado.tipo_estado==='GESTIONADO'?'Gestionado':'No gestionado'}</span>
                      <span>{estado.activo?'Activo':'Inactivo'}</span>
                      <span className="text-right font-medium text-red-600 dark:text-red-400">Editar</span>
                    </summary>
                    <form action={actualizarEstado} className="grid gap-3 border-t border-gray-200 bg-gray-50 p-4 dark:border-slate-700 dark:bg-slate-900 md:grid-cols-2 xl:grid-cols-[1fr_150px_160px_80px_auto_auto] xl:items-end">
                      <input type="hidden" name="id" value={estado.id} />
                      <label className="text-xs text-gray-500 dark:text-slate-400">Nombre
                        <input name="nombre" required defaultValue={estado.nombre} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" />
                      </label>
                      <label className="text-xs text-gray-500 dark:text-slate-400">Ámbito
                        <select name="ambito" defaultValue={estado.ambito ?? 'DEUDA'} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
                          {AMBITOS.map(a=><option key={a} value={a}>{a}</option>)}
                        </select>
                      </label>
                      <label className="text-xs text-gray-500 dark:text-slate-400">Clasificación
                        <select name="tipo_estado" defaultValue={estado.tipo_estado} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"><option value="NO_GESTIONADO">NO_GESTIONADO</option><option value="GESTIONADO">GESTIONADO</option></select>
                      </label>
                      <label className="text-xs text-gray-500 dark:text-slate-400">Orden
                        <input name="orden" type="number" defaultValue={estado.orden ?? 0} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" />
                      </label>
                      <label className="flex items-center gap-2 pb-2 text-sm"><input name="activo" type="checkbox" defaultChecked={estado.activo} /> Activo</label>
                      <button type="submit" className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700">Guardar</button>
                    </form>
                  </details>
                ))}
                {delAmbito.length===0&&<p className="px-4 py-5 text-sm text-gray-500 dark:text-slate-400">Sin estados cargados.</p>}
              </section>
            )
          })}
        </div>
        <p className="mt-4 text-xs text-gray-500 dark:text-slate-400">Por ahora se conservan los ámbitos existentes. La asociación de estados a los tipos de consulta será la siguiente etapa funcional.</p>
      </div>
    </main>
  )
}
