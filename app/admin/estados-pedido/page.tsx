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

const TIPOS_ESTADO = ['GESTIONADO', 'NO_GESTIONADO'] as const

function mostrarError(mensaje: string): never {
  redirect('/admin/estados-pedido?error=' + encodeURIComponent(mensaje))
}

function errorGuardado(error: { code?: string; message: string }): never {
  if (error.code === '23505') mostrarError('El código interno ya existe. Utilizá un código único para el nuevo estado.')
  console.error('Error al guardar estado de pedido', error)
  mostrarError('No se pudo guardar el estado. Revisá los datos ingresados e intentá nuevamente.')
}

export default async function Page({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error: mensajeError } = await searchParams
  const { admin, user, profile } = await validarAdmin()

  const [estadosResult, tiposResult] = await Promise.all([
    admin
      .from('estados_pedido')
      .select('id, codigo, nombre, tipo_estado, activo, orden, tipo_pedido_id')
      .order('tipo_pedido_id')
      .order('orden')
      .order('nombre'),
    admin
      .from('tipos_pedido')
      .select('id, codigo, nombre, activo, orden')
      .order('orden')
      .order('nombre'),
  ])

  if (estadosResult.error) {
    throw new Error(estadosResult.error.message)
  }

  if (tiposResult.error) {
    throw new Error(tiposResult.error.message)
  }

  const estados = estadosResult.data ?? []
  const tiposPedido = tiposResult.data ?? []
  const tiposActivos = tiposPedido.filter((tipo) => tipo.activo)
  const tipoMap = new Map(
    tiposPedido.map((tipo) => [Number(tipo.id), tipo])
  )

  async function crearEstado(formData: FormData) {
    'use server'

    const { admin } = await validarAdmin()

    const codigo = normalizarCodigo(formData.get('codigo'))
    const nombre = String(formData.get('nombre') ?? '').trim()
    const tipoEstado = String(formData.get('tipo_estado') ?? '')
      .trim()
      .toUpperCase()
    const orden = Number(formData.get('orden') ?? 0)
    const tipoPedidoId = Number(formData.get('tipo_pedido_id'))

    if (!codigo || !nombre) {
      mostrarError('Código y nombre son obligatorios.')
    }

    if (!Number.isInteger(tipoPedidoId) || tipoPedidoId <= 0) {
      mostrarError('El Tipo de Pedido es obligatorio.')
    }

    if (!TIPOS_ESTADO.includes(tipoEstado as (typeof TIPOS_ESTADO)[number])) {
      mostrarError('Tipo de estado inválido.')
    }

    const { data: tipoPedido, error: tipoError } = await admin
      .from('tipos_pedido')
      .select('id, activo')
      .eq('id', tipoPedidoId)
      .maybeSingle()

    if (tipoError) {
      errorGuardado(tipoError)
    }

    if (!tipoPedido || !tipoPedido.activo) {
      mostrarError('El Tipo de Pedido seleccionado no está disponible.')
    }

    const { error } = await admin
      .from('estados_pedido')
      .insert({
        codigo,
        nombre,
        tipo_estado: tipoEstado,
        orden: Number.isFinite(orden) ? orden : 0,
        activo: true,
        tipo_pedido_id: tipoPedidoId,
      })

    if (error) {
      errorGuardado(error)
    }

    revalidatePath('/admin/estados-pedido')
    redirect('/admin/estados-pedido')
  }

  async function actualizarEstado(formData: FormData) {
    'use server'

    const { admin } = await validarAdmin()

    const id = Number(formData.get('id'))
    const nombre = String(formData.get('nombre') ?? '').trim()
    const tipoEstado = String(formData.get('tipo_estado') ?? '')
      .trim()
      .toUpperCase()
    const orden = Number(formData.get('orden') ?? 0)
    const activo = formData.get('activo') === 'on'
    const tipoPedidoId = Number(formData.get('tipo_pedido_id'))

    if (!Number.isInteger(id) || id <= 0 || !nombre) {
      mostrarError('Datos de estado de pedido inválidos.')
    }

    if (!Number.isInteger(tipoPedidoId) || tipoPedidoId <= 0) {
      mostrarError('El Tipo de Pedido es obligatorio.')
    }

    if (!TIPOS_ESTADO.includes(tipoEstado as (typeof TIPOS_ESTADO)[number])) {
      mostrarError('Tipo de estado inválido.')
    }

    const { data: estadoActual, error: estadoActualError } = await admin
      .from('estados_pedido')
      .select('id, tipo_pedido_id')
      .eq('id', id)
      .maybeSingle()

    if (estadoActualError) {
      errorGuardado(estadoActualError)
    }

    if (!estadoActual) {
      mostrarError('El estado de Pedido no existe.')
    }

    if (Number(estadoActual.tipo_pedido_id) !== tipoPedidoId) {
      const { count, error: usoError } = await admin
        .from('pedidos')
        .select('id', { count: 'exact', head: true })
        .eq('estado_pedido_id', id)

      if (usoError) {
        errorGuardado(usoError)
      }

      if ((count ?? 0) > 0) {
        mostrarError('No se puede cambiar el Tipo de Pedido de un estado que ya fue utilizado. Creá un estado nuevo para el otro tipo.')
      }
    }

    const { data: tipoPedido, error: tipoError } = await admin
      .from('tipos_pedido')
      .select('id')
      .eq('id', tipoPedidoId)
      .maybeSingle()

    if (tipoError) {
      errorGuardado(tipoError)
    }

    if (!tipoPedido) {
      mostrarError('El Tipo de Pedido seleccionado no existe.')
    }

    const { error } = await admin
      .from('estados_pedido')
      .update({
        nombre,
        tipo_estado: tipoEstado,
        orden: Number.isFinite(orden) ? orden : 0,
        activo,
        tipo_pedido_id: tipoPedidoId,
      })
      .eq('id', id)

    if (error) {
      errorGuardado(error)
    }

    revalidatePath('/admin/estados-pedido')
    redirect('/admin/estados-pedido')
  }

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900 dark:bg-slate-900 dark:text-slate-100">
      <AppHeader rol={profile.rol} usuario={profile.nombre?.trim() || user.email || 'Administrador'} actual="ADMIN" />
      <div className="pgl-contenedor mx-auto max-w-7xl px-4 py-6 sm:p-8">
        <ConsultasPedidosNav actual="estados-pedido" />
        {mensajeError && <div role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">{mensajeError}</div>}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-red-600 dark:text-red-400">Estados de Pedido</h1>
          <span className="text-sm text-gray-500 dark:text-slate-400">{estados.length} estados · {tiposPedido.length} tipos</span>
        </div>
        <details open={!!mensajeError || undefined} className="mb-5 rounded-xl border border-gray-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
          <summary className="cursor-pointer text-sm font-semibold">+ Nuevo estado</summary>
          <form action={crearEstado} className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-[180px_160px_1fr_170px_90px_auto] xl:items-end">
            <label className="text-xs text-gray-500 dark:text-slate-400">Tipo de pedido
              <select name="tipo_pedido_id" required defaultValue="" className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
                <option value="" disabled>Seleccionar...</option>
                {tiposActivos.map(tipo=><option key={tipo.id} value={tipo.id}>{tipo.nombre}</option>)}
              </select>
            </label>
            <label className="text-xs text-gray-500 dark:text-slate-400">Código
              <input name="codigo" required placeholder="NUEVO_ESTADO" className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />
            </label>
            <label className="text-xs text-gray-500 dark:text-slate-400">Nombre
              <input name="nombre" required className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />
            </label>
            <label className="text-xs text-gray-500 dark:text-slate-400">Clasificación
              <select name="tipo_estado" defaultValue="NO_GESTIONADO" className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
                <option value="NO_GESTIONADO">NO_GESTIONADO</option><option value="GESTIONADO">GESTIONADO</option>
              </select>
            </label>
            <label className="text-xs text-gray-500 dark:text-slate-400">Orden
              <input type="number" name="orden" defaultValue={0} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />
            </label>
            <button type="submit" className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700">Agregar</button>
          </form>
        </details>
        <div className="space-y-4">
          {tiposPedido.map(tipo => {
            const delTipo = estados.filter(e=>Number(e.tipo_pedido_id)===Number(tipo.id))
            return (
              <section key={tipo.id} className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-100 px-4 py-3 dark:bg-slate-900">
                  <h2 className="font-semibold">{tipo.nombre}{!tipo.activo&&<span className="ml-2 text-xs text-gray-500 dark:text-slate-400">(inactivo)</span>}</h2>
                  <span className="text-xs text-gray-500 dark:text-slate-400">{delTipo.length} estados</span>
                </div>
                {delTipo.map(estado=>(
                  <details key={estado.id} className="group border-t border-gray-200 dark:border-slate-700">
                    <summary className="grid cursor-pointer grid-cols-[minmax(0,1fr)_115px_90px_55px] items-center gap-2 px-4 py-3 text-sm marker:content-none [&::-webkit-details-marker]:hidden hover:bg-gray-50 dark:hover:bg-slate-700/50">
                      <span className="min-w-0"><span className="mr-2 font-mono text-xs text-gray-500 dark:text-slate-400">{estado.codigo}</span><span className="font-semibold">{estado.nombre}</span></span>
                      <span className={estado.tipo_estado==='GESTIONADO'?'text-emerald-700 dark:text-emerald-400':'text-gray-500 dark:text-slate-400'}>{estado.tipo_estado==='GESTIONADO'?'Gestionado':'No gestionado'}</span>
                      <span>{estado.activo?'Activo':'Inactivo'}</span>
                      <span className="text-right font-medium text-red-600 dark:text-red-400">Editar</span>
                    </summary>
                    <form action={actualizarEstado} className="grid gap-3 border-t border-gray-200 bg-gray-50 p-4 dark:border-slate-700 dark:bg-slate-900 md:grid-cols-2 xl:grid-cols-[180px_1fr_170px_75px_auto_auto] xl:items-end">
                      <input type="hidden" name="id" value={estado.id} />
                      <label className="text-xs text-gray-500 dark:text-slate-400">Tipo
                        <select name="tipo_pedido_id" defaultValue={String(estado.tipo_pedido_id)} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
                          {tiposPedido.map(t=><option key={t.id} value={t.id}>{t.nombre}{t.activo?'':' (inactivo)'}</option>)}
                        </select>
                      </label>
                      <label className="text-xs text-gray-500 dark:text-slate-400">Nombre
                        <input name="nombre" required defaultValue={estado.nombre} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" />
                      </label>
                      <label className="text-xs text-gray-500 dark:text-slate-400">Clasificación
                        <select name="tipo_estado" defaultValue={estado.tipo_estado} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"><option value="NO_GESTIONADO">NO_GESTIONADO</option><option value="GESTIONADO">GESTIONADO</option></select>
                      </label>
                      <label className="text-xs text-gray-500 dark:text-slate-400">Orden
                        <input type="number" name="orden" defaultValue={estado.orden ?? 0} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" />
                      </label>
                      <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="activo" defaultChecked={estado.activo} /> Activo</label>
                      <button type="submit" className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700">Guardar</button>
                    </form>
                  </details>
                ))}
                {delTipo.length===0&&<div className="px-4 py-5 text-sm text-amber-700 dark:text-amber-300">Sin estados asociados. Utilizá «Nuevo estado» para configurarlo.</div>}
              </section>
            )
          })}
          {tiposPedido.length===0&&<p className="text-sm text-gray-500 dark:text-slate-400">No hay tipos de pedido cargados.</p>}
          {estados.some(e=>!tipoMap.has(Number(e.tipo_pedido_id)))&&<p className="rounded-lg border border-amber-300 p-3 text-sm text-amber-700 dark:text-amber-300 dark:border-amber-800">Hay estados asociados a tipos que ya no existen.</p>}
        </div>
      </div>
    </main>
  )
}
