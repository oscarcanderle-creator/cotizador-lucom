import { NextResponse } from 'next/server'
import { createClient } from '../../../../utils/supabase/server'
import { createAdminClient } from '../../../../utils/supabase/admin'

const LOTE = 500

function norm(valor: unknown): string {
  return String(valor ?? '').trim().toUpperCase().replace(/\s+/g, ' ')
}

function claveVendedor(valor: unknown): string {
  return norm(String(valor ?? '').replace(/\s*<[^<>]*>\s*$/, ''))
}

function siglaVendedor(valor: unknown): string | null {
  const sigla = norm(valor).split(' ')[0]
  return /^[A-Z0-9]{2}$/.test(sigla) ? sigla : null
}

function fechaArgentina(valor: string | null): string | null {
  if (!valor) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor

  const fecha = new Date(valor)
  if (Number.isNaN(fecha.valueOf())) return null

  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(fecha)

  const tomar = (tipo: string) =>
    partes.find(p => p.type === tipo)?.value ?? ''

  return `${tomar('year')}-${tomar('month')}-${tomar('day')}`
}

function fechaValida(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false
  const fecha = new Date(`${valor}T12:00:00Z`)
  return !Number.isNaN(fecha.valueOf()) &&
    fecha.toISOString().slice(0, 10) === valor
}

function indicadoresVacios() {
  return {
    baf_ingresadas: 0,
    baf_cargadas: 0,
    baf_finalizadas: 0,
    baf_canceladas: 0,
    baf_asignadas: 0,
    baf_backlog: 0,
    porta_ingresadas: 0,
    porta_activadas: 0,
    ln_ingresadas: 0,
    ln_activadas: 0,
    movil_ingresadas: 0,
    movil_activadas: 0,
    fwa_ingresadas: 0,
    fwa_cargadas: 0,
  }
}

type Indicadores = ReturnType<typeof indicadoresVacios>
type Indicador = keyof Indicadores

function categoriaBaf(plan: unknown, sds: unknown): string {
  if (norm(plan) === 'AÑADIR TV') return 'AÑADIR TV'
  if (norm(sds).endsWith('FAE')) return '2PLAY'
  if (norm(sds).endsWith('TAE')) return '3PLAY'
  return 'SIN CLASIFICAR'
}

