import SimDespacho from '@/components/SimDespacho'
import { lineaNueva } from '@/lib/camposMovil'
import { notFound, redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { createClient } from '../../../utils/supabase/server'
import { createAdminClient } from '../../../utils/supabase/admin'
import AppHeader from '../../../components/AppHeader'
import GestionBloqueoControls from '../../../components/GestionBloqueoControls'
import DocumentacionDni from '../../../components/DocumentacionDni'
import CorreccionesVentaPanel from "../../../components/CorreccionesVentaPanel"

type Params = Promise<{
  id_operacion: string
}>

type SearchParams = Promise<{
  editar?: string
  lock?: string
}>

function mostrar(valor: unknown) {
  if (valor === null || valor === undefined || valor === '') return '-'
  if (typeof valor === 'boolean') return valor ? 'Sí' : 'No'
  return String(valor)
}

function fechaArgentina(fecha: string | null) {
  if (!fecha) return '-'

  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(fecha))
}

function fechaSimple(fecha: string | null) {
  if (!fecha) return '-'

  const [anio, mes, dia] = fecha.split('-')
  if (!anio || !mes || !dia) return fecha

  return `${dia}/${mes}/${anio}`
}

function Campo({
  label,
  value,
  ancho = false,
}: {
  label: string
  value: unknown
  ancho?: boolean
}) {
  return (
    <div className={ancho ? 'sm:col-span-2' : ''}>
      <div className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-slate-400">
        {label}
      </div>
      <div className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-800 dark:text-slate-200">
        {mostrar(value)}
      </div>
    </div>
  )
}


async function guardarGestionBaf(formData: FormData) {
  'use server'

  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const idOperacion = String(formData.get('id_operacion') ?? '').trim()
  const estadoBafIdRaw = String(formData.get('estado_baf_id') ?? '').trim()
  const recursoClave = String(formData.get('recurso_clave') ?? '').trim()
  const sesionToken = String(formData.get('sesion_token') ?? '').trim()

  if (!idOperacion || !recursoClave || !sesionToken) {
    throw new Error('Operación inválida.')
  }

  let estadoBafId: number | null = null

  if (estadoBafIdRaw) {
    const estadoId = Number(estadoBafIdRaw)

    if (!Number.isInteger(estadoId)) {
      throw new Error('Estado BAF inválido.')
    }

    estadoBafId = estadoId
  }

  const texto = (nombre: string) => {
    const valor = String(formData.get(nombre) ?? '').trim()
    return valor || null
  }

  const requestHeaders = await headers()
  const host =
    requestHeaders.get('x-forwarded-host') ||
    requestHeaders.get('host')

  if (!host) {
    throw new Error('No se pudo determinar el host de la aplicación.')
  }

  const protocol =
    requestHeaders.get('x-forwarded-proto') ||
    (host.includes('localhost') || host.startsWith('127.0.0.1')
      ? 'http'
      : 'https')

  const cookie = requestHeaders.get('cookie') || ''

  const response = await fetch(`${protocol}://${host}/api/gestion/venta`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
    },
    body: JSON.stringify({
      tipo: 'BAF',
      operacion_id: idOperacion,
      recurso_clave: recursoClave,
      sesion_token: sesionToken,
      responsable_id: texto('responsable_id'),
      estado_baf_id: estadoBafId,
      prospector: texto('prospector'),
      cia_celular: texto('cia_celular'),
      sds: texto('sds'),
      orden_trabajo: texto('orden_trabajo'),
      linea_fija: texto('linea_fija'),
      fecha_instalacion: texto('fecha_instalacion'),
      ciclo_cuenta: texto('ciclo_cuenta'),
      motivo_estado: texto('motivo_estado'),
    }),
    cache: 'no-store',
  })

  const resultado = await response.json().catch(() => null)

  if (!response.ok) {
    throw new Error(
      resultado?.error ||
        `No se pudo guardar la gestión BAF. Código HTTP ${response.status}.`
    )
  }

  revalidatePath(`/mis-ventas/${encodeURIComponent(idOperacion)}`)
  revalidatePath('/mis-ventas')
  revalidatePath(`/super/ventas/${encodeURIComponent(idOperacion)}`)
  revalidatePath('/super')
  redirect('/mis-ventas')
}


