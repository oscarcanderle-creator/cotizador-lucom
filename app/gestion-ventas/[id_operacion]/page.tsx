import SimDespacho from '@/components/SimDespacho'
import { perfGestion } from '@/lib/perfGestion'
import MovimientoBboo from '@/components/MovimientoBboo'
import { ventaValidada, pinCerrado } from '@/lib/gestionMovil'
import { lineaNueva } from '@/lib/camposMovil'
import GestionConsultaForm from '../consulta/[id]/GestionConsultaForm'
import { notFound, redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { createAdminClient } from '../../../utils/supabase/admin'
import { createClient } from '../../../utils/supabase/server'
import AppHeader from '../../../components/AppHeader'
import GestionBloqueoControls, { VolverGestionVentas, SesionGestionVenta } from '../../../components/GestionBloqueoControls'
import GestionInputValidado from '../../../components/GestionInputValidado'
import GestionProductoForm from '../../../components/GestionProductoForm'
import TransferirGestionProducto from '../../../components/TransferirGestionProducto'
import AgendarSeguimiento from '../../../components/AgendarSeguimiento'
import GestionLogisticaChip from '../../../components/GestionLogisticaChip'
import ComprobanteEntregaVenta from '../../../components/ComprobanteEntregaVenta'
import DocumentacionDni from '../../../components/DocumentacionDni'
import EditorDatosVenta from '../../../components/EditorDatosVenta'
import ResolverCaminantePSR from '../../../components/ResolverCaminantePSR'
import CorreccionesVentaPanel from "../../../components/CorreccionesVentaPanel"

type Params = Promise<{
  id_operacion: string
}>

type SearchParams = Promise<{
  editar?: string
  lock?: string
  liberacion?: string
  consulta?: string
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

function partesFechaInstalacion(valor: unknown) {
  const original = String(valor ?? '').trim()
  const match = original.match(
    /^(\d{4}-\d{2}-\d{2})(?:\s*-\s*(Turno Mañana|Turno Tarde))?$/
  )

  return {
    original,
    fecha: match?.[1] ?? '',
    turno: match?.[2] ?? '',
  }
}

function fechaInstalacionDesdeFormulario(formData: FormData) {
  const fecha = String(formData.get('fecha_instalacion_fecha') ?? '').trim()
  const turno = String(formData.get('fecha_instalacion_turno') ?? '').trim()
  const original = String(formData.get('fecha_instalacion_original') ?? '').trim()

  if (!fecha && !turno) return original || null

  if (fecha && !turno) {
    if (original === fecha) return original
    throw new Error('Seleccioná Turno Mañana o Turno Tarde para la Fecha de Instalación.')
  }

  if (!fecha && turno) {
    throw new Error('Seleccioná la Fecha de Instalación.')
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    throw new Error('La Fecha de Instalación no tiene un formato válido.')
  }

  if (!['Turno Mañana', 'Turno Tarde'].includes(turno)) {
    throw new Error('El turno de instalación no es válido.')
  }

  return `${fecha} - ${turno}`
}

function etiquetaEstadoLogistico(codigo: string | null | undefined) {
  const valor = String(codigo ?? '').trim().toUpperCase()
  if (!valor) return 'SIN ESTADO'

  const etiquetas: Record<string, string> = {
    EN_PREPARACION: 'EN PREPARACIÓN',
    LISTA_PARA_ENTREGA: 'LISTA PARA ENTREGA',
    EN_DISTRIBUCION: 'EN DISTRIBUCIÓN',
    ENTREGADO: 'ENTREGADO',
    NO_ENTREGADO: 'NO ENTREGADO',
    REINGRESO_PENDIENTE: 'REINGRESO PENDIENTE',
    REINGRESADO: 'REINGRESADO',
  }

  return etiquetas[valor] ?? valor.replaceAll('_', ' ')
}

function clasesEstadoLogistico(codigo: string | null | undefined) {
  const valor = String(codigo ?? '').trim().toUpperCase()

  if (valor === 'ENTREGADO') return 'border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/35 text-green-800 dark:text-green-200'
  if (valor === 'REINGRESO_PENDIENTE') return 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 text-amber-900 dark:text-amber-200'
  if (valor === 'EN_DISTRIBUCION') return 'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/35 text-blue-800 dark:text-blue-200'
  if (valor === 'NO_ENTREGADO') return 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/35 text-red-800 dark:text-red-200'
  if (valor === 'REINGRESADO') return 'border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/35 text-violet-800 dark:text-violet-200'
  if (valor === 'LISTA_PARA_ENTREGA') return 'border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-200'

  return 'border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-950 text-gray-700 dark:text-slate-300'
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



  const idOperacion = String(formData.get('id_operacion') ?? '').trim()
  const estadoBafIdRaw = String(formData.get('estado_baf_id') ?? '').trim()

  if (!idOperacion) {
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
      recurso_clave: String(formData.get('recurso_clave') ?? ''),
      sesion_token: String(formData.get('sesion_token') ?? ''),
      estado_baf_id: estadoBafId,
      prospector: texto('prospector'),
      cia_celular: texto('cia_celular'),
      sds: texto('sds'),
      orden_trabajo: texto('orden_trabajo'),
      linea_fija: texto('linea_fija'),
      fecha_instalacion: fechaInstalacionDesdeFormulario(formData),
      ciclo_cuenta: undefined,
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

  revalidatePath(`/gestion-ventas/${encodeURIComponent(idOperacion)}`)
  revalidatePath('/gestion-ventas')
  revalidatePath(`/super/ventas/${encodeURIComponent(idOperacion)}`)
  revalidatePath('/super')
  if (resultado?.bloqueoLiberado === false)
    redirect(`/gestion-ventas/${encodeURIComponent(idOperacion)}?liberacion=pendiente`)
  redirect(`/gestion-ventas/${encodeURIComponent(idOperacion)}`)
}


async function guardarGestionPorta(formData: FormData) {
  'use server'



  const idOperacion = String(formData.get('id_operacion') ?? '').trim()
  const estadoPortaIdRaw = String(formData.get('estado_porta_id') ?? '').trim()
  const estadoBbooIdRaw = String(formData.get('estado_bboo_id') ?? '').trim()
  const bbooIdRaw = String(formData.get('bboo_id') ?? '').trim()
  const medioDespachoIdRaw = String(
    formData.get('medio_despacho_chip_id') ?? ''
  ).trim()

  if (!idOperacion) {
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
      recurso_clave: String(formData.get('recurso_clave') ?? ''),
      sesion_token: String(formData.get('sesion_token') ?? ''),
      ...(formData.get('solo_pin') === 'si' ? { pin_lnva_nro: texto('pin_lnva_nro') } : {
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
        legajo_enviado: booleano('legajo_enviado') ?? false,
        observaciones_gestion: texto('observaciones_gestion'),
      }),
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

  revalidatePath(`/gestion-ventas/${encodeURIComponent(idOperacion)}`)
  revalidatePath('/gestion-ventas')
  revalidatePath(`/super/ventas/${encodeURIComponent(idOperacion)}`)
  revalidatePath('/super')
  if (resultado?.bloqueoLiberado === false)
    redirect(`/gestion-ventas/${encodeURIComponent(idOperacion)}?liberacion=pendiente`)
  redirect('/gestion-ventas')
}

type GestionProductoFormState = {
  error: string | null
  campo?: string | null
}

async function guardarGestionProducto(
  _estadoAnterior: GestionProductoFormState,
  formData: FormData
): Promise<GestionProductoFormState> {
  'use server'

  const idOperacion = String(formData.get('id_operacion') ?? '').trim()
  const productoOperacionId = Number(formData.get('producto_operacion_id') ?? 0)
  const tipoProducto = String(formData.get('tipo_producto') ?? '').trim().toUpperCase()

  if (!idOperacion || !Number.isInteger(productoOperacionId) || productoOperacionId <= 0) {
    throw new Error('Producto de operación inválido.')
  }

  const texto = (nombre: string) => {
    const valor = String(formData.get(nombre) ?? '').trim()
    return valor || null
  }

  const numero = (nombre: string) => {
    const valor = String(formData.get(nombre) ?? '').trim()
    if (!valor) return null
    const n = Number(valor)
    if (!Number.isInteger(n)) throw new Error(`${nombre} inválido.`)
    return n
  }

  const booleano = (nombre: string) => {
    const valor = String(formData.get(nombre) ?? '').trim()
    if (valor === 'SI') return true
    if (valor === 'NO') return false
    return null
  }

  const requestHeaders = await headers()
  const host = requestHeaders.get('x-forwarded-host') || requestHeaders.get('host')
  if (!host) throw new Error('No se pudo determinar el host de la aplicación.')

  const protocol =
    requestHeaders.get('x-forwarded-proto') ||
    (host.includes('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https')
  const cookie = requestHeaders.get('cookie') || ''

  const esBaf = tipoProducto === 'BAF'
  const body: Record<string, unknown> = {
    tipo: esBaf ? 'BAF' : 'PORTA',
    operacion_id: idOperacion,
    producto_operacion_id: productoOperacionId,
    recurso_clave: String(formData.get('recurso_clave') ?? ''),
    sesion_token: String(formData.get('sesion_token') ?? ''),
    responsable_id: texto('responsable_id'),
  }

  if (esBaf) {
    Object.assign(body, {
      estado_baf_id: numero('estado_baf_id'),
      cia_celular: texto('cia_celular'),
      sds: texto('sds'),
      orden_trabajo: texto('orden_trabajo'),
      linea_fija: texto('linea_fija'),
      fecha_instalacion: fechaInstalacionDesdeFormulario(formData),
      ciclo_cuenta: undefined,
      motivo_estado: texto('motivo_estado'),
    })
  } else if (formData.get('solo_pin') === 'si') {
    body.pin_lnva_nro = texto('pin_lnva_nro')
  } else {
    Object.assign(body, {
      estado_porta_id: numero('estado_porta_id'),
      estado_bboo_id: numero('estado_bboo_id'),
      bboo_id: texto('bboo_id'),
      sim: texto('sim'),
      plan_cargado: texto('plan_cargado'),
      sds: texto('sds'),
      pin_lnva_nro: texto('pin_lnva_nro'),
      documentacion_dni: booleano('documentacion_dni'),
      medio_despacho_chip_id: numero('medio_despacho_chip_id'),
      numero_seguimiento: texto('numero_seguimiento'),
      legajo_enviado: booleano('legajo_enviado') ?? false,
      observaciones_gestion: texto('observaciones_gestion'),
    })
  }

  const response = await fetch(`${protocol}://${host}/api/gestion/venta`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
    cache: 'no-store',
  })

  const resultado = await response.json().catch(() => null)
  if (!response.ok) {
    const mensaje =
      resultado?.error ||
      `No se pudo guardar la gestión. Código HTTP ${response.status}.`

    let campoError: string | null = null

    if (esBaf) {
      if (/\bSDS\b/i.test(mensaje)) {
        campoError = 'sds'
      } else if (
        /\bOT\b/i.test(mensaje) ||
        /Orden de Trabajo/i.test(mensaje)
      ) {
        campoError = 'orden_trabajo'
      }
    } else if (/\bSIM\b/i.test(mensaje)) {
      campoError = 'sim'
    }

    return {
      error: mensaje,
      campo: campoError,
    }
  }

  revalidatePath(`/gestion-ventas/${encodeURIComponent(idOperacion)}`)
  revalidatePath('/gestion-ventas')
  revalidatePath(`/mis-ventas/${encodeURIComponent(idOperacion)}`)
  revalidatePath('/mis-ventas')
  revalidatePath(`/super/ventas/${encodeURIComponent(idOperacion)}`)
  revalidatePath('/super')
  if (resultado?.bloqueoLiberado === false)
    redirect(`/gestion-ventas/${encodeURIComponent(idOperacion)}?liberacion=pendiente`)
  redirect(`/gestion-ventas/${encodeURIComponent(idOperacion)}`)
}

export default async function DetalleVentaPage({
  params,
  searchParams,
}: {
  params: Params
  searchParams: SearchParams
}) {
  const perf = perfGestion('ficha')
  const supabase = await createClient(perf.fetch)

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

  const esUsuarioGestion =
    profile.activo === true &&
    (
      (profile.rol === 'VENDEDOR' && profile.puede_gestionar_ventas === true) ||
      profile.rol === 'BBOO' ||
      profile.rol === 'SUPERVISOR' ||
      profile.rol === 'ADMIN'
    )

  if (!esUsuarioGestion) redirect('/ventas')

  // El acceso se valida con la sesión del usuario. Los datos relacionados se
  // leen con el cliente admin para evitar que las RLS de tablas hijas oculten
  // Cliente, Domicilio u operaciones_porta al Vendedor Gestor autorizado.
  perf.hito('autorizacion')
  const admin = createAdminClient(perf.fetch)

  const { id_operacion } = await params
  const id = decodeURIComponent(id_operacion)

  // Estas consultas no dependen entre sí. Ejecutarlas en paralelo reduce
  // sensiblemente el tiempo de render de Gestión de Ventas.
  const [
    responsablesResult,
    estadosBafResult,
    estadosPortaResult,
    estadosBbooResult,
    planesPortaResult,
    mediosDespachoResult,
    usuariosBbooResult,
    perfilesVisualizacionResult,
    entidadesResult,
    operacionResult,
  ] = await Promise.all([
    admin
      .from('profiles')
      .select('id, nombre, vendedor, rol')
      .eq('activo', true)
      .eq('puede_gestionar_ventas', true)
      .eq('rol', 'VENDEDOR')
      .order('nombre', { ascending: true }),
    supabase
      .from('estados_baf')
      .select('id, codigo, nombre, orden')
      .eq('activo', true)
      .order('orden', { ascending: true })
      .order('nombre', { ascending: true }),
    supabase
      .from('estados_porta')
      .select('id, codigo, nombre, orden')
      .eq('activo', true)
      .order('orden', { ascending: true })
      .order('nombre', { ascending: true }),
    admin
      .from('estados_bboo')
      .select('id, codigo, nombre, orden')
      .eq('activo', true)
      .order('orden', { ascending: true })
      .order('nombre', { ascending: true }),
    supabase
      .from('catalogo_planes_porta')
      .select('nombre, orden')
      .eq('activo', true)
      .order('orden', { ascending: true })
      .order('nombre', { ascending: true }),
    supabase
      .from('medios_despacho_chip')
      .select('id, nombre, orden')
      .eq('activo', true)
      .order('orden', { ascending: true })
      .order('nombre', { ascending: true }),
    supabase
      .from('profiles')
      .select('id, nombre, vendedor')
      .eq('activo', true)
      .eq('rol', 'BBOO')
      .order('nombre', { ascending: true }),
    admin
      .from('profiles')
      .select('id, nombre, vendedor'),
    admin
      .from('entidades_claro')
      .select('profile_id,activo,entidades_claro_codigos(tipo_codigo,codigo,activo,vigente_desde,vigente_hasta)')
      .not('profile_id', 'is', null),
    admin
      .from('operaciones')
      .select(`
        id_operacion,
        grupo_operacion,
        tipo,
        fecha_hora,
        vendedor,
        origen_dato,
        obs,
        caminante,
        estado_sync,
        sheet_destino,
        fila_sheet,
        error_sync,
        usuario_id,
        cliente_id,
        domicilio_id,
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
            codigo,nombre
          ),
          estados_bboo (
            codigo,nombre
          ),
          medios_despacho_chip (
            nombre
          )
        )
      `)
      .eq('id_operacion', id)
      .maybeSingle(),
  ])

  const { data: responsables, error: responsablesError } = responsablesResult
  const { data: estadosBaf, error: estadosBafError } = estadosBafResult
  const { data: estadosPorta, error: estadosPortaError } = estadosPortaResult
  const { data: estadosBboo, error: estadosBbooError } = estadosBbooResult
  const { data: planesPorta, error: planesPortaError } = planesPortaResult
  const { data: mediosDespacho, error: mediosDespachoError } = mediosDespachoResult
  const { data: usuariosBboo, error: usuariosBbooError } = usuariosBbooResult
  perf.hito('operacion_catalogos_perfiles')
  const { data: perfilesVisualizacion, error: perfilesVisualizacionError } = perfilesVisualizacionResult
  if (perfilesVisualizacionError) {
    throw new Error(`No se pudieron cargar los perfiles asignados: ${perfilesVisualizacionError.message}`)
  }
  const { data: operacion, error } = operacionResult

  if (responsablesError) throw new Error(`No se pudieron cargar los responsables: ${responsablesError.message}`)
  if (estadosBafError) throw new Error(`No se pudieron cargar los Estados BAF: ${estadosBafError.message}`)
  if (estadosPortaError) throw new Error(`No se pudieron cargar los Estados PORTA: ${estadosPortaError.message}`)
  if (estadosBbooError) throw new Error(`No se pudieron cargar los Estados BBOO: ${estadosBbooError.message}`)
  if (planesPortaError) throw new Error(`No se pudieron cargar los planes PORTA/Línea Nueva: ${planesPortaError.message}`)
  if (mediosDespachoError) throw new Error(`No se pudieron cargar los medios de despacho CHIP: ${mediosDespachoError.message}`)
  if (usuariosBbooError) throw new Error(`No se pudieron cargar los usuarios BBOO: ${usuariosBbooError.message}`)
  if (error) throw new Error(`No se pudo cargar la venta: ${error.message}`)
  if (!operacion) notFound()

  const op: any = operacion
  if (entidadesResult.error) console.error('Error al consultar entidades:', entidadesResult.error.message)
  const entidadesPorPerfil = new Map<string, string>()
  for (const entidad of entidadesResult.data ?? []) {
    if (!entidad.profile_id || !entidad.activo) continue
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    const codigos = (entidad.entidades_claro_codigos ?? [])
      .filter(c => c.activo && /^AGET?\s*\d+$/i.test(String(c.codigo ?? '').trim()) &&
        (!c.vigente_desde || String(c.vigente_desde).slice(0, 10) <= hoy) &&
        (!c.vigente_hasta || String(c.vigente_hasta).slice(0, 10) >= hoy))
      .map(c => String(c.codigo ?? '').trim().toUpperCase())
    const anteriores = entidadesPorPerfil.get(entidad.profile_id)
    const valores = [...new Set([...(anteriores ? anteriores.split(' / ') : []), ...codigos])].sort()
    if (valores.length) entidadesPorPerfil.set(entidad.profile_id, valores.join(' / '))
  }
  const entidadPerfil = (perfilId: string | null | undefined) => perfilId ? entidadesPorPerfil.get(perfilId) : undefined
  const vendedorNormalizado = String(op.vendedor ?? '').trim().toUpperCase()
  const perfilesVendedor = (perfilesVisualizacion ?? []).filter(p => vendedorNormalizado !== '' && String(p.vendedor ?? '').trim().toUpperCase() === vendedorNormalizado)
  const perfilVendedor = perfilesVendedor.find(p => p.id === op.usuario_id) ?? (perfilesVendedor.length === 1 ? perfilesVendedor[0] : undefined)
  const entidadVendedor = entidadPerfil(perfilVendedor?.id)

  const query = await searchParams
  const consultaIdSolicitada = Number(query?.consulta ?? 0)
  const consultaIdValida =
    Number.isSafeInteger(consultaIdSolicitada) &&
    consultaIdSolicitada > 0
      ? consultaIdSolicitada
      : null

  let consultaRellamado: any = null

  if (consultaIdValida !== null) {
    const { data: consulta, error: errorConsulta } = await admin
      .from('consultas')
      .select('*')
      .eq('id', consultaIdValida)
      .eq('operacion_id', id)
      .maybeSingle()

    if (errorConsulta) {
      throw new Error(
        `No se pudo verificar el rellamado: ${errorConsulta.message}`
      )
    }

    if (!consulta) notFound()

    const { data: tipoConsulta, error: errorTipo } = await admin
      .from('tipos_consulta')
      .select('codigo')
      .eq('id', consulta.tipo_consulta_id)
      .maybeSingle()

    if (errorTipo) {
      throw new Error(
        `No se pudo verificar el tipo de consulta: ${errorTipo.message}`
      )
    }

    if (tipoConsulta?.codigo !== 'RELLAMADO_VENTA_GESTION') {
      notFound()
    }

    if (
      profile.rol !== 'VENDEDOR' ||
      profile.puede_gestionar_ventas !== true ||
      consulta.responsable_id !== user.id
    ) {
      notFound()
    }

    consultaRellamado = consulta
  }

  let estadosRellamado: Array<{
    id: number
    nombre: string
    ambito: string | null
    activo: boolean
  }> = []

  if (consultaRellamado) {
    const { data, error: errorEstados } = await admin
      .from('estados_consulta')
      .select('id, nombre, ambito, activo')
      .order('orden', { ascending: true })

    if (errorEstados) {
      throw new Error(
        `No se pudieron cargar los estados del rellamado: ${errorEstados.message}`
      )
    }

    estadosRellamado = data ?? []
  }

  const { data: productosMultiproducto, error: productosMultiproductoError } = await admin
    .from('operacion_productos')
    .select('*')
    .eq('operacion_id', id)
    .eq('activo', true)
    .order('orden', { ascending: true })

  if (productosMultiproductoError) {
    throw new Error(`No se pudieron cargar los productos de la operación: ${productosMultiproductoError.message}`)
  }

  const sesionTokenSolicitado = String(query?.lock ?? '').trim() || null
  const solicitaEdicion = query?.editar === '1' && !!sesionTokenSolicitado
  const claveLegacy =
    op.tipo === 'PORTA' && op.grupo_operacion
      ? String(op.grupo_operacion)
      : String(op.id_operacion)

  // Debe coincidir con la clave usada al adquirir, renovar y guardar.
  const recursoClave = productosMultiproducto?.length ? String(op.id_operacion) : claveLegacy
  perf.hito('productos')
  const { data: bloqueoActual, error: bloqueoError } = await supabase.rpc(
    'obtener_bloqueo_gestion',
    {
      p_tipo_recurso: 'VENTA',
      p_recurso_clave: recursoClave,
    }
  )

  if (bloqueoError) {
    console.error('ERROR AL CONSULTAR BLOQUEO:', bloqueoError)

    throw new Error(
      `No se pudo comprobar el bloqueo de esta venta: ${bloqueoError.message}`
    )
  }

  const bloqueo: any = bloqueoActual ?? { bloqueado: false }
  const bloqueoVigente = bloqueo?.bloqueado === true
  const bloqueoPropio = bloqueoVigente && bloqueo?.usuario_id === user.id
  const puedeEditar =
    solicitaEdicion &&
    bloqueoPropio &&
    bloqueo?.sesion_token === sesionTokenSolicitado

  let usuarioBloqueo: string | null = null
  if (bloqueoVigente && bloqueo?.usuario_id) {
    const perfilBloqueo = perfilesVisualizacion?.find(p => p.id === bloqueo.usuario_id)
      ?? (await admin.from('profiles').select('nombre,vendedor')
        .eq('id', bloqueo.usuario_id).maybeSingle()).data
    usuarioBloqueo = perfilBloqueo?.nombre || perfilBloqueo?.vendedor || null
  }

  perf.hito('bloqueo')
  const productos = productosMultiproducto ?? []
  const idsProductos = productos.map((p: any) => Number(p.id))
  // Lecturas independientes de la entrega. No iniciar consultas de detalle en legacy.
  const detallesPendientes = idsProductos.length
    ? perf.tramo('detalles_gestiones_historial', Promise.all([
      admin.from('operacion_producto_baf').select('*').in('producto_operacion_id', idsProductos),
      admin.from('operacion_producto_movil').select('*').in('producto_operacion_id', idsProductos),
      admin.from('gestion_producto_baf').select('*').in('producto_operacion_id', idsProductos),
      admin.from('gestion_producto_movil').select('*,estados_porta(codigo,nombre),estados_bboo(codigo,nombre)').in('producto_operacion_id', idsProductos),
      admin.from('operacion_contexto_comercial').select('*').eq('operacion_id', id).maybeSingle(),
      admin
        .from('historial_producto')
        .select('id,producto_operacion_id,tipo_accion,campo,etiqueta,valor_anterior,valor_nuevo,usuario_id,rol_actor,fecha_hora,observacion')
        .in('producto_operacion_id', idsProductos)
        .order('fecha_hora', { ascending: false })
        .order('id', { ascending: false }),
    ]))
    : null
  // Si falla logística antes del await, evitar un rechazo sin observador.
  void detallesPendientes?.catch(() => {})


  const { data: gestionEntregaActual, error: gestionEntregaError } = await admin
    .from('gestiones_entrega')
    .select('id,codigo_gestion,estado_entrega_id,medio_despacho_chip_id,fecha_lista_entrega,fecha_primera_distribucion,updated_at')
    .eq('operacion_id', id)
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (gestionEntregaError) {
    throw new Error(`No se pudo cargar el estado logístico de la venta: ${gestionEntregaError.message}`)
  }

  let estadoLogisticoActual: any = null
  let medioLogisticoActual: any = null

  if (gestionEntregaActual?.estado_entrega_id) {
    const { data: estadoLogistico, error: estadoLogisticoError } = await admin
      .from('estados_entrega')
      .select('id,codigo,nombre')
      .eq('id', gestionEntregaActual.estado_entrega_id)
      .maybeSingle()

    if (estadoLogisticoError) {
      throw new Error(`No se pudo cargar el estado de la gestión logística: ${estadoLogisticoError.message}`)
    }

    estadoLogisticoActual = estadoLogistico
  }

  // Operaciones íntegramente eSIM: estado virtual sin despacho físico.
  let entregaEsimAutomatica = false
  if (!gestionEntregaActual) {
    const { data: operacionesEsim, error: errorEsim } = await admin.rpc(
      'operaciones_esim_entregadas',
      { p_operacion_ids: [id] }
    )
    if (errorEsim) {
      throw new Error(`No se pudo consultar la entrega automática eSIM: ${errorEsim.message}`)
    }
    entregaEsimAutomatica = (operacionesEsim ?? []).some(
      (fila: any) => String(fila.operacion_id) === String(id)
    )
    if (entregaEsimAutomatica) {
      estadoLogisticoActual = { codigo: 'ENTREGADO', nombre: 'ENTREGADO' }
    }
  }

  if (gestionEntregaActual?.medio_despacho_chip_id) {
    const medioId = gestionEntregaActual.medio_despacho_chip_id
    const medioActivo = mediosDespacho?.find(m => String(m.id) === String(medioId))
    const { data: medioLogistico, error: medioLogisticoError } = medioActivo
      ? { data: medioActivo, error: null }
      : await admin.from('medios_despacho_chip').select('id,nombre').eq('id', medioId).maybeSingle()

    if (medioLogisticoError) {
      throw new Error(`No se pudo cargar el medio de la gestión logística: ${medioLogisticoError.message}`)
    }

    medioLogisticoActual = medioLogistico
  }

  // Comprobante de entrega: consulta de solo lectura.
  // Nunca exponer enlaces de Storage a roles no autorizados.
  let comprobanteEntrega: {
    fecha: string | null
    fotoUrl: string | null
    tieneFoto: boolean
  } | null = null

  const puedeVerComprobante = ['BBOO', 'ADMIN', 'SUPERVISOR'].includes(
    String(profile.rol ?? '')
  )

  if (
    puedeVerComprobante &&
    gestionEntregaActual &&
    String(estadoLogisticoActual?.codigo ?? '').trim().toUpperCase() === 'ENTREGADO'
  ) {
    const { data: ultimoEntregado, error: intentoError } = await admin
      .from('lote_despacho_gestiones')
      .select('id,fecha_resultado')
      .eq('gestion_entrega_id', gestionEntregaActual.id)
      .eq('resultado', 'ENTREGADO')
      .not('fecha_resultado', 'is', null)
      .order('fecha_resultado', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (intentoError) {
      console.error('Error consultando comprobante de entrega:', intentoError)
    }

    if (ultimoEntregado) {
      const { data: evidencia, error: evidenciaError } = await admin
        .from('evidencias_entrega')
        .select('foto_path')
        .eq('intento_id', ultimoEntregado.id)
        .maybeSingle()

      if (evidenciaError) {
        console.error('Error consultando evidencia de entrega:', evidenciaError)
      }

      const fotoPath = evidencia?.foto_path ?? null
      const fotoUrl = fotoPath
        ? `/api/logistica/comprobante?intento_id=${ultimoEntregado.id}`
        : null

      comprobanteEntrega = {
        fecha: ultimoEntregado.fecha_resultado,
        fotoUrl,
        tieneFoto: Boolean(fotoPath),
      }
    }
  }

  // ================================================================
  perf.hito('logistica')
  // NUEVA ARQUITECTURA MULTIPRODUCTO
  // Si la operación posee operacion_productos, esta rama es la fuente de verdad.
  // Las ventas históricas continúan por el flujo legacy de más abajo.
  // ================================================================
  if (detallesPendientes) {
    // La transferencia comprueba tanto la clave de la operación como la legacy.
    const bloqueoLegacyResult = recursoClave !== claveLegacy
      ? await supabase.rpc('obtener_bloqueo_gestion', {
          p_tipo_recurso: 'VENTA',
          p_recurso_clave: claveLegacy,
        })
      : { data: bloqueoActual, error: null }
    const bloqueoImpideTransferencia =
      bloqueoVigente ||
      Boolean(bloqueoLegacyResult.error) ||
      bloqueoLegacyResult.data?.bloqueado === true


    const [
      bafDetalleResult,
      movilDetalleResult,
      bafGestionResult,
      movilGestionResult,
      contextoResult,
      historialProductoResult,
    ] = await detallesPendientes

    for (const resultado of [bafDetalleResult, movilDetalleResult, bafGestionResult, movilGestionResult, contextoResult, historialProductoResult]) {
      if (resultado.error) {
        throw new Error(`No se pudo cargar la gestión multiproducto: ${resultado.error.message}`)
      }
    }

    const bafDetalle = new Map((bafDetalleResult.data ?? []).map((x: any) => [Number(x.producto_operacion_id), x]))
    const movilDetalle = new Map((movilDetalleResult.data ?? []).map((x: any) => [Number(x.producto_operacion_id), x]))
    const bafGestion = new Map((bafGestionResult.data ?? []).map((x: any) => [Number(x.producto_operacion_id), x]))
    const movilGestion = new Map((movilGestionResult.data ?? []).map((x: any) => [Number(x.producto_operacion_id), x]))
    const contexto: any = contextoResult.data ?? null
    const historialProducto = historialProductoResult.data ?? []
    const camposUsuarioHistorial = new Set(['responsable_id', 'bboo_id', 'vendedor_id', 'usuario_id', 'responsable', 'bboo', 'vendedor'])
    const esCampoUsuarioHistorial = (h: any) => camposUsuarioHistorial.has(String(h.campo ?? '').trim().toLowerCase()) || ['responsable', 'bboo', 'vendedor'].includes(String(h.etiqueta ?? '').trim().toLowerCase())
    const esCampoMedioHistorial = (h: any) => String(h.campo ?? '').trim().toLowerCase() === 'medio_despacho_chip_id' || String(h.etiqueta ?? '').trim().toLowerCase() === 'medio de despacho chip'
    const esUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
    const idsActoresHistorial = Array.from(new Set<string>(
      historialProducto.flatMap((h: any) => [h.usuario_id, ...(esCampoUsuarioHistorial(h) ? [h.valor_anterior, h.valor_nuevo] : [])])
        .map((v: unknown) => String(v ?? '').trim().toLowerCase()).filter(esUuid)
    ))
    const idsMediosHistorial = Array.from(new Set<string>(
      historialProducto.filter(esCampoMedioHistorial).flatMap((h: any) => [h.valor_anterior, h.valor_nuevo])
        .map((v: unknown) => String(v ?? '').trim()).filter((v: string) => /^\d+$/.test(v))
    ))
    perf.hito('detalles_gestiones_historial')
    const perfilesDisponibles = perfilesVisualizacion ?? []
    const mediosDisponibles = medioLogisticoActual ? [...(mediosDespacho ?? []), medioLogisticoActual] : mediosDespacho ?? []
    const faltanActores = idsActoresHistorial.filter(id => !perfilesDisponibles.some(p => p.id === id))
    const faltanMedios = idsMediosHistorial.filter(id => !mediosDisponibles.some(m => String(m.id) === id))
    const [perfilesHistorialResult, mediosHistorialResult] = await Promise.all([
      faltanActores.length
        ? admin.from('profiles').select('id,nombre,vendedor').in('id', faltanActores)
        : Promise.resolve({ data: [] as Array<{ id: string; nombre: string | null; vendedor: string | null }>, error: null }),
      faltanMedios.length
        ? admin.from('medios_despacho_chip').select('id,nombre').in('id', faltanMedios)
        : Promise.resolve({ data: [] as Array<{ id: number; nombre: string | null }>, error: null }),
    ])
    if (perfilesHistorialResult.error) console.error('No se pudieron cargar los usuarios del historial', perfilesHistorialResult.error)
    if (mediosHistorialResult.error) console.error('No se pudieron cargar los medios del historial', mediosHistorialResult.error)

    const nombresActorHistorial = new Map<string, string>()
    const nombresUsuarioHistorial = new Map<string, string>()
    for (const perfil of [...perfilesDisponibles, ...(perfilesHistorialResult.data ?? [])]) {
      nombresActorHistorial.set(perfil.id, perfil.nombre?.trim() || perfil.vendedor?.trim() || 'Usuario no disponible')
      nombresUsuarioHistorial.set(perfil.id, perfil.nombre?.trim() || perfil.vendedor?.trim() || 'Usuario no disponible')
    }
    const nombresMedioHistorial = new Map<string, string>()
    for (const medio of [...mediosDisponibles, ...(mediosHistorialResult.data ?? [])]) {
      nombresMedioHistorial.set(String(medio.id), medio.nombre?.trim() || 'Medio no disponible')
    }
    function mostrarValorHistorial(evento: any, valor: unknown) {
      const texto = String(valor ?? '').trim()
      if (esCampoUsuarioHistorial(evento)) {
        if (!texto || texto === '-' || texto === '—') return 'Sin asignar'
        if (esUuid(texto)) return nombresUsuarioHistorial.get(texto.toLowerCase()) || 'Usuario no disponible'
      }
      if (esCampoMedioHistorial(evento)) {
        if (!texto || texto === '-' || texto === '—') return 'Sin asignar'
        if (/^\d+$/.test(texto)) return nombresMedioHistorial.get(texto) || 'Medio no disponible'
      }
      return mostrar(valor)
    }

    const historialPorProducto = new Map<number, any[]>()
    for (const evento of historialProducto) {
      const productoId = Number(evento.producto_operacion_id)
      const eventos = historialPorProducto.get(productoId) ?? []
      eventos.push(evento)
      historialPorProducto.set(productoId, eventos)
    }

    perf.hito('referencias_historial')
    const habilitaciones = new Map<number, any>()
    const productosMoviles = productos.filter((producto: any) =>
      ['PORTA', 'LINEA_NUEVA'].includes(String(producto.tipo_producto))
    )

    const [habilitacionesResult, [transferenciasComerciales, transferenciasBboo, destinosBboo]] = await Promise.all([
      perf.tramo('habilitaciones', Promise.all(
        productosMoviles.map(async (producto: any) => {
          const { data: h, error: hError } = await admin.rpc('evaluar_habilitacion_producto_movil', {
            p_producto_operacion_id: Number(producto.id),
          })
          if (hError) throw new Error(`No se pudo evaluar la habilitación móvil: ${hError.message}`)
          return [Number(producto.id), Array.isArray(h) ? h[0] : h] as const
        })
      )),
      perf.tramo('transferencias', Promise.all([
        admin.from('transferencias_gestion_producto').select('producto_operacion_id,responsable_anterior_id,responsable_nuevo_id').in('producto_operacion_id', idsProductos).order('id'),
        admin.from('transferencias_bboo_producto').select('producto_operacion_id,bboo_anterior_id,bboo_nuevo_id').in('producto_operacion_id', idsProductos).order('id'),
        admin.from('profiles').select('id,nombre,vendedor').eq('rol','BBOO').eq('activo',true),
      ])),
    ])

    for (const [productoId, valor] of habilitacionesResult) {
      habilitaciones.set(productoId, valor)
    }

    const clienteMulti: any = op.cliente
    const domicilioMulti: any = op.domicilio

    // Edición de carga original: separada de la postgestión.
    const esVendedorGestor =
      profile.rol === 'VENDEDOR' &&
      profile.puede_gestionar_ventas === true
    const puedeCorregirCargaOriginal =
      esVendedorGestor || ['ADMIN', 'SUPERVISOR'].includes(profile.rol)

    const validada = (p: any) => ['PORTA', 'LINEA_NUEVA'].includes(p.tipo_producto) &&
      ventaValidada(movilGestion.get(Number(p.id))?.estados_porta)
    const cargaOriginalBloqueadaPorValidacion = productos.some(validada)
    const soloConsulta = esVendedorGestor && productos.every(validada)

    const puedeOfrecerEdicionCarga =
      puedeCorregirCargaOriginal && puedeEditar &&
      (!esVendedorGestor || !cargaOriginalBloqueadaPorValidacion)

    perf.hito('habilitaciones')
    if (transferenciasComerciales.error || transferenciasBboo.error || destinosBboo.error) throw new Error('No se pudieron cargar las reasignaciones')
    const gestoresBboo = (destinosBboo.data ?? []).map(p => ({id: String(p.id), nombre: String(p.nombre || p.vendedor || 'BBOO')}))
    const gestoresTransferencia = (responsables ?? [])
      .filter((responsable: any) => responsable.rol === 'VENDEDOR')
      .map((responsable: any) => ({
        id: String(responsable.id),
        nombre: String(responsable.nombre || responsable.vendedor || 'Vendedor gestor'),
      }))

    const nombreResponsableProducto = (idResponsable: string | null | undefined) => {
      if (!idResponsable) return 'Sin asignar'
      const r = (perfilesVisualizacion ?? []).find((x: any) => x.id === idResponsable)
      return r?.nombre || r?.vendedor || 'Usuario no disponible'
    }

    const nombreBbooProducto = (idBboo: string | null | undefined) => {
      if (!idBboo) return 'Sin BBOO asignado'
      if (idBboo === user.id && profile.rol === 'BBOO') {
        return profile.nombre?.trim() || user.email || 'Usuario BBOO'
      }
      const r = (perfilesVisualizacion ?? []).find((x: any) => x.id === idBboo)
      return r?.nombre || r?.vendedor || 'Usuario BBOO no disponible'
    }

    perf.finalizar()
    return (
      <SesionGestionVenta
        token={puedeEditar ? sesionTokenSolicitado : null}
        recursoClave={recursoClave}
        idOperacion={op.id_operacion}
        liberacionPendiente={query.liberacion === 'pendiente'}
      >
        <AppHeader
          rol={profile.rol}
          usuario={profile.nombre?.trim() || user.email || 'Usuario'}
          actual="GESTION_VENTAS"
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
              <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100">Gestión de Venta</h1>
              <p className="mt-1 break-all text-sm text-gray-500 dark:text-slate-400">Operación: {op.id_operacion}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={`/cotizador?venta=${encodeURIComponent(String(op.id_operacion))}`}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                Armar propuesta
              </a>
              <VolverGestionVentas editando={puedeEditar} />
            </div>
          </div>


          {consultaRellamado && (
            <section className="mb-6 rounded-2xl border-2 border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/35 p-5">
              <div className="mb-4">
                <h2 className="text-lg font-bold text-gray-900 dark:text-slate-100">
                  Rellamado de venta en gestión
                </h2>
                <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">
                  Consulta #{consultaRellamado.id}. Su calificación es independiente
                  del estado comercial de esta venta.
                </p>
              </div>

              <GestionConsultaForm
                consulta={consultaRellamado}
                tipoCodigo="RELLAMADO_VENTA_GESTION"
                estadosConsulta={estadosRellamado}
              />
            </section>
          )}

          {soloConsulta && !puedeEditar ? <p>Venta Validada · Solo consulta</p> : <GestionBloqueoControls
            tipoRecurso="VENTA"
            recursoClave={String(op.id_operacion)}
            idOperacion={op.id_operacion}
            editando={puedeEditar}
            sesionToken={puedeEditar ? sesionTokenSolicitado : null}
            bloqueado={bloqueoVigente}
            bloqueoPropio={bloqueoPropio}
            usuarioBloqueo={usuarioBloqueo}
            bloqueadoDesde={bloqueo?.bloqueado_desde ?? null}
            autoAsignarGestion
            controlarSalida
          />}

          <div className="space-y-5">
            {puedeCorregirCargaOriginal && (
              esVendedorGestor && cargaOriginalBloqueadaPorValidacion ? (
                <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-4 text-sm text-amber-900 dark:text-amber-200">
                  <div className="font-semibold">Edición de datos de la venta bloqueada</div>
                  <div className="mt-1">La venta ya alcanzó Estado Vendedor = Venta Validada. Los datos originales no pueden modificarse.</div>
                </div>
              ) : !puedeEditar ? (
                <div className="rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/35 p-4 text-sm text-blue-900 dark:text-blue-200">
                  <div className="font-semibold">Edición de datos de la venta disponible</div>
                  <div className="mt-1">Primero presioná Gestionar para tomar el bloqueo exclusivo. Luego podrás habilitar por separado la edición de la carga original.</div>
                </div>
              ) : (
                <EditorDatosVenta
                  operacionId={String(op.id_operacion)}
                  sesionToken={sesionTokenSolicitado ?? ''}
                />
              )
            )}
            <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
              <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">Operación</h2>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Campo label="Fecha / Hora" value={fechaArgentina(op.fecha_hora)} />
                <div><Campo label="Vendedor" value={op.vendedor} />{entidadVendedor && <div className="mt-1 text-xs text-gray-500 dark:text-slate-400">Entidad: <span className="font-semibold text-gray-700 dark:text-slate-300">{entidadVendedor}</span></div>}</div>
                <Campo label="Origen del dato" value={op.origen_dato} />
                {String(op.origen_dato || '').toUpperCase() === 'PSR' && (
                  <>
                    <Campo label="ID Mis Referidos" value={op.obs} />
                    <Campo label="Caminante" value={op.caminante} />

                    <div className="sm:col-span-2">
                      <ResolverCaminantePSR
                        operacionId={String(op.id_operacion)}
                        obsActual={op.obs ?? null}
                        caminanteActual={op.caminante ?? null}
                      />
                    </div>
                  </>
                )}
                <Campo label="Cantidad de productos" value={productos.length} />
              </div>
            </section>

            {estadoLogisticoActual && (gestionEntregaActual || entregaEsimAutomatica) && (
              <section className={`rounded-2xl border p-5 ${clasesEstadoLogistico(estadoLogisticoActual.codigo)}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wide opacity-70">
                      Estado logístico
                    </div>
                    <div className="mt-1 text-xl font-bold">
                      {etiquetaEstadoLogistico(estadoLogisticoActual.codigo)}
                    </div>
                  </div>

                  <div className="text-right text-sm">
                    {entregaEsimAutomatica ? (

                      <div className="font-semibold">eSIM · sin despacho físico</div>

                    ) : (

                      <>

                        <div className="font-semibold">{gestionEntregaActual?.codigo_gestion}</div>

                        <div className="mt-1 opacity-80">Medio: {medioLogisticoActual?.nombre ?? '-'}</div>

                      </>

                    )}
                  </div>
                </div>
              {comprobanteEntrega && (
                  <ComprobanteEntregaVenta {...comprobanteEntrega} />
                )}
              </section>
            )}

            <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
              <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">Cliente</h2>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Campo label="Apellido y Nombre" value={[clienteMulti?.apellido, clienteMulti?.nombre].filter(Boolean).join(', ')} />
                <Campo label="Documento" value={`${clienteMulti?.tipo_documento ? `${clienteMulti.tipo_documento} ` : ''}${clienteMulti?.dni || ''}`} />
                <Campo label="Fecha de nacimiento" value={fechaSimple(clienteMulti?.fecha_nacimiento)} />
                <Campo label="Correo electrónico" value={clienteMulti?.email} />
                <Campo label="Teléfono" value={clienteMulti?.telefono} />
                <Campo label="Teléfono alternativo" value={clienteMulti?.telefono_alternativo} />
              </div>
            </section>

            <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
              <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">Domicilio</h2>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Campo label="Calle / Número" value={domicilioMulti?.calle_nro} />
                <Campo label="Piso / Dpto" value={[domicilioMulti?.piso, domicilioMulti?.dpto].filter(Boolean).join(' / ')} />
                <Campo label="Entre calles" value={domicilioMulti?.entre_calles} />
                <Campo label="Barrio" value={domicilioMulti?.barrio} />
                <Campo label="Localidad" value={domicilioMulti?.localidad} />
                <Campo label="Coordenadas" value={domicilioMulti?.coordenadas} />
                <Campo label="Datos extras" value={domicilioMulti?.datos_extras} ancho />
              </div>
            </section>

            {contexto?.es_conexion_full === true && (
              <section className="rounded-2xl border border-red-200 dark:border-red-800 bg-red-50/40 dark:bg-red-950/40 p-5">
                <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">Conexión Full</h2>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <Campo label="Modalidad" value={contexto.modalidad_conexion_full} />
                  <Campo label="Servicios convergentes" value={contexto.cantidad_servicios} />
                  <Campo label="Referencia habilitante" value={contexto.tipo_referencia_habilitante} />
                  <Campo label="Referencia" value={contexto.referencia_habilitante} />
                  <Campo label="Descuento convergencia" value={contexto.descuento_convergencia != null ? `$ ${Number(contexto.descuento_convergencia).toLocaleString('es-AR')}` : '-'} />
                </div>
              </section>
            )}

            <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-slate-100">Servicios contratados</h2>
                <span className="text-xs text-gray-500 dark:text-slate-400">Cada producto conserva su propia gestión y Responsable.</span>
              </div>

              <div className="space-y-5">
                {[...productos].sort((a: any, b: any) => {
                  if (a.tipo_producto === 'BAF' && b.tipo_producto !== 'BAF') return -1
                  if (b.tipo_producto === 'BAF' && a.tipo_producto !== 'BAF') return 1
                  return Number(a.orden ?? 0) - Number(b.orden ?? 0)
                }).map((producto: any) => {
                  const productoId = Number(producto.id)
                  const esBaf = producto.tipo_producto === 'BAF'
                  const esLineaNueva = producto.tipo_producto === 'LINEA_NUEVA'
                  const detalle: any = esBaf ? bafDetalle.get(productoId) : movilDetalle.get(productoId)
                  const gestion: any = esBaf ? bafGestion.get(productoId) : movilGestion.get(productoId)
                  const habilitacion: any = esBaf ? { habilitado: true, motivo: 'GESTION_BAF' } : habilitaciones.get(productoId)
                  const habilitado = esBaf || habilitacion?.habilitado === true

                  const productoVentaValidada = validada(producto)
                  const esBbooMovil = profile.rol === 'BBOO' && ['PORTA', 'LINEA_NUEVA'].includes(producto.tipo_producto)
                  const pinFinal = esBbooMovil && pinCerrado(gestion?.estados_porta, gestion?.estados_bboo)

                  const bbooBloqueadoPorValidacion =
                    profile.rol === 'BBOO' &&
                    producto.tipo_producto === 'PORTA' &&
                    !productoVentaValidada

                  const responsableActual = producto.responsable_id ?? gestion?.responsable_id ?? null
                  const historialComercial = (transferenciasComerciales.data ?? []).filter(t => Number(t.producto_operacion_id) === productoId)
                  const historialBboo = (transferenciasBboo.data ?? []).filter(t => Number(t.producto_operacion_id) === productoId)
                  const bbooActual = gestion?.bboo_id ?? null
                  const puedeTransferirBboo = !esBaf && !bloqueoImpideTransferencia && Boolean(bbooActual) && (['ADMIN','SUPERVISOR'].includes(String(profile.rol)) || (profile.rol === 'BBOO' && bbooActual === user.id)) && ![1,5,19,21].includes(Number(gestion?.estado_bboo_id))
                  const estadoComercialFinal = esBaf
                    ? [1, 2].includes(Number(gestion?.estado_baf_id))
                    : [23, 26].includes(Number(gestion?.estado_porta_id))
                  const puedeEditarProducto =
                    puedeEditar &&
                    habilitado &&
                    !(esVendedorGestor && productoVentaValidada) &&
                    !bbooBloqueadoPorValidacion &&
                    (profile.rol !== 'BBOO' || !bbooActual || bbooActual === user.id) &&
                    (
                      profile.rol !== 'VENDEDOR' ||
                      (esVendedorGestor && (!estadoComercialFinal || responsableActual === user.id))
                    )

                  const soloPin = esBbooMovil && puedeEditar && habilitado && !pinFinal && !puedeEditarProducto
                  const estadoBafProducto = esBaf
                    ? (estadosBaf ?? []).find(
                        (estado: any) => Number(estado.id) === Number(gestion?.estado_baf_id)
                      )
                    : null
                  const estadoBafCerrado = ['CARGADO', 'FINALIZADA', 'FINALIZADO', 'CANCELADA', 'CANCELADO']
                    .some((estado) =>
                      [estadoBafProducto?.codigo, estadoBafProducto?.nombre]
                        .some((valor) => String(valor ?? '').trim().toUpperCase().replaceAll('_', ' ') === estado)
                    )
                  const puedeTransferirProducto =
                    !bloqueoImpideTransferencia &&
                    Boolean(responsableActual) &&
                    (
                      ['ADMIN', 'SUPERVISOR'].includes(String(profile.rol)) ||
                      (esVendedorGestor && responsableActual === user.id)
                    ) &&
                    !(esBaf ? estadoBafCerrado : estadoComercialFinal)

                  return (
                    <div key={productoId} className="overflow-hidden rounded-2xl border border-gray-200 dark:border-slate-700 bg-gray-50/40 dark:bg-slate-900/60">
                      <div className="border-b border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap gap-2">
                              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${esBaf ? 'bg-gray-900 text-white' : esLineaNueva ? 'bg-green-600 text-white' : 'bg-blue-600 text-white'}`}>
                                {esBaf ? 'BAF' : esLineaNueva ? 'LÍNEA NUEVA' : 'PORTA'}
                              </span>
                              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${habilitado ? 'bg-green-100 dark:bg-green-950/50 text-green-800 dark:text-green-200' : 'bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'}`}>
                                {habilitado ? 'Habilitado' : 'Pendiente de habilitación'}
                              </span>
                            </div>
                            <h3 className="mt-3 text-lg font-semibold text-gray-900 dark:text-slate-100">{producto.producto_snapshot}</h3>
                            <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">Plan: {producto.plan_snapshot || '-'}</p>
                          </div>
                          <div className="text-right text-xs text-gray-500 dark:text-slate-400">
                            <div>Producto #{productoId}</div>
                            <div className="mt-1">Responsable Origen: <span className="font-semibold">{nombreResponsableProducto(historialComercial[0]?.responsable_anterior_id ?? responsableActual)}</span></div>
                            <div>Responsable Reasignado: <span className="font-semibold">{historialComercial.length ? nombreResponsableProducto(historialComercial[historialComercial.length - 1].responsable_nuevo_id) : "Sin reasignación"}</span></div>
                            {puedeEditarProducto && (
                              (esVendedorGestor && responsableActual === user.id) ||
                              (profile.rol === 'BBOO' && !esBaf && gestion?.bboo_id === user.id)
                            ) && <AgendarSeguimiento productoId={productoId} />}
                            {puedeTransferirProducto && (
                              <TransferirGestionProducto
                                productoOperacionId={productoId}
                                idOperacion={String(op.id_operacion)}
                                recursoClave={String(op.id_operacion)}
                                sesionToken={puedeEditar ? sesionTokenSolicitado : null}
                                responsableActualId={String(responsableActual)}
                                gestores={gestoresTransferencia}
                              />
                            )}
                            {!esBaf && (
                              <div className="mt-1">
                                BBOO Origen: <span className="font-semibold">{nombreBbooProducto(historialBboo[0]?.bboo_anterior_id ?? bbooActual)}</span>
                                <div>BBOO Reasignado: <span className="font-semibold">{historialBboo.length ? nombreBbooProducto(historialBboo[historialBboo.length - 1].bboo_nuevo_id) : "Sin reasignación"}</span></div>
                                {puedeTransferirBboo && <TransferirGestionProducto circuito="BBOO" productoOperacionId={productoId} idOperacion={String(op.id_operacion)} recursoClave={String(op.id_operacion)} sesionToken={puedeEditar ? sesionTokenSolicitado : null} responsableActualId={String(bbooActual)} gestores={gestoresBboo} />}
                              </div>
                            )}
                          </div>
                        </div>

                        {!esBaf && detalle?.es_fwa === true && (
                          <div className="mt-4 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-4">
                            <div className="mb-3 text-sm font-bold text-amber-900 dark:text-amber-200">FWA 5G · Módem obligatorio</div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                              <Campo
                                label="Precio Módem FWA"
                                value={detalle?.precio_modem_snapshot != null ? `$ ${Number(detalle.precio_modem_snapshot).toLocaleString('es-AR')}` : '-'}
                              />
                              <Campo
                                label="Pago Módem FWA"
                                value={
                                  detalle?.forma_pago_modem === 'CONTRA_FACTURA'
                                    ? 'Contra Factura'
                                    : detalle?.forma_pago_modem === 'EFECTIVO'
                                      ? 'Efectivo'
                                      : detalle?.forma_pago_modem === 'TARJETA'
                                        ? 'Tarjeta del Cliente'
                                        : '-'
                                }
                              />
                              <Campo label="Cuotas Módem" value={detalle?.cuotas_modem} />
                            </div>
                          </div>
                        )}

                        {!esBaf && !habilitado && (
                          <div className="mt-4 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-4 text-sm text-amber-900 dark:text-amber-200">
                            <div className="font-semibold">Gestión móvil bloqueada</div>
                            <div className="mt-1">{habilitacion?.motivo === 'BAF_NUEVO_PENDIENTE_OT' ? 'Falta una Orden de Trabajo BAF válida de exactamente 8 dígitos.' : habilitacion?.motivo || 'El producto todavía no está habilitado.'}</div>
                            <div className="mt-1 text-xs">Motivo técnico: {habilitacion?.motivo || '-'}</div>
                          </div>
                        )}

                        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                          {esBaf ? (
                            <>
                              <Campo label="Modalidad" value={detalle?.modalidad_plan} />
                              <Campo label="TV" value={detalle?.tv} />
                              <Campo label="Cantidad DECOS" value={detalle?.cantidad_decos} />
                              <Campo label="Horario / Observaciones" value={detalle?.horario_contacto} ancho />
                            </>
                          ) : (
                            <>
                              <Campo label="NIM / Línea" value={detalle?.nim || detalle?.numero_linea} />
                              {producto.tipo_producto==='PORTA' && <Campo label="Línea Titular" value={detalle?.linea_titular === true ? 'SI' : 'NO'} />}
                              <Campo label="Compañía actual" value={producto.tipo_producto === 'LINEA_NUEVA' ? lineaNueva.compania_actual : detalle?.compania_actual} />
                              <Campo label="PRE / POS" value={producto.tipo_producto === 'LINEA_NUEVA' ? lineaNueva.modalidad_actual : detalle?.modalidad_actual} />
                              <Campo label="Tipo SIM" value={detalle?.tipo_sim} />
                            </>
                          )}
                        </div>
                      </div>

                      <GestionProductoForm
                        formKey={`${productoId}-${gestion?.updated_at ?? 'sin-gestion'}`}
                        action={guardarGestionProducto}
                        className="p-5"
                      >
                        <input type="hidden" name="id_operacion" value={op.id_operacion} />
                        <input type="hidden" name="producto_operacion_id" value={productoId} />
                        <input type="hidden" name="tipo_producto" value={producto.tipo_producto} />
                        <input type="hidden" name="recurso_clave" value={String(op.id_operacion)} />
                        <input type="hidden" name="sesion_token" value={sesionTokenSolicitado ?? ''} />

                        {bbooBloqueadoPorValidacion && (
                          <div className="mb-4 rounded-lg bg-red-600 px-4 py-3 text-sm font-semibold text-white">
                            La Portabilidad debe estar en Venta Validada para gestionar otros campos BBOO.
                          </div>
                        )}

                        {esBbooMovil && <MovimientoBboo />}
                        {soloPin && <PinIndependiente valor={gestion?.pin_lnva_nro} />}
                        <fieldset disabled={!puedeEditarProducto}>
                          <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2">
                            <div>
                              {profile.rol === 'BBOO' && !esBaf ? (
                                <>
                                  <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">BBOO asignado</div>
                                  <div className="mt-1 text-sm font-semibold text-gray-800 dark:text-slate-200">
                                    {nombreBbooProducto(gestion?.bboo_id)}
                                  </div>
                                  <div className="mt-2 text-xs text-gray-500 dark:text-slate-400">
                                    Responsable comercial: <span className="font-semibold text-gray-700 dark:text-slate-300">{nombreResponsableProducto(responsableActual)}</span>
                                  </div>
{entidadPerfil(responsableActual) && <div className="mt-1 text-xs text-gray-500 dark:text-slate-400">Entidad: <span className="font-semibold text-gray-700 dark:text-slate-300">{entidadPerfil(responsableActual)}</span></div>}
                                </>
                              ) : (
                                <>
                                  <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Responsable</div>
                                  <div className="mt-1 text-sm font-semibold text-gray-800 dark:text-slate-200">
                                    {nombreResponsableProducto(responsableActual)}
                                  </div>
{entidadPerfil(responsableActual) && <div className="mt-1 text-xs text-gray-500 dark:text-slate-400">Entidad: <span className="font-semibold text-gray-700 dark:text-slate-300">{entidadPerfil(responsableActual)}</span></div>}

                                </>
                              )}
                            </div>
                            <div>
                              <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Vendedor</div>
                              <div className="mt-1 break-words text-sm font-semibold text-gray-800 dark:text-slate-200">
                                {op.vendedor?.trim() || "Sin vendedor"}
                              </div>
{entidadVendedor && <div className="mt-1 text-xs text-gray-500 dark:text-slate-400">Entidad: <span className="font-semibold text-gray-700 dark:text-slate-300">{entidadVendedor}</span></div>}
                            </div>
                          </div>

                          {esBaf ? (
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Estado BAF</label><select name="estado_baf_id" defaultValue={gestion?.estado_baf_id ?? ''} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100"><option value="">Sin estado</option>{(estadosBaf ?? []).map((e: any) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></div>
                              <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Fecha Gestión</label><div className="min-h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-gray-200 dark:bg-slate-700 px-3 py-2 text-sm font-medium text-gray-800 dark:text-slate-200 cursor-not-allowed">{fechaArgentina(gestion?.fecha_gestion ?? null)}</div></div>
                              <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">SDS</label><GestionInputValidado name="sds" tipo="SDS" defaultValue={gestion?.sds ?? ''} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100" /></div>
                              <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Orden Trabajo</label><GestionInputValidado name="orden_trabajo" tipo="OT" defaultValue={gestion?.orden_trabajo ?? ''} placeholder="8 dígitos" className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100" /><p className="mt-1 text-xs text-gray-500 dark:text-slate-400">En Conexión Full con BAF nuevo, esta OT habilita automáticamente PORTA/LN.</p></div>
                              <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Observaciones</label><input name="linea_fija" defaultValue={gestion?.linea_fija ?? ''} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100" /></div>
                              <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">CIA Celular</label><select name="cia_celular" defaultValue={gestion?.cia_celular ?? ''} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100"><option value="">Seleccionar compañía</option><option>CLARO</option><option>PERSONAL</option><option>MOVISTAR</option><option>TUENTI</option></select></div>
                              <input type="hidden" name="fecha_instalacion_original" value={gestion?.fecha_instalacion ?? ''} />
                              <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Fecha Instalación</label><input type="date" name="fecha_instalacion_fecha" defaultValue={partesFechaInstalacion(gestion?.fecha_instalacion).fecha} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100" /></div>
                              <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Turno</label><select name="fecha_instalacion_turno" defaultValue={partesFechaInstalacion(gestion?.fecha_instalacion).turno} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100"><option value="">Seleccionar turno</option><option value="Turno Mañana">Turno Mañana</option><option value="Turno Tarde">Turno Tarde</option></select></div>
                              <div className="sm:col-span-2"><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Motivo Estado</label><textarea name="motivo_estado" defaultValue={gestion?.motivo_estado ?? ''} rows={3} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100" /></div>
                              <div className="sm:col-span-2 mt-2 border-t border-gray-200 dark:border-slate-700 pt-4">
                                <div className="mb-3">
                                  <div className="text-sm font-semibold text-gray-900 dark:text-slate-100">Información Claro · Reporte de Fija</div>
                                  <div className="mt-0.5 text-xs text-gray-500 dark:text-slate-400">Datos informados por Claro. Se actualizan desde el Reporte de Fija y no son editables desde Gestión de Ventas.</div>
                                </div>
                                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                  <div>
                                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Estado Claro</label>
                                    <div className="min-h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-gray-200 dark:bg-slate-700 px-3 py-2 text-sm font-medium text-gray-800 dark:text-slate-200 cursor-not-allowed">{mostrar(gestion?.estado_claro)}</div>
                                  </div>
                                  <div>
                                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Motivo Cierre</label>
                                    <div className="min-h-10 w-full rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-800 px-3 py-2 text-sm text-gray-700 dark:text-slate-300">{mostrar(gestion?.motivo_cierre)}</div>
                                  </div>
                                  <div>
                                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Fecha Cierre</label>
                                    <div className="min-h-10 w-full rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-800 px-3 py-2 text-sm text-gray-700 dark:text-slate-300">{fechaSimple(gestion?.fecha_cierre ?? null)}</div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Estado Vendedor</label><select name="estado_porta_id" defaultValue={gestion?.estado_porta_id ?? ''} disabled={profile.rol === 'BBOO'} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100"><option value="">Sin estado</option>{(estadosPorta ?? []).map((e: any) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></div>
                              <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Estado BBOO</label><select name="estado_bboo_id" defaultValue={gestion?.estado_bboo_id ?? ''} disabled={profile.rol === 'VENDEDOR'} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100"><option value="">Sin estado</option>{(estadosBboo ?? []).map((e: any) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></div>
                              <input type="hidden" name="bboo_id" value={gestion?.bboo_id ?? ''} />
                              <div>
                                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Fecha Carga STL</label>
                                <div className="rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-800 px-3 py-2 text-sm text-gray-700 dark:text-slate-300">
                                  {fechaArgentina(gestion?.fecha_carga_stl ?? null)}
                                </div>
                                <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Automática al establecer Estado BBOO = CARGADO STL.</p>
                              </div>
                              <div>
                                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Fecha PORTA</label>
                                <div className="rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-800 px-3 py-2 text-sm text-gray-700 dark:text-slate-300">
                                  {fechaArgentina(gestion?.fecha_porta ?? null)}
                                </div>
                                <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Automática al establecer Estado BBOO = ACTIVA NRO PORTADO.</p>
                              </div>
                              <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">SIM</label><SimDespacho
                      medioInicial={mediosDespacho?.find(m => String(m.id) === String(gestion?.medio_despacho_chip_id))?.nombre}
                      esEsim={String(detalle?.tipo_sim ?? '').toUpperCase() === 'ESIM' || gestion?.sim === 'ESIM'}
                    ><GestionInputValidado name="sim" tipo="SIM" esEsim={String(detalle?.tipo_sim ?? '').trim().toUpperCase() === 'ESIM'} defaultValue={gestion?.sim ?? ''} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100" /></SimDespacho></div>
                              <div>
                                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Plan</label>
                                  {(() => {
                                    const esFwa = detalle?.es_fwa === true
                                    const guardado = String(gestion?.plan_cargado || producto.plan_snapshot || '').trim()
                                    const actual = esFwa && guardado.toUpperCase() === 'FWA 5G'
                                      ? 'FWA 5G 400G'
                                      : guardado
                                    const activos = Array.from(new Set(
                                      (planesPorta ?? [])
                                        .map((p: any) => String(p.nombre ?? '').trim())
                                        .filter(Boolean)
                                        .filter((nombre: string) => !esFwa || nombre.toUpperCase() === 'FWA 5G 400G')
                                    ))
                                    const opciones = actual && !activos.includes(actual)
                                      ? [actual, ...activos]
                                      : activos
                                    return (
                                      <select name="plan_cargado" defaultValue={actual} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100">
                                        <option value="">Seleccionar plan</option>
                                        {opciones.map((nombre: string) => <option key={nombre} value={nombre}>{nombre}</option>)}
                                      </select>
                                    )
                                  })()}
                                </div>
                              <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">SDS</label><GestionInputValidado name="sds" tipo="SDS" defaultValue={gestion?.sds ?? ''} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100" /></div>
                              {!soloPin && <div><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">PIN / LNVA NRO</label><input readOnly={pinFinal} name="pin_lnva_nro" defaultValue={gestion?.pin_lnva_nro ?? ''} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100" /></div>}
                              <GestionLogisticaChip
                                medios={(mediosDespacho ?? []).map((m:any)=>({id:Number(m.id),nombre:String(m.nombre??'')}))}
                                esEsim={String(detalle?.tipo_sim ?? '').trim().toUpperCase() === 'ESIM' || String(gestion?.sim ?? '').trim().toUpperCase() === 'ESIM'}
                                medioInicial={gestion?.medio_despacho_chip_id ?? null}
                                seguimientoInicial={gestion?.numero_seguimiento ?? null}
                                estadoLogistico={
                                  gestionEntregaActual &&
                                  estadoLogisticoActual &&
                                  ['CADETERIA', 'LUCOM TERRENO'].includes(
                                    String(medioLogisticoActual?.nombre ?? '')
                                      .normalize('NFD')
                                      .replace(/[\u0300-\u036f]/g, '')
                                      .trim()
                                      .toUpperCase()
                                  )
                                    ? String(estadoLogisticoActual.codigo ?? '')
                                    : null
                                }
                                idEnvio={gestion?.id_envio ?? null}
                                legajoEnviado={gestion?.legajo_enviado === true}
                                fechaLegajoEnviado={gestion?.fecha_legajo_enviado ?? null}
                                esBboo={profile.rol === 'BBOO'}
                                puedeEditar={puedeEditarProducto}
                              />
                              <div className="sm:col-span-2"><label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Observaciones gestión</label><textarea name="observaciones_gestion" defaultValue={gestion?.observaciones_gestion ?? ''} rows={3} className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100 opacity-100 disabled:bg-gray-100 dark:disabled:bg-slate-900 disabled:text-gray-700 dark:disabled:text-slate-400 disabled:opacity-100" /></div>
                            </div>
                          )}

                          <div className="mt-5 flex justify-end">
                            <button type="submit" className="rounded-lg bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-gray-300 dark:disabled:bg-slate-600">Guardar {esBaf ? 'BAF' : esLineaNueva ? 'Línea Nueva' : 'PORTA'}</button>
                          </div>
                        </fieldset>
                      </GestionProductoForm>

                      {!esBaf && (
                        <DocumentacionDni
                          productoOperacionId={productoId}
                          puedeSubir={true}
                        />
                      )}

                      <div className="border-t border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
                        <details>
                          <summary className="cursor-pointer select-none text-sm font-semibold text-gray-900 dark:text-slate-100">
                            Historial / Auditoría ({(historialPorProducto.get(productoId) ?? []).length})
                          </summary>
                          <div className="mt-4 space-y-3">
                            {(historialPorProducto.get(productoId) ?? []).length === 0 ? (
                              <p className="text-sm text-gray-500 dark:text-slate-400">Todavía no hay cambios auditados para este producto.</p>
                            ) : (
                              (historialPorProducto.get(productoId) ?? []).map((evento: any) => (
                                <div key={evento.id} className="rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-950 p-3">
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div>
                                      <div className="text-sm font-semibold text-gray-900 dark:text-slate-100">{evento.etiqueta || evento.campo || evento.tipo_accion}</div>
                                      <div className="mt-1 text-sm text-gray-700 dark:text-slate-300">
                                        <span className="font-medium">{mostrarValorHistorial(evento, evento.valor_anterior)}</span>
                                        <span className="mx-2 text-gray-400 dark:text-slate-400">→</span>
                                        <span className="font-medium">{mostrarValorHistorial(evento, evento.valor_nuevo)}</span>
                                      </div>
                                    </div>
                                    <div className="text-right text-xs text-gray-500 dark:text-slate-400">
                                      <div>{fechaArgentina(evento.fecha_hora)}</div>
                                      <div className="mt-1">
                                        {nombresActorHistorial.get(String(evento.usuario_id)) || 'Usuario no disponible'}
                                        {evento.rol_actor ? ` · ${evento.rol_actor}` : ''}
                                      </div>
                                    </div>
                                  </div>
                                  {evento.observacion && (
                                    <div className="mt-2 whitespace-pre-wrap text-xs text-gray-600 dark:text-slate-300">{evento.observacion}</div>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        </details>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          </div>
        </div>
      </SesionGestionVenta>
    )
  }

  // Para el Vendedor Gestor no dependemos de los joins embebidos de PostgREST:
  // primero autorizamos la operación con su sesión y luego leemos directamente,
  // del lado servidor, las tablas relacionadas con el cliente admin.
  const [
    clienteResultado,
    domicilioResultado,
    bafResultado,
    portaResultado,
  ] = await Promise.all([
    op.cliente_id
      ? admin
          .from('clientes')
          .select(`
            dni,
            tipo_documento,
            nombre,
            apellido,
            fecha_nacimiento,
            email,
            telefono,
            telefono_alternativo
          `)
          .eq('id', op.cliente_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    op.domicilio_id
      ? admin
          .from('domicilios')
          .select(`
            calle_nro,
            piso,
            dpto,
            entre_calles,
            barrio,
            localidad,
            coordenadas,
            datos_extras
          `)
          .eq('id', op.domicilio_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    op.tipo === 'BAF'
      ? admin
          .from('operaciones_baf')
          .select(`
            tipo_domicilio,
            plan,
            tv,
            cantidad_decos,
            zona,
            horario_contacto,
            convergente,
            linea_convergente,
            modalidad_plan
          `)
          .eq('operacion_id', op.id_operacion)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    op.tipo === 'PORTA'
      ? admin
          .from('operaciones_porta')
          .select(`
            nim,
            es_linea_nueva,
            gigas_acordados,
            tipo_sim,
            compania_actual,
            prepago_pospago,
            observaciones,
            numero_linea
          `)
          .eq('operacion_id', op.id_operacion)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])

  if (clienteResultado.error) {
    throw new Error(`No se pudo cargar el Cliente: ${clienteResultado.error.message}`)
  }

  if (domicilioResultado.error) {
    throw new Error(`No se pudo cargar el Domicilio: ${domicilioResultado.error.message}`)
  }

  if (bafResultado.error) {
    throw new Error(`No se pudieron cargar los datos BAF: ${bafResultado.error.message}`)
  }

  if (portaResultado.error) {
    throw new Error(`No se pudieron cargar los datos PORTA/Línea Nueva: ${portaResultado.error.message}`)
  }

  const cliente = clienteResultado.data ?? op.cliente
  const domicilio = domicilioResultado.data ?? op.domicilio
  const baf = bafResultado.data ?? op.operaciones_baf
  const porta = portaResultado.data ?? op.operaciones_porta
  const gestionBaf = op.gestion_baf
  const gestionPorta = op.gestion_porta

  let bbooActualGestion: any = null
  if (gestionPorta?.bboo_id) {
    const { data: perfilBbooActual, error: perfilBbooActualError } = await admin
      .from('profiles')
      .select('id, nombre, vendedor, rol, activo')
      .eq('id', gestionPorta.bboo_id)
      .maybeSingle()

    if (perfilBbooActualError) {
      throw new Error(`No se pudo cargar el BBOO actual: ${perfilBbooActualError.message}`)
    }

    bbooActualGestion = perfilBbooActual
  }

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

  const estadoVendedorActual = (estadosPorta ?? []).find(
    (estado: any) => Number(estado.id) === Number(gestionPorta?.estado_porta_id)
  )

  const portaVentaValidada = ventaValidada(estadoVendedorActual ?? gestionPorta?.estados_porta)
  const soloConsulta = esPorta && profile.rol === 'VENDEDOR' && portaVentaValidada
  const pinFinal = profile.rol === 'BBOO' && pinCerrado(estadoVendedorActual ?? gestionPorta?.estados_porta,
    estadosBboo?.find(e => Number(e.id) === Number(gestionPorta?.estado_bboo_id)) ?? gestionPorta?.estados_bboo)

  // Para PORTA, BBOO solo puede comenzar su gestión una vez que
  // Estado Vendedor haya alcanzado VENTA VALIDADA.
  // Línea Nueva conserva el comportamiento actual.
  const bbooHabilitadoPorValidacion =
    !esPorta || porta?.es_linea_nueva === true || portaVentaValidada

  const bbooRestringido = profile.rol === 'BBOO' &&
    (!bbooHabilitadoPorValidacion || (gestionPorta?.bboo_id && gestionPorta.bboo_id !== user.id))
  const soloPin = puedeEditar && bbooRestringido && !pinFinal
  const puedeEditarEstadoBboo =
    puedeEditar &&
    bbooHabilitadoPorValidacion &&
    (profile.rol === 'ADMIN' || profile.rol === 'SUPERVISOR' || profile.rol === 'BBOO')


  // Líneas móviles hermanas del mismo grupo.
  // Se cargan en dos pasos para no depender de joins embebidos afectados por RLS.
  let lineasGrupo: any[] = []

  if (esPorta && op.grupo_operacion) {
    const { data: operacionesGrupo, error: operacionesGrupoError } = await admin
      .from('operaciones')
      .select('id_operacion')
      .eq('grupo_operacion', op.grupo_operacion)
      .eq('tipo', 'PORTA')

    if (operacionesGrupoError) {
      throw new Error(
        `No se pudieron cargar las líneas del grupo: ${operacionesGrupoError.message}`
      )
    }

    const idsGrupo = (operacionesGrupo ?? []).map(
      (item: any) => item.id_operacion
    )

    if (idsGrupo.length > 0) {
      const { data: detallesGrupo, error: detallesGrupoError } = await admin
        .from('operaciones_porta')
        .select(`
          operacion_id,
          numero_linea,
          nim,
          es_linea_nueva,
          tipo_sim
        `)
        .in('operacion_id', idsGrupo)

      if (detallesGrupoError) {
        throw new Error(
          `No se pudieron cargar los datos de las líneas: ${detallesGrupoError.message}`
        )
      }

      lineasGrupo = (detallesGrupo ?? [])
        .map((item: any) => ({
          id_operacion: item.operacion_id,
          numero_linea: item.numero_linea,
          nim: item.nim,
          es_linea_nueva: item.es_linea_nueva,
          tipo_sim: item.tipo_sim,
        }))
        .sort(
          (a: any, b: any) =>
            Number(a.numero_linea ?? 0) - Number(b.numero_linea ?? 0)
        )
    }
  }

  const responsableActualId =
    esBaf ? gestionBaf?.responsable_id : gestionPorta?.responsable_id

  const responsableActual = (perfilesVisualizacion ?? []).find(
    (responsable: any) => responsable.id === responsableActualId
  )

  perf.finalizar()
  return (
    <SesionGestionVenta
      token={puedeEditar ? sesionTokenSolicitado : null}
      recursoClave={recursoClave}
      idOperacion={op.id_operacion}
      liberacionPendiente={query.liberacion === 'pendiente'}
    >
      <AppHeader
        rol={profile.rol}
        usuario={profile.nombre?.trim() || user.email || 'Usuario'}
        actual="GESTION_VENTAS"
        puedeGestionarVentas={profile.puede_gestionar_ventas === true}
      />
      <div className="pgl-contenedor mx-auto max-w-6xl p-4 sm:p-8">

        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="mb-2">
              <span className="rounded-full bg-gray-100 dark:bg-slate-800 px-3 py-1 text-xs font-semibold text-gray-700 dark:text-slate-300">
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

          <div className="flex flex-wrap items-center gap-3">
            <a
              href={`/cotizador?venta=${encodeURIComponent(String(op.id_operacion))}`}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
            >
              Armar propuesta
            </a>
            <VolverGestionVentas editando={puedeEditar} />
          </div>
        </div>

        {consultaRellamado && (
          <section className="mb-6 rounded-2xl border-2 border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/35 p-5">
            <div className="mb-4">
              <h2 className="text-lg font-bold text-gray-900 dark:text-slate-100">
                Rellamado de venta en gestión
              </h2>
              <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">
                Consulta #{consultaRellamado.id}. Su calificación es independiente
                del estado comercial de esta venta.
              </p>
            </div>

            <GestionConsultaForm
              consulta={consultaRellamado}
              tipoCodigo="RELLAMADO_VENTA_GESTION"
              estadosConsulta={estadosRellamado}
            />
          </section>
        )}

        {soloConsulta && !puedeEditar ? <p>Venta Validada · Solo consulta</p> : <GestionBloqueoControls
          tipoRecurso="VENTA"
          recursoClave={recursoClave}
          idOperacion={op.id_operacion}
          editando={puedeEditar}
          sesionToken={puedeEditar ? sesionTokenSolicitado : null}
          bloqueado={bloqueoVigente}
          bloqueoPropio={bloqueoPropio}
          usuarioBloqueo={usuarioBloqueo}
          bloqueadoDesde={bloqueo?.bloqueado_desde ?? null}
          autoAsignarGestion
          controlarSalida
        />}

        <div className="space-y-5">
            <div className="rounded-2xl border border-red-100 dark:border-red-800 bg-red-50/40 dark:bg-red-950/40 p-5">
              {profile.rol === 'BBOO' && esPorta ? (
                <>
                  <h2 className="text-lg font-semibold text-gray-900 dark:text-slate-100">BBOO asignado</h2>
                  <div className="mt-3 text-sm text-gray-700 dark:text-slate-300">
                    BBOO actual:{' '}
                    <span className="font-semibold">
                      {bbooActualGestion?.vendedor ||
                        bbooActualGestion?.nombre ||
                        (gestionPorta?.bboo_id ? 'Usuario no disponible' : 'Sin BBOO asignado')}
                    </span>
                  </div>
                  <div className="mt-2 text-xs text-gray-500 dark:text-slate-400">
                    Responsable comercial:{' '}
                    <span className="font-semibold text-gray-700 dark:text-slate-300">
                      {responsableActual?.vendedor ||
                        responsableActual?.nombre ||
                        (responsableActualId ? 'Usuario no disponible' : 'Sin asignar')}
                    </span>
                  </div>
{entidadPerfil(responsableActualId) && <div className="mt-1 text-xs text-gray-500 dark:text-slate-400">Entidad: <span className="font-semibold text-gray-700 dark:text-slate-300">{entidadPerfil(responsableActualId)}</span></div>}
                </>
              ) : (
                <>
                  <h2 className="text-lg font-semibold text-gray-900 dark:text-slate-100">Responsable</h2>
                  <div className="mt-3 text-sm text-gray-700 dark:text-slate-300">
                    Responsable actual:{' '}
                    <span className="font-semibold">
                      {responsableActual?.vendedor ||
                        responsableActual?.nombre ||
                        (responsableActualId ? 'Usuario no disponible' : 'Sin asignar')}
                    </span>
                  </div>
{entidadPerfil(responsableActualId) && <div className="mt-1 text-xs text-gray-500 dark:text-slate-400">Entidad: <span className="font-semibold text-gray-700 dark:text-slate-300">{entidadPerfil(responsableActualId)}</span></div>}

                </>
              )}
            </div>


          <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
            <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-slate-100">
              Operación
            </h2>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Campo label="Fecha / Hora" value={fechaArgentina(op.fecha_hora)} />
              <div><Campo label="Vendedor" value={op.vendedor} />{entidadVendedor && <div className="mt-1 text-xs text-gray-500 dark:text-slate-400">Entidad: <span className="font-semibold text-gray-700 dark:text-slate-300">{entidadVendedor}</span></div>}</div>
              <Campo label="Origen del dato" value={op.origen_dato} />
              {String(op.origen_dato || '').toUpperCase() === 'PSR' && (
                <>
                  <Campo label="ID Mis Referidos" value={op.obs} />
                  <Campo label="Caminante" value={op.caminante} />

                  <div className="sm:col-span-2">
                    <ResolverCaminantePSR
                      operacionId={String(op.id_operacion)}
                      obsActual={op.obs ?? null}
                      caminanteActual={op.caminante ?? null}
                    />
                  </div>
                </>
              )}
              <Campo label="Grupo operación" value={op.grupo_operacion} />
            </div>
          </section>

          {estadoLogisticoActual && (gestionEntregaActual || entregaEsimAutomatica) && (
            <section className={`rounded-2xl border p-5 ${clasesEstadoLogistico(estadoLogisticoActual.codigo)}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide opacity-70">
                    Estado logístico
                  </div>
                  <div className="mt-1 text-xl font-bold">
                    {etiquetaEstadoLogistico(estadoLogisticoActual.codigo)}
                  </div>
                </div>

                <div className="text-right text-sm">
                  {entregaEsimAutomatica ? (

                    <div className="font-semibold">eSIM · sin despacho físico</div>

                  ) : (

                    <>

                      <div className="font-semibold">{gestionEntregaActual?.codigo_gestion}</div>

                      <div className="mt-1 opacity-80">Medio: {medioLogisticoActual?.nombre ?? '-'}</div>

                    </>

                  )}
                </div>
              </div>
            {comprobanteEntrega && (
                  <ComprobanteEntregaVenta {...comprobanteEntrega} />
                )}
            </section>
          )}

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

          {esPorta && lineasGrupo.length > 1 && (
            <section
            id="lineas-operacion"
            className="mb-5 scroll-mt-6 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4"
          >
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
                      href={`/gestion-ventas/${encodeURIComponent(linea.id_operacion)}#lineas-operacion`}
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
                Gestión inicial
              </span>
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
                      Fecha Gestión
                    </label>
                    <div className="min-h-10 w-full rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-800 px-3 py-2 text-sm text-gray-700 dark:text-slate-300">
                      {fechaArgentina(gestionBaf?.fecha_gestion ?? null)}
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
                    <div className="w-full rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-800 px-3 py-2 text-sm font-medium text-gray-700 dark:text-slate-300">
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
                    <GestionInputValidado
                      name="sds"
                      tipo="SDS"
                      defaultValue={gestionBaf?.sds ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Orden Trabajo
                    </label>
                    <GestionInputValidado
                      name="orden_trabajo"
                      tipo="OT"
                      defaultValue={gestionBaf?.orden_trabajo ?? ''}
                      placeholder="8 dígitos"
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
                  </div>

                  <input type="hidden" name="fecha_instalacion_original" value={gestionBaf?.fecha_instalacion ?? ''} />

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Fecha Instalación
                    </label>
                    <input
                      type="date"
                      name="fecha_instalacion_fecha"
                      defaultValue={partesFechaInstalacion(gestionBaf?.fecha_instalacion).fecha}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Turno
                    </label>
                    <select
                      name="fecha_instalacion_turno"
                      defaultValue={partesFechaInstalacion(gestionBaf?.fecha_instalacion).turno}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    >
                      <option value="">Seleccionar turno</option>
                      <option value="Turno Mañana">Turno Mañana</option>
                      <option value="Turno Tarde">Turno Tarde</option>
                    </select>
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
              {profile.rol === 'BBOO' && <MovimientoBboo />}
              {soloPin && <PinIndependiente valor={gestionPorta?.pin_lnva_nro} />}
              <fieldset disabled={!puedeEditar || soloConsulta || Boolean(bbooRestringido)}>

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
                      {bbooActualGestion?.vendedor ||
                          bbooActualGestion?.nombre ||
                          (gestionPorta?.bboo_id ? 'BBOO asignado' : 'Sin BBOO asignado')}
                    </div>
                  </div>

                  <input
                    type="hidden"
                    name="bboo_id"
                    value={gestionPorta?.bboo_id ?? ''}
                  />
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
                    {esPorta && porta?.es_linea_nueva !== true && !portaVentaValidada && (
                      <p className="mt-2 rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white">
                        Gestión BBOO no disponible. La Portabilidad debe estar en Venta Validada.
                      </p>
                    )}
                  </div>

                  <div className="sm:col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                        Fecha Carga STL
                      </label>
                      <div className="rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-800 px-3 py-2 text-sm text-gray-700 dark:text-slate-300">
                        {fechaArgentina(gestionPorta?.fecha_carga_stl)}
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                        Fecha PORTA
                      </label>
                      <div className="rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-800 px-3 py-2 text-sm text-gray-700 dark:text-slate-300">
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
                    ><GestionInputValidado
                      name="sim"
                      tipo="SIM"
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
                        const activos = Array.from(new Set(
                          (planesPorta ?? []).map((plan: any) =>
                            String(plan.nombre ?? '').trim()
                          ).filter(Boolean)
                        ))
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
                    <GestionInputValidado
                      name="sds"
                      tipo="SDS"
                      defaultValue={gestionPorta?.sds ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>

                  {!soloPin && <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      PIN / LNVA NRO
                    </label>
                    <input
                      type="text"
                      readOnly={pinFinal}
                      name="pin_lnva_nro"
                      defaultValue={gestionPorta?.pin_lnva_nro ?? ''}
                      className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                    />
                  </div>}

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
    </SesionGestionVenta>
  )
}

function PinIndependiente({ valor }: { valor?: string | null }) {
  return <div className="mb-4 flex items-end gap-3">
    <label>PIN / LNVA NRO
      <input name="pin_lnva_nro" defaultValue={valor ?? ''} className="block rounded-lg border p-2 dark:bg-slate-800" />
    </label>
    <button type="submit" className="rounded-lg bg-red-600 px-4 py-2 text-white">Guardar PIN</button>
  </div>
}
