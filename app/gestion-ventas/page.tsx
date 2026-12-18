import BuscadorGestionVentas from '../../components/BuscadorGestionVentas'
import { esCampoBusqueda, modoInicial } from '@/lib/busquedaGestion'
import { perfGestion } from '@/lib/perfGestion'
import { lineaNueva } from '@/lib/camposMovil'
import { redirect } from 'next/navigation'
import { createClient } from '../../utils/supabase/server'
import { createAdminClient } from '../../utils/supabase/admin'
import AppHeader from '../../components/AppHeader'
import FiltrosAvanzadosVentas from '../../components/FiltrosAvanzadosVentas'
import BandejasGestionVentas from '../../components/BandejasGestionVentas'
import ExportarVentas from '../../components/ExportarVentas'
import FilaGestionVentas from '../../components/FilaGestionVentas'
import TablaGestionScroll from '../../components/TablaGestionScroll'
import MarcoGestionVentas from '../../components/MarcoGestionVentas'

type SearchParams = Promise<{
  q?: string
  buscar_por?: string
  coincidencia?: string
  pagina?: string
  por_pagina?: string

  dni?: string
  telefono?: string
  registro?: string
  tipo?: string
  vendedor?: string
  responsable?: string
  estado?: string
  estado_baf?: string
  estado_porta_ln?: string
  bboo_asignado?: string
  estado_bboo?: string
  sds?: string
  orden_ultima_gestion?: string
  f1_field?: string
  f1_op?: string
  f1_value?: string
  f1_value2?: string
  f2_join?: string
  f2_field?: string
  f2_op?: string
  f2_value?: string
  f2_value2?: string
  f3_join?: string
  f3_field?: string
  f3_op?: string
  f3_value?: string
  f3_value2?: string
  f4_join?: string
  f4_field?: string
  f4_op?: string
  f4_value?: string
  f4_value2?: string
  bandeja?: string
}>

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

function FechaDosLineas({ fecha }: { fecha: string | null }) {
  if (!fecha) {
    return <span>-</span>
  }

  const valor = new Date(fecha)

  if (Number.isNaN(valor.getTime())) {
    return <span>-</span>
  }

  const fechaTexto = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(valor)

  const horaTexto = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(valor)

  return (
    <div className="leading-5">
      <div className="whitespace-nowrap">{fechaTexto}</div>
      <div className="whitespace-nowrap text-xs text-gray-500 dark:text-slate-400">{horaTexto}</div>
    </div>
  )
}

function nombreCliente(cliente: any) {
  if (!cliente) return '-'

  const apellido = String(cliente.apellido ?? '').trim()
  const nombre = String(cliente.nombre ?? '').trim()

  return [apellido, nombre].filter(Boolean).join(', ') || '-'
}

function tiposOperacion(operacion: any): string[] {
  const productos = Array.isArray(operacion.productos_nuevos)
    ? operacion.productos_nuevos
    : []

  if (productos.length > 0) {
    return Array.from(
      new Set(
        productos.map((p: any) =>
          p.tipo_producto === 'LINEA_NUEVA' ? 'LN' : String(p.tipo_producto)
        )
      )
    ) as string[]
  }

  if (operacion.tipo === 'PORTA' && operacion.operaciones_porta?.es_linea_nueva) {
    return ['LN']
  }

  return [String(operacion.tipo)]
}

function tipoVisible(operacion: any) {
  const productos = Array.isArray(operacion.productos_nuevos)
    ? operacion.productos_nuevos
    : []

  if (productos.length > 0) {
    const tieneBaf = productos.some(
      (p: any) => p.tipo_producto === 'BAF'
    )

    const moviles = productos.filter(
      (p: any) =>
        p.tipo_producto === 'PORTA' ||
        p.tipo_producto === 'LINEA_NUEVA'
    )

    // BAF + al menos una línea móvil
    if (tieneBaf && moviles.length > 0) {
      return 'Venta Multiproducto'
    }

    // Dos o más líneas móviles sin BAF
    if (!tieneBaf && moviles.length >= 2) {
      return 'Líneas Múltiples'
    }
  }

  return tiposOperacion(operacion).join(' + ')
}

function productoVisible(operacion: any) {
  const productos = Array.isArray(operacion.productos_nuevos)
    ? operacion.productos_nuevos
    : []

  if (productos.length > 0) {
    return productos
      .map((p: any) => {
        const tipo = p.tipo_producto === 'LINEA_NUEVA' ? 'LN' : p.tipo_producto
        return `${tipo} · ${p.plan_snapshot || p.producto_snapshot || '-'}`
      })
      .join(' | ')
  }

  if (operacion.tipo === 'BAF') return operacion.operaciones_baf?.plan || '-'

  if (operacion.tipo === 'PORTA') {
    const porta = operacion.operaciones_porta
    if (!porta) return '-'
    if (porta.es_linea_nueva) return porta.gigas_acordados ? `Línea Nueva · ${porta.gigas_acordados}` : 'Línea Nueva'
    return porta.gigas_acordados ? `Portabilidad · ${porta.gigas_acordados}` : 'Portabilidad'
  }

  return '-'
}

function estadosBafVisibles(operacion: any): string {
  const productos = Array.isArray(operacion.productos_nuevos) ? operacion.productos_nuevos : []
  if (!productos.length) return operacion.tipo === 'BAF' ? operacion.gestion_baf?.estado_nombre || 'Sin gestión' : ''
  const estados = productos.filter((p: any) => p.tipo_producto === 'BAF').map((p: any) => p.gestion?.estado_nombre || 'Sin gestión')
  if (estados.length && productos.some((p: any) =>
    ['PORTA', 'LINEA_NUEVA'].includes(p.tipo_producto) &&
    p.habilitacion?.habilitado === false &&
    p.habilitacion?.motivo === 'BAF_NUEVO_PENDIENTE_OT'
  )) estados.push('Pendiente OT')
  return Array.from(new Set(estados)).join(' | ')
}

function estadoVisible(operacion: any) {
  const productos = Array.isArray(operacion.productos_nuevos)
    ? operacion.productos_nuevos
    : []

  if (productos.length > 0) {
    return productos
      .map((p: any) => {
        const tipo = p.tipo_producto === 'LINEA_NUEVA' ? 'LN' : p.tipo_producto
        if (p.tipo_producto === 'BAF') return `${tipo}: ${p.gestion?.estado_nombre || 'Sin gestión'}`
        if (p.habilitacion && p.habilitacion.habilitado === false) return `${tipo}: Pendiente OT`
        return `${tipo}: ${p.gestion?.estado_nombre || 'Sin gestión'}`
      })
      .join(' | ')
  }

  if (operacion.tipo === 'BAF') return operacion.gestion_baf?.estado_nombre || 'Sin gestión'
  if (operacion.tipo === 'PORTA') return operacion.gestion_porta?.estado_nombre || 'Sin gestión'
  return 'Sin gestión'
}

function lineaVisible(operacion: any, cantidadLineasGrupo: Map<string, number>) {
  const productos = Array.isArray(operacion.productos_nuevos) ? operacion.productos_nuevos : []
  if (productos.length > 0) {
    const moviles = productos.filter((p: any) => ['PORTA', 'LINEA_NUEVA'].includes(p.tipo_producto))
    if (moviles.length === 0) return '-'
    return moviles.map((p: any, i: number) => {
      const d = p.detalle || {}
      const tipo = p.tipo_producto === 'LINEA_NUEVA' ? 'LN' : 'PORTA'
      const nim = tipo === 'PORTA' && String(d.nim ?? '').trim() ? ` · ${String(d.nim).trim()}` : ''
      return `Línea ${d.numero_linea ?? i + 1} de ${moviles.length} · ${tipo}${nim}`
    }).join(' | ')
  }

  if (operacion.tipo !== 'PORTA') return '-'
  const porta = operacion.operaciones_porta
  if (!porta) return '-'
  const numero = porta.numero_linea ?? '-'
  const cantidad = operacion.grupo_operacion ? cantidadLineasGrupo.get(operacion.grupo_operacion) ?? 1 : 1
  const tipo = porta.es_linea_nueva ? 'LN' : 'PORTA'
  const nim = !porta.es_linea_nueva && String(porta.nim ?? '').trim() ? ` · ${String(porta.nim).trim()}` : ''
  return `Línea ${numero} de ${cantidad} · ${tipo}${nim}`
}