async function guardarGestionPorta(formData: FormData) {
  'use server'

  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const idOperacion = String(formData.get('id_operacion') ?? '').trim()
  const estadoPortaIdRaw = String(formData.get('estado_porta_id') ?? '').trim()
  const estadoBbooIdRaw = String(formData.get('estado_bboo_id') ?? '').trim()
  const bbooIdRaw = String(formData.get('bboo_id') ?? '').trim()
  const medioDespachoIdRaw = String(
    formData.get('medio_despacho_chip_id') ?? ''
  ).trim()
  const recursoClave = String(formData.get('recurso_clave') ?? '').trim()
  const sesionToken = String(formData.get('sesion_token') ?? '').trim()

  if (!idOperacion || !recursoClave || !sesionToken) {
    throw new Error('Operación inválida.')
  }

  let estadoPortaId: number | null = null

  if (estadoPortaIdRaw) {
    const valor = Number(estadoPortaIdRaw)

    if (!Number.isInteger(valor)) {
      throw new Error('Estado PORTA inválido.')
    }

    estadoPortaId = valor
  }

  let estadoBbooId: number | null = null

  if (estadoBbooIdRaw) {
    const valor = Number(estadoBbooIdRaw)

    if (!Number.isInteger(valor)) {
      throw new Error('Estado BBOO inválido.')
    }

    estadoBbooId = valor
  }

  let medioDespachoId: number | null = null

  if (medioDespachoIdRaw) {
    const valor = Number(medioDespachoIdRaw)

    if (!Number.isInteger(valor)) {
      throw new Error('Medio de despacho CHIP inválido.')
    }

    medioDespachoId = valor
  }

  const texto = (nombre: string) => {
    const valor = String(formData.get(nombre) ?? '').trim()
    return valor || null
  }

  const booleano = (nombre: string) => {
    const valor = String(formData.get(nombre) ?? '').trim()

    if (valor === 'SI') return true
    if (valor === 'NO') return false

    return null
  }

  const requestHeaders = await headers()
  const host =
    requestHeaders.get('x-forwarded-host') ||
    requestHeaders.get('host')

  if (!host) {
    throw new Error('No se pudo determinar el host de la aplicación.')
  }

  const protocol =
    requestHeaders.get('x-forwarded-proto') ||
    (host.includes('localhost') || host.startsWith('127.0.0.1')
      ? 'http'
      : 'https')

  const cookie = requestHeaders.get('cookie') || ''

  const response = await fetch(`${protocol}://${host}/api/gestion/venta`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
    },
    body: JSON.stringify({
      tipo: 'PORTA',
      operacion_id: idOperacion,
      recurso_clave: recursoClave,
      sesion_token: sesionToken,
      responsable_id: texto('responsable_id'),
      estado_porta_id: estadoPortaId,
      estado_bboo_id: estadoBbooId,
      bboo_id: bbooIdRaw || null,
      sim: texto('sim'),
      plan_cargado: texto('plan_cargado'),
      sds: texto('sds'),
      pin_lnva_nro: texto('pin_lnva_nro'),
      documentacion_dni: booleano('documentacion_dni'),
      medio_despacho_chip_id: medioDespachoId,
      numero_seguimiento: texto('numero_seguimiento'),
      observaciones_gestion: texto('observaciones_gestion'),
    }),
    cache: 'no-store',
  })

  const resultado = await response.json().catch(() => null)

  if (!response.ok) {
    throw new Error(
      resultado?.error ||
        `No se pudo guardar la gestión PORTA/Línea Nueva. Código HTTP ${response.status}.`
    )
  }

  revalidatePath(`/mis-ventas/${encodeURIComponent(idOperacion)}`)
  revalidatePath('/mis-ventas')
  revalidatePath(`/super/ventas/${encodeURIComponent(idOperacion)}`)
  revalidatePath('/super')
  redirect('/mis-ventas')
}

