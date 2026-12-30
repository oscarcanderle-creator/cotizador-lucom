import { puedeRecibirLote } from '../../lib/receptorLote'
import MarcarGrupoListo from '../../components/MarcarGrupoListo'
import { grupoMedio, seleccionarGrupo, confirmarTanda, type EntregaPreparada } from '../../lib/listasPorGrupo'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient } from '../../utils/supabase/server'
import { createAdminClient } from '../../utils/supabase/admin'
import AppHeader from '../../components/AppHeader'
import CrearLoteDespacho from '../../components/CrearLoteDespacho'
import SeleccionarImpresiones from '../../components/SeleccionarImpresiones'

function advertirIntegridad(bandeja: string, mensaje: string) {
  revalidatePath('/logistica')
  redirect('/logistica?' + new URLSearchParams({ bandeja, aviso: mensaje }).toString())
}

function datosFaltantes(operacion: any): string[] {
  if (!operacion) return ['Operación inexistente']
  const c = Array.isArray(operacion.cliente) ? operacion.cliente[0] : operacion.cliente
  const d = Array.isArray(operacion.domicilio) ? operacion.domicilio[0] : operacion.domicilio
  const faltantes: string[] = []
  if (![c?.nombre, c?.apellido].filter(Boolean).join(' ').trim()) faltantes.push('Nombre del cliente')
  if (!/[0-9]/.test(String(c?.telefono ?? ''))) faltantes.push('Teléfono de contacto')
  if (!String(d?.calle_nro ?? '').trim()) faltantes.push('Domicilio de entrega')
  if (!String(d?.localidad ?? '').trim()) faltantes.push('Localidad de entrega')
  return faltantes
}

const ROLES_LOGISTICA = ['ADMIN', 'SUPERVISOR', 'BBOO']

// Recupera todas las páginas; PostgREST suele limitar cada respuesta a 1.000 filas.
// Solución de compatibilidad: a futuro conviene filtrar elegibilidad en PostgreSQL.
async function consultarTodasLasFilas(crearConsulta: () => any) {
  const tamanoPagina = 500
  const filas: any[] = []
  let inicio = 0

  while (true) {
    const { data, error } = await crearConsulta().range(inicio, inicio + tamanoPagina - 1)
    if (error) return { data: null, error }
    const pagina = data ?? []
    filas.push(...pagina)
    if (pagina.length < tamanoPagina) break
    inicio += tamanoPagina
  }

  return { data: filas, error: null }
}


async function imprimirGestiones(formData: FormData) {
  'use server'

  const operaciones = [...new Set(formData.getAll('operacion_ids').map(String).map(v => v.trim()).filter(Boolean))]
  const reimpresiones = [...new Set(formData.getAll('gestion_entrega_ids').map(Number))]
  if (operaciones.length === 0 && reimpresiones.length === 0) throw new Error('Seleccioná al menos una entrega.')
  if (operaciones.length > 100 || reimpresiones.length > 100 || reimpresiones.some(id => !Number.isSafeInteger(id) || id <= 0)) {
    throw new Error('Selección inválida o demasiado grande.')
  }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: profile } = await supabase.from('profiles').select('rol, activo').eq('id', user.id).single()
  if (!profile?.activo || !ROLES_LOGISTICA.includes(profile.rol)) redirect('/ventas')

  const ids: number[] = []
  for (const operacionId of operaciones) {
    const { data, error } = await supabase.rpc('crear_gestion_entrega', { p_operacion_id: operacionId })
    if (error?.message.includes('Datos de entrega incompletos:')) advertirIntegridad('PARA_PREPARAR', error.message)
    if (error) throw new Error(`No se pudo preparar ${operacionId}: ${error.message}`)
    const registro = Array.isArray(data) ? data[0] : data
    const id = Number(registro?.gestion_entrega_id ?? registro?.id)
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`La creación de ${operacionId} no devolvió un ID de gestión válido.`)
    ids.push(id)
  }
  ids.push(...reimpresiones)
  for (const id of ids) {
    const { error } = await supabase.rpc('registrar_impresion_gestion_entrega', { p_gestion_entrega_id: id })
    if (error?.message.includes('Datos de entrega incompletos:')) advertirIntegridad('EN_PREPARACION', error.message)
    if (error) throw new Error(`La entrega ${id} fue preparada, pero no se pudo registrar la solicitud de impresión: ${error.message}`)
  }
  revalidatePath('/logistica')
  redirect(`/logistica/imprimir?ids=${ids.join(',')}`)
}

async function confirmarGestionEntregaLista(formData: FormData) {
  'use server'

  const gestionEntregaId = Number(
    formData.get('gestion_entrega_id') ?? 0
  )

  if (
    !Number.isInteger(gestionEntregaId) ||
    gestionEntregaId <= 0
  ) {
    throw new Error('Gestión de Entrega inválida.')
  }

  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('rol, activo')
    .eq('id', user.id)
    .single()

  if (
    !profile ||
    !profile.activo ||
    !ROLES_LOGISTICA.includes(profile.rol)
  ) {
    redirect('/ventas')
  }

  const { error } = await supabase.rpc(
    'confirmar_gestion_entrega_lista',
    {
      p_gestion_entrega_id: gestionEntregaId,
    }
  )

  if (error) {
    if (error.message.includes('Datos de entrega incompletos:')) advertirIntegridad('EN_PREPARACION', error.message)
    throw new Error(
      `No se pudo confirmar la Gestión de Entrega: ${error.message}`
    )
  }

  revalidatePath('/logistica')
  redirect('/logistica?bandeja=LISTAS')
}

async function crearLoteDespacho(formData: FormData) {
  'use server'

  const gestionEntregaIds = formData
    .getAll('gestion_entrega_ids')
    .map((valor) => Number(valor))

  if (
    gestionEntregaIds.length === 0 ||
    gestionEntregaIds.some((id) => !Number.isInteger(id) || id <= 0) ||
    new Set(gestionEntregaIds).size !== gestionEntregaIds.length
  ) {
    throw new Error('Las Gestiones de Entrega seleccionadas no son válidas.')
  }

  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('rol, activo')
    .eq('id', user.id)
    .single()

  if (
    !profile ||
    !profile.activo ||
    !ROLES_LOGISTICA.includes(profile.rol)
  ) {
    redirect('/ventas')
  }

  const { error } = await supabase.rpc('crear_lote_despacho', {
    p_gestiones_entrega_ids: gestionEntregaIds,
  })

  if (error) {
    if (error.message.includes('Datos de entrega incompletos:')) advertirIntegridad('LISTAS', error.message)
    throw new Error(`No se pudo crear el Lote de Despacho: ${error.message}`)
  }

  revalidatePath('/logistica')
  redirect('/logistica?bandeja=LISTAS')
}

