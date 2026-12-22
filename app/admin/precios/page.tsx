import { sincronizarCambio } from '../../../lib/preciosSheet'
import EstadoSheet from '../../../components/EstadoSheet'
import { MarcasCompartidas, default as MarcaCompania } from '../../../components/admin/MarcaCompania'
import { redirect } from 'next/navigation'

import { revalidatePath } from 'next/cache'

import { createClient } from '../../../utils/supabase/server'

import AppHeader from '../../../components/AppHeader'

import SincronizarGoogleSheets from '../../../components/SincronizarGoogleSheets'

type Producto = {

  id: number

  catalogo_plan_id: number | null

  producto: string

  origen: string

  plan: string

  precio_lista: number | null

  descuento_normal: number | null

  precio_cliente: number | null

  beneficios: string | null

  activo: boolean

  orden: number | null

}

type CatalogoPlanMovil = {

  id: number

  nombre: string

  precio_lista: number | null

  activo: boolean

  orden: number | null

  solo_linea_nueva: boolean

}

function n(value: FormDataEntryValue | null, fallback = 0) {

  if (value === null || value === '') return fallback

  const parsed = Number(value)

  return Number.isFinite(parsed) ? parsed : fallback

}

function texto(value: FormDataEntryValue | null) {

  const v = String(value ?? '').trim()

  return v || null

}

function dinero(valor: number | null) {

  return new Intl.NumberFormat('es-AR', {

    style: 'currency',

    currency: 'ARS',

    maximumFractionDigits: 0,

  }).format(Number(valor ?? 0))

}

async function validarAdmin() {

  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const { data: profile } = await supabase

    .from('profiles')

    .select('nombre, rol, activo')

    .eq('id', user.id)

    .single()

  if (!profile || !profile.activo || profile.rol !== 'ADMIN') {

    redirect('/cotizador')

  }

  return { supabase, user, profile }

}