export default async function DetalleVentaPage({
  params,
  searchParams,
}: {
  params: Params
  searchParams: SearchParams
}) {
  const supabase = await createClient()
  const admin = createAdminClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('nombre, rol, activo, puede_gestionar_ventas')
    .eq('id', user.id)
    .single()

  if (!profile?.activo) redirect('/login')

  const { data: responsables, error: responsablesError } = await supabase
    .from('profiles')
    .select('id, nombre, vendedor, rol')
    .eq('activo', true)
    .eq('puede_gestionar_ventas', true)
    .order('nombre', { ascending: true })

  if (responsablesError) {
    throw new Error(`No se pudieron cargar los responsables: ${responsablesError.message}`)
  }

  const { data: estadosBaf, error: estadosBafError } = await supabase
    .from('estados_baf')
    .select('id, codigo, nombre, orden')
    .eq('activo', true)
    .order('orden', { ascending: true })
    .order('nombre', { ascending: true })

  if (estadosBafError) {
    throw new Error(`No se pudieron cargar los Estados BAF: ${estadosBafError.message}`)
  }

  const { data: estadosPorta, error: estadosPortaError } = await supabase
    .from('estados_porta')
    .select('id, codigo, nombre, orden')
    .eq('activo', true)
    .order('orden', { ascending: true })
    .order('nombre', { ascending: true })

  if (estadosPortaError) {
    throw new Error(`No se pudieron cargar los Estados PORTA: ${estadosPortaError.message}`)
  }

  const { data: estadosBboo, error: estadosBbooError } = await supabase
    .from('estados_bboo')
    .select('id, codigo, nombre, orden')
    .eq('activo', true)
    .order('orden', { ascending: true })
    .order('nombre', { ascending: true })

  if (estadosBbooError) {
    throw new Error(`No se pudieron cargar los Estados BBOO: ${estadosBbooError.message}`)
  }

  const { data: planesPorta, error: planesPortaError } = await supabase
    .from('catalogo_planes_porta')
    .select('nombre, orden')
    .eq('activo', true)
    .order('orden', { ascending: true })
    .order('nombre', { ascending: true })

  if (planesPortaError) {
    throw new Error(`No se pudieron cargar los planes PORTA/Línea Nueva: ${planesPortaError.message}`)
  }

  const { data: mediosDespacho, error: mediosDespachoError } = await supabase
    .from('medios_despacho_chip')
    .select('id, nombre, orden')
    .eq('activo', true)
    .order('orden', { ascending: true })
    .order('nombre', { ascending: true })

  if (mediosDespachoError) {
    throw new Error(`No se pudieron cargar los medios de despacho CHIP: ${mediosDespachoError.message}`)
  }

  const { data: usuariosBboo, error: usuariosBbooError } = await supabase
    .from('profiles')
    .select('id, nombre, vendedor')
    .eq('activo', true)
    .eq('rol', 'BBOO')
    .order('nombre', { ascending: true })

  if (usuariosBbooError) {
    throw new Error(`No se pudieron cargar los usuarios BBOO: ${usuariosBbooError.message}`)
  }

  const { id_operacion } = await params
  const id = decodeURIComponent(id_operacion)

  const { data: operacion, error } = await supabase
    .from('operaciones')
    .select(`
      id_operacion,
      grupo_operacion,
      tipo,
      fecha_hora,
      vendedor,
      origen_dato,
      estado_sync,
      sheet_destino,
      fila_sheet,
      error_sync,
      usuario_id,
      cliente:clientes (
        dni,
        tipo_documento,
        nombre,
        apellido,
        fecha_nacimiento,
        email,
        telefono,
        telefono_alternativo
      ),
      domicilio:domicilios (
        calle_nro,
        piso,
        dpto,
        entre_calles,
        barrio,
        localidad,
        coordenadas,
        datos_extras
      ),
      operaciones_baf (
        tipo_domicilio,
        plan,
        tv,
        cantidad_decos,
        zona,
        horario_contacto,
        convergente,
        linea_convergente,
        modalidad_plan
      ),
      operaciones_porta (
        nim,
        es_linea_nueva,
        gigas_acordados,
        tipo_sim,
        compania_actual,
        prepago_pospago,
        observaciones,
        numero_linea
      ),
      gestion_baf (
        responsable_id,
        fecha_gestion,
        prospector,
        detalle_lead,
        cia_celular,
        sds,
        orden_trabajo,
        linea_fija,
        fecha_instalacion,
        ciclo_cuenta,
        motivo_estado,
        estado_baf_id,
        estados_baf (
          nombre
        )
      ),
      gestion_porta (
        responsable_id,
        bboo_id,
        fecha_carga_stl,
        sim,
        plan_cargado,
        sds,
        spn,
        pin_lnva_nro,
        documentacion_dni,
        medio_despacho_chip_id,
        fecha_porta,
        numero_seguimiento,
        observaciones_gestion,
        estado_porta_id,
        estado_bboo_id,
        estados_porta (
          nombre
        ),
        estados_bboo (
          nombre
        ),
        medios_despacho_chip (
          nombre
        )
      )
    `)
    .eq('id_operacion', id)
    .eq('usuario_id', user.id)
    .maybeSingle()

  if (error) {
    throw new Error(`No se pudo cargar la venta: ${error.message}`)
  }

  if (!operacion) notFound()

  const op: any = operacion

  // ================================================================
  // NUEVA ARQUITECTURA MULTIPRODUCTO
  // Lectura con admin SOLO después de validar que el usuario puede abrir
  // esta operación. Esto evita que RLS o policies todavía no migradas
  // oculten operacion_productos a roles como BBOO durante la transición.
  // Si la operación posee filas en operacion_productos, dejamos de
  // interpretarla por el campo legacy operaciones.tipo. Las ventas
  // históricas continúan por el flujo original que está más abajo.
  // ================================================================
  const { data: productosNuevos, error: productosNuevosError } = await admin
    .from('operacion_productos')
    .select(`
      id,
      producto_id,
      tipo_producto,
      responsable_id,
      orden,
      activo,
      producto_snapshot,
      origen_snapshot,
      plan_snapshot,
      precio_lista_snapshot,
      descuento_snapshot,
      precio_cliente_snapshot,
      beneficios_snapshot
    `)
    .eq('operacion_id', id)
    .eq('activo', true)
    .order('orden', { ascending: true })

  if (productosNuevosError) {
    throw new Error(`No se pudieron cargar los productos de la operación: ${productosNuevosError.message}`)
  }

  if ((productosNuevos ?? []).length > 0) {
    const idsProductos = (productosNuevos ?? []).map((p: any) => p.id)

    const [detalleBafRes, detalleMovilRes, gestionBafNuevaRes, gestionMovilNuevaRes, contextoRes] =
      await Promise.all([
        admin.from('operacion_producto_baf').select('*').in('producto_operacion_id', idsProductos),
        admin.from('operacion_producto_movil').select('*').in('producto_operacion_id', idsProductos),
        admin.from('gestion_producto_baf').select('*').in('producto_operacion_id', idsProductos),
        admin.from('gestion_producto_movil').select('*').in('producto_operacion_id', idsProductos),
        admin.from('operacion_contexto_comercial').select('*').eq('operacion_id', id).maybeSingle(),
      ])

    const errorNueva =
      detalleBafRes.error || detalleMovilRes.error || gestionBafNuevaRes.error ||
      gestionMovilNuevaRes.error || contextoRes.error
    if (errorNueva) {
      throw new Error(`No se pudo cargar el detalle multiproducto: ${errorNueva.message}`)
    }

    const detalleBafPorProducto = new Map((detalleBafRes.data ?? []).map((x: any) => [x.producto_operacion_id, x]))
    const detalleMovilPorProducto = new Map((detalleMovilRes.data ?? []).map((x: any) => [x.producto_operacion_id, x]))
    const gestionBafPorProducto = new Map((gestionBafNuevaRes.data ?? []).map((x: any) => [x.producto_operacion_id, x]))
    const gestionMovilPorProducto = new Map((gestionMovilNuevaRes.data ?? []).map((x: any) => [x.producto_operacion_id, x]))

    const habilitaciones = new Map<number, any>()
    for (const producto of productosNuevos ?? []) {
      if (producto.tipo_producto === 'PORTA' || producto.tipo_producto === 'LINEA_NUEVA') {
        const { data: h, error: hError } = await admin.rpc('evaluar_habilitacion_producto_movil', {
          p_producto_operacion_id: producto.id,
        })
        if (hError) throw new Error(`No se pudo evaluar la habilitación móvil: ${hError.message}`)
        habilitaciones.set(producto.id, Array.isArray(h) ? h[0] : h)
      }
    }

    const contexto: any = contextoRes.data
    const clienteNuevo: any = op.cliente
    const domicilioNuevo: any = op.domicilio

    return (
      <main className="min-h-screen bg-gray-50 dark:bg-slate-950">
        <AppHeader
          rol={profile.rol}
          usuario={profile.nombre?.trim() || user.email || 'Usuario'}
          actual="MIS_VENTAS"
          puedeGestionarVentas={profile.puede_gestionar_ventas === true}
        />
        <div className="pgl-contenedor mx-auto max-w-6xl p-4 sm:p-8">
          <CorreccionesVentaPanel operacionId={id} />
          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="mb-2 flex flex-wrap gap-2">
                <span className="rounded-full bg-gray-900 px-3 py-1 text-xs font-semibold text-white">MULTIPRODUCTO</span>
                {contexto?.es_conexion_full === true && (
                  <span className="rounded-full bg-red-600 px-3 py-1 text-xs font-semibold text-white">CONEXIÓN FULL</span>
                )}
              </div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100">Detalle de Venta</h1>
              <p className="mt-1 break-all text-sm text-gray-500 dark:text-slate-400">Operación: {op.id_operacion}</p>
            </div>
            <a href="/mis-ventas" className="text-sm font-medium text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white">Volver a Mis Ventas</a>
          </div>

          <div className="space-y-5">
            <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
              <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">Operación</h2>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Campo label="Fecha / Hora" value={fechaArgentina(op.fecha_hora)} />
                <Campo label="Vendedor" value={op.vendedor} />
                <Campo label="Origen del dato" value={op.origen_dato} />
                <Campo label="Cantidad de productos" value={(productosNuevos ?? []).length} />
              </div>
            </section>

            <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
              <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">Cliente</h2>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Campo label="Apellido y Nombre" value={[clienteNuevo?.apellido, clienteNuevo?.nombre].filter(Boolean).join(', ')} />
                <Campo label="Documento" value={`${clienteNuevo?.tipo_documento ? `${clienteNuevo.tipo_documento} ` : ''}${clienteNuevo?.dni || ''}`} />
                <Campo label="Teléfono" value={clienteNuevo?.telefono} />
                <Campo label="Correo electrónico" value={clienteNuevo?.email} />
              </div>
            </section>

            <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
              <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">Domicilio</h2>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Campo label="Calle / Número" value={domicilioNuevo?.calle_nro} />
                <Campo label="Piso / Dpto" value={[domicilioNuevo?.piso, domicilioNuevo?.dpto].filter(Boolean).join(' / ')} />
                <Campo label="Barrio" value={domicilioNuevo?.barrio} />
                <Campo label="Localidad" value={domicilioNuevo?.localidad} />
              </div>
            </section>

            {contexto?.es_conexion_full === true && (
              <section className="rounded-2xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/35 p-5">
                <h2 className="text-lg font-semibold text-red-900 dark:text-red-200">Conexión Full</h2>
                <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <Campo label="Modalidad" value={contexto.modalidad_conexion_full} />
                  <Campo label="Servicios convergentes" value={contexto.cantidad_servicios} />
                  <Campo label="Referencia habilitante" value={contexto.tipo_referencia_habilitante} />
                  <Campo label="Referencia" value={contexto.referencia_habilitante} />
                  <Campo label="Descuento convergencia" value={contexto.descuento_convergencia != null ? `$ ${Number(contexto.descuento_convergencia).toLocaleString('es-AR')}` : null} />
                </div>
              </section>
            )}

            <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
              <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">Servicios nuevos contratados</h2>
              <div className="space-y-4">
                {(productosNuevos ?? []).map((producto: any) => {
                  const esBafNuevo = producto.tipo_producto === 'BAF'
                  const detalle: any = esBafNuevo ? detalleBafPorProducto.get(producto.id) : detalleMovilPorProducto.get(producto.id)
                  const gestion: any = esBafNuevo ? gestionBafPorProducto.get(producto.id) : gestionMovilPorProducto.get(producto.id)
                  const habilitacion: any = habilitaciones.get(producto.id)
                  const bloqueadoMovil = !esBafNuevo && habilitacion?.habilitado === false
                  return (
                    <div key={producto.id} className="rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-950 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">{producto.tipo_producto === 'LINEA_NUEVA' ? 'Línea Nueva' : producto.tipo_producto}</div>
                          <div className="mt-1 text-lg font-semibold text-gray-900 dark:text-slate-100">{producto.producto_snapshot || producto.plan_snapshot || 'Producto'}</div>
                          {producto.plan_snapshot && <div className="mt-1 text-sm text-gray-600 dark:text-slate-300">Plan: {producto.plan_snapshot}</div>}
                        </div>
                        {bloqueadoMovil ? (
                          <span className="rounded-full bg-amber-100 dark:bg-amber-950/50 px-3 py-1 text-xs font-semibold text-amber-800 dark:text-amber-200">Pendiente de habilitación</span>
                        ) : (
                          <span className="rounded-full bg-green-100 dark:bg-green-950/50 px-3 py-1 text-xs font-semibold text-green-800 dark:text-green-200">Habilitado</span>
                        )}
                      </div>

                      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                        {esBafNuevo ? (
                          <>
                            <Campo label="Modalidad" value={detalle?.modalidad_plan} />
                            <Campo label="Tipo domicilio" value={detalle?.tipo_domicilio} />
                            <Campo label="Zona" value={detalle?.zona} />
                            <Campo label="Orden de Trabajo" value={gestion?.orden_trabajo} />

                            <div className="sm:col-span-2 mt-2 border-t border-gray-200 dark:border-slate-700 pt-4">
                              <div className="mb-3">
                                <div className="text-sm font-semibold text-gray-900 dark:text-slate-100">
                                  Información Claro · Reporte de Fija
                                </div>
                                <div className="mt-0.5 text-xs text-gray-500 dark:text-slate-400">
                                  Datos informados por Claro. Se actualizan desde el Reporte de Fija.
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                <Campo
                                  label="Estado Claro"
                                  value={gestion?.estado_claro}
                                />
                                <Campo
                                  label="Motivo Cierre"
                                  value={gestion?.motivo_cierre}
                                />
                                <Campo
                                  label="Fecha Cierre"
                                  value={fechaSimple(gestion?.fecha_cierre ?? null)}
                                />
                              </div>
                            </div>
                          </>
                        ) : (
                          <>
                            <Campo label="NIM" value={detalle?.nim} />
                            <Campo label="Compañía actual" value={producto.tipo_producto === 'LINEA_NUEVA' ? lineaNueva.compania_actual : detalle?.compania_actual} />
                            <Campo label="PRE / POS" value={producto.tipo_producto === 'LINEA_NUEVA' ? lineaNueva.modalidad_actual : detalle?.modalidad_actual} />
                            <Campo label="Tipo SIM" value={detalle?.tipo_sim} />
                          </>
                        )}
                      </div>

                      {!esBafNuevo && (
                        <div className="mt-4">
                          <DocumentacionDni
                            productoOperacionId={producto.id}
                            puedeSubir={false}
                          />
                        </div>
                      )}

                      {bloqueadoMovil && (
                        <div className="mt-4 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-4 text-sm text-amber-900 dark:text-amber-200">
                          <div className="font-semibold">Gestión móvil bloqueada</div>
                          <div className="mt-1">Falta la OT válida de 8 dígitos del BAF nuevo. La PORTA/Línea Nueva se habilitará cuando esa referencia esté cargada.</div>
                          <div className="mt-2 text-xs">Motivo técnico: {habilitacion?.motivo || 'BAF_NUEVO_PENDIENTE_OT'}</div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>

            <section className="rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/35 p-5">
              <h2 className="font-semibold text-blue-900 dark:text-blue-200">Gestión multiproducto</h2>
              <p className="mt-2 text-sm text-blue-800 dark:text-blue-200">Esta operación ya utiliza la nueva arquitectura. En esta etapa el detalle es de consulta segura: no se habilitan los formularios legacy para evitar escribir en gestion_baf/gestion_porta. El próximo paso es conectar la edición de cada tarjeta con gestion_producto_baf y gestion_producto_movil.</p>
            </section>
          </div>
        </div>
      </main>
    )
  }

  const query = await searchParams
  const sesionTokenSolicitado = String(query?.lock ?? '').trim() || null
  const solicitaEdicion = query?.editar === '1' && !!sesionTokenSolicitado
  const recursoClave =
    op.tipo === 'PORTA' && op.grupo_operacion
      ? String(op.grupo_operacion)
      : String(op.id_operacion)

  const { data: bloqueoActual } = await supabase.rpc('obtener_bloqueo_gestion', {
    p_tipo_recurso: 'VENTA',
    p_recurso_clave: recursoClave,
  })

  const bloqueo: any = bloqueoActual ?? { bloqueado: false }
  const bloqueoVigente = bloqueo?.bloqueado === true
  const bloqueoPropio = bloqueoVigente && bloqueo?.usuario_id === user.id
  const puedeEditar =
    solicitaEdicion &&
    bloqueoPropio &&
    bloqueo?.sesion_token === sesionTokenSolicitado

  let usuarioBloqueo: string | null = null
  if (bloqueoVigente && bloqueo?.usuario_id) {
    const { data: perfilBloqueo } = await supabase
      .from('profiles')
      .select('nombre,vendedor')
      .eq('id', bloqueo.usuario_id)
      .maybeSingle()

    usuarioBloqueo = perfilBloqueo?.vendedor || perfilBloqueo?.nombre || null
  }

  const cliente = op.cliente
  const domicilio = op.domicilio
  const baf = op.operaciones_baf
  const porta = op.operaciones_porta
  const gestionBaf = op.gestion_baf
  const gestionPorta = op.gestion_porta

  const esBaf = op.tipo === 'BAF'
  const esPorta = op.tipo === 'PORTA'
  const tipoVisible =
    esPorta && porta?.es_linea_nueva
      ? 'Línea Nueva'
      : esPorta
        ? 'Portabilidad'
        : op.tipo

  const puedeEditarEstadoVendedor =
    puedeEditar &&
    (profile.rol === 'ADMIN' ||
      profile.rol === 'SUPERVISOR' ||
      (profile.rol === 'VENDEDOR' && profile.puede_gestionar_ventas === true))

  const puedeEditarEstadoBboo =
    puedeEditar &&
    (profile.rol === 'ADMIN' || profile.rol === 'SUPERVISOR' || profile.rol === 'BBOO')


  // Líneas móviles hermanas del mismo grupo.
  // Cada pestaña conserva su propio id_operacion y, por lo tanto,
  // su gestión, historial y notificaciones independientes.
  let lineasGrupo: any[] = []

  if (esPorta && op.grupo_operacion) {
    let consultaLineasGrupo = supabase
      .from('operaciones')
      .select(`
        id_operacion,
        operaciones_porta (
          numero_linea,
          nim,
          es_linea_nueva,
          tipo_sim
        )
      `)
      .eq('grupo_operacion', op.grupo_operacion)
      .eq('tipo', 'PORTA')
      .eq('usuario_id', user.id)

    const { data: operacionesGrupo, error: operacionesGrupoError } =
      await consultaLineasGrupo

    if (operacionesGrupoError) {
      throw new Error(
        `No se pudieron cargar las líneas del grupo: ${operacionesGrupoError.message}`
      )
    }

    lineasGrupo = (operacionesGrupo ?? [])
      .map((item: any) => ({
        id_operacion: item.id_operacion,
        ...(Array.isArray(item.operaciones_porta)
          ? item.operaciones_porta[0]
          : item.operaciones_porta),
      }))
      .filter((item: any) => item.numero_linea != null)
      .sort(
        (a: any, b: any) =>
          Number(a.numero_linea ?? 0) - Number(b.numero_linea ?? 0)
      )
  }

  const responsableActualId =
    esBaf ? gestionBaf?.responsable_id : gestionPorta?.responsable_id

  const responsableActual = (responsables ?? []).find(
    (responsable: any) => responsable.id === responsableActualId
  )

  const bbooActual = (usuariosBboo ?? []).find(
    (bboo: any) => bboo.id === gestionPorta?.bboo_id
  )

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-slate-950">
      <AppHeader
        rol={profile.rol}
        usuario={profile.nombre?.trim() || user.email || 'Usuario'}
        actual="MIS_VENTAS"
        puedeGestionarVentas={profile.puede_gestionar_ventas === true}
      />
      <div className="pgl-contenedor mx-auto max-w-6xl p-4 sm:p-8">
        <GestionBloqueoControls
          tipoRecurso="VENTA"
          recursoClave={recursoClave}
          idOperacion={op.id_operacion}
          editando={puedeEditar}
          sesionToken={puedeEditar ? sesionTokenSolicitado : null}
          bloqueado={bloqueoVigente}
          bloqueoPropio={bloqueoPropio}
          usuarioBloqueo={usuarioBloqueo}
          bloqueadoDesde={bloqueo?.bloqueado_desde ?? null}
          basePath="/mis-ventas"
        />

        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="mb-2">
              <span className="rounded-full bg-gray-100 dark:bg-slate-900 px-3 py-1 text-xs font-semibold text-gray-700 dark:text-slate-300">
                {tipoVisible}
              </span>
            </div>

            <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100">
              Detalle de Venta
            </h1>

            <p className="mt-1 break-all text-sm text-gray-500 dark:text-slate-400">
              Operación: {op.id_operacion}
            </p>
          </div>

          <a
            href="/mis-ventas"
            className="text-sm font-medium text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white"
          >
            Volver a Mis Ventas
          </a>
        </div>

        {esPorta && lineasGrupo.length > 1 && (
          <section className="mb-5 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-gray-900 dark:text-slate-100">
                Líneas de esta operación
              </h2>
              <span className="text-xs text-gray-500 dark:text-slate-400">
                Línea {porta?.numero_linea ?? '-'} de {lineasGrupo.length}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {lineasGrupo.map((linea: any) => {
                const activa = linea.id_operacion === op.id_operacion
                const etiquetaTipo = linea.es_linea_nueva ? 'LN' : 'PORTA'

                return (
                  <a
                    key={linea.id_operacion}
                    href={`/mis-ventas/${encodeURIComponent(linea.id_operacion)}`}
                    className={
                      activa
                        ? 'rounded-xl bg-gray-900 px-4 py-2 text-sm font-semibold text-white shadow-sm'
                        : 'rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-950 px-4 py-2 text-sm font-medium text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700'
                    }
                  >
                    Línea {linea.numero_linea} · {etiquetaTipo}
                  </a>
                )
              })}
            </div>

            <p className="mt-3 text-xs text-gray-500 dark:text-slate-400">
              Seleccioná una línea para ver y gestionar sus datos independientes.
            </p>
          </section>
        )}

        <div className="space-y-5">
          <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
            <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">
              Operación
            </h2>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Campo label="Fecha / Hora" value={fechaArgentina(op.fecha_hora)} />
              <Campo label="Vendedor" value={op.vendedor} />
              <Campo label="Origen del dato" value={op.origen_dato} />
              <Campo label="Grupo operación" value={op.grupo_operacion} />
            </div>
          </section>

          <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
            <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">
              Cliente
            </h2>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Campo
                label="Apellido y Nombre"
                value={[cliente?.apellido, cliente?.nombre].filter(Boolean).join(', ')}
              />
              <Campo
                label="Documento"
                value={`${cliente?.tipo_documento ? `${cliente.tipo_documento} ` : ''}${cliente?.dni || ''}`}
              />
              <Campo
                label="Fecha de nacimiento"
                value={fechaSimple(cliente?.fecha_nacimiento)}
              />
              <Campo label="Correo electrónico" value={cliente?.email} />
              <Campo label="Teléfono" value={cliente?.telefono} />
              <Campo
                label="Teléfono alternativo"
                value={cliente?.telefono_alternativo}
              />
            </div>
          </section>

          <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
            <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">
              Domicilio
            </h2>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Campo label="Calle / Número" value={domicilio?.calle_nro} />
              <Campo
                label="Piso / Dpto"
                value={[domicilio?.piso, domicilio?.dpto].filter(Boolean).join(' / ')}
              />
              <Campo label="Entre calles" value={domicilio?.entre_calles} />
              <Campo label="Barrio" value={domicilio?.barrio} />
              <Campo label="Localidad" value={domicilio?.localidad} />
              <Campo label="Coordenadas" value={domicilio?.coordenadas} />
              <Campo
                label="Datos extras"
                value={domicilio?.datos_extras}
                ancho
              />
            </div>
          </section>

          {esBaf && (
            <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
              <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">
                Datos BAF
              </h2>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Campo label="Servicio BAF" value={baf?.modalidad_plan} />
                <Campo label="Plan" value={baf?.plan} />
                <Campo label="TV" value={baf?.tv} />
                <Campo label="Cantidad DECOS" value={baf?.cantidad_decos} />
                <Campo label="Zona" value={baf?.zona} />
                <Campo label="Tipo domicilio" value={baf?.tipo_domicilio} />
                <Campo label="Convergente" value={baf?.convergente} />
                <Campo
                  label="Línea convergente"
                  value={baf?.linea_convergente}
                />
                <Campo
                  label="Horario contacto / Observaciones"
                  value={baf?.horario_contacto}
                  ancho
                />
              </div>
            </section>
          )}

          {esPorta && (
            <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
              <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">
                Datos {porta?.es_linea_nueva ? 'Línea Nueva' : 'PORTA'}
              </h2>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Campo label="NIM" value={porta?.nim} />
                <Campo label="Número de línea" value={porta?.numero_linea} />
                <Campo
                  label="Gigas acordados"
                  value={porta?.gigas_acordados}
                />
                <Campo
                  label="Tipo de SIM"
                  value={
                    porta?.tipo_sim === 'ESIM'
                      ? 'eSIM'
                      : porta?.tipo_sim === 'SIMCARD'
                        ? 'SIMCARD'
                        : porta?.tipo_sim
                  }
                />
                <Campo
                  label="Compañía actual"
                  value={porta?.es_linea_nueva ? lineaNueva.compania_actual : porta?.compania_actual}
                />
                <Campo
                  label="PRE / POS"
                  value={porta?.es_linea_nueva ? lineaNueva.modalidad_actual : porta?.prepago_pospago}
                />
                <Campo
                  label="Línea Nueva"
                  value={porta?.es_linea_nueva}
                />
                <Campo
                  label="Observaciones vendedor"
                  value={porta?.observaciones}
                  ancho
                />
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-slate-100">
                Gestión
              </h2>

              <span className="rounded-full border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-950 px-3 py-1 text-xs font-medium text-gray-600 dark:text-slate-300">
                {puedeEditar ? 'Vendedor · editable' : 'Vendedor · solo consulta'}
              </span>
            </div>

            <div className="mb-6 rounded-xl border border-red-100 dark:border-red-800 bg-red-50/40 dark:bg-red-950/40 p-4">

              <fieldset disabled={!puedeEditar}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <div>
                  <label
                    htmlFor="responsable_id"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400"
                  >
                    Responsable
                  </label>

                  <select
                    id="responsable_id"
                    name="responsable_id"
                    form="gestion-unificada"
                    defaultValue={responsableActualId ?? ''}
                    className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                  >
                    <option value="">Sin responsable asignado</option>

                    {(responsables ?? []).map((responsable: any) => (
                      <option key={responsable.id} value={responsable.id}>
                        {responsable.vendedor || responsable.nombre || responsable.id}
                      </option>
                    ))}
                  </select>

                  <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
                    Solo aparecen usuarios activos habilitados para gestionar ventas.
                  </p>
                </div>
              </div>

              </fieldset>

              <div className="mt-3 text-xs text-gray-500 dark:text-slate-400">
                Responsable actual:{' '}
                <span className="font-semibold text-gray-700 dark:text-slate-300">
                  {responsableActual?.vendedor ||
                    responsableActual?.nombre ||
                    (responsableActualId ? 'Usuario no disponible' : 'Sin asignar')}
                </span>
              </div>
            </div>

            {esBaf ? (
              <form
                id="gestion-unificada"
                action={guardarGestionBaf}
                className="rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50/50 dark:bg-slate-900/70 p-4"
              >
                <input type="hidden" name="id_operacion" value={op.id_operacion} />
                <input type="hidden" name="recurso_clave" value={recursoClave} />
                <input type="hidden" name="sesion_token" value={sesionTokenSolicitado ?? ''} />

                <fieldset disabled={!puedeEditar}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-gray-900 dark:text-slate-100">
                      Gestión BAF
                    </h3>
                    <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
                      La Fecha Gestión se actualiza automáticamente al guardar.
                    </p>
                  </div>

                  <div className="text-xs text-gray-500 dark:text-slate-400">
                    Última gestión:{' '}
                    <span className="font-medium text-gray-700 dark:text-slate-300">
                      {fechaArgentina(gestionBaf?.fecha_gestion)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Estado BAF
                    </label>
                    <select
                      name="estado_baf_id"
                      defaultValue={gestionBaf?.estado_baf_id ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    >
                      <option value="">Sin estado</option>
                      {(estadosBaf ?? []).map((estado: any) => (
                        <option key={estado.id} value={estado.id}>
                          {estado.nombre}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      CIA Celular
                    </label>
                    <select
                      name="cia_celular"
                      defaultValue={gestionBaf?.cia_celular ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    >
                      <option value="">Seleccionar compañía</option>
                      <option value="CLARO">CLARO</option>
                      <option value="PERSONAL">PERSONAL</option>
                      <option value="MOVISTAR">MOVISTAR</option>
                      <option value="TUENTI">TUENTI</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Prospector
                    </label>
                    <input
                      type="text"
                      name="prospector"
                      defaultValue={gestionBaf?.prospector ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Detalle Lead
                    </label>
                    <div className="w-full rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-900 px-3 py-2 text-sm font-medium text-gray-700 dark:text-slate-300">
                      {op.origen_dato || '-'}
                    </div>
                    <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
                      Proviene de la carga inicial de la venta y no se modifica desde Gestión.
                    </p>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      SDS
                    </label>
                    <input
                      type="text"
                      name="sds"
                      defaultValue={gestionBaf?.sds ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Orden Trabajo
                    </label>
                    <input
                      type="text"
                      name="orden_trabajo"
                      defaultValue={gestionBaf?.orden_trabajo ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Línea Fija
                    </label>
                    <input
                      type="text"
                      name="linea_fija"
                      defaultValue={gestionBaf?.linea_fija ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Ciclo Cuenta
                    </label>
                    <input
                      type="text"
                      name="ciclo_cuenta"
                      defaultValue={gestionBaf?.ciclo_cuenta ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Fecha Instalación
                    </label>
                    <input
                      type="text"
                      name="fecha_instalacion"
                      defaultValue={gestionBaf?.fecha_instalacion ?? ''}
                      placeholder="Texto libre: fecha, rango horario y aclaraciones"
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Motivo Estado
                    </label>
                    <textarea
                      name="motivo_estado"
                      defaultValue={gestionBaf?.motivo_estado ?? ''}
                      rows={3}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="mt-5 flex justify-end">
                  <button
                    type="submit"
                    className="rounded-lg bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700"
                  >
                    Guardar
                  </button>
                </div>
                              </fieldset>
              </form>
            ) : esPorta ? (
              <form
                id="gestion-unificada"
                action={guardarGestionPorta}
                className="rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50/50 dark:bg-slate-900/70 p-4"
              >
                <input type="hidden" name="id_operacion" value={op.id_operacion} />
                <input type="hidden" name="recurso_clave" value={recursoClave} />
                <input type="hidden" name="sesion_token" value={sesionTokenSolicitado ?? ''} />

                <fieldset disabled={!puedeEditar}>

                <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div
                    className={
                      porta?.es_linea_nueva
                        ? 'rounded-xl bg-green-600 px-4 py-3 text-white'
                        : 'rounded-xl bg-blue-600 px-4 py-3 text-white'
                    }
                  >
                    <div className="text-xs font-semibold uppercase tracking-wide text-white/80">
                      Tipo de venta
                    </div>
                    <h3 className="mt-1 font-semibold">
                      {porta?.es_linea_nueva ? 'Línea Nueva' : 'Portabilidad'}
                    </h3>
                  </div>

                  <div className="rounded-xl bg-green-600 px-4 py-3 text-white">
                    <div className="text-xs font-semibold uppercase tracking-wide text-white/80">
                      BBOO
                    </div>
                    <div className="mt-1 font-semibold">
                      {bbooActual?.vendedor || bbooActual?.nombre || (gestionPorta?.bboo_id ? 'BBOO asignado' : 'Sin BBOO asignado')}
                    </div>
                  </div>

                  <input type="hidden" name="bboo_id" value={gestionPorta?.bboo_id ?? ''} />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Estado Vendedor
                    </label>
                    <select
                      name="estado_porta_id"
                      defaultValue={gestionPorta?.estado_porta_id ?? ''}
                      disabled={!puedeEditarEstadoVendedor}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 disabled:cursor-not-allowed disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-500 dark:disabled:text-slate-400"
                    >
                      <option value="">Sin estado</option>
                      {(estadosPorta ?? []).map((estado: any) => (
                        <option key={estado.id} value={estado.id}>
                          {estado.nombre}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Estado BBOO
                    </label>
                    <select
                      name="estado_bboo_id"
                      defaultValue={gestionPorta?.estado_bboo_id ?? ''}
                      disabled={!puedeEditarEstadoBboo}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 disabled:cursor-not-allowed disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-500 dark:disabled:text-slate-400"
                    >
                      <option value="">Sin estado</option>
                      {(estadosBboo ?? []).map((estado: any) => (
                        <option key={estado.id} value={estado.id}>
                          {estado.nombre}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                        Fecha Carga STL
                      </label>
                      <div className="rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-900 px-3 py-2 text-sm text-gray-700 dark:text-slate-300">
                        {fechaArgentina(gestionPorta?.fecha_carga_stl)}
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                        Fecha PORTA
                      </label>
                      <div className="rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-900 px-3 py-2 text-sm text-gray-700 dark:text-slate-300">
                        {fechaArgentina(gestionPorta?.fecha_porta)}
                      </div>
                    </div>

                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      SIM
                    </label>
                    <SimDespacho
                      medioInicial={mediosDespacho?.find(m => String(m.id) === String(gestionPorta?.medio_despacho_chip_id))?.nombre}
                      esEsim={String(porta?.tipo_sim ?? '').toUpperCase() === 'ESIM' || gestionPorta?.sim === 'ESIM'}
                    ><input
                      type="text"
                      name="sim"
                      inputMode="numeric"
                      defaultValue={gestionPorta?.sim ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    /></SimDespacho>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      PLAN
                    </label>
                    <select
                      name="plan_cargado"
                      defaultValue={gestionPorta?.plan_cargado || porta?.gigas_acordados || ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    >
                      <option value="">Seleccionar plan</option>
                      {(() => {
                        const actual = String(
                          gestionPorta?.plan_cargado || porta?.gigas_acordados || ''
                        ).trim()
                        const activos = (planesPorta ?? []).map((plan: any) =>
                          String(plan.nombre ?? '').trim()
                        ).filter(Boolean)
                        const opciones = actual && !activos.includes(actual)
                          ? [actual, ...activos]
                          : activos
                        return opciones.map((nombre: string) => (
                          <option key={nombre} value={nombre}>{nombre}</option>
                        ))
                      })()}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      SDS
                    </label>
                    <input
                      type="text"
                      name="sds"
                      defaultValue={gestionPorta?.sds ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      PIN / LNVA NRO
                    </label>
                    <input
                      type="text"
                      name="pin_lnva_nro"
                      defaultValue={gestionPorta?.pin_lnva_nro ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Documentación DNI
                    </label>
                    <select
                      name="documentacion_dni"
                      defaultValue={
                        gestionPorta?.documentacion_dni === true
                          ? 'SI'
                          : gestionPorta?.documentacion_dni === false
                            ? 'NO'
                            : ''
                      }
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    >
                      <option value="">Sin informar</option>
                      <option value="SI">SI</option>
                      <option value="NO">NO</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Medio de despacho CHIP
                    </label>
                    <select
                      name="medio_despacho_chip_id"
                      defaultValue={gestionPorta?.medio_despacho_chip_id ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    >
                      <option value="">Sin informar</option>
                      {(mediosDespacho ?? []).map((medio: any) => (
                        <option key={medio.id} value={medio.id}>
                          {medio.nombre}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Número de seguimiento
                    </label>
                    <input
                      type="text"
                      name="numero_seguimiento"
                      defaultValue={gestionPorta?.numero_seguimiento ?? ''}
                      placeholder="Ej.: código Andreani / Cadetería"
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Gestión Chip
                    </label>
                    <div className="rounded-lg border border-dashed border-gray-300 dark:border-slate-600 bg-gray-50 dark:bg-slate-950 px-3 py-2 text-sm text-gray-500 dark:text-slate-400">
                      Pendiente de definición
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Observaciones gestión
                    </label>
                    <textarea
                      name="observaciones_gestion"
                      defaultValue={gestionPorta?.observaciones_gestion ?? ''}
                      rows={3}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="mt-5 flex justify-end">
                  <button
                    type="submit"
                    className="rounded-lg bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700"
                  >
                    Guardar
                  </button>
                </div>
                              </fieldset>
              </form>
            ) : (
              <div className="rounded-xl border border-dashed border-gray-300 dark:border-slate-600 bg-gray-50 dark:bg-slate-950 p-6 text-center text-sm text-gray-500 dark:text-slate-400">
                Esta venta todavía no tiene datos de gestión.
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
            <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">
              Sincronización
            </h2>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Campo label="Estado Sync" value={op.estado_sync} />
              <Campo label="Sheet destino" value={op.sheet_destino} />
              <Campo label="Fila Sheet" value={op.fila_sheet} />
              <Campo label="Error Sync" value={op.error_sync} ancho />
            </div>
          </section>
        </div>
      </div>
    </main>
  )
}