async function entregarLoteTransporte(formData: FormData) {
  'use server'

  const loteDespachoId = Number(formData.get('lote_despacho_id') ?? 0)
  const recibidoPor = String(formData.get('recibido_por') ?? '').trim()

  if (!Number.isInteger(loteDespachoId) || loteDespachoId <= 0 || !recibidoPor) {
    throw new Error('Lote de Despacho o transportista inválido.')
  }

  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('rol, activo')
    .eq('id', user.id)
    .single()

  if (
    !profile ||
    !profile.activo ||
    !ROLES_LOGISTICA.includes(profile.rol)
  ) {
    redirect('/ventas')
  }

  // Consultar el medio real del lote y la pertenencia vigente antes del despacho.
  const admin = createAdminClient()
  const [lote, receptor] = await Promise.all([
    admin.from('lotes_despacho').select('medio_despacho_chip_id').eq('id', loteDespachoId).single(),
    admin.from('profiles').select('rol,activo,vendedor').eq('id', recibidoPor).single(),
  ])
  if (!lote.data || !receptor.data) redirect('/logistica?bandeja=LISTAS&receptorInvalido=1')

  const { data: medio } = await admin.from('medios_despacho_chip').select('nombre')
    .eq('id', lote.data.medio_despacho_chip_id).single()
  if (!puedeRecibirLote(receptor.data, String(medio?.nombre ?? '').trim().toUpperCase())) {
    redirect('/logistica?bandeja=LISTAS&receptorInvalido=1')
  }

  const { error } = await supabase.rpc('entregar_lote_transporte', {
    p_lote_despacho_id: loteDespachoId,
    p_recibido_por: recibidoPor,
  })

  if (error) {
    if (error.message.includes('Datos de entrega incompletos:')) advertirIntegridad('LISTAS', error.message)
    throw new Error(
      `No se pudo entregar el Lote de Despacho al transportista: ${error.message}`
    )
  }

  revalidatePath('/logistica')
  redirect('/logistica?bandeja=DISTRIBUCION')
}

async function confirmarReingresoGestionEntrega(formData: FormData) {
  'use server'

  const gestionEntregaId = Number(
    formData.get('gestion_entrega_id') ?? 0
  )

  if (
    !Number.isInteger(gestionEntregaId) ||
    gestionEntregaId <= 0
  ) {
    throw new Error('Gestión de Entrega inválida.')
  }

  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('rol, activo')
    .eq('id', user.id)
    .single()

  if (
    !profile ||
    !profile.activo ||
    !ROLES_LOGISTICA.includes(profile.rol)
  ) {
    redirect('/ventas')
  }

  const { error } = await supabase.rpc(
    'confirmar_reingreso_gestion_entrega',
    {
      p_gestion_entrega_id: gestionEntregaId,
    }
  )

  if (error) {
    throw new Error(
      `No se pudo confirmar el reingreso físico: ${error.message}`
    )
  }

  revalidatePath('/logistica')
  redirect('/logistica?bandeja=REINGRESOS')
}

async function prepararReintentoGestionEntrega(formData: FormData) {
  'use server'

  const gestionEntregaId = Number(
    formData.get('gestion_entrega_id') ?? 0
  )

  if (
    !Number.isInteger(gestionEntregaId) ||
    gestionEntregaId <= 0
  ) {
    throw new Error('Gestión de Entrega inválida.')
  }

  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('rol, activo')
    .eq('id', user.id)
    .single()

  if (
    !profile ||
    !profile.activo ||
    !ROLES_LOGISTICA.includes(profile.rol)
  ) {
    redirect('/ventas')
  }

  const { error } = await supabase.rpc(
    'preparar_reintento_gestion_entrega',
    {
      p_gestion_entrega_id: gestionEntregaId,
    }
  )

  if (error) {
    if (error.message.includes('Datos de entrega incompletos:')) advertirIntegridad('REINGRESOS', error.message)
    throw new Error(
      `No se pudo preparar el nuevo despacho: ${error.message}`
    )
  }

  revalidatePath('/logistica')
  redirect('/logistica?bandeja=LISTAS')
}

type SearchParams = Promise<{
  bandeja?: string
  transporte?: string
  fecha_desde?: string
  fecha_hasta?: string
  buscar?: string
  estado?: string
  pagina?: string
  aviso?: string
  receptorInvalido?: string
}>

const GRUPOS_DESPACHO = [
  { codigo: 'CADETERIA', titulo: 'CADETERÍA' },
  { codigo: 'LUCOM TERRENO', titulo: 'LUCOM TERRENO' },
  { codigo: 'OTROS', titulo: 'OTROS MEDIOS' },
]

function texto(valor: unknown) {
  const resultado = String(valor ?? '').trim()
  return resultado || '-'
}

function nombreCliente(cliente: any) {
  if (!cliente) return '-'

  const apellido = String(cliente.apellido ?? '').trim()
  const nombre = String(cliente.nombre ?? '').trim()

  return [apellido, nombre].filter(Boolean).join(', ') || '-'
}

function domicilioVisible(domicilio: any) {
  if (!domicilio) return '-'

  return [
    domicilio.calle_nro,
    [domicilio.piso, domicilio.dpto].filter(Boolean).join(' / '),
    domicilio.barrio,
    domicilio.localidad,
  ]
    .map((valor) => String(valor ?? '').trim())
    .filter(Boolean)
    .join(' · ') || '-'
}

function fechaArgentina(fecha: string | null | undefined) {
  if (!fecha) return '-'

  const valor = new Date(fecha)
  if (Number.isNaN(valor.getTime())) return '-'

  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(valor)
}