function normalizarPlan(valor: unknown): string {
  const texto = norm(valor)
  const coincidencia = texto.match(
    /(?:^|\D)(\d+)\s*(?:GB|GIGAS?|G)(?:\b|$)/
  )
  return coincidencia
    ? `${Number(coincidencia[1])} GB`
    : texto || 'SIN PLAN'
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient()

    const { data: { user }, error: errorAuth } =
      await supabase.auth.getUser()

    if (errorAuth || !user) {
      return NextResponse.json(
        { error: 'No autenticado.' },
        { status: 401 }
      )
    }

    const { data: perfil, error: errorPerfil } = await supabase
      .from('profiles')
      .select('rol,activo,vendedor')
      .eq('id', user.id)
      .maybeSingle()

    const sigla = siglaVendedor(perfil?.vendedor)

    if (
      errorPerfil ||
      !perfil?.activo ||
      !['VENDEDOR', 'TERRENO'].includes(norm(perfil.rol)) ||
      !sigla ||
      sigla === 'L1'
    ) {
      return NextResponse.json(
        { error: 'Sin permisos para consultar este Dashboard.' },
        { status: 403 }
      )
    }

    const { searchParams } = new URL(request.url)
    const desde = searchParams.get('desde') ?? ''
    const hasta = searchParams.get('hasta') ?? ''

    if (
      !fechaValida(desde) ||
      !fechaValida(hasta) ||
      desde > hasta
    ) {
      return NextResponse.json(
        { error: 'Período inválido.' },
        { status: 400 }
      )
    }

    const admin = createAdminClient()

    const { data: grupoComercial, error: errorGrupo } = await admin
      .from('grupos_comerciales')
      .select('nombre,activo')
      .eq('sigla', sigla)
      .maybeSingle()

    if (errorGrupo) throw errorGrupo

    // El catálogo aporta la denominación, no los permisos.
    const nombreGrupo = grupoComercial?.nombre?.trim() || sigla

    const nombresVendedores: Record<string, string> = Object.create(null)
    const totales = indicadoresVacios()
    const porVendedor: Record<string, Indicadores> =
      Object.create(null)
    const diarios: Record<string, Indicadores> =
      Object.create(null)
    const diariosPorVendedor:
      Record<string, Record<string, Indicadores>> =
      Object.create(null)

    const composicionBaf: Record<string, Indicadores> =
      Object.create(null)

    const diariosPlanes: Record<string, Record<string, { porta: number; ln: number }>> = {}
    function contarPlanDia(fecha: string, plan: string, negocio: 'porta' | 'ln') {
      const dia = diariosPlanes[fecha] ??= {}
      const fila = dia[plan] ??= { porta: 0, ln: 0 }
      fila[negocio]++
    }
    const planesMovil: Record<string, Indicadores> =
      Object.create(null)

    const operaciones = new Map<
      string,
      { vendedor: string; fecha: string | null }
    >()

    function enPeriodo(fecha: string | null): fecha is string {
      return !!fecha && fecha >= desde && fecha <= hasta
    }

    function contar(
      vendedor: string,
      indicador: Indicador,
      fecha: string | null,
      composicion?: Record<string, Indicadores>,
      categoria?: string
    ) {
      porVendedor[vendedor] ??= indicadoresVacios()

      totales[indicador]++
      porVendedor[vendedor][indicador]++

      if (fecha) {
        diarios[fecha] ??= indicadoresVacios()
        diarios[fecha][indicador]++

        diariosPorVendedor[vendedor] ??= Object.create(null)
        diariosPorVendedor[vendedor][fecha] ??=
          indicadoresVacios()

        diariosPorVendedor[vendedor][fecha][indicador]++
      }

      if (composicion && categoria) {
        composicion[categoria] ??= indicadoresVacios()
        composicion[categoria][indicador]++
      }
    }

    // Incorporar vendedores activos, incluso sin ventas.
    for (let offset = 0; ; offset += LOTE) {
      const { data, error } = await admin
        .from('profiles')
        .select('id,vendedor,nombre')
        .eq('activo', true)
        .in('rol', ['VENDEDOR', 'TERRENO'])
        .ilike('vendedor', `${sigla} %`)
        .order('id')
        .range(offset, offset + LOTE - 1)

      if (error) throw error

      for (const fila of data ?? []) {
        if (siglaVendedor(fila.vendedor) !== sigla) continue
        const clave = claveVendedor(fila.vendedor)
        nombresVendedores[clave] = fila.nombre?.trim() || clave.replace(/^[A-Z0-9]{2}\s+/, '')
        porVendedor[clave] ??= indicadoresVacios()
      }

      if (!data || data.length < LOTE) break
    }

    // Consultar exclusivamente operaciones del grupo.
    // Sin límite inferior de fecha: incluye cierres
    // y asignadas provenientes de períodos anteriores.
    for (let offset = 0; ; offset += LOTE) {
      const { data, error } = await admin
        .from('operaciones')
        .select('id_operacion,vendedor,fecha_hora')
        .ilike('vendedor', `${sigla} %`)
        .order('id_operacion')
        .range(offset, offset + LOTE - 1)

      if (error) throw error

      for (const fila of data ?? []) {
        if (siglaVendedor(fila.vendedor) !== sigla) continue

        operaciones.set(String(fila.id_operacion), {
          vendedor: claveVendedor(fila.vendedor),
          fecha: fechaArgentina(fila.fecha_hora),
        })
      }

      if (!data || data.length < LOTE) break
    }

    const [rEstadosBaf, rEstadosBboo] = await Promise.all([
      admin.from('estados_baf').select('id,codigo'),
      admin.from('estados_bboo').select('id,codigo'),
    ])

    if (rEstadosBaf.error) throw rEstadosBaf.error
    if (rEstadosBboo.error) throw rEstadosBboo.error

    const estadosBaf = new Map(
      (rEstadosBaf.data ?? []).map(e => [
        String(e.id), norm(e.codigo)
      ])
    )

    const estadosBboo = new Map(
      (rEstadosBboo.data ?? []).map(e => [
        String(e.id), norm(e.codigo)
      ])
    )

    const ids = [...operaciones.keys()]

    for (let pos = 0; pos < ids.length; pos += 100) {
      const bloque = ids.slice(pos, pos + 100)

      for (let offset = 0; ; offset += LOTE) {
        const { data: productos, error } = await admin
          .from('operacion_productos')
          .select('id,operacion_id,tipo_producto,plan_snapshot')
          .in('operacion_id', bloque)
          .in('tipo_producto', ['BAF', 'PORTA', 'LINEA_NUEVA'])
          .eq('activo', true)
          .order('id')
          .range(offset, offset + LOTE - 1)

        if (error) throw error
        if (!productos?.length) break

        const idsBaf = productos
          .filter(p => p.tipo_producto === 'BAF')
          .map(p => p.id)

        const idsMovil = productos
          .filter(p => p.tipo_producto !== 'BAF')
          .map(p => p.id)

        const [rBaf, rMovil, rDetalle] = await Promise.all([
          idsBaf.length
            ? admin.from('gestion_producto_baf')
                .select(
                  'producto_operacion_id,sds,fecha_gestion,fecha_cierre,estado_claro,estado_baf_id'
                )
                .in('producto_operacion_id', idsBaf)
            : Promise.resolve({ data: null, error: null }),

          idsMovil.length
            ? admin.from('gestion_producto_movil')
                .select(
                  'producto_operacion_id,estado_bboo_id,fecha_porta,fecha_carga_stl,plan_cargado'
                )
                .in('producto_operacion_id', idsMovil)
            : Promise.resolve({ data: null, error: null }),

          idsMovil.length
            ? admin.from('operacion_producto_movil')
                .select('producto_operacion_id,es_fwa')
                .in('producto_operacion_id', idsMovil)
            : Promise.resolve({ data: null, error: null }),
        ])

        if (rBaf.error) throw rBaf.error
        if (rMovil.error) throw rMovil.error
        if (rDetalle.error) throw rDetalle.error

        const gestionesBaf = new Map(
          (rBaf.data ?? []).map(g => [
            String(g.producto_operacion_id), g
          ])
        )

        const gestionesMovil = new Map(
          (rMovil.data ?? []).map(g => [
            String(g.producto_operacion_id), g
          ])
        )

        const detallesMovil = new Map(
          (rDetalle.data ?? []).map(d => [
            String(d.producto_operacion_id), d
          ])
        )

        for (const p of productos) {
          const op = operaciones.get(String(p.operacion_id))
          if (!op) continue

          const vendedor = op.vendedor
          const ingreso = op.fecha

          if (p.tipo_producto === 'BAF') {
            const g = gestionesBaf.get(String(p.id))
            const categoria = categoriaBaf(p.plan_snapshot, g?.sds)
            const gestion = fechaArgentina(g?.fecha_gestion ?? null)
            const cierre = fechaArgentina(g?.fecha_cierre ?? null)
            const estado = estadosBaf.get(String(g?.estado_baf_id))
            const claro = norm(g?.estado_claro)

            const sumar = (i: Indicador, f: string | null) =>
              contar(vendedor, i, f, composicionBaf, categoria)

            if (enPeriodo(ingreso))
              sumar('baf_ingresadas', ingreso)

            if (
              estado === 'CARGADO' &&
              norm(g?.sds) &&
              enPeriodo(gestion)
            ) sumar('baf_cargadas', gestion)

            if (claro === 'FINALIZADA' && enPeriodo(cierre))
              sumar('baf_finalizadas', cierre)

            if (claro === 'CANCELADA' && enPeriodo(cierre))
              sumar('baf_canceladas', cierre)

            if (claro === 'ASIGNADA') {
              sumar('baf_backlog', null)

              if (enPeriodo(gestion))
                sumar('baf_asignadas', gestion)
            }

            continue
          }

          const g = gestionesMovil.get(String(p.id))
          const detalle = detallesMovil.get(String(p.id))
          const estado = estadosBboo.get(String(g?.estado_bboo_id))
          const carga = fechaArgentina(g?.fecha_carga_stl ?? null)
          const porta = fechaArgentina(g?.fecha_porta ?? null)

          const esFwa =
            detalle?.es_fwa === true ||
            /\bFWA\b/i.test(norm(p.plan_snapshot)) ||
            /\bFWA\b/i.test(norm(g?.plan_cargado)) ||
            estado === 'FWA_CARGADO'

          if (esFwa) {
            if (enPeriodo(ingreso))
              contar(vendedor, 'fwa_ingresadas', ingreso)

            if (
              ['FWA_CARGADO', 'CARGADO_STL'].includes(estado ?? '') &&
              enPeriodo(carga)
            ) contar(vendedor, 'fwa_cargadas', carga)

            continue
          }

          const plan = normalizarPlan(
            g?.plan_cargado || p.plan_snapshot
          )

          const sumar = (i: Indicador, f: string) =>
            contar(vendedor, i, f, planesMovil, plan)

          if (p.tipo_producto === 'PORTA') {
            if (enPeriodo(ingreso)) {
              sumar('porta_ingresadas', ingreso)
              sumar('movil_ingresadas', ingreso)
            }

            if (
              estado === 'ACTIVA_NRO_PORTADO' &&
              enPeriodo(porta)
            ) {
              sumar('porta_activadas', porta)
              contarPlanDia(porta, plan, 'porta')
              sumar('movil_activadas', porta)
            }
          } else {
            if (enPeriodo(ingreso)) {
              sumar('ln_ingresadas', ingreso)
              sumar('movil_ingresadas', ingreso)
            }

            if (
              [
                'LINEA_NUEVA_ACTIVA',
                'LINEA_NUEVA_ACTIVA_S_LEGAJO',
              ].includes(estado ?? '') &&
              enPeriodo(carga)
            ) {
              sumar('ln_activadas', carga)
              contarPlanDia(carga, plan, 'ln')
              sumar('movil_activadas', carga)
            }
          }
        }

        if (productos.length < LOTE) break
      }
    }

    return NextResponse.json({
      diariosPlanes,
      grupo: sigla,
      nombreGrupo,
      vendedorActual: claveVendedor(perfil.vendedor),
      nombresVendedores,
      desde,
      hasta,
      totales,
      porVendedor,
      diarios,
      diariosPorVendedor,
      composicion: {
        baf: composicionBaf,
        movil: planesMovil,
      },
    }, {
      headers: { 'Cache-Control': 'no-store' },
    })

  } catch (error) {
    console.error('Dashboard equipos', error)

    return NextResponse.json(
      { error: 'No se pudieron consultar los indicadores del equipo.' },
      { status: 500 }
    )
  }
}