export default async function AdminPreciosPage({

  searchParams,

}: {

  searchParams: Promise<{ negocio?: string }>

}) {

  const { supabase, user, profile } = await validarAdmin()

  const params = await searchParams

  const negocio = params.negocio?.toUpperCase() === 'PYME'

    ? 'PYME'

    : 'MASIVO'

  const { data, error } = await supabase

    .from('productos')

    .select('id, catalogo_plan_id, producto, origen, plan, precio_lista, descuento_normal, precio_cliente, beneficios, activo, orden')

    .eq('negocio', negocio)

    .order('orden', { ascending: true })

    .order('id', { ascending: true })

  if (error) throw new Error(error.message)

  const productos = (data ?? []) as Producto[]

  const { data: catalogoMovilData, error: catalogoMovilError } = await supabase

    .from('catalogo_planes_porta')

    .select('id, nombre, precio_lista, activo, orden, solo_linea_nueva')

    .eq('negocio', negocio)

    .order('orden', { ascending: true })

    .order('id', { ascending: true })

  if (catalogoMovilError) throw new Error(catalogoMovilError.message)

  const catalogoMovil = (catalogoMovilData ?? []) as CatalogoPlanMovil[]

  const movilesPorCatalogo = new Map<number, Producto[]>()

  for (const p of productos) {

    if (

      (p.producto === 'PORTABILIDAD' || p.producto === 'LINEA NUEVA') &&

      p.catalogo_plan_id !== null

    ) {

      movilesPorCatalogo.set(

        p.catalogo_plan_id,

        [...(movilesPorCatalogo.get(p.catalogo_plan_id) ?? []), p]

      )

    }

  }

  const internet = productos.filter(

    (p) => p.origen?.toUpperCase() === 'BAF' && p.producto === 'Internet Fibra optica'

  )

  const iptv = productos.filter((p) => p.producto === 'CLARO TV')

  const decos = productos.filter((p) => p.producto === 'DECODIFICADOR TV ADICIONAL')

  const packsTv = productos.filter((p) => p.producto === 'PACK TV')

  const packsDatos = productos.filter((p) => p.producto === 'PACK DATOS')

  const otros = productos.filter(

    (p) =>

      !['PORTABILIDAD', 'LINEA NUEVA', 'Internet Fibra optica', 'CLARO TV',

        'DECODIFICADOR TV ADICIONAL', 'PACK TV', 'PACK DATOS'].includes(p.producto)

  )

  async function guardarProducto(formData: FormData) {

    'use server'

    const { supabase } = await validarAdmin()

    const { error } = await supabase.rpc('admin_guardar_producto_precio', {

      p_id: n(formData.get('id')),

      p_precio_lista: n(formData.get('precio_lista')),

      p_descuento_normal:

        formData.get('descuento_normal') === '' ? null : n(formData.get('descuento_normal')),

      p_beneficios: texto(formData.get('beneficios')),

      p_activo: formData.get('activo') === 'on',

      p_orden: n(formData.get('orden')),

    })

    if (error) throw new Error(error.message)

    if (negocio === 'MASIVO') await sincronizarCambio()
    revalidatePath('/admin/precios')

    revalidatePath('/cotizador')

  }

  async function guardarPlanMovil(formData: FormData) {

    'use server'

    const { supabase } = await validarAdmin()

    const { error } = await supabase.rpc('admin_guardar_plan_movil_negocio', {

      p_catalogo_plan_id: n(formData.get('catalogo_plan_id')),

      p_precio_lista: n(formData.get('precio_lista')),

      p_desc_movistar: n(formData.get('movistar')),

      p_desc_personal: n(formData.get('personal')),

      p_desc_tuenti: n(formData.get('movistar')),

      p_desc_linea_nueva: n(formData.get('linea_nueva')),

    })

    if (error) throw new Error(error.message)

    if (negocio === 'MASIVO') await sincronizarCambio()
    revalidatePath('/admin/precios')

    revalidatePath('/cotizador')

  }

  async function guardarPlanSoloLineaNueva(formData: FormData) {

    'use server'

    const { supabase } = await validarAdmin()

    const { error } = await supabase.rpc('admin_guardar_plan_solo_linea_nueva', {
      p_catalogo_plan_id: n(formData.get('catalogo_plan_id')),
      p_precio_lista: n(formData.get('precio_lista')),
      p_desc_linea_nueva: n(formData.get('linea_nueva')),
    })

    if (error) throw new Error(error.message)

    if (negocio === 'MASIVO') await sincronizarCambio()
    revalidatePath('/admin/precios')
    revalidatePath('/cotizador')
    revalidatePath('/ventas')
  }

  async function crearPlanMovil(formData: FormData) {

    'use server'

    const { supabase } = await validarAdmin()

    const nombreCatalogo = String(formData.get('nombre') ?? '').trim()

    const nombreProducto = nombreCatalogo.replace(/GB$/i, ' Gigas')

    const { error } = await supabase.rpc('admin_crear_plan_movil_negocio', {

      p_negocio: negocio,

      p_nombre_catalogo: nombreCatalogo,

      p_nombre_producto: nombreProducto,

      p_precio_lista: n(formData.get('precio_lista')),

      p_desc_movistar: n(formData.get('movistar')),

      p_desc_personal: n(formData.get('personal')),

      p_desc_tuenti: n(formData.get('movistar')),

      p_desc_linea_nueva: n(formData.get('linea_nueva')),

      p_beneficio_movistar: null,

      p_beneficio_personal: null,

      p_beneficio_tuenti: null,

      p_beneficio_linea_nueva: null,

    })

    if (error) throw new Error(error.message)

    if (negocio === 'MASIVO') await sincronizarCambio()
    revalidatePath('/admin/precios')

    revalidatePath('/admin/planes-porta')

    revalidatePath('/cotizador')

  }

  async function crearPlanBaf(formData: FormData) {

    'use server'

    const { supabase } = await validarAdmin()

    const nombre = String(formData.get('nombre') ?? '').trim()

    const { error } = await supabase.rpc('admin_crear_plan_baf_negocio', {

      p_negocio: negocio,

      p_nombre_catalogo: nombre,

      p_nombre_producto: nombre,

      p_precio_lista: n(formData.get('precio_lista')),

      p_beneficios: texto(formData.get('beneficios')),

    })

    if (error) throw new Error(error.message)

    if (negocio === 'MASIVO') await sincronizarCambio()
    revalidatePath('/admin/precios')

    revalidatePath('/cotizador')

  }

  async function crearGeneral(formData: FormData) {

    'use server'

    const { supabase } = await validarAdmin()

    const { error } = await supabase.rpc('admin_crear_producto_precio_negocio', {

      p_negocio: negocio,

      p_producto: String(formData.get('producto') ?? '').trim(),

      p_origen: String(formData.get('origen') ?? '').trim(),

      p_plan: String(formData.get('plan') ?? '').trim(),

      p_precio_lista: n(formData.get('precio_lista')),

      p_descuento_normal:

        formData.get('descuento_normal') === '' ? null : n(formData.get('descuento_normal')),

      p_beneficios: texto(formData.get('beneficios')),

      p_activo: true,

      p_orden: null,

    })

    if (error) throw new Error(error.message)

    if (negocio === 'MASIVO') await sincronizarCambio()
    revalidatePath('/admin/precios')

    revalidatePath('/cotizador')

  }

  const esHistorico = (p: Producto) => !p.activo && /PRODUCTO HIST[ÓO]RICO|NO COMERCIALIZAR/i.test(p.beneficios ?? '')

  const filaProducto = (p: Producto) => (
    <form key={p.id} action={guardarProducto} className="px-4 py-2">

            <input type="hidden" name="id" value={p.id} />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_.8fr_.55fr_1.8fr_170px] gap-3 items-center">

              <div>

                <div className="text-xs text-gray-500 dark:text-slate-400">

                  {p.producto === 'DECODIFICADOR TV ADICIONAL'

                    ? 'DECODIFICADOR TV ADICIONAL (hasta 2)'

                    : `${p.producto} · ${p.origen}`}

                </div>

                <div className="font-semibold text-gray-900 dark:text-slate-100">

                  {p.producto === 'DECODIFICADOR TV ADICIONAL' && p.plan === 'NA'

                    ? 'DECO ADIC'

                    : p.plan}

                </div>

                <div className="text-xs font-semibold text-gray-600 dark:text-slate-300 mt-1">Cliente: {dinero(p.precio_cliente)}</div>

              </div>

              <label className="text-xs text-gray-500 dark:text-slate-400">

                <span className="lg:sr-only">Precio lista</span>

                <input name="precio_lista" type="number" min="0" step="1"

                  defaultValue={p.precio_lista ?? 0}

                  className="w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />

              </label>

              <label className="text-xs text-gray-500 dark:text-slate-400">

                <span className="lg:sr-only">Descuento %</span>

                <input name="descuento_normal" type="number" min="0" max="100" step="0.01"

                  defaultValue={p.descuento_normal ?? ''}

                  className="w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />

              </label>

              <label className="text-xs text-gray-500 dark:text-slate-400">

                <span className="lg:sr-only">Orden</span>

                <input name="orden" type="number" min="0" step="1"

                  defaultValue={p.orden ?? 0}

                  className="w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />

              </label>

              <label className="text-xs text-gray-500 dark:text-slate-400">

                <span className="lg:sr-only">Beneficios</span>

                <input name="beneficios" defaultValue={p.beneficios ?? ''}

                  className="w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />

              </label>

              <div className="flex items-center gap-3">

                <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-slate-200">

                  <input name="activo" type="checkbox" defaultChecked={p.activo} />

                  Activo

                </label>

                <button className="bg-red-600 hover:bg-red-700 text-white font-semibold px-3 py-2 rounded-md text-xs">

                  Guardar

                </button>

              </div>

            </div>

          </form>
  )

  const seccion = (titulo: string, items: Producto[]) => {
    const actuales = items.filter(p => !esHistorico(p))
    const historicos = items.filter(esHistorico)
    const encabezado = (
      <div className="hidden lg:grid grid-cols-[1.2fr_1fr_.8fr_.55fr_1.8fr_170px] gap-3 items-center px-4 py-2 bg-gray-50 dark:bg-slate-900 text-xs font-semibold text-gray-700 dark:text-slate-200">
        <span>Producto / plan</span><span>Precio lista ($)</span><span>Descuento %</span><span>Orden</span><span>Beneficios</span><span>Estado / acción</span>
      </div>
    )
    return (
      <section className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-200 dark:border-slate-700">
          <MarcaCompania compania="CLARO" compacta />
          <h3 className="font-semibold text-gray-900 dark:text-slate-100">{titulo}</h3>
        </div>
        {actuales.length > 0 ? (
          <div className="divide-y divide-gray-100 dark:divide-slate-700">
            {encabezado}
            {actuales.map(filaProducto)}
          </div>
        ) : (
          <div className="px-4 py-3 text-sm text-gray-500 dark:text-slate-400">Sin productos actuales cargados.</div>
        )}
        {historicos.length > 0 && (
          <details className="border-t border-gray-200 dark:border-slate-700">
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-gray-600 dark:text-slate-300">
              Productos históricos ({historicos.length})
            </summary>
            <div className="divide-y divide-gray-100 dark:divide-slate-700">
              {encabezado}
              {historicos.map(filaProducto)}
            </div>
          </details>
        )}
      </section>
    )
  }

  return (

    <main className="min-h-screen bg-gray-50 dark:bg-slate-950">

      <AppHeader

        rol={profile.rol}

        usuario={profile.nombre?.trim() || user.email || 'Administrador'}

        actual="ADMIN"

      />

      <div className="pgl-contenedor max-w-7xl mx-auto px-4 py-4 sm:px-6">

        <nav aria-label="Administración comercial" className="mb-4 flex flex-wrap gap-2 border-b border-gray-200 pb-3 dark:border-slate-700">
          <a href={'/admin/precios?negocio=' + negocio} aria-current="page" className="rounded-md bg-red-600 px-3 py-2 text-sm font-semibold text-white">Lista de Precios</a>
          <a href={'/admin/reglas?negocio=' + negocio} className="rounded-md border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 dark:border-slate-700 dark:text-slate-200">Reglas Comerciales</a>
          <a href={'/admin/flash'} className="rounded-md border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 dark:border-slate-700 dark:text-slate-200">Promociones Flash</a>
        </nav>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">

          <div>

            <h2 className="text-2xl font-semibold text-gray-900 dark:text-slate-100">Lista de Precios</h2>

            <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">

              Fuente maestra interna de precios, descuentos y beneficios.

            </p>

          </div>

          <div className="flex flex-wrap items-center gap-3">

            {negocio === 'MASIVO' && <div className="space-y-2 sm:text-right"><SincronizarGoogleSheets /><EstadoSheet /></div>}

            <a href="/admin" className="text-sm text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:hover:text-slate-100">

              Volver al administrador

            </a>

          </div>

        </div>

        <div className="mb-5 flex flex-wrap items-center gap-2">

          <a

            href="/admin/precios?negocio=MASIVO"

            className={`rounded-lg px-4 py-2 text-sm font-semibold ${

              negocio === 'MASIVO'

                ? 'bg-red-600 text-white'

                : 'border border-gray-300 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-700 dark:border-slate-600'

            }`}

          >

            MASIVO

          </a>

          <a

            href="/admin/precios?negocio=PYME"

            className={`rounded-lg px-4 py-2 text-sm font-semibold ${

              negocio === 'PYME'

                ? 'bg-red-600 text-white'

                : 'border border-gray-300 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-700 dark:border-slate-600'

            }`}

          >

            PYME

          </a>

          <span className="ml-2 text-sm text-gray-500 dark:text-slate-400">

            Negocio actual: <strong className="text-gray-800 dark:text-slate-200">{negocio}</strong>

          </span>

        </div>

        <section className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl overflow-hidden mb-5">

          <div className="px-5 py-4 border-b border-gray-200 dark:border-slate-700">

            <h3 className="font-semibold text-gray-900 dark:text-slate-100">Planes móviles</h3>

            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">

              Un único precio de lista por plan. Los descuentos se administran por modalidad y compañía.

            </p>

          </div>

          <div className="divide-y divide-gray-100 dark:divide-slate-700">

            {catalogoMovil.length === 0 && <div className="p-5 text-sm text-gray-500 dark:text-slate-400">Sin planes móviles cargados.</div>}
            {([false, true] as const).map(solo => {
              const planes = catalogoMovil.filter(p => (p.solo_linea_nueva === true) === solo)
              if (!planes.length) return null
              const campo = 'w-full min-w-0 rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100'
              const precio = 'text-center text-lg font-bold leading-tight tabular-nums text-gray-900 dark:text-white'
              return (
                <div key={String(solo)} className="p-3">
                  {solo && <h4 className="mb-2 text-sm font-semibold text-gray-900 dark:text-slate-100">Planes exclusivos de Línea Nueva · FWA</h4>}
                  <div className="overflow-x-auto">
                    <div className={solo ? "flex max-w-lg gap-2" : "flex min-w-[980px] gap-2"}>
                      <div className="w-44 shrink-0 text-sm font-semibold text-gray-700 dark:text-slate-200">
                        <div className="flex h-12 items-center px-2">Plan</div>
                        <div className="flex h-16 items-center px-2">Precio de lista ($)</div>
                        {!solo && <>
                          <div className="flex h-24 flex-col justify-center gap-1 px-2"><MarcasCompartidas /><span className="text-xs font-normal">Portabilidad</span></div>
                          <div className="flex h-24 flex-col justify-center gap-1 px-2"><MarcaCompania compania="PERSONAL" /><span className="text-xs font-normal">Portabilidad</span></div>
                        </>}
                        <div className="flex h-24 flex-col justify-center gap-1 px-2"><MarcaCompania compania="CLARO" /><span className="text-xs font-normal">Línea Nueva</span></div>
                      </div>
                      {planes.map(plan => {
                        const filas = movilesPorCatalogo.get(plan.id) ?? []
                        const movistar = filas.find(p => p.producto === 'PORTABILIDAD' && p.origen === 'MOVISTAR')
                        const tuenti = filas.find(p => p.producto === 'PORTABILIDAD' && p.origen === 'TUENTI')
                        const personal = filas.find(p => p.producto === 'PORTABILIDAD' && p.origen === 'PERSONAL')
                        const linea = filas.find(p => p.producto === 'LINEA NUEVA')
                        const completo = solo ? Boolean(linea) : Boolean(movistar && tuenti && personal && linea)
                        const celda = (nombre: string, etiqueta: string, producto: Producto | undefined, diferencia?: string) => (
                          <div className="flex h-24 flex-col justify-center gap-1 border-t border-gray-200 px-2 dark:border-slate-700">
                            <div className={precio}>{dinero(producto?.precio_cliente ?? null)}</div>
                            <label className="flex items-center gap-1 text-xs text-gray-600 dark:text-slate-300">
                              <span className="sr-only">{plan.nombre} {etiqueta} descuento</span>
                              <input name={nombre} type="number" min="0" max="100" step="0.01" required defaultValue={producto?.descuento_normal ?? 0} className={campo} />
                              <span>% dto.</span>
                            </label>
                            {diferencia && <span className="text-xs text-amber-700 dark:text-amber-300">{diferencia}</span>}
                          </div>
                        )
                        return (
                          <form key={plan.id} action={solo ? guardarPlanSoloLineaNueva : guardarPlanMovil} className="min-w-[120px] flex-1 rounded-lg border border-gray-200 bg-gray-50 dark:border-slate-700 dark:bg-slate-900">
                            <input type="hidden" name="catalogo_plan_id" value={plan.id} />
                            <div className="flex h-12 flex-col items-center justify-center px-2 text-sm font-bold text-gray-900 dark:text-white">
                              {plan.nombre}
                              {!plan.activo && <span className="text-xs text-amber-700 dark:text-amber-300">Inactivo</span>}
                            </div>
                            <label className="flex h-16 items-center border-t border-gray-200 px-2 dark:border-slate-700">
                              <span className="sr-only">{plan.nombre} precio de lista</span>
                              <input name="precio_lista" type="number" min="0" step="1" required defaultValue={plan.precio_lista ?? 0} className={campo + ' font-semibold'} />
                            </label>
                            {!solo && <>
                              {celda('movistar', 'Movistar / Tuenti', movistar, movistar?.precio_cliente !== tuenti?.precio_cliente ? 'Tuenti: ' + dinero(tuenti?.precio_cliente ?? null) : undefined)}
                              {celda('personal', 'Personal', personal)}
                            </>}
                            {celda('linea_nueva', 'Línea Nueva', linea)}
                            <div className="p-2">
                              <button disabled={!completo} className="w-full rounded-md bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40">Guardar</button>
                              {!completo && <p className="mt-1 text-xs text-red-700 dark:text-red-300">Faltan variantes vinculadas.</p>}
                            </div>
                          </form>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <details className="border-t border-gray-200 dark:border-slate-700 p-4">

            <summary className="cursor-pointer font-medium text-red-700 dark:text-red-300">+ Agregar plan móvil</summary>

            <form action={crearPlanMovil} className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-7 gap-3 mt-4">

              <input name="nombre" required placeholder="Ej. 15GB" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

              <input name="precio_lista" required type="number" min="0" placeholder="Precio lista" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

              <input name="movistar" required type="number" min="0" max="100" placeholder="Movistar / Tuenti %" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

              <input name="personal" required type="number" min="0" max="100" placeholder="Personal %" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

              <input name="linea_nueva" required type="number" min="0" max="100" placeholder="Línea Nueva %" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

              <button className="bg-red-600 text-white font-semibold rounded-lg px-4 py-2">Agregar</button>

            </form>

          </details>

        </section>

        <div className="space-y-5">

          {seccion('Internet', internet)}

          {seccion('IPTV', iptv)}

          {seccion('Decos adicionales', decos)}

          {seccion('Packs TV', packsTv)}

          {seccion('Packs Datos', packsDatos)}

          {otros.length > 0 && seccion('Otros productos', otros)}

        </div>

        <section className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 mt-5">

          <h3 className="font-semibold text-gray-900 dark:text-slate-100">Agregar producto / pack</h3>

          <p className="text-xs text-gray-500 dark:text-slate-400 mt-1 mb-4">

            Para IPTV, Deco, Packs TV, Packs Datos y Pack Datos FWA 5G.

          </p>

          <form action={crearGeneral} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">

            <input name="producto" required placeholder="Producto / categoría" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

            <input name="origen" required placeholder="Origen" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

            <input name="plan" required placeholder="Plan / nombre" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

            <input name="precio_lista" required type="number" min="0" placeholder="Precio lista" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

            <input name="descuento_normal" type="number" min="0" max="100" placeholder="Descuento % (opcional)" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

            <input name="beneficios" placeholder="Beneficios (opcional)" className="border rounded-lg px-3 py-2 lg:col-span-2 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />

            <button className="bg-red-600 text-white font-semibold rounded-lg px-4 py-2">Agregar producto</button>

          </form>

        </section>

        <section className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 mt-5">

          <h3 className="font-semibold text-gray-900 dark:text-slate-100">Agregar plan Internet</h3>

          <form action={crearPlanBaf} className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-4">

            <input name="nombre" required placeholder="Ej. 1000Mb" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

            <input name="precio_lista" required type="number" min="0" placeholder="Precio lista" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

            <input name="beneficios" placeholder="Beneficios" className="border border-gray-300 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-400 dark:border-slate-600" />

            <button className="bg-red-600 text-white font-semibold rounded-lg px-4 py-2">Agregar Internet</button>

          </form>

        </section>

      </div>

    </main>

  )

}