export default async function LogisticaPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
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

  if (
    !profile ||
    !profile.activo ||
    !ROLES_LOGISTICA.includes(profile.rol)
  ) {
    redirect('/ventas')
  }

  const admin = createAdminClient()
  const params = await searchParams

  const bandejasValidas = [
    'PARA_PREPARAR',
    'EN_PREPARACION',
    'LISTAS',
    'DISTRIBUCION',
    'REINGRESOS',
    'HISTORIAL',
  ]

  const bandejaSolicitada = String(
    params?.bandeja ?? 'PARA_PREPARAR'
  ).toUpperCase()

  const bandejaActiva = bandejasValidas.includes(bandejaSolicitada)
    ? bandejaSolicitada
    : 'PARA_PREPARAR'

  const transporteSolicitado = String(params?.transporte ?? 'TODOS').trim().toUpperCase()
  const transporteActivo = ['CADETERIA', 'LUCOM TERRENO'].includes(transporteSolicitado)
    ? transporteSolicitado
    : 'TODOS'

  const fechaDesde = String(params?.fecha_desde ?? '')
  const fechaHasta = String(params?.fecha_hasta ?? '')


  const buscar = String(params?.buscar ?? '').trim()



  const estadoActivo = 'TODOS'

  function coincideBusqueda(operacion: any, codigoGE?: unknown) {
    if (!buscar) return true

    const cliente = operacion?.cliente
    const valores = [
      cliente?.nombre,
      cliente?.apellido,
      `${cliente?.nombre ?? ''} ${cliente?.apellido ?? ''}`,
      cliente?.dni,
      operacion?.id_operacion,
      codigoGE,
    ]

    const normalizar = (valor: unknown) =>
      String(valor ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim()

    const termino = normalizar(buscar)

    // Los códigos completos GE e HIST se buscan por coincidencia exacta.
    if (/^(GE-|HIST-)/i.test(termino)) {
      return (
        normalizar(codigoGE) === termino ||
        normalizar(operacion?.id_operacion) === termino
      )
    }

    return valores.some((valor) => normalizar(valor).includes(termino))
  }

  function coincideFecha(fecha: unknown) {
    if (!fechaDesde && !fechaHasta) return true
    if (!fecha) return false

    const instante = new Date(String(fecha))
    if (Number.isNaN(instante.getTime())) return false

    const partes = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Argentina/Buenos_Aires',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(instante)

    const obtener = (tipo: string) =>
      partes.find((parte) => parte.type === tipo)?.value ?? ''

    const dia = `${obtener('year')}-${obtener('month')}-${obtener('day')}`

    return (!fechaDesde || dia >= fechaDesde) &&
           (!fechaHasta || dia <= fechaHasta)
  }

  function coincideTransporte(medioNombre: unknown) {
    if (transporteActivo === 'TODOS') return true

    const grupo = grupoMedio(medioNombre)

    return transporteActivo === 'CADETERIA'
      ? grupo === 'CADETERIA'
      : grupo === 'LUCOM TERRENO'
  }

  // Diagnóstico temporal: mide cada consulta sin registrar datos personales.
  async function medirConsulta<T>(nombre: string, consulta: PromiseLike<T>): Promise<T> {
    const inicio = performance.now()
    try {
      return await consulta
    } finally {
      console.info(`[Logistica] ${nombre}: ${(performance.now() - inicio).toFixed(0)} ms`)
    }
  }

  const consultaEntregas = () => admin
      .from('gestiones_entrega')
      .select(`
        id,
        codigo_gestion,
        operacion_id,
        estado_entrega_id,
        medio_despacho_chip_id,
        fecha_lista_entrega,
        fecha_primera_distribucion,
        fecha_reingreso,
        cantidad_impresiones,
        fecha_ultima_impresion,
        created_at,
        updated_at
      `)
      .order('created_at', { ascending: false })

  const cargarPreparacion = bandejaActiva === 'PARA_PREPARAR'

  const operacionesElegiblesResultado = cargarPreparacion
    ? await medirConsulta(
        'operaciones elegibles para preparar',
        admin.rpc('logistica_operaciones_para_preparar')
      )
    : { data: [], error: null }

  if (operacionesElegiblesResultado.error) {
    throw new Error(
      `No se pudieron identificar las operaciones para preparar: ${operacionesElegiblesResultado.error.message}`
    )
  }

  const idsOperacionesElegibles = (operacionesElegiblesResultado.data ?? [])
    .map((fila: any) => String(fila.operacion_id))

  console.info('[Logistica] Operaciones elegibles:', idsOperacionesElegibles.length)

  const productosResultado = cargarPreparacion && idsOperacionesElegibles.length > 0
    ? await medirConsulta('productos móviles filtrados',
        consultarTodasLasFilas(() => admin
          .from('operacion_productos')
          .select('id, operacion_id, tipo_producto, orden')
          .eq('activo', true)
          .in('tipo_producto', ['PORTA', 'LINEA_NUEVA'])
          .in('operacion_id', idsOperacionesElegibles)
          .order('orden', { ascending: true })
          .order('id', { ascending: true }))
      )
    : { data: [], error: null }

  if (productosResultado.error) {
    throw new Error(`No se pudieron consultar los productos móviles: ${productosResultado.error.message}`)
  }

  const idsProductosElegibles = (productosResultado.data ?? [])
    .map((producto: any) => Number(producto.id))

  const [
    gestionesMovilesResultado,
    estadosBbooResultado,
    mediosResultado,
    gestionesEntregaResultado,
    estadosEntregaResultado,
    lotesDespachoResultado,
    loteGestionesResultado,
    cadetesResultado,
  ] = await Promise.all([
    cargarPreparacion && idsProductosElegibles.length > 0
      ? medirConsulta('gestiones móviles filtradas',
          consultarTodasLasFilas(() => admin
            .from('gestion_producto_movil')
            .select(`
              producto_operacion_id,
              fecha_carga_stl,
              sds,
              sim,
              estado_bboo_id,
              medio_despacho_chip_id,
              numero_seguimiento
            `)
            .in('producto_operacion_id', idsProductosElegibles)
            .order('producto_operacion_id', { ascending: true }))
        )
      : Promise.resolve({ data: [], error: null }),

    medirConsulta('estados BBOO',
    admin
      .from('estados_bboo')
      .select('id, codigo, nombre')
    ),

    medirConsulta('medios',
    admin
      .from('medios_despacho_chip')
      .select('id, nombre, activo')
    ),

    medirConsulta('gestiones de entrega', bandejaActiva === 'EN_PREPARACION'
      ? consultarTodasLasFilas(() => consultaEntregas().order('id', { ascending: false }))
      : consultaEntregas()
    ),

    medirConsulta('estados de entrega',
    admin
      .from('estados_entrega')
      .select('id, codigo, nombre')
    ),

    medirConsulta('lotes',
    admin
      .from('lotes_despacho')
      .select(`
        id,
        codigo_lote,
        medio_despacho_chip_id,
        estado,
        fecha_entrega_transporte,
        created_at,
        updated_at
      `)
      .order('created_at', { ascending: false })
    ),

    medirConsulta('relaciones de lotes',
    admin
      .from('lote_despacho_gestiones')
      .select(`
        id,
        lote_despacho_id,
        gestion_entrega_id,
        resultado,
        fecha_resultado,
        fecha_incorporacion
      `)
    ),

    medirConsulta('perfiles logísticos',
    admin
      .from('profiles')
      .select('id, nombre, rol, activo, vendedor')
      .in('rol', ['CADETERIA', 'TERRENO'])
      .eq('activo', true)
      .order('nombre', { ascending: true }),
    )
  ])

  console.info('[Logistica] Cantidades consultadas:', {
    productosMoviles: productosResultado.data?.length ?? 0,
    gestionesMoviles: gestionesMovilesResultado.data?.length ?? 0,
    gestionesEntrega: gestionesEntregaResultado.data?.length ?? 0,
  })

  // Consultar únicamente operaciones relacionadas con productos móviles activos
  // o con una Gestión de Entrega (incluye historial de entregas).
  const idsOperaciones = [...new Set([
    ...(productosResultado.data ?? []).map((p: any) => String(p.operacion_id)),
    ...(gestionesEntregaResultado.data ?? []).map((g: any) => String(g.operacion_id)),
  ].filter((id: string) => id && id !== 'null' && id !== 'undefined'))]

  const operacionesResultado = await medirConsulta('operaciones filtradas', (async () => {
    const registros: any[] = []
    const tamanoLote = 150
    // Lotes pequeños para evitar URLs excesivas y limitar la concurrencia.
    for (let inicio = 0; inicio < idsOperaciones.length; inicio += tamanoLote * 4) {
      const grupos = Array.from({ length: 4 }, (_, indice) =>
        idsOperaciones.slice(inicio + indice * tamanoLote, inicio + (indice + 1) * tamanoLote)
      ).filter(grupo => grupo.length > 0)
      const respuestas = await Promise.all(grupos.map(ids => admin
        .from('operaciones')
      .select(`
        id_operacion,
        fecha_hora,
        vendedor,
        cliente_id,
        domicilio_id,
        cliente:clientes (
          nombre,
          apellido,
          dni,
          telefono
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
        )
      `)
        .in('id_operacion', ids)
      ))
      for (const respuesta of respuestas) {
        if (respuesta.error) return { data: null, error: respuesta.error }
        registros.push(...(respuesta.data ?? []))
      }
    }
    return { data: registros, error: null }
  })())

  for (const [nombre, resultado] of [
    ['operaciones', operacionesResultado],
    ['productos móviles', productosResultado],
    ['gestión móvil', gestionesMovilesResultado],
    ['estados BBOO', estadosBbooResultado],
    ['medios de despacho', mediosResultado],
    ['gestiones de entrega', gestionesEntregaResultado],
    ['estados de entrega', estadosEntregaResultado],
    ['lotes de despacho', lotesDespachoResultado],
    ['relaciones de lotes', loteGestionesResultado],
    ['usuarios de Cadetería', cadetesResultado],
  ] as const) {
    if (resultado.error) {
      throw new Error(
        `No se pudieron cargar ${nombre}: ${resultado.error.message}`
      )
    }
  }

  const operaciones = operacionesResultado.data ?? []
  const productos = productosResultado.data ?? []
  const gestionesMoviles = gestionesMovilesResultado.data ?? []
  const estadosBboo = estadosBbooResultado.data ?? []
  const medios = mediosResultado.data ?? []
  const gestionesEntrega = gestionesEntregaResultado.data ?? []
  const estadosEntrega = estadosEntregaResultado.data ?? []
  const lotesDespacho = lotesDespachoResultado.data ?? []
  const loteGestiones = loteGestionesResultado.data ?? []
  const perfilesLogisticos = cadetesResultado.data ?? []

  const cadetes = perfilesLogisticos.filter(
    perfil => puedeRecibirLote(perfil, 'CADETERIA')
  )

  const terreno = perfilesLogisticos.filter(
    perfil => puedeRecibirLote(perfil, 'LUCOM TERRENO')
  )

  const operacionPorId = new Map(
    operaciones.map((operacion: any) => [
      String(operacion.id_operacion),
      operacion,
    ])
  )

  const gestionMovilPorProducto = new Map(
    gestionesMoviles.map((gestion: any) => [
      Number(gestion.producto_operacion_id),
      gestion,
    ])
  )

  const estadoBbooPorId = new Map(
    estadosBboo.map((estado: any) => [
      Number(estado.id),
      estado,
    ])
  )

  const medioPorId = new Map(
    medios.map((medio: any) => [
      Number(medio.id),
      medio,
    ])
  )

  const estadoEntregaPorId = new Map(
    estadosEntrega.map((estado: any) => [
      Number(estado.id),
      estado,
    ])
  )

  const operacionesConGE = new Set(
    gestionesEntrega.map((gestion: any) =>
      String(gestion.operacion_id)
    )
  )

  const productosPorOperacion = new Map<string, any[]>()

  for (const producto of productos) {
    const operacionId = String(producto.operacion_id)
    const lista = productosPorOperacion.get(operacionId) ?? []
    lista.push(producto)
    productosPorOperacion.set(operacionId, lista)
  }

  const paraPreparar: any[] = []

  const operacionesHistoricasPrueba = new Set([
    'HIST-MOVIL-000005',
    'HIST-MOVIL-000006',
    'HIST-MOVIL-000012',
    'HIST-MOVIL-000014',
    'HIST-MOVIL-000015',
    'HIST-MOVIL-000016',
    'HIST-MOVIL-000018',
    'HIST-MOVIL-000019',
    'HIST-MOVIL-000023',
    'HIST-MOVIL-000026',
    'HIST-MOVIL-000003',
    'HIST-MOVIL-000004',
    'HIST-MOVIL-000013',
    'HIST-MOVIL-000020',
    'HIST-MOVIL-000021',
    'HIST-MOVIL-000045',
    'HIST-MOVIL-000058',
    'HIST-MOVIL-000063',
    'HIST-MOVIL-000072',
    'HIST-MOVIL-000081',
  ])

  for (const [operacionId, productosMoviles] of productosPorOperacion) {


if (
  operacionId.startsWith('HIST-') &&
  !operacionesHistoricasPrueba.has(operacionId)
) {
  continue
}
    if (operacionesConGE.has(operacionId)) continue

    const productosVigentes = productosMoviles.filter((producto: any) => {
      const gestion = gestionMovilPorProducto.get(Number(producto.id))
      const estado = gestion?.estado_bboo_id
        ? estadoBbooPorId.get(Number(gestion.estado_bboo_id))
        : null

      return String(estado?.codigo ?? '').trim().toUpperCase() !== 'CANCELADO'
    })

    if (productosVigentes.length === 0) continue

    const preparaciones = productosVigentes.map((producto: any) => {
      const gestion = gestionMovilPorProducto.get(Number(producto.id))
      const medio = gestion?.medio_despacho_chip_id
        ? medioPorId.get(Number(gestion.medio_despacho_chip_id))
        : null

      return {
        producto,
        gestion,
        medio,
      }
    })

    const todosCargados = preparaciones.every(
      ({ gestion }) => Boolean(gestion?.fecha_carga_stl)
    )

    const todosConSds = preparaciones.every(
      ({ gestion }) => String(gestion?.sds ?? '').trim() !== ''
    )

    const todosConMedioValido = preparaciones.every(({ medio }) => {
      const nombre = String(medio?.nombre ?? '').trim().toUpperCase()

      return (
        medio?.activo === true &&
        ['CADETERIA', 'LUCOM TERRENO'].includes(nombre)
      )
    })

    const idsMedio = new Set(
      preparaciones
        .map(({ gestion }) =>
          gestion?.medio_despacho_chip_id != null
            ? Number(gestion.medio_despacho_chip_id)
            : null
        )
        .filter((id) => id != null)
    )

    const mismoMedio =
      idsMedio.size === 1 &&
      preparaciones.length === productosVigentes.length

    if (
      !todosCargados ||
      !todosConSds ||
      !todosConMedioValido ||
      !mismoMedio
    ) {
      continue
    }

    const operacion = operacionPorId.get(operacionId)
    if (!operacion) continue

    if (!coincideTransporte(preparaciones[0]?.medio?.nombre)) continue
    if (!coincideFecha(operacion.fecha_hora)) continue
    if (!coincideBusqueda(operacion)) continue

    paraPreparar.push({
      operacion,
      productos: preparaciones,
      medio: preparaciones[0]?.medio ?? null,
    })
  }

  const gestionesCompletas = gestionesEntrega
    .filter((gestion: any) =>
      coincideTransporte(
        medioPorId.get(Number(gestion.medio_despacho_chip_id))?.nombre
      ) &&
      (['ENTREGADO', 'NO_ENTREGADO'].includes(
        String(estadoEntregaPorId.get(Number(gestion.estado_entrega_id))?.codigo ?? '').toUpperCase()
      ) || coincideFecha(gestion.created_at))
    )
    .filter((gestion: any) =>
      coincideBusqueda(
        operacionPorId.get(String(gestion.operacion_id)),
        gestion.codigo_gestion
      )
    )
    .map((gestion: any) => {
    const estado = estadoEntregaPorId.get(Number(gestion.estado_entrega_id))
    const medio = medioPorId.get(Number(gestion.medio_despacho_chip_id))
    const operacion = operacionPorId.get(String(gestion.operacion_id))

    return {
      ...gestion,
      estado,
      medio,
      operacion,
    }
  })


  const enPreparacion = gestionesCompletas.filter(
    (gestion: any) =>
      String(gestion.estado?.codigo ?? '').toUpperCase() ===
      'EN_PREPARACION'
  )

  const listasTodas = gestionesCompletas.filter(
    (gestion: any) =>
      String(gestion.estado?.codigo ?? '').toUpperCase() ===
      'LISTA_PARA_ENTREGA'
  )

  const lotePorId = new Map(
    lotesDespacho.map((lote: any) => [Number(lote.id), lote])
  )

  const gestionesComprometidasEnLote = new Set(
    loteGestiones
      .filter((relacion: any) => {
        const lote = lotePorId.get(Number(relacion.lote_despacho_id))
        const estadoLote = String(lote?.estado ?? '').toUpperCase()

        return (
          estadoLote === 'ABIERTO' ||
          (estadoLote === 'ENTREGADO_TRANSPORTE' && !relacion.resultado)
        )
      })
      .map((relacion: any) => Number(relacion.gestion_entrega_id))
  )

  const listas = listasTodas.filter(
    (gestion: any) => !gestionesComprometidasEnLote.has(Number(gestion.id))
  )

  // Mapa completo para reconstruir lotes sin recortar sus integrantes
  // por los filtros de búsqueda, transporte o fecha.
  const gestionesCompletasPorId = new Map(
    gestionesEntrega.map((gestion: any) => [
      Number(gestion.id),
      {
        ...gestion,
        estado: estadoEntregaPorId.get(Number(gestion.estado_entrega_id)),
        medio: medioPorId.get(Number(gestion.medio_despacho_chip_id)),
        operacion: operacionPorId.get(String(gestion.operacion_id)),
      },
    ])
  )
  const relacionesPorLote = new Map<number, any[]>()
  for (const relacion of loteGestiones) {
    const loteId = Number(relacion.lote_despacho_id)
    const relaciones = relacionesPorLote.get(loteId) ?? []
    relaciones.push(relacion)
    relacionesPorLote.set(loteId, relaciones)
  }

  const lotesAbiertos = lotesDespacho
    .filter((lote: any) =>
      String(lote.estado ?? '').toUpperCase() === 'ABIERTO' &&
      coincideTransporte(
        medioPorId.get(Number(lote.medio_despacho_chip_id))?.nombre
      ) &&
      coincideFecha(lote.created_at)
    )
    .map((lote: any) => {
      const relaciones = relacionesPorLote.get(Number(lote.id)) ?? []

      const gestiones = relaciones
        .map((relacion: any) =>
          gestionesCompletasPorId.get(Number(relacion.gestion_entrega_id))
        )
        .filter(Boolean)

      return {
        ...lote,
        medio: medioPorId.get(Number(lote.medio_despacho_chip_id)),
        gestiones,
        incidencias: relaciones.map((relacion: any) => {
          const ge = gestionesCompletasPorId.get(Number(relacion.gestion_entrega_id))
          return {
            id: relacion.gestion_entrega_id,
            codigo: ge?.codigo_gestion ?? ('GE ID ' + relacion.gestion_entrega_id),
            faltantes: datosFaltantes(ge?.operacion),
          }
        }).filter((incidencia: any) => incidencia.faltantes.length > 0),
      }
    })
    .filter((lote: any) =>
      !buscar ||
      lote.gestiones.some((gestion: any) =>
        coincideBusqueda(gestion.operacion, gestion.codigo_gestion)
      )
    )

  const gestionesSeleccionablesLote = listas.map((gestion: any) => {
    const operacion = gestion.operacion
    const cliente = Array.isArray(operacion?.cliente)
      ? operacion.cliente[0]
      : operacion?.cliente
    const domicilio = Array.isArray(operacion?.domicilio)
      ? operacion.domicilio[0]
      : operacion?.domicilio

    return {
      id: Number(gestion.id),
      codigo_gestion: String(gestion.codigo_gestion ?? ''),
      medio_despacho_chip_id: Number(gestion.medio_despacho_chip_id),
      medio_nombre: texto(gestion.medio?.nombre),
      cliente: nombreCliente(cliente),
      domicilio: domicilioVisible(domicilio),
      faltantes: datosFaltantes(operacion),
    }
  })

  const distribucion = gestionesCompletas.filter(
    (gestion: any) =>
      String(gestion.estado?.codigo ?? '').toUpperCase() ===
      'EN_DISTRIBUCION'
  )

  const reingresos = gestionesCompletas.filter((gestion: any) =>
    ['REINGRESO_PENDIENTE', 'REINGRESADO'].includes(
      String(gestion.estado?.codigo ?? '').toUpperCase()
    )
  )

  // Último resultado registrado por Gestión de Entrega.
  const fechaResultadoPorGestion = new Map<number, string>()

  for (const relacion of loteGestiones) {
    const id = Number(relacion.gestion_entrega_id)
    const fecha = String(relacion.fecha_resultado ?? '')
    if (!id || !fecha || !relacion.resultado) continue

    const anterior = fechaResultadoPorGestion.get(id)
    if (!anterior || fecha > anterior) {
      fechaResultadoPorGestion.set(id, fecha)
    }
  }

  const historial = gestionesCompletas.filter((gestion: any) =>
    ['ENTREGADO', 'NO_ENTREGADO'].includes(
      String(gestion.estado?.codigo ?? '').toUpperCase()
    ) &&
    coincideFecha(fechaResultadoPorGestion.get(Number(gestion.id)))
  )

  const bandejas = [
    {
      key: 'PARA_PREPARAR',
      label: 'Para preparar',
      cantidad: cargarPreparacion ? paraPreparar.length : null,
    },
    {
      key: 'EN_PREPARACION',
      label: 'En preparación',
      cantidad: enPreparacion.length,
    },
    {
      key: 'LISTAS',
      label: 'Listas para entrega',
      cantidad: listasTodas.length,
    },
    {
      key: 'DISTRIBUCION',
      label: 'En distribución',
      cantidad: distribucion.length,
    },
    {
      key: 'REINGRESOS',
      label: 'Reingresos',
      cantidad: reingresos.length,
    },
    {
      key: 'HISTORIAL',
      label: 'Entregas',
      cantidad: historial.length,
    },
  ]

  const registrosGEBase =
    bandejaActiva === 'EN_PREPARACION'
      ? enPreparacion
      : bandejaActiva === 'LISTAS'
        ? listas
        : bandejaActiva === 'DISTRIBUCION'
        ? distribucion
        : bandejaActiva === 'REINGRESOS'
          ? reingresos
          : historial

  const registrosGE = registrosGEBase.filter((gestion: any) =>
    estadoActivo === 'TODOS' ||
    String(gestion.estado?.codigo ?? '').toUpperCase() === estadoActivo
  )

  // Paginación de registros visibles, después de aplicar los filtros.
  const TAMANO_PAGINA = 25

  const registrosPaginables =
    bandejaActiva === 'PARA_PREPARAR'
      ? paraPreparar
      : bandejaActiva === 'LISTAS'
        ? gestionesSeleccionablesLote
        : registrosGE

  const totalRegistros = registrosPaginables.length
  const totalPaginas = Math.max(
    1,
    Math.ceil(totalRegistros / TAMANO_PAGINA)
  )

  const paginaSolicitada = Number(params?.pagina ?? 1)
  const paginaActual =
    Number.isSafeInteger(paginaSolicitada) && paginaSolicitada > 0
      ? Math.min(paginaSolicitada, totalPaginas)
      : 1

  const inicioPagina = (paginaActual - 1) * TAMANO_PAGINA
  const finPagina = inicioPagina + TAMANO_PAGINA

  const registrosPagina = registrosPaginables.slice(
    inicioPagina,
    finPagina
  )

  const parametrosPagina = (pagina: number) =>
    new URLSearchParams({
      bandeja: bandejaActiva,
      transporte: transporteActivo,
      ...(buscar ? { buscar } : {}),
      ...(fechaDesde ? { fecha_desde: fechaDesde } : {}),
      ...(fechaHasta ? { fecha_hasta: fechaHasta } : {}),
      pagina: String(pagina),
    }).toString()

  const nombreUsuario =
    profile.nombre?.trim() ||
    user.email ||
    'Usuario'

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-slate-950">
      <AppHeader
        rol={profile.rol}
        usuario={nombreUsuario}
        actual="LOGISTICA"
      />

      <div className="pgl-contenedor mx-auto max-w-7xl px-4 py-6 sm:p-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100">
            Logística
          </h1>

          <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
            Preparación, despacho y seguimiento de entregas de chips.
          </p>
        </div>

        {params?.receptorInvalido === '1' && (
          <div role="alert" className="mb-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            No se pudo validar el receptor del lote. Revisá la selección y volvé a intentarlo.
          </div>
        )}
        {params?.aviso && (
          <div role="alert" className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
            <strong>Datos de entrega incompletos</strong>
            <p className="mt-1">{String(params.aviso).slice(0, 500)}</p>
            <p className="mt-1">Complete los datos en Gestión de Ventas antes de continuar.</p>
            <a className="mt-2 inline-block underline" href={`/logistica?bandeja=${bandejaActiva}`}>Cerrar aviso</a>
          </div>
        )}
        <div className="mb-6 flex flex-wrap gap-2">
          {bandejas.map((bandeja) => {
            const activa = bandeja.key === bandejaActiva

            return (
              <a
                key={bandeja.key}
                href={`/logistica?${new URLSearchParams({
                  bandeja: bandeja.key,
                  transporte: transporteActivo,
                  ...(buscar ? { buscar } : {}),
                  ...(fechaDesde ? { fecha_desde: fechaDesde } : {}),
                  ...(fechaHasta ? { fecha_hasta: fechaHasta } : {}),
                }).toString()}`}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                  activa
                    ? bandeja.key === 'HISTORIAL'
                      ? 'border-green-700 bg-green-700 text-white'
                      : 'border-gray-900 bg-gray-900 text-white'
                    : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700'
                }`}
              >
                {bandeja.label}
                <span
                  className={`ml-2 rounded-full px-2 py-0.5 text-xs ${
                    activa
                      ? 'bg-white/20 text-white'
                      : 'bg-gray-100 dark:bg-slate-900 text-gray-600 dark:text-slate-300'
                  }`}
                >
                  {bandeja.cantidad ?? '—'}
                </span>
              </a>
            )
          })}
        </div>

        <form method="GET" action="/logistica" className="mb-6 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
          <input type="hidden" name="bandeja" value={bandejaActiva} />

          <div className="mb-4">
            <label
              htmlFor="filtro-busqueda"
              className="mb-1 block text-sm font-semibold text-gray-700 dark:text-slate-300"
            >
              Buscar cliente, DNI, operación o GE
            </label>
            <input
              id="filtro-busqueda"
              type="search"
              name="buscar"
              defaultValue={buscar}
              placeholder="Nombre, apellido, DNI, ID operación o GE"
              className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
            />
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <label htmlFor="filtro-transporte" className="mb-1 block text-sm font-semibold text-gray-700 dark:text-slate-300">
                Medio de despacho
              </label>
              <select
                id="filtro-transporte"
                name="transporte"
                defaultValue={transporteActivo}
                className="rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
              >
                <option value="TODOS">Todos</option>
                <option value="CADETERIA">Cadetería</option>
                <option value="LUCOM TERRENO">Lucom Terreno</option>
              </select>
            </div>
            <div>
              <label htmlFor="fecha-desde" className="mb-1 block text-sm font-semibold text-gray-700 dark:text-slate-300">
                Desde
              </label>
              <input
                id="fecha-desde"
                type="date"
                name="fecha_desde"
                defaultValue={fechaDesde}
                className="rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="fecha-hasta" className="mb-1 block text-sm font-semibold text-gray-700 dark:text-slate-300">
                Hasta
              </label>
              <input
                id="fecha-hasta"
                type="date"
                name="fecha_hasta"
                defaultValue={fechaHasta}
                className="rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-700"
            >
              Aplicar filtros
            </button>

            <a
              href={`/logistica?bandeja=${bandejaActiva}`}
              className="rounded-lg border border-gray-300 dark:border-slate-600 px-4 py-2 text-sm font-semibold text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700"
            >
              Limpiar
            </a>
          </div>
        </form>

        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3">
          <p className="text-sm text-gray-700 dark:text-slate-300">
            {totalRegistros === 0
              ? 'Sin registros'
              : `Mostrando ${inicioPagina + 1}–${Math.min(finPagina, totalRegistros)} de ${totalRegistros} registros`}
          </p>

          <div className="flex items-center gap-3">
            {paginaActual > 1 ? (
              <a
                href={`/logistica?${parametrosPagina(paginaActual - 1)}`}
                className="rounded-lg border border-gray-300 dark:border-slate-600 px-3 py-2 text-sm font-semibold text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700"
              >
                Anterior
              </a>
            ) : (
              <span className="rounded-lg border border-gray-200 dark:border-slate-700 px-3 py-2 text-sm text-gray-400 dark:text-slate-400">
                Anterior
              </span>
            )}

            <span className="text-sm font-semibold text-gray-700 dark:text-slate-300">
              Página {paginaActual} de {totalPaginas}
            </span>

            {paginaActual < totalPaginas ? (
              <a
                href={`/logistica?${parametrosPagina(paginaActual + 1)}`}
                className="rounded-lg border border-gray-300 dark:border-slate-600 px-3 py-2 text-sm font-semibold text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700"
              >
                Siguiente
              </a>
            ) : (
              <span className="rounded-lg border border-gray-200 dark:border-slate-700 px-3 py-2 text-sm text-gray-400 dark:text-slate-400">
                Siguiente
              </span>
            )}
          </div>
        </div>

        {bandejaActiva === 'PARA_PREPARAR' ? (
          <div className="space-y-4">
            {paraPreparar.length === 0 ? (
              <div className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-8 text-center">
                <div className="font-semibold text-gray-800 dark:text-slate-200">
                  No hay ventas listas para preparar.
                </div>
                <div className="mt-1 text-sm text-gray-500 dark:text-slate-400">
                  Aparecerán aquí cuando todos los chips vigentes de la venta tengan Carga STL, SIM y un mismo medio de despacho válido.
                </div>
              </div>
            ) : (
              <SeleccionarImpresiones
                registros={registrosPagina.map((registro: any) => {
                  const operacion = registro.operacion
                  const cliente = Array.isArray(operacion?.cliente) ? operacion.cliente[0] : operacion?.cliente
                  const domicilio = Array.isArray(operacion?.domicilio) ? operacion.domicilio[0] : operacion?.domicilio
                  return {
                    id: String(operacion.id_operacion),
                    cliente: nombreCliente(cliente),
                    domicilio: domicilioVisible(domicilio),
                    telefono: texto(cliente?.telefono),
                    vendedor: texto(operacion.vendedor),
                    medio: texto(registro.medio?.nombre),
                    fecha: fechaArgentina(operacion.fecha_hora),
                    chips: registro.productos.map(({ producto, gestion }: any) => ({ tipo: producto.tipo_producto, sim: texto(gestion?.sim) }))
                  }
                })}
                action={imprimirGestiones}
              />
            )}
          </div>
        ) : bandejaActiva === 'LISTAS' ? (
          <div className="space-y-6">
            <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
              <div className="mb-4">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-slate-100">
                  Entregas sin lote
                </h2>
                <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
                  Seleccioná una o más Gestiones de Entrega del mismo medio para crear un Lote de Despacho.
                </p>
              </div>

              <div className="space-y-6">
                {GRUPOS_DESPACHO.filter(grupo => grupo.codigo !== 'OTROS' || gestionesSeleccionablesLote.some((g: any) => grupoMedio(g.medio_nombre) === 'OTROS')).map(grupo => {
                  const gestionesGrupo = registrosPagina.filter((g: any) => grupoMedio(g.medio_nombre) === grupo.codigo)
                  return (
                    <div key={grupo.codigo} className="space-y-3">
                      <div className="flex items-center justify-between rounded-xl bg-gray-900 px-4 py-3 text-white">
                        <h3 className="font-semibold">{grupo.titulo}</h3>
                        <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">{gestionesGrupo.length} gestiones</span>
                      </div>
                      <CrearLoteDespacho gestiones={gestionesGrupo} action={crearLoteDespacho} />
                    </div>
                  )
                })}
              </div>
            </section>

            <section className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
              <div className="mb-4">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-slate-100">
                  Lotes abiertos
                </h2>
                <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
                  Lotes ya armados que todavía no fueron entregados al transportista.
                </p>
              </div>

              {lotesAbiertos.length === 0 ? (
                <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-950 p-5 text-sm text-gray-500 dark:text-slate-400">
                  No hay Lotes de Despacho abiertos.
                </div>
              ) : (
                <div className="space-y-3">
                  {GRUPOS_DESPACHO.filter(grupo => grupo.codigo !== 'OTROS' || lotesAbiertos.some((lote: any) => grupoMedio(lote.medio?.nombre) === 'OTROS')).map(grupo => {
                    const lotesGrupo = lotesAbiertos.filter((lote: any) => grupoMedio(lote.medio?.nombre) === grupo.codigo)
                    return (
                      <div key={grupo.codigo} className="space-y-3">
                        <div className="flex items-center justify-between rounded-xl bg-gray-900 px-4 py-3 text-white">
                          <h3 className="font-semibold">{grupo.titulo}</h3>
                          <span className="rounded-full bg-white/20 px-3 py-1 text-xs">{lotesGrupo.length} lotes</span>
                        </div>
                        {lotesGrupo.map((lote: any) => (
                    <div
                      key={lote.id}
                      className="rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-950 p-4"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-gray-900 px-2.5 py-1 text-xs font-semibold text-white">
                              {texto(lote.codigo_lote)}
                            </span>
                            <span className="rounded-full bg-gray-200 dark:bg-slate-700 px-2.5 py-1 text-xs font-semibold text-gray-700 dark:text-slate-300">
                              {texto(lote.medio?.nombre)}
                            </span>
                            <span className="rounded-full bg-amber-100 dark:bg-amber-950/50 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:text-amber-200">
                              ABIERTO
                            </span>
                          </div>

                          <div className="mt-3 text-sm text-gray-700 dark:text-slate-300">
                            {lote.gestiones.length}{' '}
                            {lote.gestiones.length === 1
                              ? 'entrega incorporada'
                              : 'entregas incorporadas'}
                          </div>

                          <div className="mt-2 flex flex-wrap gap-2">
                            {lote.gestiones.map((gestion: any) => (
                              <span
                                key={gestion.id}
                                className="rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-gray-700 dark:text-slate-300"
                              >
                                {texto(gestion.codigo_gestion)} ·{' '}
                                {nombreCliente(
                                  Array.isArray(gestion.operacion?.cliente)
                                    ? gestion.operacion.cliente[0]
                                    : gestion.operacion?.cliente
                                )}
                              </span>
                            ))}
                          </div>
                          {lote.incidencias.length > 0 && (
                            <div className="mt-3 rounded-lg border border-amber-500 bg-amber-50 dark:bg-amber-950/70 p-3 text-xs text-amber-900 dark:text-amber-200">
                              <p className="font-semibold">Datos de entrega incompletos</p>
                              {lote.incidencias.map((incidencia: any) => (
                                <p key={incidencia.id}>{incidencia.codigo}: {incidencia.faltantes.join(' · ')}</p>
                              ))}
                              <p>Complete los datos en Gestión de Ventas antes de entregar el lote.</p>
                            </div>
                          )}
                        </div>

                        <div className="min-w-[260px] text-sm text-gray-500 dark:text-slate-400">
                          <div>
                            Creado: {fechaArgentina(lote.created_at)}
                          </div>

                          {(() => {
                            const medioNombre = String(
                              lote.medio?.nombre ?? ''
                            )
                              .trim()
                              .toUpperCase()

                            const receptores =
                              medioNombre === 'CADETERIA'
                                ? cadetes
                                : medioNombre === 'LUCOM TERRENO'
                                  ? terreno
                                  : []

                            const etiquetaGrupo =
                              medioNombre === 'CADETERIA'
                                ? 'Cadetería'
                                : medioNombre === 'LUCOM TERRENO'
                                  ? 'Lucom Terreno'
                                  : 'transporte'

                            if (receptores.length === 0) {
                              return (
                                <div className="mt-4 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-3 text-xs font-medium text-amber-900 dark:text-amber-200">
                                  No hay usuarios activos de {etiquetaGrupo} disponibles.
                                </div>
                              )
                            }

                            return (
                              <form
                                action={entregarLoteTransporte}
                                className="mt-4 space-y-3"
                              >
                                <input
                                  type="hidden"
                                  name="lote_despacho_id"
                                  value={lote.id}
                                />

                                <div>
                                  <label
                                    htmlFor={`recibido_por_${lote.id}`}
                                    className="block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400"
                                  >
                                    Receptor del lote
                                  </label>

                                  <select
                                    id={`recibido_por_${lote.id}`}
                                    name="recibido_por"
                                    required
                                    defaultValue=""
                                    className="mt-1 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-gray-900 dark:text-slate-100"
                                  >
                                    <option value="" disabled>
                                      Seleccionar receptor
                                    </option>

                                    {receptores.map((receptor: any) => (
                                      <option
                                        key={receptor.id}
                                        value={receptor.id}
                                      >
                                        {texto(receptor.nombre)}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <button
                                  type="submit"
                                  disabled={lote.incidencias.length > 0}
                                  className="w-full rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  Entregar al transportista
                                </button>
                              </form>
                            )
                          })()}
                        </div>
                      </div>
                    </div>
                        ))}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className="space-y-4">
            {registrosGE.length === 0 ? (
              <div className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-8 text-center">
                <div className="font-semibold text-gray-800 dark:text-slate-200">
                  No hay gestiones en esta bandeja.
                </div>
              </div>
            ) : (
              GRUPOS_DESPACHO.filter(grupo => grupo.codigo !== 'OTROS' || registrosGE.some((g: any) => grupoMedio(g.medio?.nombre) === 'OTROS')).map(grupo => {
                const gestionesGrupo = registrosPagina.filter((g: any) => grupoMedio(g.medio?.nombre) === grupo.codigo)
                const accionGrupal = bandejaActiva === 'EN_PREPARACION' && grupo.codigo !== 'OTROS'
                const todas = accionGrupal
                  ? seleccionarGrupo(registrosGE, grupo.codigo)
                  : gestionesGrupo
                const aptas: EntregaPreparada[] = accionGrupal ? todas
                  .filter(g => !datosFaltantes(g.operacion).length)
                  .map(({id, estado_entrega_id, medio_despacho_chip_id, updated_at}) =>
                    ({id, estado_entrega_id, medio_despacho_chip_id, updated_at})) : []
                const actor = user.id

                // Next cifra la selección de la página. El cliente solo indica el inicio de la tanda.
                async function confirmarGrupo(inicio: number) {
                  'use server'
                  const sesion = await createClient()
                  const {data: {user: actual}} = await sesion.auth.getUser()
                  if (!actual || actual.id !== actor) throw new Error('Sesión inválida')
                  const {data: perfil} = await sesion.from('profiles')
                    .select('rol,activo').eq('id', actual.id).single()
                  if (!perfil?.activo || !ROLES_LOGISTICA.includes(perfil.rol)) throw new Error('Sin permisos')
                  return confirmarTanda(sesion, createAdminClient(), aptas, inicio)
                }

                return (
                  <div key={grupo.codigo} className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gray-900 px-5 py-4 text-white">
                      <h2 className="text-lg font-semibold">{grupo.titulo}</h2>
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="rounded-full bg-white/20 px-3 py-1 text-sm font-semibold">{todas.length} gestiones</span>
                        {accionGrupal && <MarcarGrupoListo titulo={grupo.titulo} total={todas.length}
                          aptas={aptas.length} confirmarAction={confirmarGrupo} />}
                      </div>
                    </div>
                    {gestionesGrupo.map((gestion: any) => {
                const operacion = gestion.operacion
                const cliente = Array.isArray(operacion?.cliente)
                  ? operacion.cliente[0]
                  : operacion?.cliente
                const domicilio = Array.isArray(operacion?.domicilio)
                  ? operacion.domicilio[0]
                  : operacion?.domicilio

                const faltantes = datosFaltantes(operacion)
                return (
                  <section
                    key={gestion.id}
                    className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5"
                  >
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap gap-2">
                          <span className="rounded-full bg-gray-900 px-2.5 py-1 text-xs font-semibold text-white">
                            {texto(gestion.codigo_gestion)}
                          </span>
                          <span className="rounded-full border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/35 px-2.5 py-1 text-xs font-bold text-blue-900 dark:text-blue-200">
                            {texto(gestion.estado?.nombre)}
                          </span>
                          <span className="rounded-full border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/35 px-2.5 py-1 text-xs font-bold text-blue-900 dark:text-blue-200">
                            {texto(gestion.medio?.nombre)}
                          </span>
                        </div>

                        <h2 className="mt-3 text-lg font-semibold text-gray-900 dark:text-slate-100">
                          {nombreCliente(cliente)}
                        </h2>

                        <div className="mt-1 text-sm text-gray-500 dark:text-slate-400">
                          Operación {texto(gestion.operacion_id)}
                        </div>

                        {['EN_PREPARACION', 'REINGRESADO'].includes(String(gestion.estado?.codigo)) && faltantes.length > 0 && (
                          <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                            <strong>Datos de entrega incompletos</strong>
                            <p>{faltantes.join(' · ')}</p>
                            <p>Complete los datos en Gestión de Ventas.</p>
                          </div>
                        )}
                        <div className="mt-3 text-sm text-gray-700 dark:text-slate-300">
                          {domicilioVisible(domicilio)}
                        </div>
                      </div>

                      <div className="text-sm text-gray-500 dark:text-slate-400">
                        <div>
                          Creada: {fechaArgentina(gestion.created_at)}
                        </div>

                        {gestion.fecha_lista_entrega && (
                          <div className="mt-1">
                            Lista: {fechaArgentina(gestion.fecha_lista_entrega)}
                          </div>
                        )}

                        {gestion.fecha_primera_distribucion && (
                          <div className="mt-1">
                            Distribución: {fechaArgentina(gestion.fecha_primera_distribucion)}
                          </div>
                        )}

                        {gestion.fecha_reingreso && (
                          <div className="mt-1">
                            Reingreso: {fechaArgentina(gestion.fecha_reingreso)}
                          </div>
                        )}

                        {bandejaActiva === 'EN_PREPARACION' && (
                          <form action={imprimirGestiones} className="mt-4">
                            <input type="hidden" name="gestion_entrega_ids" value={gestion.id} />
                            <button type="submit" disabled={faltantes.length > 0} className="disabled:opacity-40 disabled:cursor-not-allowed rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-semibold text-gray-800 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-700">
                              {Number(gestion.cantidad_impresiones ?? 0) > 0 ? 'Reimprimir hoja de envío' : 'Imprimir hoja de envío'}
                            </button>
                            <div className="mt-1 text-xs text-gray-500 dark:text-slate-400">Solicitudes de impresión: {Number(gestion.cantidad_impresiones ?? 0)}</div>
                          </form>
                        )}
                        {bandejaActiva === 'EN_PREPARACION' && (
                          <form
                            action={confirmarGestionEntregaLista}
                            className="mt-4"
                          >
                            <input
                              type="hidden"
                              name="gestion_entrega_id"
                              value={gestion.id}
                            />
                            <button
                              type="submit"
                              disabled={faltantes.length > 0}
                              className="disabled:opacity-40 disabled:cursor-not-allowed rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700"
                            >
                              Marcar lista para entrega
                            </button>
                          </form>
                        )}

                        {bandejaActiva === 'REINGRESOS' &&
                          String(gestion.estado?.codigo ?? '')
                            .trim()
                            .toUpperCase() === 'REINGRESO_PENDIENTE' && (
                            <form
                              action={confirmarReingresoGestionEntrega}
                              className="mt-4"
                            >
                              <input
                                type="hidden"
                                name="gestion_entrega_id"
                                value={gestion.id}
                              />
                              <button
                                type="submit"
                                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700"
                              >
                                Confirmar reingreso físico
                              </button>
                            </form>
                          )}

                        {bandejaActiva === 'REINGRESOS' &&
                          String(gestion.estado?.codigo ?? '')
                            .trim()
                            .toUpperCase() === 'REINGRESADO' && (
                            <form
                              action={prepararReintentoGestionEntrega}
                              className="mt-4"
                            >
                              <input
                                type="hidden"
                                name="gestion_entrega_id"
                                value={gestion.id}
                              />
                              <button
                                type="submit"
                                disabled={faltantes.length > 0}
                                className="disabled:opacity-40 disabled:cursor-not-allowed rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700"
                              >
                                Preparar nuevo despacho
                              </button>
                            </form>
                          )}
                      </div>
                    </div>
                    <div className="mt-4 border-t border-gray-200 dark:border-slate-700 pt-4">
                      <a
                        href={`/logistica/entrega/${gestion.id}`}
                        className="inline-flex rounded-lg border border-red-600 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-semibold text-red-700 dark:text-red-300 transition hover:bg-red-50 dark:hover:bg-red-950/35"
                      >
                        Ver detalle y comprobantes
                      </a>
                    </div>
                  </section>
                )
                    })}
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>
    </main>
  )
}
