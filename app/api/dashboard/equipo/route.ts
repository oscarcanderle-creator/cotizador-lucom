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
    const derivadas = indicadoresVacios()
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
    function contarPlanDia(fecha: string, plan: string, negocio: 'porta' | 'ln', cantidad: number) {
      const dia = diariosPlanes[fecha] ??= {}
      const fila = dia[plan] ??= { porta: 0, ln: 0 }
      fila[negocio] += cantidad
    }
    const planesMovil: Record<string, Indicadores> =
      Object.create(null)

    function contar(
      vendedor: string,
      indicador: Indicador,
      fecha: string | null,
      cantidad: number,
      computaVendedor: boolean,
      composicion?: Record<string, Indicadores>,
      categoria?: string
    ) {
      totales[indicador] += cantidad
      if (computaVendedor) {
        porVendedor[vendedor] ??= indicadoresVacios()
        porVendedor[vendedor][indicador] += cantidad
      } else {
        derivadas[indicador] += cantidad
      }

      if (fecha) {
        diarios[fecha] ??= indicadoresVacios()
        diarios[fecha][indicador] += cantidad

        if (computaVendedor) {
          diariosPorVendedor[vendedor] ??= Object.create(null)
          diariosPorVendedor[vendedor][fecha] ??= indicadoresVacios()
          diariosPorVendedor[vendedor][fecha][indicador] += cantidad
        }
      }

      if (composicion && categoria) {
        composicion[categoria] ??= indicadoresVacios()
        composicion[categoria][indicador] += cantidad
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

    // La sigla se obtiene exclusivamente del perfil autenticado.
    // Paginar con orden completo para no truncar períodos extensos.
    for (let offset = 0; ; offset += LOTE) {
      const { data, error } = await admin
        .rpc('dashboard_equipo_v2', {
          p_desde: desde,
          p_hasta: hasta,
          p_sigla: sigla,
        })
        .order('vendedor')
        .order('fecha')
        .order('indicador')
        .order('categoria')
        .order('computa_vendedor')
        .range(offset, offset + LOTE - 1)

      if (error) throw error

      for (const fila of (data ?? []) as {
        vendedor: string
        fecha: string | null
        indicador: string
        categoria: string | null
        cantidad: number | string
        computa_vendedor: boolean
      }[]) {
        const cantidad = Number(fila.cantidad)
        if (
          !Object.prototype.hasOwnProperty.call(totales, fila.indicador) ||
          !Number.isSafeInteger(cantidad) || cantidad <= 0 ||
          typeof fila.computa_vendedor !== 'boolean' ||
          (fila.computa_vendedor ? siglaVendedor(fila.vendedor) !== sigla : siglaVendedor(fila.vendedor) !== 'L1') ||
          (fila.indicador === 'baf_backlog'
            ? fila.fecha !== null
            : !fila.fecha || !fechaValida(fila.fecha) ||
              fila.fecha < desde || fila.fecha > hasta)
        ) throw new Error('Fila inválida en dashboard_equipo_v2')

        const indicador = fila.indicador as Indicador
        const esBaf = indicador.startsWith('baf_')
        const esFwa = indicador.startsWith('fwa_')
        if (!esFwa && !fila.categoria)
          throw new Error('Categoría ausente en dashboard_equipo_v2')

        contar(
          fila.vendedor,
          indicador,
          fila.fecha,
          cantidad,
          fila.computa_vendedor,
          esFwa ? undefined : esBaf ? composicionBaf : planesMovil,
          fila.categoria ?? undefined
        )

        if (fila.fecha && fila.categoria) {
          if (indicador === 'porta_activadas')
            contarPlanDia(fila.fecha, fila.categoria, 'porta', cantidad)
          if (indicador === 'ln_activadas')
            contarPlanDia(fila.fecha, fila.categoria, 'ln', cantidad)
        }
      }

      if (!data || data.length < LOTE) break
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
      derivadas,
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