export default async function GestionVentasPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {

  const perfInicio = performance.now()
  let perfAnterior = perfInicio
  const perfEtapas: Record<string, number> = {}
  const medirEtapa = (nombre: string) => {
    const ahora = performance.now()
    perfEtapas[nombre] = Math.round(ahora - perfAnterior)
    perfAnterior = ahora
  }

  const perf = perfGestion('listado')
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

  medirEtapa('autenticacion_perfil')

  const esVendedorGestor =
    profile.rol === 'VENDEDOR' &&
    profile.puede_gestionar_ventas === true

  const esBboo = profile.rol === 'BBOO'
  const esSupervisor = profile.rol === 'SUPERVISOR'
  const esAdmin = profile.rol === 'ADMIN'
  const puedeGestionarVentas =
    esVendedorGestor || esBboo || esSupervisor || esAdmin

  if (!puedeGestionarVentas) redirect('/ventas')

  /*
   * Desde este punto usamos el cliente ADMIN, pero solamente después
   * de autenticar y validar que el usuario puede gestionar ventas
   * (VENDEDOR GESTOR o BBOO activo).
   *
   * Esto evita que RLS o las relaciones embebidas oculten Cliente,
   * datos PORTA/LN y demás información necesaria en el listado.
   */

  const admin = createAdminClient(perf.fetch)

  const rolVista =
    profile.rol === 'BBOO'
      ? 'BBOO'
      : profile.rol === 'VENDEDOR'
        ? 'VENDEDOR'
        : profile.rol === 'SUPERVISOR'
          ? 'SUPERVISOR'
          : 'ADMIN'

  const catalogosPendientes = Promise.all([
    admin.from('estados_baf').select('id, nombre').limit(1000),
    admin.from('estados_porta').select('id, nombre').limit(1000),
    admin.from('estados_bboo').select('id, nombre').limit(1000),
  ])

  const vistasPendientes = perf.tramo('vistas', Promise.all([
    admin
    .from('vistas_gestion_ventas')
    .select('campo, etiqueta, visible, orden, ancho')
    .eq('rol', rolVista)
    .eq('visible', true)
    .order('orden', { ascending: true })
    .order('campo', { ascending: true })
,
    admin
    .from('bandejas_gestion_ventas')
    .select('id, nombre, filtros')
    .eq('usuario_id', user.id)
    .order('nombre', { ascending: true })

  ]))

  const usarMotorSql = process.env.PGL_GESTION_MOTOR_SQL === '1'
  const usarV9 = usarMotorSql && process.env.PGL_GESTION_BUSQUEDA_V9 === '1'
  const params = { ...(await searchParams) }
  // Los enlaces y bandejas de V8 pueden incluir controles individuales ocultos en V9.
  if (usarV9) {
    delete params.dni
    delete params.telefono
    delete params.sds
  }

  const q = String(params?.q ?? '').trim().toLowerCase()
  const filtroRegistro = String(params?.registro ?? '').trim().toUpperCase()
  const filtroTipo = String(params?.tipo ?? '').trim().toUpperCase()
  const filtroVendedor = String(params?.vendedor ?? '').trim()
  const filtroBbooAsignado = String(params?.bboo_asignado ?? '').trim()
  const filtroResponsable = String(params?.responsable ?? '').trim()
  const filtroDni = String(params?.dni ?? '').trim()
  const filtroTelefono = String(params?.telefono ?? '').trim()
  const filtroEstado = String(params?.estado ?? '').trim()
  const filtroEstadoBaf = String(params?.estado_baf ?? '').trim()
  const filtroEstadoPortaLn = String(params?.estado_porta_ln ?? '').trim()
  const filtroEstadoBboo = String(params?.estado_bboo ?? '').trim()
  const filtroSds = String(params?.sds ?? '').trim()
  const ordenSolicitado = String(params?.orden_ultima_gestion ?? '').trim()
  const ordenUltimaGestion = ['asc', 'desc'].includes(ordenSolicitado)
    ? ordenSolicitado
    : ''
  const bandejaActiva = String(params?.bandeja ?? '').trim()





  type FiltroAvanzado = {
    campo: string
    condicion: string
    valor: string
    valor2: string
    conector: 'AND' | 'OR'
  }


  const filtrosAvanzados: FiltroAvanzado[] = [1, 2, 3, 4]
    .map((numero) => {
      const campo = String((params as any)[`f${numero}_field`] ?? '').trim()
      const condicion = String((params as any)[`f${numero}_op`] ?? '').trim()
      const valor = String((params as any)[`f${numero}_value`] ?? '').trim()
      const valor2 = String((params as any)[`f${numero}_value2`] ?? '').trim()
      const conector =
        numero > 1 && String((params as any)[`f${numero}_join`] ?? 'AND') === 'OR'
          ? 'OR'
          : 'AND'

      return { campo, condicion, valor, valor2, conector } as FiltroAvanzado
    })
    .filter((filtro) => filtro.campo && filtro.condicion)

  // Los enlaces anteriores con q y sin selector siguen siendo búsquedas generales.
  const modalidadInvalida = usarV9 && (
    (params?.buscar_por !== undefined && !esCampoBusqueda(params.buscar_por)) ||
    (params?.coincidencia !== undefined && !['exacta', 'contiene'].includes(params.coincidencia))
  )
  const campo = usarV9 && esCampoBusqueda(params?.buscar_por) ? params.buscar_por : 'general'
  const exacta = usarV9 && campo !== 'general' &&
    (params?.coincidencia ?? modoInicial(campo)) === 'exacta'
  const opcionesPendientes = usarMotorSql
    ? perf.tramo('opciones', Promise.resolve(admin.rpc('gestion_ventas_opciones_v1', { p_incluir_consultas: esVendedorGestor })))
    : Promise.resolve(null)
  void opcionesPendientes.catch(() => {})
  const paginaSolicitada = Math.max(1, Math.min(1000000, Math.floor(Number(params?.pagina) || 1)))
  const porPagina = [25, 50, 100, 200].includes(Number(params?.por_pagina)) ? Number(params?.por_pagina) : 50
  const parametrosPagina = new URLSearchParams()
  for (const [clave, valor] of Object.entries(params ?? {})) {
    if (typeof valor === 'string' && valor !== '' && clave !== 'pagina' && clave !== 'por_pagina') parametrosPagina.set(clave, valor)
  }
  const urlPagina = (numero: number, cantidad = porPagina) => {
    const parametros = new URLSearchParams(parametrosPagina)
    parametros.set('pagina', String(numero))
    parametros.set('por_pagina', String(cantidad))
    return `/gestion-ventas?${parametros.toString()}`
  }
  const parametrosOrden = new URLSearchParams(parametrosPagina)

  const siguienteOrdenUltimaGestion =
    ordenUltimaGestion === 'desc'
      ? 'asc'
      : ordenUltimaGestion === 'asc'
        ? ''
        : 'desc'

  if (siguienteOrdenUltimaGestion) {
    parametrosOrden.set(
      'orden_ultima_gestion',
      siguienteOrdenUltimaGestion
    )
  } else {
    parametrosOrden.delete('orden_ultima_gestion')
  }

  parametrosOrden.set('pagina', '1')
  parametrosOrden.set('por_pagina', String(porPagina))

  const urlOrdenUltimaGestion =
    `/gestion-ventas?${parametrosOrden.toString()}`

  type RegistroPagina = { id: string; registro: 'VENTA' | 'CONSULTA'; fecha_ingreso: string }
  let paginaSql: { total: number; pagina: number; por_pagina: number; total_paginas: number; registros: RegistroPagina[] } | null = null
  let operacionesBase: any[] = []
  let consultasBase: any[] = []
  if (usarMotorSql) {
    const filtroNumericoInvalido = [filtroDni, filtroTelefono].some(v => v && !/[0-9]/.test(v))
    if (filtroNumericoInvalido || modalidadInvalida) {
      paginaSql = { total: 0, pagina: paginaSolicitada, por_pagina: porPagina, total_paginas: 0, registros: [] }
    } else {
      const parametrosBusqueda = {
        p_incluir_consultas: esVendedorGestor,
        p_registro: filtroRegistro, p_tipo: filtroTipo, p_vendedor: filtroVendedor,
        p_responsable: filtroResponsable, p_estado: filtroEstado,
        p_dni: filtroDni, p_telefono: filtroTelefono, p_filtros: filtrosAvanzados,
        p_bboo_asignado: filtroBbooAsignado,
        p_pagina: paginaSolicitada, p_por_pagina: porPagina, p_q: q,
        p_estado_baf: filtroEstadoBaf, p_estado_vendedor: filtroEstadoPortaLn,
        p_estado_bboo: filtroEstadoBboo,
        p_sds: filtroSds,
        p_orden_ultima_gestion: ordenUltimaGestion,
      }
      const { data, error } = usarV9
        ? await perf.tramo('busqueda_v9', admin.rpc('gestion_ventas_busqueda_v9', {
            ...parametrosBusqueda, p_campo: campo, p_exacta: exacta,
          }))
        : await perf.tramo('busqueda_v8', admin.rpc('gestion_ventas_busqueda_v8', parametrosBusqueda))
      if (error) throw new Error('No se pudo ejecutar la búsqueda de ventas: ' + error.message)
      if (!data || !Array.isArray(data.registros) || !Number.isSafeInteger(data.total)) throw new Error('Respuesta inválida del motor de búsqueda')
      paginaSql = data
    }
    const registros = paginaSql!.registros
    const idsVentas = registros.filter(r => r.registro === 'VENTA').map(r => r.id)
    const idsConsultas = esVendedorGestor ? registros.filter(r => r.registro === 'CONSULTA').map(r => r.id) : []
  const columnasOperaciones = `
    id_operacion,
    tipo,
    fecha_hora,
    vendedor,
    origen_dato,
    obs,
    cliente_id,
    grupo_operacion
  `


    const [ventasResultado, consultasResultado] = await perf.tramo('filas_pagina', Promise.all([
      idsVentas.length ? admin.from('operaciones').select(columnasOperaciones).in('tipo', ['BAF', 'PORTA']).in('id_operacion', idsVentas) : Promise.resolve({ data: [], error: null }),
      idsConsultas.length ? admin.from('consultas').select(`
          id,
          marca_temporal,
          tipo_consulta_id,
          vendedor_id,
          responsable_id,
          cliente_id,
          cliente,
          dni,
          telefono,
          tipo_domicilio,
          domicilio,
          entrecalles,
          localidad,
          observaciones,
          estado_consulta_id,
          estado_deuda_id,
          estado_cobertura_id,
          fecha_estado,
          fecha_gestion,
          operacion_id
        `)
        .in('id', idsConsultas) : Promise.resolve({ data: [], error: null }),
    ]))
    if (ventasResultado.error) throw new Error(ventasResultado.error.message)
    if (consultasResultado.error) throw new Error(consultasResultado.error.message)
    operacionesBase = ventasResultado.data ?? []
    consultasBase = consultasResultado.data ?? []
  } else {
  // Optimización: recuperar por ID las operaciones de un filtro logístico simple.
  const filtrosLogisticos = [1, 2, 3, 4]
    .map((n) => ({
      campo: String((params as any)[`f${n}_field`] ?? '').trim(),
      condicion: String((params as any)[`f${n}_op`] ?? '').trim(),
      valor: String((params as any)[`f${n}_value`] ?? '').trim(),
    }))
    .filter((f) => f.campo && f.condicion)

  const filtroEstadoLogistico =
    filtrosLogisticos.length === 1 &&
    filtrosLogisticos[0].campo === 'estado_logistico' &&
    filtrosLogisticos[0].condicion === 'es'
      ? filtrosLogisticos[0].valor
      : null

  // Buscar gestiones entregadas por fecha, paginando resultados.
  async function buscarGestionesPorFechaEntrega(
    condicion: string,
    valor: string,
    valor2: string
  ): Promise<string[]> {
    const inicioDia = (dia: string) => `${dia}T03:00:00.000Z`

    const diaSiguiente = (dia: string) => {
      const fecha = new Date(`${dia}T12:00:00.000Z`)
      if (Number.isNaN(fecha.getTime())) return ''
      fecha.setUTCDate(fecha.getUTCDate() + 1)
      return fecha.toISOString().slice(0, 10)
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return []

    const ids = new Set<string>()
    const tamanoPagina = 500

    for (let desde = 0; ; desde += tamanoPagina) {
      let consulta = admin
        .from('lote_despacho_gestiones')
        .select('id, gestion_entrega_id')
        .eq('resultado', 'ENTREGADO')
        .not('fecha_resultado', 'is', null)
        .order('id', { ascending: true })

      if (condicion === 'es') {
        consulta = consulta
          .gte('fecha_resultado', inicioDia(valor))
          .lt('fecha_resultado', inicioDia(diaSiguiente(valor)))
      } else if (condicion === 'antes') {
        consulta = consulta.lt('fecha_resultado', inicioDia(valor))
      } else if (condicion === 'despues') {
        consulta = consulta.gte('fecha_resultado', inicioDia(diaSiguiente(valor)))
      } else if (condicion === 'entre') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(valor2) || valor2 < valor) return []
        consulta = consulta
          .gte('fecha_resultado', inicioDia(valor))
          .lt('fecha_resultado', inicioDia(diaSiguiente(valor2)))
      } else {
        return []
      }

      const { data, error } = await consulta.range(
        desde,
        desde + tamanoPagina - 1
      )

      if (error) {
        throw new Error(`Error buscando entregas por fecha: ${error.message}`)
      }

      for (const fila of data ?? []) {
        ids.add(String(fila.gestion_entrega_id))
      }

      if ((data ?? []).length < tamanoPagina) break
    }

    return [...ids]
  }

  let idsFiltrados: string[] | null = null

  if (filtroEstadoLogistico !== null) {
    const { data: estadoEntrega, error: errorEstado } = await admin
      .from('estados_entrega')
      .select('id')
      .eq('codigo', filtroEstadoLogistico)
      .maybeSingle()

    if (errorEstado) {
      throw new Error(`Error consultando estado logístico: ${errorEstado.message}`)
    }

    idsFiltrados = []

    if (estadoEntrega) {
      const { data: entregas, error: errorEntregas } = await admin
        .from('gestiones_entrega')
        .select('operacion_id')
        .eq('estado_entrega_id', estadoEntrega.id)

      if (errorEntregas) {
        throw new Error(`Error consultando entregas: ${errorEntregas.message}`)
      }

      idsFiltrados = Array.from(
        new Set((entregas ?? []).map((e: any) => String(e.operacion_id)))
      )
    }

    // Las eSIM no crean Gestión de Entrega, pero figuran como ENTREGADO.
    // Paginar la función para no perder operaciones por el límite de PostgREST.
    if (filtroEstadoLogistico === 'ENTREGADO') {
      const tamanoPaginaEsim = 500
      for (let desde = 0; ; desde += tamanoPaginaEsim) {
        const { data, error } = await admin
          .rpc('operaciones_esim_entregadas', { p_operacion_ids: null })
          .order('operacion_id', { ascending: true })
          .range(desde, desde + tamanoPaginaEsim - 1)
        if (error) {
          throw new Error(`No se pudieron consultar las eSIM entregadas: ${error.message}`)
        }
        idsFiltrados.push(...(data ?? []).map((fila: any) => String(fila.operacion_id)))
        if ((data ?? []).length < tamanoPaginaEsim) break
      }
      idsFiltrados = [...new Set(idsFiltrados)]
    }
  }

  // Prefiltrar operaciones cuando Fecha de Entrega es el único
  // filtro avanzado. Las combinaciones AND/OR siguen su lógica habitual.
  const filtroFechaEntrega =
    filtrosLogisticos.length === 1 &&
    filtrosLogisticos[0].campo === 'fecha_entrega'
      ? filtrosLogisticos[0]
      : null

  if (
    filtroFechaEntrega &&
    ['es', 'antes', 'despues', 'entre'].includes(filtroFechaEntrega.condicion)
  ) {
    const valor2 = String((params as any).f1_value2 ?? '').trim()

    const gestionesIds = await buscarGestionesPorFechaEntrega(
      filtroFechaEntrega.condicion,
      filtroFechaEntrega.valor,
      valor2
    )

    const operacionesEntregadas = new Set<string>()

    // Consultar en lotes para evitar URLs excesivas.
    for (let i = 0; i < gestionesIds.length; i += 100) {
      const lote = gestionesIds.slice(i, i + 100)

      const { data, error } = await admin
        .from('gestiones_entrega')
        .select('operacion_id')
        .in('id', lote)

      if (error) {
        throw new Error(
          `Error relacionando entregas con operaciones: ${error.message}`
        )
      }

      for (const gestion of data ?? []) {
        operacionesEntregadas.add(String(gestion.operacion_id))
      }
    }

    idsFiltrados = [...operacionesEntregadas]
  }

  // Búsqueda histórica: primero localizar clientes en toda la base de datos.
  // Sin DNI/Teléfono se conserva la carga habitual de las últimas 500 operaciones.
  const busquedaHistorica = Boolean(filtroDni || filtroTelefono)

  // Los identificadores históricos se buscan directamente en la base.
  const busquedaIdHistorico = /^HIST-[A-Z0-9_-]+$/i.test(q)

  let clientesHistoricos: number[] | null = null

  if (busquedaHistorica) {
    const { data: encontrados, error: errorBusqueda } = await admin.rpc(
      'buscar_clientes_gestion_ventas',
      { p_dni: filtroDni, p_telefono: filtroTelefono }
    )
    if (errorBusqueda) {
      throw new Error(`No se pudo buscar el historial por DNI/Teléfono: ${errorBusqueda.message}`)
    }
    clientesHistoricos = Array.from(new Set(
      (encontrados ?? []).map((fila: any) => Number(fila.cliente_id))
        .filter((id: number) => Number.isSafeInteger(id) && id > 0)
    ))
  }

  const busquedaPorFechaEntrega = Boolean(
    filtroFechaEntrega &&
    ['es', 'antes', 'despues', 'entre'].includes(filtroFechaEntrega.condicion)
  )

  const columnasOperaciones = `
    id_operacion,
    tipo,
    fecha_hora,
    vendedor,
    origen_dato,
    obs,
    cliente_id,
    grupo_operacion
  `

  const construirConsultaOperaciones = () => {
    let consulta = admin
      .from('operaciones')
      .select(columnasOperaciones)
      .in('tipo', ['BAF', 'PORTA'])
      .order('fecha_hora', { ascending: false })

    if (busquedaIdHistorico) {
      consulta = consulta.ilike('id_operacion', q)
    }

    if (clientesHistoricos !== null) {
      consulta = clientesHistoricos.length
        ? consulta.in('cliente_id', clientesHistoricos)
        : consulta.eq('cliente_id', -1)
    }

    if (idsFiltrados !== null) {
      consulta = consulta.in(
        'id_operacion',
        idsFiltrados.length ? idsFiltrados : ['__SIN_COINCIDENCIAS__']
      )
    }

    return consulta
  }

  const consultasPendientes = esVendedorGestor
    ? admin
        .from('consultas')
        .select(`
          id,
          marca_temporal,
          tipo_consulta_id,
          vendedor_id,
          responsable_id,
          cliente_id,
          cliente,
          dni,
          telefono,
          tipo_domicilio,
          domicilio,
          entrecalles,
          localidad,
          observaciones,
          estado_consulta_id,
          estado_deuda_id,
          estado_cobertura_id,
          fecha_estado,
          fecha_gestion,
          operacion_id
        `)
        .order('marca_temporal', { ascending: false })
    : { data: [], error: null }




  if (busquedaPorFechaEntrega && idsFiltrados !== null) {
    // Evitar URLs excesivas al consultar identificadores históricos.
    const ids = idsFiltrados

    for (let i = 0; i < ids.length; i += 100) {
      const lote = ids.slice(i, i + 100)

      let consulta = admin
        .from('operaciones')
        .select(columnasOperaciones)
        .in('tipo', ['BAF', 'PORTA'])
        .in('id_operacion', lote)

      if (busquedaIdHistorico) {
        consulta = consulta.ilike('id_operacion', q)
      }

      if (clientesHistoricos !== null) {
        consulta = clientesHistoricos.length
          ? consulta.in('cliente_id', clientesHistoricos)
          : consulta.eq('cliente_id', -1)
      }

      const { data, error } = await consulta

      if (error) {
        throw new Error(`No se pudieron cargar las ventas históricas: ${error.message}`)
      }

      operacionesBase.push(...(data ?? []))
    }

    operacionesBase.sort(
      (a: any, b: any) =>
        String(b.fecha_hora ?? '').localeCompare(String(a.fecha_hora ?? ''))
    )
  } else {
    const { data, error } = await construirConsultaOperaciones()
      .limit(busquedaHistorica ? 1000 : 500)

    if (error) {
      throw new Error(`No se pudieron cargar las ventas: ${error.message}`)
    }

    operacionesBase = data ?? []
  }


  const { data: consultasLegacy, error: errorConsultas } = await consultasPendientes

  if (errorConsultas) {
    throw new Error(`No se pudieron cargar las consultas: ${errorConsultas.message}`)
  }



    consultasBase = consultasLegacy ?? []
  }

  const consultas = consultasBase ?? []

  medirEtapa('operaciones_consultas')

  const [
    { data: vistaConfigurada, error: errorVista },
    { data: bandejasResultado, error: errorBandejas },
  ] = await vistasPendientes

  if (errorVista) {
    throw new Error(
      `No se pudo cargar la configuración de la vista ${rolVista}: ${errorVista.message}`
    )
  }


  const columnasPredeterminadas = [
    { campo: 'fecha_ingreso', etiqueta: 'Fecha Ingreso', ancho: 125, orden: 1 },
    { campo: 'tipo', etiqueta: 'Tipo', ancho: 95, orden: 2 },
    { campo: 'vendedor', etiqueta: 'Vendedor', ancho: 170, orden: 3 },
    { campo: 'responsable', etiqueta: 'Responsable', ancho: 170, orden: 4 },
    { campo: 'cliente', etiqueta: 'Cliente', ancho: 190, orden: 5 },
    { campo: 'numero_linea', etiqueta: 'Número Línea', ancho: 135, orden: 8 },
    { campo: 'plan_cargado', etiqueta: 'Plan Cargado', ancho: 125, orden: 12 },
    { campo: 'estado_vendedor', etiqueta: 'Estado Vendedor', ancho: 170, orden: 13 },
    { campo: 'estado_bboo', etiqueta: 'Estado BBOO', ancho: 180, orden: 14 },
  ]

  const columnasVista =
    (vistaConfigurada ?? []).length > 0
      ? (vistaConfigurada ?? []).map((columna: any) => ({
          campo: String(columna.campo),
          etiqueta: String(columna.etiqueta || columna.campo),
          ancho: Math.min(600, Math.max(60, Number(columna.ancho) || 140)),
          orden: Number(columna.orden) || 0,
        }))
      : columnasPredeterminadas

  if (errorBandejas) {
    throw new Error(`No se pudieron cargar las bandejas: ${errorBandejas.message}`)
  }
  medirEtapa('configuracion_vistas')

  const operaciones = operacionesBase ?? []
  const idsOperaciones = operaciones.map((o: any) => o.id_operacion)
  const idsClientes = Array.from(
    new Set(
      operaciones
        .map((o: any) => o.cliente_id)
        .filter(Boolean)
    )
  )


  async function consultarPorLotes(
    tabla: string,
    columnas: string,
    campo: string,
    ids: string[],
    configurar?: (consulta: any) => any
  ) {
    const datos: any[] = []
    const tamanoLote = 100
    const tablasConCincoLotes = [
      'operacion_productos',
      'operaciones_baf',
      'operaciones_porta',
      'gestion_baf',
      'gestion_porta',
    ]
    const concurrencia = tablasConCincoLotes.includes(tabla) ? 5 : 3

    // Ejecutar hasta tres lotes simultáneamente por tabla, conservando
    // el orden de las respuestas y la misma configuración de filtros.
    for (let i = 0; i < ids.length; i += tamanoLote * concurrencia) {
      const lotes = Array.from({ length: concurrencia }, (_, indice) =>
        ids.slice(i + indice * tamanoLote, i + (indice + 1) * tamanoLote)
      ).filter((lote) => lote.length > 0)

      const resultados = await Promise.all(lotes.map(async (lote) => {
        let consulta = admin
          .from(tabla)
          .select(columnas)
          .in(campo, lote)

        if (configurar) consulta = configurar(consulta)
        return await consulta
      }))

      for (const resultado of resultados) {
        if (resultado.error) return { data: null, error: resultado.error }
        datos.push(...(resultado.data ?? []))
      }

    }


    return { data: datos, error: null }
  }

  // Las tablas históricas están vacías actualmente. Comprobarlo en cada
  // solicitud y conservar la consulta original si vuelven a contener datos.
  async function consultarHistoricoPorLotes(tabla: string, columnas: string, ids: string[]) {
    if (!ids.length) return { data: [], error: null }
    const prueba = await admin.from(tabla).select('operacion_id').limit(1)
    if (!prueba.error && prueba.data?.length === 0) {
      return { data: [], error: null }
    }
    return consultarPorLotes(tabla, columnas, 'operacion_id', ids)
  }

  // Iniciar logística en paralelo con las consultas de datos asociados.
  // Se espera el resultado más adelante, antes de construir el mapa de entregas.
  const estadosEntregaPendientes = Promise.resolve(
    admin
      .from('estados_entrega')
      .select('id, codigo, nombre')
  )

  // El builder de PostgREST es diferido. Resolverlo aquí inicia la lectura una sola vez.
  const entregasEsimPendientes = idsOperaciones.length > 0
    ? Promise.resolve(admin.rpc('operaciones_esim_entregadas', { p_operacion_ids: idsOperaciones }))
    : Promise.resolve({ data: [], error: null })

  async function cargarUltimaGestion() {
    const ultimaGestionPorOperacion = new Map<string, string>()
    if (!columnasVista.some((c: any) => c.campo === 'ultima_gestion')) return ultimaGestionPorOperacion

    const ids = Array.from(new Set<string>(idsOperaciones.map(String)))
    // Un solo lote en vuelo. Si falla, no solicitar los siguientes.
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await admin.rpc(
        'gestion_ventas_ultima_gestion_v1',
        { p_operacion_ids: ids.slice(i, i + 200) }
      )

      if (error) {
        throw new Error(
          `No se pudo consultar la última gestión: ${error.message}`
        )
      }

      for (const fila of data ?? []) {
        ultimaGestionPorOperacion.set(
          String(fila.operacion_id),
          fila.ultima_gestion
        )
      }
    }
    return ultimaGestionPorOperacion
  }

  const ultimaGestionPendiente = cargarUltimaGestion()
  // Observar rechazos tempranos sin sustituir las promesas originales. Cada await
  // conserva la prioridad de los errores respecto de relaciones, logística y opciones.
  void entregasEsimPendientes.catch(() => {})
  void ultimaGestionPendiente.catch(() => {})

  const entregasPendientes = idsOperaciones.length > 0
    ? consultarPorLotes(
        'gestiones_entrega',
        'id, operacion_id, estado_entrega_id, codigo_gestion, fecha_lista_entrega, fecha_primera_distribucion, fecha_reingreso, created_at',
        'operacion_id',
        idsOperaciones
      )
    : Promise.resolve({ data: [], error: null })


  const resultadosEntregaPendientes = entregasPendientes.then(async (entregas) => {
    if (entregas.error) return { data: [], error: entregas.error }
    const idsGestionesEntrega = (entregas.data ?? []).map(
      (gestion: any) => String(gestion.id)
    )
  
    return idsGestionesEntrega.length
      ? await consultarPorLotes(
          'lote_despacho_gestiones',
          'gestion_entrega_id, fecha_resultado',
          'gestion_entrega_id',
          idsGestionesEntrega,
          (consulta: any) => consulta
            .eq('resultado', 'ENTREGADO')
            .not('fecha_resultado', 'is', null)
        )
      : { data: [], error: null }
  
  
  })
  void resultadosEntregaPendientes.catch(() => {})

  // RPC de solo lectura: IDs previamente seleccionados por el servidor.
  const relacionesRpcPendientes = (async (): Promise<Record<string, any[]> | null> => {
    if (!idsOperaciones.length || process.env.PGL_GESTION_RELACIONES_LEGACY === '1') return null
    try {
      const { data, error } = await admin.rpc('gestion_ventas_relaciones_v1', {
        p_operacion_ids: idsOperaciones,
      })
      if (error || !data || typeof data !== 'object') throw new Error('RPC no disponible')
      const resultado: Record<string, any[]> = {}
      for (const clave of [
        'clientes', 'productos', 'detalle_baf', 'detalle_movil',
        'gestion_baf', 'gestion_movil', 'documentos_dni',
        'historico_baf', 'historico_porta',
        'gestion_historica.baf', 'gestion_historica.porta',
      ]) {
        const valor = clave.split('.').reduce((obj: any, parte) => obj?.[parte], data)
        if (!Array.isArray(valor)) throw new Error('Respuesta RPC incompleta')
        resultado[clave] = valor
      }
      return resultado
    } catch {
      console.warn('[PGL GestionVentas] RPC relaciones no disponible; usando consultas anteriores')
      return null
    }
  })()
  async function relacionRpc(
    clave: string,
    anterior: () => PromiseLike<{ data: any; error: any }> | { data: any; error: any }
  ): Promise<{ data: any; error: any }> {
    const relaciones = await relacionesRpcPendientes
    return relaciones ? { data: relaciones[clave], error: null } : await anterior()
  }

  // Los detalles dependen únicamente de los productos, no de clientes,
  // perfiles ni tablas históricas. Iniciar su carga en cuanto estén disponibles.
  const productosNuevosPendientes = relacionRpc('productos', () => idsOperaciones.length > 0
      ? consultarPorLotes(
          'operacion_productos',
          'id, operacion_id, tipo_producto, responsable_id, orden, producto_snapshot, plan_snapshot',
          'operacion_id',
          idsOperaciones,
          (q) => q.eq('activo', true).order('orden', { ascending: true })
        )
      : Promise.resolve({ data: [], error: null }))
  const detallesProductosPendientes = productosNuevosPendientes.then(async (productosNuevosResultado) => {
    const productosNuevos = productosNuevosResultado.data ?? []
    const idsProductosNuevos = productosNuevos.map((p: any) => p.id)


    const productosMovilesParaEvaluar = productosNuevos.filter(
      (producto: any) =>
        ['PORTA', 'LINEA_NUEVA'].includes(String(producto.tipo_producto))
    )

    const habilitacionesPendientes =
      productosMovilesParaEvaluar.length > 0
        ? Promise.resolve(
            admin.rpc('evaluar_habilitaciones_productos_moviles', {
              p_producto_operacion_ids: productosMovilesParaEvaluar.map(
                (producto: any) => producto.id
              ),
            })
          )
        : Promise.resolve({ data: [], error: null })


    // Documentación DNI y datos multiproducto independientes.
    const documentosDniPendientes =
      relacionRpc('documentos_dni', () => idsProductosNuevos.length > 0
        ? admin
            .from('documentos_producto_movil')
            .select('producto_operacion_id,tipo_documento')
            .in('producto_operacion_id', idsProductosNuevos)
            .is('eliminado_at', null)
        : { data: [], error: null })


    const [detalleBafNuevoResultado, detalleMovilNuevoResultado, gestionBafNuevaResultado, gestionMovilNuevaResultado, documentosDniRespuesta] = await Promise.all([
      relacionRpc('detalle_baf', () => idsProductosNuevos.length > 0
        ? admin.from('operacion_producto_baf').select('*').in('producto_operacion_id', idsProductosNuevos)
        : Promise.resolve({ data: [], error: null })),
      relacionRpc('detalle_movil', () => idsProductosNuevos.length > 0
        ? admin.from('operacion_producto_movil').select('*').in('producto_operacion_id', idsProductosNuevos)
        : Promise.resolve({ data: [], error: null })),
      relacionRpc('gestion_baf', () => idsProductosNuevos.length > 0
        ? admin.from('gestion_producto_baf').select('*').in('producto_operacion_id', idsProductosNuevos)
        : Promise.resolve({ data: [], error: null })),
      relacionRpc('gestion_movil', () => idsProductosNuevos.length > 0
        ? admin.from('gestion_producto_movil').select('*').in('producto_operacion_id', idsProductosNuevos)
        : Promise.resolve({ data: [], error: null })),
      documentosDniPendientes,
    ])



    return { productosNuevos, habilitacionesPendientes, detalleBafNuevoResultado, detalleMovilNuevoResultado, gestionBafNuevaResultado, gestionMovilNuevaResultado, documentosDniRespuesta }
  })

  // La espera principal conserva la validación original de errores.
  void detallesProductosPendientes.catch(() => {})

  const [
    clientesResultado,
    bafResultado,
    portaResultado,
    gestionBafResultado,
    gestionPortaResultado,
    perfilesResultado,
    mediosDespachoResultado,
    productosNuevosResultado,
    tiposConsultaResultado,
    estadosConsultaResultado,
  ] = await Promise.all([
    relacionRpc('clientes', () => idsClientes.length > 0
      ? consultarPorLotes(
          'clientes',
          'id, dni, tipo_documento, nombre, apellido, telefono',
          'id',
          idsClientes
        )
      : Promise.resolve({ data: [], error: null })),

    relacionRpc('historico_baf', () => idsOperaciones.length > 0
      ? consultarHistoricoPorLotes(
          'operaciones_baf',
          'operacion_id, plan, modalidad_plan',
          idsOperaciones
        )
      : Promise.resolve({ data: [], error: null })),

    relacionRpc('historico_porta', () => idsOperaciones.length > 0
      ? consultarHistoricoPorLotes(
          'operaciones_porta',
          `
          operacion_id,
            nim,
            es_linea_nueva,
            gigas_acordados,
            compania_actual,
            numero_linea,
            tipo_sim
          `,
          idsOperaciones
        )
      : Promise.resolve({ data: [], error: null })),

    relacionRpc('gestion_historica.baf', () => idsOperaciones.length > 0
      ? consultarHistoricoPorLotes(
          'gestion_baf',
          'operacion_id, responsable_id, fecha_gestion, updated_at, estado_baf_id, sds, fecha_instalacion, orden_trabajo',
          idsOperaciones
        )
      : Promise.resolve({ data: [], error: null })),

    relacionRpc('gestion_historica.porta', () => idsOperaciones.length > 0
      ? consultarHistoricoPorLotes(
          'gestion_porta',
          'operacion_id, responsable_id, updated_at, estado_porta_id, estado_bboo_id, bboo_id, medio_despacho_chip_id, fecha_carga_stl, fecha_porta, pin_lnva_nro, sim, plan_cargado, sds, numero_seguimiento',
          idsOperaciones
        )
      : Promise.resolve({ data: [], error: null })),

    admin
      .from('profiles')
      .select('id, nombre, vendedor')
      .order('nombre', { ascending: true }),

    admin
      .from('medios_despacho_chip')
      .select('id, nombre')
      .order('nombre', { ascending: true }),

    productosNuevosPendientes,
    admin
      .from('tipos_consulta')
      .select('id, codigo, nombre')
      .eq('activo', true)
      .order('orden', { ascending: true }),
    admin
      .from('estados_consulta')
      .select('id, codigo, nombre, tipo_estado, ambito')
      .eq('activo', true)
      .order('orden', { ascending: true }),
  ])


  medirEtapa('relaciones_base')

  if (clientesResultado.error) {
    throw new Error(
      `No se pudieron cargar los clientes: ${clientesResultado.error.message}`
    )
  }

  if (bafResultado.error) {
    throw new Error(
      `No se pudieron cargar los datos BAF: ${bafResultado.error.message}`
    )
  }

  if (portaResultado.error) {
    throw new Error(
      `No se pudieron cargar las líneas PORTA/LN: ${portaResultado.error.message}`
    )
  }

  if (gestionBafResultado.error) {
    throw new Error(
      `No se pudo cargar la gestión BAF: ${gestionBafResultado.error.message}`
    )
  }

  if (gestionPortaResultado.error) {
    throw new Error(
      `No se pudo cargar la gestión PORTA/LN: ${gestionPortaResultado.error.message}`
    )
  }

  if (perfilesResultado.error) {
    throw new Error(
      `No se pudieron cargar los usuarios: ${perfilesResultado.error.message}`
    )
  }

  if (mediosDespachoResultado.error) {
    throw new Error(
      `No se pudieron cargar los medios de despacho: ${mediosDespachoResultado.error.message}`
    )
  }

  if (productosNuevosResultado.error) {
    throw new Error(
      `No se pudieron cargar los productos de la nueva arquitectura: ${productosNuevosResultado.error.message}`
    )
  }

  if (tiposConsultaResultado.error) {
    throw new Error(
      `No se pudieron cargar los tipos de consulta: ${tiposConsultaResultado.error.message}`
    )
  }

  if (estadosConsultaResultado.error) {
    throw new Error(
      `No se pudieron cargar los estados de consulta: ${estadosConsultaResultado.error.message}`
    )
  }

  const tipoConsultaPorId = new Map(
    (tiposConsultaResultado.data ?? []).map((t: any) => [t.id, t])
  )

  const estadoConsultaPorId = new Map(
    (estadosConsultaResultado.data ?? []).map((e: any) => [e.id, e])
  )

  const { productosNuevos, habilitacionesPendientes, detalleBafNuevoResultado, detalleMovilNuevoResultado, gestionBafNuevaResultado, gestionMovilNuevaResultado, documentosDniRespuesta } = await detallesProductosPendientes
  const habilitacionesMoviles = new Map<number, any>()

  const { data: documentosDniResultado, error: errorDocumentosDni } = documentosDniRespuesta

  if (errorDocumentosDni) {
    throw new Error(
      `No se pudo cargar el estado de documentación DNI: ${errorDocumentosDni.message}`
    )
  }


  medirEtapa('detalles_multiproducto')

  const tiposDniPorProducto = new Map<number, Set<string>>()
  for (const documento of documentosDniResultado ?? []) {
    const productoId = Number(documento.producto_operacion_id)
    const tipos = tiposDniPorProducto.get(productoId) ?? new Set<string>()
    tipos.add(String(documento.tipo_documento ?? '').toUpperCase())
    tiposDniPorProducto.set(productoId, tipos)
  }

  const estadoDniProducto = (productoId: number) => {
    const tipos = tiposDniPorProducto.get(Number(productoId)) ?? new Set<string>()
    const completo = tipos.has('DNI_COMPLETO')
    const frenteYDorso = tipos.has('DNI_FRENTE') && tipos.has('DNI_DORSO')
    return completo || frenteYDorso ? 'DNI OK' : 'DNI INCOMPLETO'
  }






  for (const resultado of [detalleBafNuevoResultado, detalleMovilNuevoResultado, gestionBafNuevaResultado, gestionMovilNuevaResultado]) {
    if (resultado.error) throw new Error(`No se pudo cargar la arquitectura multiproducto: ${resultado.error.message}`)
  }

  const estadosBafIds = Array.from(
    new Set(
      [...(gestionBafResultado.data ?? []), ...(gestionBafNuevaResultado.data ?? [])]
        .map((g: any) => g.estado_baf_id)
        .filter(Boolean)
    )
  )

  const estadosPortaIds = Array.from(
    new Set(
      [...(gestionPortaResultado.data ?? []), ...(gestionMovilNuevaResultado.data ?? [])]
        .map((g: any) => g.estado_porta_id)
        .filter(Boolean)
    )
  )

  const estadosBbooIds = Array.from(
    new Set(
      [...(gestionPortaResultado.data ?? []), ...(gestionMovilNuevaResultado.data ?? [])]
        .map((g: any) => g.estado_bboo_id)
        .filter(Boolean)
    )
  )

  const catalogosAnticipados = await catalogosPendientes
  const [estadosBafResultado, estadosPortaResultado, estadosBbooResultado] =
    catalogosAnticipados.every(r => !r.error && Array.isArray(r.data) && r.data.length < 1000)
      ? catalogosAnticipados.map((r, i) => {
          const ids = new Set([estadosBafIds, estadosPortaIds, estadosBbooIds][i])
          return { data: (r.data ?? []).filter(e => ids.has(e.id)), error: null }
        })
      : await Promise.all([
    estadosBafIds.length > 0
      ? admin
          .from('estados_baf')
          .select('id, nombre')
          .in('id', estadosBafIds)
      : Promise.resolve({ data: [], error: null }),

    estadosPortaIds.length > 0
      ? admin
          .from('estados_porta')
          .select('id, nombre')
          .in('id', estadosPortaIds)
      : Promise.resolve({ data: [], error: null }),

    estadosBbooIds.length > 0
      ? admin
          .from('estados_bboo')
          .select('id, nombre')
          .in('id', estadosBbooIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  medirEtapa('catalogos_estados')

  if (estadosBafResultado.error) {
    throw new Error(
      `No se pudieron cargar los Estados BAF: ${estadosBafResultado.error.message}`
    )
  }

  if (estadosPortaResultado.error) {
    throw new Error(
      `No se pudieron cargar los Estados PORTA: ${estadosPortaResultado.error.message}`
    )
  }

  if (estadosBbooResultado.error) {
    throw new Error(
      `No se pudieron cargar los Estados BBOO: ${estadosBbooResultado.error.message}`
    )
  }

  const clientesPorId = new Map(
    (clientesResultado.data ?? []).map((c: any) => [c.id, c])
  )

  const bafPorOperacion = new Map(
    (bafResultado.data ?? []).map((b: any) => [b.operacion_id, b])
  )

  const portaPorOperacion = new Map(
    (portaResultado.data ?? []).map((p: any) => [p.operacion_id, p])
  )

  const estadoBafPorId = new Map(
    (estadosBafResultado.data ?? []).map((e: any) => [e.id, e.nombre])
  )

  const estadoPortaPorId = new Map(
    (estadosPortaResultado.data ?? []).map((e: any) => [e.id, e.nombre])
  )

  const estadoBbooPorId = new Map(
    (estadosBbooResultado.data ?? []).map((e: any) => [e.id, e.nombre])
  )

  const gestionBafPorOperacion = new Map<string, any>(
    (gestionBafResultado.data ?? []).map((g: any) => [
      g.operacion_id,
      {
        ...g,
        estado_nombre: g.estado_baf_id
          ? estadoBafPorId.get(g.estado_baf_id) ?? null
          : null,
      },
    ])
  )

  const gestionPortaPorOperacion = new Map<string, any>(
    (gestionPortaResultado.data ?? []).map((g: any) => [
      g.operacion_id,
      {
        ...g,
        estado_nombre: g.estado_porta_id
          ? estadoPortaPorId.get(g.estado_porta_id) ?? null
          : null,
        estado_vendedor_nombre: g.estado_porta_id
          ? estadoPortaPorId.get(g.estado_porta_id) ?? null
          : null,
        estado_bboo_nombre: g.estado_bboo_id
          ? estadoBbooPorId.get(g.estado_bboo_id) ?? null
          : null,
      },
    ])
  )

  const detalleBafNuevoPorProducto = new Map((detalleBafNuevoResultado.data ?? []).map((x: any) => [x.producto_operacion_id, x]))
  const detalleMovilNuevoPorProducto = new Map((detalleMovilNuevoResultado.data ?? []).map((x: any) => [x.producto_operacion_id, x]))
  const gestionBafNuevaPorProducto = new Map<number, any>((gestionBafNuevaResultado.data ?? []).map((x: any) => [x.producto_operacion_id, x]))
  const gestionMovilNuevaPorProducto = new Map<number, any>((gestionMovilNuevaResultado.data ?? []).map((x: any) => [x.producto_operacion_id, x]))


  const { data: habilitacionesResultado, error: errorHabilitaciones } =
    await habilitacionesPendientes

  medirEtapa('espera_habilitaciones_y_mapas')

  if (errorHabilitaciones) {
    throw new Error(
      `No se pudieron evaluar las habilitaciones móviles: ${errorHabilitaciones.message}`
    )
  }

  for (const habilitacion of habilitacionesResultado ?? []) {
    habilitacionesMoviles.set(
      Number(habilitacion.producto_operacion_id),
      habilitacion
    )
  }


  const productosPorOperacion = new Map<string, any[]>()
  for (const producto of productosNuevos) {
    const gestionBase = producto.tipo_producto === 'BAF'
      ? gestionBafNuevaPorProducto.get(producto.id)
      : gestionMovilNuevaPorProducto.get(producto.id)
    const gestion = gestionBase
      ? {
          ...gestionBase,
          estado_nombre: producto.tipo_producto === 'BAF'
            ? (gestionBase.estado_baf_id ? estadoBafPorId.get(gestionBase.estado_baf_id) ?? null : null)
            : (gestionBase.estado_porta_id ? estadoPortaPorId.get(gestionBase.estado_porta_id) ?? null : null),
          estado_vendedor_nombre: gestionBase.estado_porta_id ? estadoPortaPorId.get(gestionBase.estado_porta_id) ?? null : null,
          estado_bboo_nombre: gestionBase.estado_bboo_id ? estadoBbooPorId.get(gestionBase.estado_bboo_id) ?? null : null,
        }
      : null
    const detalle = producto.tipo_producto === 'BAF'
      ? detalleBafNuevoPorProducto.get(producto.id) ?? null
      : detalleMovilNuevoPorProducto.get(producto.id) ?? null

    const habilitacion =
      habilitacionesMoviles.get(producto.id) ?? null

    const completo = {
      ...producto,
      detalle,
      gestion,
      habilitacion,
      estado_dni: ['PORTA', 'LINEA_NUEVA'].includes(String(producto.tipo_producto))
        ? estadoDniProducto(Number(producto.id))
        : '',
    }
    const lista = productosPorOperacion.get(producto.operacion_id) ?? []
    lista.push(completo)
    productosPorOperacion.set(producto.operacion_id, lista)
  }


  // Datos logísticos de entregas. Se toma la gestión más reciente por operación.
  // Consultas paginadas para no perder registros por el límite de PostgREST.
  // Consultar entregas solo de las operaciones cargadas en esta vista.
  // Evita recorrer toda la tabla de logistica en cada cambio de filtros.
  const entregasResultado = await entregasPendientes
  if (entregasResultado.error) {
    throw new Error(`No se pudieron cargar las gestiones de entrega: ${entregasResultado.error.message}`)
  }
  const gestionesEntregaDatos = [...(entregasResultado.data ?? [])].sort((a: any, b: any) => {
    const fecha = String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))
    if (fecha !== 0) return fecha
    return Number(b.id) - Number(a.id)
  })
  const { data: estadosEntregaDatos, error: errorEstadosEntrega } =
    await estadosEntregaPendientes
  if (errorEstadosEntrega) throw new Error(`No se pudieron cargar los estados logísticos: ${errorEstadosEntrega.message}`)
  const estadosEntregaPorId = new Map((estadosEntregaDatos ?? []).map((e: any) => [Number(e.id), e]))
  const entregaPorOperacion = new Map<string, any>()
  for (const entrega of gestionesEntregaDatos) {
    const id = String(entrega.operacion_id ?? '')
    if (id && !entregaPorOperacion.has(id)) {
      entregaPorOperacion.set(id, {
        ...entrega,
        estado: estadosEntregaPorId.get(Number(entrega.estado_entrega_id)) ?? null,
      })
    }
  }

  // Estado virtual de eSIM: solo cuando toda la operación móvil activa es eSIM
  // y no existe una gestión física. No se inventan código GE ni fecha de entrega.
  const entregasEsimResultado = await entregasEsimPendientes
  if (entregasEsimResultado.error) {
    throw new Error(`No se pudieron cargar las entregas eSIM: ${entregasEsimResultado.error.message}`)
  }
  for (const fila of entregasEsimResultado.data ?? []) {
    const id = String(fila.operacion_id ?? '')
    if (id && !entregaPorOperacion.has(id)) {
      entregaPorOperacion.set(id, {
        operacion_id: id,
        estado: { codigo: 'ENTREGADO', nombre: 'ENTREGADO' },
        codigo_gestion: null,
        fecha_entrega: null,
        es_esim_automatica: true,
      })
    }
  }

  // Fecha efectiva de entrega: último resultado ENTREGADO por gestión.
  const resultadosEntrega = await resultadosEntregaPendientes

  medirEtapa('logistica_y_mapas')

  if (resultadosEntrega.error) {
    throw new Error(
      `No se pudieron consultar las fechas de entrega: ${resultadosEntrega.error.message}`
    )
  }

  const fechaEntregaPorGestion = new Map<string, string>()

  for (const intento of resultadosEntrega.data ?? []) {
    const id = String(intento.gestion_entrega_id)
    const fecha = String(intento.fecha_resultado ?? '')
    const anterior = fechaEntregaPorGestion.get(id)

    if (fecha && (!anterior || fecha > anterior)) {
      fechaEntregaPorGestion.set(id, fecha)
    }
  }

  // Conservar la última entrega exitosa de cada operación,
  // aunque corresponda a una gestión logística anterior.
  const fechaEntregaPorOperacion = new Map<string, string>()

  for (const entrega of gestionesEntregaDatos) {
    const operacionId = String(entrega.operacion_id ?? '')
    const fecha = fechaEntregaPorGestion.get(String(entrega.id))

    if (!operacionId || !fecha) continue

    const anterior = fechaEntregaPorOperacion.get(operacionId)

    if (!anterior || fecha > anterior) {
      fechaEntregaPorOperacion.set(operacionId, fecha)
    }
  }

  for (const [operacionId, entrega] of entregaPorOperacion) {
    entrega.fecha_entrega =
      fechaEntregaPorOperacion.get(operacionId) ?? null
  }


  // Normalizar vendedor para operaciones actuales e históricas.
  const nombreVendedor = (valor: unknown): string => {
    if (typeof valor === 'string') return valor.trim() || '-'

    if (valor && typeof valor === 'object' && !Array.isArray(valor)) {
      const perfil = valor as Record<string, unknown>

      for (const campo of ['vendedor', 'nombre', 'name']) {
        const nombre = perfil[campo]
        if (typeof nombre === 'string' && nombre.trim()) {
          return nombre.trim()
        }
      }
    }

    return '-'
  }

  const operacionesCompletas = operaciones.map((operacion: any) => {
    const gestionPorta =
      gestionPortaPorOperacion.get(operacion.id_operacion) ?? null

    const productosNuevos =
      productosPorOperacion.get(operacion.id_operacion) ?? []

    const tratadaNueva = productosNuevos.some(
      (producto: any) =>
        producto.tipo_producto === 'BAF'
          ? Boolean(producto.gestion?.estado_nombre)
          : ['PORTA', 'LINEA_NUEVA'].includes(
              String(producto.tipo_producto)
            ) &&
            Boolean(producto.gestion?.estado_vendedor_nombre)
    )

    const tratadaHistorica =
      operacion.tipo === 'BAF'
        ? Boolean(
            gestionBafPorOperacion.get(operacion.id_operacion)?.estado_nombre
          )
        : operacion.tipo === 'PORTA'
          ? Boolean(gestionPorta?.estado_vendedor_nombre)
          : false

    return {
      ...operacion,
      vendedor: nombreVendedor(operacion.vendedor),
      cliente: operacion.cliente_id
        ? clientesPorId.get(operacion.cliente_id) ?? null
        : null,
      operaciones_baf:
        bafPorOperacion.get(operacion.id_operacion) ?? null,
      operaciones_porta:
        portaPorOperacion.get(operacion.id_operacion) ?? null,
      gestion_baf:
        gestionBafPorOperacion.get(operacion.id_operacion) ?? null,
      gestion_porta: gestionPorta,
      productos_nuevos: productosNuevos,
      entrega_logistica: entregaPorOperacion.get(String(operacion.id_operacion)) ?? null,
      tratada: tratadaNueva || tratadaHistorica,
    }
  })

  const cantidadLineasGrupo = new Map<string, number>()

  for (const operacion of operacionesCompletas) {
    if (
      operacion.tipo === 'PORTA' &&
      operacion.grupo_operacion
    ) {
      cantidadLineasGrupo.set(
        operacion.grupo_operacion,
        (cantidadLineasGrupo.get(operacion.grupo_operacion) ?? 0) + 1
      )
    }
  }

  const perfiles = perfilesResultado.data ?? []
  const nombresPresentacion: Record<string,string> = Object.create(null)
  for (const p of perfiles) {
    if (p.vendedor && p.nombre) nombresPresentacion[String(p.vendedor)] = String(p.nombre)
  }
  const mostrarNombre = (valor: string) => nombresPresentacion[valor] || valor
  const mostrarNombres = (valor: string) => valor.split(' | ').map(mostrarNombre).join(' | ')


  const mediosDespacho = mediosDespachoResultado.data ?? []
  const medioDespachoPorId = new Map(
    mediosDespacho.map((m: any) => [m.id, m.nombre])
  )

  let companias = Array.from(
    new Set(
      (portaResultado.data ?? [])
        .map((p: any) => p.es_linea_nueva ? lineaNueva.compania_actual : String(p.compania_actual ?? '').trim())
        .filter(Boolean)
    )
  ) as string[]
  companias.sort((a, b) => a.localeCompare(b, 'es'))

  const nombresResponsables = (operacion: any) => {
    const productos = Array.isArray(operacion.productos_nuevos) ? operacion.productos_nuevos : []
    if (productos.length > 0) {
      const nombres = productos.map((p: any) => {
        const id = p.responsable_id || p.gestion?.responsable_id
        if (!id) return 'Sin responsable'
        const perfil = perfiles.find((item: any) => item.id === id)
        return perfil?.vendedor || perfil?.nombre || 'Usuario no disponible'
      })
      return Array.from(new Set(nombres)) as string[]
    }
    const responsableId = operacion.tipo === 'BAF' ? operacion.gestion_baf?.responsable_id : operacion.gestion_porta?.responsable_id
    if (!responsableId) return ['Sin responsable']
    const perfil = perfiles.find((item: any) => item.id === responsableId)
    return [perfil?.vendedor || perfil?.nombre || 'Usuario no disponible']
  }

  const nombreResponsable = (operacion: any) => nombresResponsables(operacion).join(' | ')

  const nombresBboo = (operacion: any) => {
    const productos = Array.isArray(operacion.productos_nuevos) ? operacion.productos_nuevos : []

    if (productos.length > 0) {
      const moviles = productos.filter((p: any) =>
        ['PORTA', 'LINEA_NUEVA'].includes(String(p.tipo_producto))
      )
      if (moviles.length === 0) return ['-']

      const nombres = moviles.map((p: any) => {
        const id = p.gestion?.bboo_id
        if (!id) return 'Sin BBOO asignado'
        const perfil = perfiles.find((item: any) => item.id === id)
        return perfil?.vendedor || perfil?.nombre || 'Usuario no disponible'
      })
      return Array.from(new Set(nombres)) as string[]
    }

    if (operacion.tipo !== 'PORTA') return ['-']
    const id = operacion.gestion_porta?.bboo_id
    if (!id) return ['Sin BBOO asignado']
    const perfil = perfiles.find((item: any) => item.id === id)
    return [perfil?.vendedor || perfil?.nombre || 'Usuario no disponible']
  }

  const nombreBboo = (operacion: any) => nombresBboo(operacion).join(' | ')

  const fechaUltimaGestion = (operacion: any) => {
    if (Array.isArray(operacion.productos_nuevos) && operacion.productos_nuevos.length > 0) {
      const fechas = operacion.productos_nuevos.map((p: any) => p.gestion?.updated_at || p.gestion?.fecha_gestion).filter(Boolean).sort()
      return fechas.length ? fechas[fechas.length - 1] : null
    }
    if (operacion.tipo === 'BAF') {
      return (
        operacion.gestion_baf?.updated_at ||
        operacion.gestion_baf?.fecha_gestion ||
        null
      )
    }

    return operacion.gestion_porta?.updated_at || null
  }

  const consultasCompletas = consultas.map((consulta: any) => {
    const tipoConsulta = tipoConsultaPorId.get(consulta.tipo_consulta_id) as any
    const codigoTipo = String(tipoConsulta?.codigo ?? '')
    const vendedorConsulta = perfiles.find((p: any) => p.id === consulta.vendedor_id)
    const responsableConsulta = consulta.responsable_id
      ? perfiles.find((p: any) => p.id === consulta.responsable_id)
      : null

    const nombreEstado = (id: any) => {
      if (id == null) return null
      const estadoConsulta = estadoConsultaPorId.get(id) as any
      return estadoConsulta?.nombre ? String(estadoConsulta.nombre) : null
    }

    const estadoEsGestionado = (id: any) => {
      if (id == null) return false
      const estadoConsulta = estadoConsultaPorId.get(id) as any
      return String(estadoConsulta?.tipo_estado ?? '').toUpperCase() === 'GESTIONADO'
    }

    let estado = 'Sin gestión'
    let gestionada = false

    if (codigoTipo === 'RELLAMADO_VENTA_GESTION') {
      estado = nombreEstado(consulta.estado_consulta_id) ?? 'Sin gestión'
      gestionada = estadoEsGestionado(consulta.estado_consulta_id)
    } else if (codigoTipo === 'DEUDA_CLIENTE') {
      estado = nombreEstado(consulta.estado_deuda_id) ?? 'Sin gestión'
      gestionada = estadoEsGestionado(consulta.estado_deuda_id)
    } else if (codigoTipo === 'DOMICILIO_COBERTURA') {
      estado = nombreEstado(consulta.estado_cobertura_id) ?? 'Sin gestión'
      gestionada = estadoEsGestionado(consulta.estado_cobertura_id)
    } else if (codigoTipo === 'DOMICILIO_DEUDA') {
      const estadoDeuda = nombreEstado(consulta.estado_deuda_id)
      const estadoCobertura = nombreEstado(consulta.estado_cobertura_id)

      if (estadoDeuda || estadoCobertura) {
        estado = [
          estadoDeuda ? `Deuda: ${estadoDeuda}` : 'Deuda: Sin gestión',
          estadoCobertura ? `Cobertura: ${estadoCobertura}` : 'Cobertura: Sin gestión',
        ].join(' | ')
      }

      gestionada =
        estadoEsGestionado(consulta.estado_deuda_id) &&
        estadoEsGestionado(consulta.estado_cobertura_id)
    } else {
      estado = nombreEstado(consulta.estado_consulta_id) ?? 'Sin gestión'
      gestionada = estadoEsGestionado(consulta.estado_consulta_id)
    }

    return {
      clase: 'CONSULTA' as const,
      id: String(consulta.id),
      fecha_ingreso: consulta.marca_temporal,
      registro: 'CONSULTA',
      tipo: tipoConsulta?.nombre || codigoTipo || 'Consulta',
      tipo_codigo: codigoTipo,
      vendedor:
        vendedorConsulta?.vendedor ||
        vendedorConsulta?.nombre ||
        'Usuario no disponible',
      responsable:
        responsableConsulta?.vendedor ||
        responsableConsulta?.nombre ||
        'Sin asignar',
      cliente: consulta.cliente || '-',
      dni: consulta.dni || '-',
      telefono: consulta.telefono || '-',
      estado,
      gestionada,
      operacion_vinculada: consulta.operacion_id || '-',
      domicilio: consulta.domicilio || '-',
      localidad: consulta.localidad || '-',
      observaciones: consulta.observaciones || '-',
      original: consulta,
    }
  })

  let vendedores = Array.from(
    new Set([
      ...operacionesCompletas
        .map((o: any) => String(o.vendedor ?? '').trim())
        .filter(Boolean),
      ...consultasCompletas
        .map((c: any) => String(c.vendedor ?? '').trim())
        .filter(Boolean),
    ])
  ) as string[]

  let responsables = Array.from(
    new Set([
      ...operacionesCompletas.flatMap((o: any) => nombresResponsables(o)),
      ...consultasCompletas
        .map((c: any) => String(c.responsable ?? '').trim())
        .filter((nombre: string) => nombre && nombre !== 'Sin asignar'),
    ])
  ) as string[]

  let estados = Array.from(
    new Set([
      ...operacionesCompletas.flatMap((o: any) => {
        const p = o.productos_nuevos ?? []
        return p.length
          ? p.map((x: any) =>
              x.tipo_producto === 'BAF'
                ? x.gestion?.estado_nombre || 'Sin gestión'
                : x.habilitacion?.habilitado === false
                  ? 'Pendiente OT'
                  : x.gestion?.estado_nombre || 'Sin gestión'
            )
          : [estadoVisible(o)]
      }),
      ...consultasCompletas
        .map((c: any) => String(c.estado ?? '').trim())
        .filter(Boolean),
    ])
  ) as string[]

  // Los valores de cada estado provienen de su catálogo administrativo,
  // sin depender de las últimas operaciones cargadas en pantalla.
  const nombresCatalogo = (items: any[], extras: string[] = []) =>
    Array.from(new Set([...items.map((x: any) => String(x.nombre ?? '').trim()), ...extras].filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'es'))
  const estadosBaf = nombresCatalogo(catalogosAnticipados[0].data ?? [], ['Sin gestión', 'Pendiente OT'])
  const estadosVendedor = nombresCatalogo(catalogosAnticipados[1].data ?? [], ['Sin gestión'])
  const estadosBboo = nombresCatalogo(catalogosAnticipados[2].data ?? [], ['Sin gestión'])
  const estadosConsulta = nombresCatalogo(estadosConsultaResultado.data ?? [], ['Sin gestión'])

  let bbooAsignados = Array.from(new Set(operacionesCompletas.flatMap((o: any) => nombresBboo(o)))).sort((a, b) => a.localeCompare(b, 'es'))
  const opcionesResultado = await opcionesPendientes
  if (opcionesResultado) {
    if (opcionesResultado.error) throw new Error('No se pudieron cargar las opciones globales: ' + opcionesResultado.error.message)
    const opciones = opcionesResultado.data
    const leerOpciones = (clave: string): string[] => {
      const valores = opciones?.[clave]
      if (!Array.isArray(valores) || valores.some(v => typeof v !== 'string')) throw new Error('Opciones globales inválidas: ' + clave)
      return [...new Set<string>(valores)].sort((a, b) => a.localeCompare(b, 'es'))
    }
    vendedores = leerOpciones('vendedores')
    responsables = leerOpciones('responsables')
    estados = leerOpciones('estados')
    companias = leerOpciones('companias')
    bbooAsignados = leerOpciones('bboo_asignados')
  }
  vendedores.sort((a, b) => a.localeCompare(b, 'es'))
  responsables.sort((a, b) => a.localeCompare(b, 'es'))
  estados.sort((a, b) => a.localeCompare(b, 'es'))

  const hayFiltrosAplicados = Boolean(
    q ||
    filtroRegistro ||
    filtroTipo ||
    filtroVendedor ||
    filtroResponsable ||
    filtroBbooAsignado ||
    filtroEstado ||
    filtroEstadoBaf ||
    filtroEstadoPortaLn ||
    filtroEstadoBboo ||
    filtroSds ||
    filtroDni ||
    filtroTelefono ||
    bandejaActiva ||
    filtrosAvanzados.length > 0
  )

  const filtrosActualesParaBandeja = {
    registro: filtroRegistro,
    tipo: filtroTipo,
    vendedor: filtroVendedor,
    responsable: filtroResponsable,
    bboo_asignado: filtroBbooAsignado,
    estado: filtroEstado,
    estado_baf: filtroEstadoBaf,
    estado_porta_ln: filtroEstadoPortaLn,
    estado_bboo: filtroEstadoBboo,
    sds: filtroSds,
    dni: filtroDni,
    telefono: filtroTelefono,
    avanzados: filtrosAvanzados,
  }

  const puedeGuardarBandeja = Boolean(
    filtroRegistro ||
    filtroTipo ||
    filtroVendedor ||
    filtroResponsable ||
    filtroBbooAsignado ||
    filtroEstado ||
    filtroEstadoBaf ||
    filtroEstadoPortaLn ||
    filtroEstadoBboo ||
    filtroSds ||
    filtroDni ||
    filtroTelefono ||
    filtrosAvanzados.length > 0
  )

  const fechaSoloDiaArgentina = (valor: string | null | undefined) => {
    if (!valor) return ''
    const fecha = new Date(valor)
    if (Number.isNaN(fecha.getTime())) return ''

    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Argentina/Buenos_Aires',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(fecha)
  }

  const movilesGestionados = (operacion: any): any[] =>
    (Array.isArray(operacion.productos_nuevos) ? operacion.productos_nuevos : [])
      .filter((p: any) => ['PORTA', 'LINEA_NUEVA'].includes(String(p.tipo_producto)))

  const datoLogistico = (operacion: any, campo: string): string => {
    const moviles = movilesGestionados(operacion)
    const entrega = operacion.entrega_logistica
    const valores = (obtener: (p: any) => unknown) =>
      Array.from(new Set(moviles.map(obtener).filter((v: any) => v !== null && v !== undefined && String(v).trim() !== '').map(String))).join(' | ')
    switch (campo) {
      case 'legajo_enviado':
        return moviles.length ? (moviles.every((p: any) => p.gestion?.legajo_enviado === true) ? 'Sí' : moviles.some((p: any) => p.gestion?.legajo_enviado === true) ? 'Parcial' : 'No') : ''
      case 'fecha_legajo_enviado':
        return valores((p) => p.gestion?.fecha_legajo_enviado)
      case 'estado_logistico':
        return String(entrega?.estado?.codigo ?? '')
      case 'codigo_gestion_entrega':
        return String(entrega?.codigo_gestion ?? '')
      case 'fecha_lista_entrega':
        return String(entrega?.fecha_lista_entrega ?? '')
      case 'fecha_primera_distribucion':
        return String(entrega?.fecha_primera_distribucion ?? '')
      case 'fecha_reingreso':
        return String(entrega?.fecha_reingreso ?? '')
      case 'fecha_entrega':
        return String(
          fechaEntregaPorOperacion.get(String(operacion.id_operacion ?? operacion.id ?? ''))
          ?? entrega?.fecha_entrega
          ?? ''
        )
      default:
        return ''
    }
  }
  const camposLogistica = new Set([
    'legajo_enviado', 'fecha_legajo_enviado', 'estado_logistico',
    'codigo_gestion_entrega', 'fecha_lista_entrega',
    'fecha_primera_distribucion', 'fecha_reingreso',
    'fecha_entrega',
  ])
  const camposFechaLogistica = new Set([
    'fecha_legajo_enviado', 'fecha_lista_entrega',
    'fecha_primera_distribucion', 'fecha_reingreso',
    'fecha_entrega',
  ])

  const valorCampoAvanzado = (operacion: any, campo: string) => {
    if (campo === 'dni' || campo === 'telefono') {
      const valor = String(valorColumna(operacion, campo) ?? '').trim()
      return valor === '-' ? '' : valor
    }

    if (camposLogistica.has(campo)) {
      const dato = datoLogistico(operacion, campo)
      return camposFechaLogistica.has(campo) ? fechaSoloDiaArgentina(dato || null) : dato
    }

    if (operacion.clase === 'CONSULTA') {
      switch (campo) {
        case 'registro':
          return 'CONSULTA'
        case 'estado':
        case 'estado_consulta':
          return String(operacion.estado ?? '')
        case 'tipo':
        case 'servicios':
          return String(operacion.tipo ?? '')
        case 'vendedor':
          return String(operacion.vendedor ?? '')
        case 'responsable':
          return operacion.responsable === 'Sin asignar'
            ? ''
            : String(operacion.responsable ?? '')
        case 'domicilio':
          return operacion.domicilio === '-'
            ? ''
            : String(operacion.domicilio ?? '')
        case 'localidad':
          return operacion.localidad === '-'
            ? ''
            : String(operacion.localidad ?? '')
        case 'operacion_vinculada':
          return operacion.operacion_vinculada === '-'
            ? ''
            : String(operacion.operacion_vinculada ?? '')
        case 'observaciones':
          return operacion.observaciones === '-'
            ? ''
            : String(operacion.observaciones ?? '')
        case 'documentacion_dni':
          return ''
        default:
          return ''
      }
    }

    const porta = operacion.operaciones_porta
    const gestionPorta = operacion.gestion_porta

    switch (campo) {
      case 'registro':
        return 'VENTA'
      case 'estado':
        return estadoVisible(operacion)
      case 'estado_consulta':
        return ''
      case 'estado_baf':
        return estadosBafVisibles(operacion)
      case 'estado_vendedor':
      case 'estado_bboo': {
        const clave = campo === 'estado_vendedor' ? 'estado_vendedor_nombre' : 'estado_bboo_nombre'
        const moviles = movilesGestionados(operacion)
        return moviles.length
          ? moviles.map((p: any) => p.gestion?.[clave] || 'Sin gestión').join(' | ')
          : operacion.tipo === 'PORTA' ? operacion.gestion_porta?.[clave] || 'Sin gestión' : ''
      }
      case 'tipo':
      case 'servicios':
        return tipoVisible(operacion)
      case 'vendedor':
        return String(operacion.vendedor ?? '')
      case 'responsable': {
        const nombre = nombreResponsable(operacion)
        if (nombre === 'Sin responsable' || nombre === 'Sin BBOO asignado' || nombre === '-') return ''
        return nombre
      }
      case 'bboo':
        return nombreBboo(operacion).replace(/^Sin BBOO asignado$|^-$/, '')
      case 'medio_despacho':
        return movilesGestionados(operacion).length
          ? Array.from(new Set(movilesGestionados(operacion).map((p: any) => p.gestion?.medio_despacho_chip_id ? medioDespachoPorId.get(p.gestion.medio_despacho_chip_id) : '').filter(Boolean))).join(' | ')
          : gestionPorta?.medio_despacho_chip_id
          ? String(medioDespachoPorId.get(gestionPorta.medio_despacho_chip_id) ?? '')
          : ''
      case 'tipo_sim':
        return porta?.tipo_sim === 'ESIM' ? 'eSIM' : String(porta?.tipo_sim ?? '')
      case 'compania_actual':
        return porta?.es_linea_nueva ? lineaNueva.compania_actual : String(porta?.compania_actual ?? '')
      case 'fecha_carga_stl':
        return fechaSoloDiaArgentina(gestionPorta?.fecha_carga_stl)
      case 'fecha_porta':
        return fechaSoloDiaArgentina(gestionPorta?.fecha_porta)
      case 'pin':
        return String(gestionPorta?.pin_lnva_nro ?? '').trim()
      case 'sim_operativo':
        return String(gestionPorta?.sim ?? '').trim()
      case 'numero_seguimiento':
        return String(gestionPorta?.numero_seguimiento ?? '').trim()
      case 'documentacion_dni': {
        const moviles = Array.isArray(operacion.productos_nuevos)
          ? operacion.productos_nuevos.filter((p: any) =>
              ['PORTA', 'LINEA_NUEVA'].includes(String(p.tipo_producto))
            )
          : []
        if (moviles.length === 0) return ''
        return moviles.some((p: any) => p.estado_dni === 'DNI OK')
          ? 'DNI OK'
          : 'DNI INCOMPLETO'
      }
      default:
        return ''
    }
  }

  const valoresSds = (operacion: any): string[] => {
    if (operacion.clase === 'CONSULTA') return []

    const productos = Array.isArray(operacion.productos_nuevos)
      ? operacion.productos_nuevos
      : []

    const valores = productos.length
      ? productos
          .filter((p: any) =>
            ['BAF', 'PORTA', 'LINEA_NUEVA'].includes(p.tipo_producto)
          )
          .map((p: any) => p.gestion?.sds)
      : [
          operacion.gestion_baf?.sds,
          operacion.gestion_porta?.sds,
        ]

    return Array.from(new Set<string>(
      valores
        .map((v: any) => String(v ?? '').trim().toUpperCase())
        .filter(Boolean)
    ))
  }

  const cumpleFiltroAvanzado = (operacion: any, filtro: FiltroAvanzado) => {
    if (filtro.campo === 'sds') {
      if (operacion.clase === 'CONSULTA') return false

      const valores = valoresSds(operacion)
      const buscado = filtro.valor.trim().toUpperCase()

      if (filtro.condicion === 'vacio') return valores.length === 0
      if (filtro.condicion === 'no_vacio') return valores.length > 0

      if (!buscado) return false

      switch (filtro.condicion) {
        case 'es':
          return valores.some(v => v === buscado)
        case 'no_es':
          return !valores.some(v => v === buscado)
        case 'contiene':
          return valores.some(v => v.includes(buscado))
        case 'no_contiene':
          return !valores.some(v => v.includes(buscado))
        case 'comienza_con':
          return valores.some(v => v.startsWith(buscado))
        case 'termina_con':
          return valores.some(v => v.endsWith(buscado))
        default:
          return false
      }
    }

    const actual = valorCampoAvanzado(operacion, filtro.campo).trim()
    const esperado = filtro.valor.trim()

    if (filtro.condicion === 'vacio') return actual === ''
    if (filtro.condicion === 'no_vacio') return actual !== ''

    // En multiproducto cada producto tiene un estado independiente.
    // Comparar valores completos evita coincidencias parciales entre estados.
    if (['estado_baf', 'estado_vendedor', 'estado_bboo'].includes(filtro.campo)) {
      const estados = String(actual).split(' | ').map((valor: string) => valor.toLocaleLowerCase('es').trim()).filter(Boolean)
      const buscado = esperado.toLocaleLowerCase('es')
      if (filtro.condicion === 'es') return estados.includes(buscado)
      if (filtro.condicion === 'no_es') return estados.length > 0 && !estados.includes(buscado)
      return false
    }

    if (['fecha_carga_stl', 'fecha_porta', ...camposFechaLogistica].includes(filtro.campo)) {
      if (!actual || !esperado) return false
      if (filtro.condicion === 'es') return actual === esperado
      if (filtro.condicion === 'antes') return actual < esperado
      if (filtro.condicion === 'despues') return actual > esperado
      if (filtro.condicion === 'entre') {
        return Boolean(filtro.valor2) && actual >= esperado && actual <= filtro.valor2
      }
      return false
    }

    const actualNormalizado = actual.toLocaleLowerCase('es')
    const esperadoNormalizado = esperado.toLocaleLowerCase('es')

    if (filtro.condicion === 'es') return actualNormalizado === esperadoNormalizado
    if (filtro.condicion === 'no_es') return actualNormalizado !== esperadoNormalizado
    if (filtro.condicion === 'contiene') {
      if (!esperadoNormalizado) return false
      return actualNormalizado.includes(esperadoNormalizado)
    }

    return true
  }

  const cumpleFiltrosAvanzados = (operacion: any) => {
    if (filtrosAvanzados.length === 0) return true

    let resultado = cumpleFiltroAvanzado(operacion, filtrosAvanzados[0])

    for (let i = 1; i < filtrosAvanzados.length; i += 1) {
      const filtro = filtrosAvanzados[i]
      const cumple = cumpleFiltroAvanzado(operacion, filtro)
      resultado = filtro.conector === 'OR' ? resultado || cumple : resultado && cumple
    }

    return resultado
  }

  const nombrePerfilPorId = (id: string | null | undefined) => {
    if (!id) return '-'
    const perfil = perfiles.find((item: any) => item.id === id)
    return perfil?.vendedor || perfil?.nombre || 'Usuario no disponible'
  }

  const fechaSoloArgentinaVisual = (valor: string | null | undefined) => {
    if (!valor) return '-'

    if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
      const [anio, mes, dia] = valor.split('-')
      return `${dia}/${mes}/${anio}`
    }

    const fecha = new Date(valor)
    if (Number.isNaN(fecha.getTime())) return '-'

    return new Intl.DateTimeFormat('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(fecha)
  }

  const ultimaGestionPorOperacion = await ultimaGestionPendiente

  const valorColumna = (operacion: any, campo: string) => {
    if (campo === 'ultima_gestion') {
      return operacion.clase === 'CONSULTA'
        ? null
        : ultimaGestionPorOperacion.get(
            String(operacion.id_operacion)
          ) ?? null
    }


    if (camposLogistica.has(campo)) {
      const dato = datoLogistico(operacion, campo)
      return dato || '-'
    }

    if (operacion.clase === 'CONSULTA') {
      switch (campo) {
        case 'fecha_ingreso':
          return operacion.fecha_ingreso || null
        case 'registro':
          return 'CONSULTA'
        case 'tipo':
        case 'servicios':
          return operacion.tipo || 'Consulta'
        case 'vendedor':
          return mostrarNombre(operacion.vendedor || '-')
        case 'responsable':
          return mostrarNombre(operacion.responsable || 'Sin asignar')
        case 'cliente':
          return operacion.cliente || '-'
        case 'dni':
          return operacion.dni || '-'
        case 'telefono':
          return operacion.telefono || '-'
        case 'estado':
          return operacion.estado || 'Sin gestión'
        case 'operacion_vinculada':
          return operacion.operacion_vinculada || '-'
        case 'domicilio':
          return operacion.domicilio || '-'
        case 'localidad':
          return operacion.localidad || '-'
        case 'observaciones':
          return operacion.observaciones || '-'
        case 'general_1':
        case 'general_2':
        case 'general_3':
          return '-'
        default:
          return '-'
      }
    }

    const cliente = operacion.cliente
    const porta = operacion.operaciones_porta
    const gestionPorta = operacion.gestion_porta
    const gestionBaf = operacion.gestion_baf
    const productosNuevos = Array.isArray(operacion.productos_nuevos) ? operacion.productos_nuevos : []
    const esNueva = productosNuevos.length > 0

    if (campo === 'id_mis_referidos') {
      return String(operacion.origen_dato || '').toUpperCase() === 'PSR'
        ? operacion.obs || '-'
        : '-'
    }

    const bafNuevo = productosNuevos.find((p: any) => p.tipo_producto === 'BAF')
    const movilesNuevos = productosNuevos.filter((p: any) => ['PORTA', 'LINEA_NUEVA'].includes(p.tipo_producto))
    const valoresMoviles = (fn: (p: any) => any) => movilesNuevos.map(fn).filter((v: any) => v !== null && v !== undefined && String(v).trim() !== '').join(' | ') || '-'

    if (esNueva) {
      switch (campo) {
        case 'tipo': return tipoVisible(operacion)
        case 'servicios': return tipoVisible(operacion)
        case 'responsable': return mostrarNombres(nombreResponsable(operacion))
        case 'numero_linea': return valoresMoviles((p) => p.detalle?.numero_linea)
        case 'compania_actual': return valoresMoviles((p) => (p.tipo_producto === 'LINEA_NUEVA' ? lineaNueva.compania_actual : p.detalle?.compania_actual))
        case 'tipo_sim': return valoresMoviles((p) => p.detalle?.tipo_sim === 'ESIM' ? 'eSIM' : p.detalle?.tipo_sim)
        case 'plan_acordado': return valoresMoviles((p) => p.plan_snapshot)
        case 'plan_cargado': return valoresMoviles((p) => p.gestion?.plan_cargado)
        case 'estado_vendedor': return valoresMoviles((p) => p.gestion?.estado_vendedor_nombre || 'Sin gestión')
        case 'estado_bboo': return valoresMoviles((p) => p.gestion?.estado_bboo_nombre || 'Sin gestión')
        case 'estado_baf': return estadosBafVisibles(operacion) || '-'
        case 'bboo': return valoresMoviles((p) => mostrarNombre(nombrePerfilPorId(p.gestion?.bboo_id)))
        case 'fecha_carga_stl': return movilesNuevos.find((p: any) => p.gestion?.fecha_carga_stl)?.gestion?.fecha_carga_stl || null
        case 'fecha_porta': return movilesNuevos.find((p: any) => p.gestion?.fecha_porta)?.gestion?.fecha_porta || null
        case 'medio_despacho_chip': return valoresMoviles((p) => p.gestion?.medio_despacho_chip_id ? medioDespachoPorId.get(p.gestion.medio_despacho_chip_id) : '')
        case 'numero_seguimiento': return valoresMoviles((p) => p.gestion?.numero_seguimiento)
        case 'pin': return valoresMoviles((p) => p.gestion?.pin_lnva_nro)
        case 'sim_operativo': return valoresMoviles((p) => p.gestion?.sim)
        case 'sds': return [bafNuevo?.gestion?.sds, ...movilesNuevos.map((p: any) => p.gestion?.sds)].filter(Boolean).join(' | ') || '-'
        case 'fecha_instalacion': return bafNuevo?.gestion?.fecha_instalacion || null
        case 'orden_trabajo': return bafNuevo?.gestion?.orden_trabajo || '-'
      }
    }

    switch (campo) {
      case 'fecha_ingreso':
        return operacion.fecha_hora || null
      case 'registro':
        return 'VENTA'
      case 'tipo':
      case 'servicios':
        return tipoVisible(operacion)
      case 'estado':
        return estadoVisible(operacion)
      case 'vendedor':
        return mostrarNombre(operacion.vendedor || '-')
      case 'responsable':
        return mostrarNombres(nombreResponsable(operacion))
      case 'cliente':
        return nombreCliente(cliente)
      case 'dni':
        return cliente?.dni || '-'
      case 'telefono':
        return cliente?.telefono || '-'
      case 'numero_linea':
        return operacion.tipo === 'PORTA' ? porta?.numero_linea || '-' : '-'
      case 'compania_actual':
        return operacion.tipo === 'PORTA' ? (porta?.es_linea_nueva ? lineaNueva.compania_actual : porta?.compania_actual || '-') : '-'
      case 'tipo_sim':
        if (operacion.tipo !== 'PORTA') return '-'
        return porta?.tipo_sim === 'ESIM' ? 'eSIM' : porta?.tipo_sim || '-'
      case 'plan_acordado':
        return operacion.tipo === 'PORTA' ? porta?.gigas_acordados || '-' : '-'
      case 'plan_cargado':
        return operacion.tipo === 'PORTA' ? gestionPorta?.plan_cargado || '-' : '-'
      case 'estado_vendedor':
        return operacion.tipo === 'PORTA'
          ? gestionPorta?.estado_vendedor_nombre || 'Sin gestión'
          : '-'
      case 'estado_bboo':
        return operacion.tipo === 'PORTA'
          ? gestionPorta?.estado_bboo_nombre || 'Sin gestión'
          : '-'
      case 'estado_baf':
        return operacion.tipo === 'BAF'
          ? gestionBaf?.estado_nombre || 'Sin gestión'
          : '-'
      case 'bboo':
        return operacion.tipo === 'PORTA'
          ? nombrePerfilPorId(gestionPorta?.bboo_id)
          : '-'
      case 'fecha_carga_stl':
        return operacion.tipo === 'PORTA' ? gestionPorta?.fecha_carga_stl || null : null
      case 'fecha_porta':
        return operacion.tipo === 'PORTA' && !porta?.es_linea_nueva
          ? gestionPorta?.fecha_porta || null
          : null
      case 'medio_despacho_chip':
        return operacion.tipo === 'PORTA' && gestionPorta?.medio_despacho_chip_id
          ? medioDespachoPorId.get(gestionPorta.medio_despacho_chip_id) || '-'
          : '-'
      case 'numero_seguimiento':
        return operacion.tipo === 'PORTA' ? gestionPorta?.numero_seguimiento || '-' : '-'
      case 'pin':
        return operacion.tipo === 'PORTA' ? gestionPorta?.pin_lnva_nro || '-' : '-'
      case 'sim_operativo':
        return operacion.tipo === 'PORTA' ? gestionPorta?.sim || '-' : '-'
      case 'sds':
        return operacion.tipo === 'BAF'
          ? gestionBaf?.sds || '-'
          : gestionPorta?.sds || '-'
      case 'fecha_instalacion':
        return operacion.tipo === 'BAF' ? gestionBaf?.fecha_instalacion || null : null
      case 'orden_trabajo':
        return operacion.tipo === 'BAF' ? gestionBaf?.orden_trabajo || '-' : '-'
      default:
        return '-'
    }
  }

  const renderColumna = (operacion: any, campo: string) => {
    const valor = valorColumna(operacion, campo)

    if (campo === 'ultima_gestion') {
      return valor
        ? <FechaDosLineas fecha={String(valor)} />
        : <span />
    }


    if (campo === 'fecha_ingreso') {
      return <FechaDosLineas fecha={valor ? String(valor) : null} />
    }

    if (['fecha_carga_stl', 'fecha_porta', 'fecha_instalacion', ...camposFechaLogistica].includes(campo)) {
      return <span>{fechaSoloArgentinaVisual(valor ? String(valor) : null)}</span>
    }

    if (campo === 'tipo' || campo === 'servicios') {
      return (
        <span className="inline-block max-w-full rounded-full bg-gray-100 dark:bg-slate-800 px-2 py-1 text-[11px] font-semibold text-gray-700 dark:text-slate-300">
          {String(valor ?? '-')}
        </span>
      )
    }

    if (['estado_vendedor', 'estado_bboo', 'estado_baf'].includes(campo)) {
      return (
        <span
          className="inline-block max-h-10 max-w-full overflow-hidden rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 text-[11px] leading-4 text-gray-700 dark:text-slate-300"
          title={String(valor ?? '-')}
        >
          {String(valor ?? '-')}
        </span>
      )
    }

    return (
      <div
        className="max-h-10 overflow-hidden break-words leading-5"
        title={String(valor ?? '-')}
      >
        {String(valor ?? '-')}
      </div>
    )
  }

  const anchoTabla = columnasVista.reduce((total: number, columna: any) => total + columna.ancho, 0)

  const registrosGestion = [
    ...operacionesCompletas,
    ...consultasCompletas,
  ]

  const registrosFiltrados = usarMotorSql ? registrosGestion : registrosGestion.filter((registro: any) => {
    const esConsulta = registro.clase === 'CONSULTA'

    if (filtroRegistro) {
      const claseRegistro = esConsulta ? 'CONSULTA' : 'VENTA'
      if (claseRegistro !== filtroRegistro) return false
    }

    if (filtroTipo) {
      if (esConsulta) {
        if (String(registro.tipo_codigo ?? '').toUpperCase() !== filtroTipo) {
          return false
        }
      } else {
        const tipos = tiposOperacion(registro)
        if (!tipos.includes(filtroTipo)) return false
      }
    }

    if (filtroVendedor) {
      if (String(registro.vendedor ?? '') !== filtroVendedor) return false
    }

    if (filtroBbooAsignado && (esConsulta || !nombresBboo(registro).includes(filtroBbooAsignado))) return false

    if (filtroResponsable) {
      if (esConsulta) {
        if (String(registro.responsable ?? '') !== filtroResponsable) return false
      } else {
        if (!nombresResponsables(registro).includes(filtroResponsable)) {
          return false
        }
      }
    }

    if (filtroEstado) {
      if (esConsulta) {
        if (String(registro.estado ?? '') !== filtroEstado) return false
      } else {
        if (!estadoVisible(registro).includes(filtroEstado)) return false
      }
    }

    if (filtroDni || filtroTelefono) {
      const dni = String(valorColumna(registro, 'dni') ?? '').trim()
      const telefono = String(valorColumna(registro, 'telefono') ?? '').trim()
      const digitos = (texto: string) => texto.replace(/\D/g, '')
      if (filtroDni && (!digitos(filtroDni) || !digitos(dni).includes(digitos(filtroDni)))) return false
      if (filtroTelefono && (!digitos(filtroTelefono) || !digitos(telefono).includes(digitos(filtroTelefono)))) return false
    }

    if (filtroEstadoBaf && !cumpleFiltroAvanzado(registro, { campo: 'estado_baf', condicion: 'es', valor: filtroEstadoBaf, valor2: '', conector: 'AND' })) return false
    if (filtroEstadoPortaLn && !cumpleFiltroAvanzado(registro, { campo: 'estado_vendedor', condicion: 'es', valor: filtroEstadoPortaLn, valor2: '', conector: 'AND' })) return false
    if (filtroEstadoBboo && !cumpleFiltroAvanzado(registro, { campo: 'estado_bboo', condicion: 'es', valor: filtroEstadoBboo, valor2: '', conector: 'AND' })) return false
    if (filtroSds && !cumpleFiltroAvanzado(registro, {
      campo: 'sds',
      condicion: 'contiene',
      valor: filtroSds,
      valor2: '',
      conector: 'AND',
    })) return false

    if (!cumpleFiltrosAvanzados(registro)) return false

    if (!q) return true

    if (esConsulta) {
      const texto = [
        registro.id,
        registro.registro,
        registro.tipo,
        registro.tipo_codigo,
        registro.vendedor,
        registro.responsable,
        registro.cliente,
        registro.dni,
        registro.telefono,
        registro.estado,
        registro.operacion_vinculada,
        registro.domicilio,
        registro.localidad,
        registro.observaciones,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()

      return texto.includes(q)
    }

    if (valoresSds(registro).some(
      sds => sds.toLowerCase().includes(q.toLowerCase())
    )) return true

    const cliente = registro.cliente
    const porta = registro.operaciones_porta

    const texto = [
      registro.id_operacion,
      registro.vendedor,
      nombreResponsable(registro),
      nombreBboo(registro),
      registro.origen_dato,
      registro.obs,
      cliente?.dni,
      cliente?.nombre,
      cliente?.apellido,
      cliente?.telefono,
      porta?.nim,
      porta?.numero_linea,
      lineaVisible(registro, cantidadLineasGrupo),
      productoVisible(registro),
      estadoVisible(registro),
      ...(registro.productos_nuevos ?? []).flatMap((p: any) => [
        p.tipo_producto,
        p.plan_snapshot,
        p.producto_snapshot,
        p.detalle?.nim,
        p.detalle?.numero_linea,
        (p.tipo_producto === 'LINEA_NUEVA' ? lineaNueva.compania_actual : p.detalle?.compania_actual),
      ]),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()

    return texto.includes(q)
  })

  /*
   * Orden cronológico fijo de Gestión de Ventas.
   * Los filtros y la disposición de columnas no alteran el orden de las filas.
   * Más reciente primero, según la fecha original de ingreso.
   */
  const ordenSql = new Map((paginaSql?.registros ?? []).map((r, i) => [r.registro + ':' + r.id, i]))
  const ventas = [...registrosFiltrados].sort((a: any, b: any) => {
    if (usarMotorSql) {
      const clave = (r: any) => r.clase === 'CONSULTA' ? 'CONSULTA:' + r.id : 'VENTA:' + r.id_operacion
      return (ordenSql.get(clave(a)) ?? 0) - (ordenSql.get(clave(b)) ?? 0)
    }
    const fechaA = new Date(
      a.clase === 'CONSULTA' ? a.fecha_ingreso : a.fecha_hora || 0
    ).getTime()

    const fechaB = new Date(
      b.clase === 'CONSULTA' ? b.fecha_ingreso : b.fecha_hora || 0
    ).getTime()

    return fechaB - fechaA
  })


  medirEtapa('construccion_filtros_orden')
  if (process.env.NODE_ENV === 'development' || process.env.PGL_PERF_GESTION === '1') {
    console.info('[PGL PERF GestionVentas]', JSON.stringify({
      fuente_busqueda: usarV9 ? 'rpc_v9' : usarMotorSql ? 'rpc_v8' : 'legacy',
      total_coincidencias: paginaSql?.total ?? null,
      opciones: { vendedores: vendedores.length, responsables: responsables.length, estados: estados.length, companias: companias.length, bboo: bbooAsignados.length },
      fuente_relaciones: (await relacionesRpcPendientes) ? 'rpc' : 'legacy',
      etapas_ms: perfEtapas,
      total_pre_render_ms: Math.round(performance.now() - perfInicio),
      operaciones: operaciones.length,
      consultas: consultas.length,
      filas: ventas.length,
    }))
  }

  perf.finalizar()
  return (
    <main className="min-h-screen bg-gray-50 dark:bg-slate-950">
      <AppHeader
        rol={profile.rol}
        usuario={
          profile.nombre?.trim() ||
          user.email ||
          'Usuario'
        }
        actual="GESTION_VENTAS"
        puedeGestionarVentas={true}
      />

      <MarcoGestionVentas>
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100">
            Gestión de Ventas
          </h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
            Gestión operativa de BAF, Portabilidad y Línea Nueva.
          </p>
        </div>

        <ExportarVentas
          puedeExportar={
            profile.rol === 'BBOO' ||
            profile.rol === 'SUPERVISOR' ||
            profile.rol === 'ADMIN' ||
            (profile.rol === 'VENDEDOR' && profile.puede_gestionar_ventas === true)
          }
        />

        <BandejasGestionVentas
          bandejas={(bandejasResultado ?? []).map((b: any) => ({
            id: String(b.id),
            nombre: String(b.nombre ?? ''),
            filtros: b.filtros ?? {},
          }))}
          filtrosActuales={filtrosActualesParaBandeja}
          puedeGuardar={puedeGuardarBandeja}
          bandejaActiva={bandejaActiva}
        />

        <form
          data-panel-filtros
          method="get"
          className="mb-6 grid grid-cols-1 gap-3 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 md:grid-cols-2 xl:grid-cols-6"
        >
          {usarMotorSql && <input type="hidden" name="por_pagina" value={porPagina} />}
          {usarMotorSql && ordenUltimaGestion && (
            <input
              type="hidden"
              name="orden_ultima_gestion"
              value={ordenUltimaGestion}
            />
          )}
          {usarV9 ? (
            <BuscadorGestionVentas
              key={JSON.stringify([user.id, params?.buscar_por, exacta, params?.q])}
              usuario={user.id}
              campoInicial={params?.buscar_por || q ? campo : null}
              exacta={exacta}
              valor={params?.q ?? ''}
            />
          ) : (
            <>
              <div className="md:col-span-2 xl:col-span-2">
                <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400">
                  Buscar
                </label>
                <input
                  type="text"
                  name="q"
                  defaultValue={params?.q ?? ''}
                  placeholder="ID, GE, cliente, domicilio, DNI, teléfono, NIM, línea, SDS, vendedor..."
                  className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-gray-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400">DNI</label>
                <input
                  type="text"
                  name="dni"
                  inputMode="numeric"
                  defaultValue={filtroDni}
                  placeholder="Buscar DNI..."
                  className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-gray-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400">Teléfono</label>
                <input
                  type="text"
                  name="telefono"
                  inputMode="tel"
                  defaultValue={filtroTelefono}
                  placeholder="Buscar teléfono..."
                  className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-gray-900 dark:text-slate-100"
                />
              </div>
            </>
          )}

          {!esBboo && (
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400">
                Registro
              </label>
              <select
                name="registro"
                defaultValue={filtroRegistro}
                className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-gray-900 dark:text-slate-100"
              >
                <option value="">Todos</option>
                <option value="VENTA">Venta</option>
                <option value="CONSULTA">Consulta</option>
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400">
              Tipo
            </label>
            <select
              name="tipo"
              defaultValue={filtroTipo}
              className="w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-gray-900 dark:text-slate-100"
            >
              <option value="">Todos</option>
              <option value="BAF">BAF</option>
              <option value="PORTA">PORTA</option>
              <option value="LN">Línea Nueva</option>
              {!esBboo &&
                (tiposConsultaResultado.data ?? []).map((tipo: any) => (
                  <option key={`consulta-${tipo.id}`} value={tipo.codigo}>
                    {tipo.nombre}
                  </option>
                ))}
            </select>
          </div>

          <div className="flex flex-col justify-end">
            <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400">
              Vendedor
            </label>
            <select
              name="vendedor"
              defaultValue={filtroVendedor}
              className="h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-gray-900 dark:text-slate-100"
            >
              <option value="">Todos</option>
              {vendedores.map((v) => (
                <option key={v} value={v}>
                  {mostrarNombre(v)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col justify-end">
            <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400">
              Responsable Asignado
            </label>
            <select
              name="responsable"
              defaultValue={filtroResponsable}
              className="h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-gray-900 dark:text-slate-100"
            >
              <option value="">Todos</option>
              {responsables.map((r) => (
                <option key={r} value={r}>
                  {mostrarNombre(r)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col justify-end">
            <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400">BBOO Asignado</label>
            <select name="bboo_asignado" defaultValue={filtroBbooAsignado} className="h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-gray-900 dark:text-slate-100">
              <option value="">Todos</option>
              {bbooAsignados.filter(v => v !== '-').map(v => <option key={v} value={v}>{mostrarNombre(v)}</option>)}
            </select>
          </div>

          <div className="flex flex-col justify-end">
            <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400">Estado BAF</label>
            <select name="estado_baf" defaultValue={filtroEstadoBaf} className="h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-gray-900 dark:text-slate-100">
              <option value="">Todos</option>
              {estadosBaf.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </div>

          <div className="flex flex-col justify-end">
            <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400">Estado Vendedor Porta LN</label>
            <select name="estado_porta_ln" defaultValue={filtroEstadoPortaLn} className="h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-gray-900 dark:text-slate-100">
              <option value="">Todos</option>
              {estadosVendedor.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </div>

          <div className="flex flex-col justify-end">
            <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400">Estado BBOO</label>
            <select name="estado_bboo" defaultValue={filtroEstadoBboo} className="h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-gray-900 dark:text-slate-100">
              <option value="">Todos</option>
              {estadosBboo.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </div>

          {!usarV9 && (
            <div className="flex flex-col justify-end">
              <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-slate-400">SDS</label>
              <input
                type="text"
                name="sds"
                defaultValue={filtroSds}
                placeholder="Buscar SDS..."
                className="h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-gray-900 dark:text-slate-100"
              />
            </div>
          )}

          {filtroEstado && <input type="hidden" name="estado" value={filtroEstado} />}

          <FiltrosAvanzadosVentas
            habilitarSds
            estados={estados}
            estadosBaf={estadosBaf}
            estadosVendedor={estadosVendedor}
            estadosBboo={estadosBboo}
            estadosConsulta={estadosConsulta}
            vendedores={vendedores}
            responsables={responsables}
            bbooAsignados={bbooAsignados}
            nombresPresentacion={{ ...nombresPresentacion }}
            mediosDespacho={mediosDespacho.map((m: any) => String(m.nombre ?? '')).filter(Boolean)}
            companias={companias}
            tiposConsulta={(tiposConsultaResultado.data ?? [])
              .map((tipo: any) => String(tipo.codigo ?? ''))
              .filter(Boolean)}
            iniciales={filtrosAvanzados}
          />

          <div className="flex flex-wrap items-end gap-2 md:col-span-2 xl:col-span-6">
            <button
              type="submit"
              className={`rounded-lg bg-red-600 px-5 py-2 font-semibold text-white hover:bg-red-700 ${
                hayFiltrosAplicados
                  ? 'animate-pulse ring-2 ring-red-300 ring-offset-2'
                  : ''
              }`}
            >
              Aplicar filtros
            </button>
            <a
              href="/gestion-ventas"
              className="rounded-lg border border-gray-300 dark:border-slate-600 px-4 py-2 text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700"
            >
              Limpiar
            </a>
          </div>
        </form>

        {usarMotorSql && paginaSql ? (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-600 dark:text-slate-300">
            <div>
              {paginaSql.total === 0
                ? 'No se encontraron registros'
                : `Mostrando ${(paginaSql.pagina - 1) * paginaSql.por_pagina + 1}–${Math.min(paginaSql.pagina * paginaSql.por_pagina, paginaSql.total)} de ${paginaSql.total.toLocaleString('es-AR')} registros`}
              {paginaSql.total_paginas > 0 && (
                <span className="ml-2 text-gray-500 dark:text-slate-400">
                  Página {paginaSql.pagina} de {paginaSql.total_paginas.toLocaleString('es-AR')}
                </span>
              )}
            </div>
            <form method="get" className="flex items-center gap-2">
              {Array.from(parametrosPagina.entries()).map(([clave, valor]) => (
                <input key={clave} type="hidden" name={clave} value={valor} />
              ))}
              <label htmlFor="gestion-por-pagina">Registros por página</label>
              <select
                id="gestion-por-pagina"
                name="por_pagina"
                defaultValue={porPagina}
                className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
              >
                {[25, 50, 100, 200].map(cantidad => (
                  <option key={cantidad} value={cantidad}>{cantidad}</option>
                ))}
              </select>
              <button type="submit" className="rounded-lg border border-gray-300 px-3 py-1.5 font-semibold hover:bg-gray-100 dark:border-slate-600 dark:hover:bg-slate-700">Aplicar</button>
            </form>
          </div>
        ) : (
          <div className="mb-3 text-sm text-gray-500 dark:text-slate-400">
            {ventas.length} {ventas.length === 1 ? 'registro' : 'registros'}
          </div>
        )}

        <p className="mb-2 hidden text-xs text-gray-500 dark:text-slate-400 lg:block">Doble clic sobre una fila para gestionar el registro (o Enter con la fila seleccionada).</p>
        <TablaGestionScroll>
          <table
            className="table-fixed text-left text-[13px]"
            style={{ width: `${anchoTabla}px`, minWidth: '100%' }}
          >
            <colgroup>
              {columnasVista.map((columna: any) => (
                <col
                  key={columna.campo}
                  style={{ width: `${columna.ancho}px` }}
                />
              ))}
            </colgroup>

            <thead className="bg-gray-50 dark:bg-slate-950 text-[11px] uppercase text-gray-500 dark:text-slate-400">
              <tr>
                {columnasVista.map((columna: any) => (
                  <th
                    key={columna.campo}
                    className="px-2 py-3"
                    title={columna.etiqueta}
                    aria-sort={
                      columna.campo === 'ultima_gestion' && usarMotorSql
                        ? ordenUltimaGestion === 'desc'
                          ? 'descending'
                          : ordenUltimaGestion === 'asc'
                            ? 'ascending'
                            : 'none'
                        : undefined
                    }
                  >
                    {columna.campo === 'ultima_gestion' && usarMotorSql ? (
                      <a
                        href={urlOrdenUltimaGestion}
                        className="inline-flex items-center gap-1 cursor-pointer hover:text-red-600 dark:hover:text-red-400"
                        title={
                          siguienteOrdenUltimaGestion === 'desc'
                            ? 'Ordenar por gestion mas reciente'
                            : siguienteOrdenUltimaGestion === 'asc'
                              ? 'Ordenar por gestion mas antigua'
                              : 'Restablecer orden por fecha de ingreso'
                        }
                      >
                        {columna.etiqueta}
                        <span
                          aria-hidden="true"
                          className={
                            ordenUltimaGestion
                              ? 'text-sm font-bold text-red-600 dark:text-red-400'
                              : 'text-sm text-gray-400'
                          }
                        >
                          {ordenUltimaGestion === 'desc'
                            ? '↓'
                            : ordenUltimaGestion === 'asc'
                              ? '↑'
                              : '↕'}
                        </span>
                      </a>
                    ) : (
                      columna.etiqueta
                    )}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
              {ventas.map((operacion: any) => {
                const esConsultaFila = operacion.clase === 'CONSULTA'
                const hrefGestion = esConsultaFila
                  ? operacion.tipo_codigo === 'RELLAMADO_VENTA_GESTION' && operacion.original?.responsable_id === user.id && operacion.operacion_vinculada && operacion.operacion_vinculada !== '-'
                    ? `/gestion-ventas/${encodeURIComponent(String(operacion.operacion_vinculada))}?consulta=${encodeURIComponent(String(operacion.id))}`
                    : `/gestion-ventas/consulta/${encodeURIComponent(String(operacion.id))}`
                  : `/gestion-ventas/${encodeURIComponent(operacion.id_operacion)}`

                return (
                <FilaGestionVentas
                  href={hrefGestion}
                  key={
                    esConsultaFila
                      ? `consulta-${operacion.id}`
                      : `venta-${operacion.id_operacion}`
                  }
                  className={
                    esConsultaFila
                      ? operacion.gestionada
                        ? 'align-top bg-green-50 dark:bg-green-950/35 hover:bg-green-100 dark:hover:bg-green-900'
                        : 'align-top bg-yellow-100 dark:bg-yellow-950/50 hover:bg-yellow-200 dark:hover:bg-yellow-900'
                      : operacion.tratada
                        ? 'align-top bg-green-200 dark:bg-green-950/65 hover:bg-green-300 dark:hover:bg-green-900'
                        : 'align-top hover:bg-gray-50 dark:hover:bg-slate-700'
                  }
                >
                  {columnasVista.map((columna: any) => (
                    <td
                      key={columna.campo}
                      className={
                        columna.campo === 'vendedor'
                          ? 'px-2 py-3 font-semibold text-gray-900 dark:text-slate-100'
                          : 'px-2 py-3 text-gray-600 dark:text-slate-300'
                      }
                    >
                      {renderColumna(operacion, columna.campo)}
                    </td>
                  ))}

                </FilaGestionVentas>
                )
              })}

              {ventas.length === 0 && (
                <tr>
                  <td
                    colSpan={Math.max(1, columnasVista.length)}
                    className="px-4 py-10 text-center text-gray-500 dark:text-slate-400"
                  >
                    No se encontraron registros.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </TablaGestionScroll>

        <div className="space-y-3 lg:hidden">
          {ventas.map((operacion: any) => (
            <div
              key={
                operacion.clase === 'CONSULTA'
                  ? `consulta-${operacion.id}`
                  : `venta-${operacion.id_operacion}`
              }
              className={
                operacion.clase === 'CONSULTA'
                  ? operacion.gestionada
                    ? 'rounded-2xl border border-green-100 dark:border-green-800 bg-green-50 dark:bg-green-950/35 p-4 hover:bg-green-100 dark:hover:bg-green-900'
                    : 'rounded-2xl border border-yellow-200 dark:border-yellow-800 bg-yellow-100 dark:bg-yellow-950/50 p-4 hover:bg-yellow-200 dark:hover:bg-yellow-900'
                  : operacion.tratada
                    ? 'rounded-2xl border border-green-300 dark:border-green-800 bg-green-200 dark:bg-green-950/65 p-4 hover:bg-green-300 dark:hover:bg-green-900'
                    : 'rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4'
              }
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {columnasVista.map((columna: any) => (
                  <div key={columna.campo}>
                    <div className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-slate-400">
                      {columna.etiqueta}
                    </div>
                    <div className="mt-1 text-sm text-gray-700 dark:text-slate-300">
                      {renderColumna(operacion, columna.campo)}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 border-t border-gray-100 dark:border-slate-700 pt-3 text-right">
                {operacion.clase === 'CONSULTA' ? (
                  <a
                    href={
                      operacion.tipo_codigo === 'RELLAMADO_VENTA_GESTION' &&
                      operacion.original?.responsable_id === user.id &&
                      operacion.operacion_vinculada &&
                      operacion.operacion_vinculada !== '-'
                        ? `/gestion-ventas/${encodeURIComponent(String(operacion.operacion_vinculada))}?consulta=${encodeURIComponent(String(operacion.id))}`
                        : `/gestion-ventas/consulta/${encodeURIComponent(String(operacion.id))}`
                    }
                    className="text-sm font-semibold text-amber-700 dark:text-amber-300 hover:text-amber-800 dark:hover:text-amber-200"
                  >
                    Gestionar
                  </a>
                ) : (
                  <a
                    href={`/gestion-ventas/${encodeURIComponent(
                      operacion.id_operacion
                    )}`}
                    className="text-sm font-semibold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
                  >
                    Gestionar
                  </a>
                )}
              </div>
            </div>
          ))}

          {ventas.length === 0 && (
            <div className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-8 text-center text-gray-500 dark:text-slate-400">
              No se encontraron registros.
            </div>
          )}
        </div>
        {usarMotorSql && paginaSql && paginaSql.total_paginas > 1 && (
          <nav aria-label="Paginación de Gestión de Ventas" className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {paginaSql.pagina > 1 ? (
              <a href={urlPagina(paginaSql.pagina - 1)} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">Anterior</a>
            ) : (
              <span className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-400 dark:border-slate-700">Anterior</span>
            )}
            <span className="px-3 text-sm text-gray-700 dark:text-slate-200">Página {paginaSql.pagina} de {paginaSql.total_paginas}</span>
            {paginaSql.pagina < paginaSql.total_paginas ? (
              <a href={urlPagina(paginaSql.pagina + 1)} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">Siguiente</a>
            ) : (
              <span className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-400 dark:border-slate-700">Siguiente</span>
            )}
          </nav>
        )}
      </MarcoGestionVentas>
    </main>
  )
}
