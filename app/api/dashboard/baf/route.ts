import { NextResponse } from 'next/server'
import { createClient } from '../../../../utils/supabase/server'
import { createAdminClient } from '../../../../utils/supabase/admin'

type Indicador = 'ingresadas' | 'cargadas' | 'finalizadas' | 'canceladas'
type Categoria = '2PLAY' | '3PLAY' | 'AÑADIR TV' | 'SIN CLASIFICAR'
const INDICADORES: Indicador[] = ['ingresadas', 'cargadas', 'finalizadas', 'canceladas']
const CATEGORIAS: Categoria[] = ['2PLAY', '3PLAY', 'AÑADIR TV', 'SIN CLASIFICAR']
const LOTE = 500
function totalesVacios(): Record<Indicador, number> {
  return { ingresadas: 0, cargadas: 0, finalizadas: 0, canceladas: 0 }
}

function extraerSigla(valor: unknown): string | null {
  const token = String(valor ?? '').trim().split(/\s+/)[0]?.toUpperCase() || ''
  return /^[A-Z0-9]{2}$/.test(token) ? token : null
}

function fechaValida(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false
  const date = new Date(`${valor}T12:00:00Z`)
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === valor
}

function vacio() {
  return Object.fromEntries(INDICADORES.map(i => [
    i,
    Object.fromEntries(CATEGORIAS.map(c => [c, 0])),
  ])) as Record<Indicador, Record<Categoria, number>>
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: errorAuth } = await supabase.auth.getUser()
    if (errorAuth || !user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 })

    const { data: perfil, error: errorPerfil } = await supabase
      .from('profiles')
      .select('rol,activo,vendedor')
      .eq('id', user.id)
      .maybeSingle()

    if (errorPerfil || !perfil?.activo) {
      return NextResponse.json({ error: 'Perfil no habilitado.' }, { status: 403 })
    }

    const rol = String(perfil.rol ?? '').toUpperCase()
    const sigla = extraerSigla(perfil.vendedor)
    const global = ['ADMIN', 'SUPERVISOR', 'BBOO'].includes(rol) ||
      (rol === 'VENDEDOR' && sigla === 'L1')
    const grupo = rol === 'VENDEDOR' && !!sigla && !global
    if (!global && !grupo) {
      return NextResponse.json({ error: 'Sin permisos para consultar el Dashboard.' }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const desde = searchParams.get('desde') ?? ''
    const hasta = searchParams.get('hasta') ?? ''
    if (!fechaValida(desde) || !fechaValida(hasta) || desde > hasta) {
      return NextResponse.json({ error: 'Período inválido.' }, { status: 400 })
    }

    const admin = createAdminClient()
    const { data: grupos, error: errorGrupos } = await admin.from('grupos_comerciales').select('sigla,nombre')
    if (errorGrupos) throw errorGrupos
    const nombresGrupos = new Map((grupos ?? []).map(g => [String(g.sigla), String(g.nombre)]))
    const indicadores = vacio()
    const totales = totalesVacios()
    const diarios: Record<string, Record<Indicador, number>> = {}
    const porVendedor: Record<string, Record<Indicador, number>> = {}
    const porCanal: Record<string, { totales: Record<Indicador, number>; vendedores: Record<string, Record<Indicador, number>> }> = {}

    type Fila = {
      fecha: string
      indicador: Indicador
      categoria: Categoria
      vendedor: string
      canal: string
      grupo_comercial: string
      computa_vendedor: boolean
      cantidad: number | string
    }

    for (let offset = 0; ; offset += LOTE) {
      const { data, error } = await admin.rpc('dashboard_baf_v2', {
        p_desde: desde,
        p_hasta: hasta,
        p_sigla: global ? null : sigla,
      })
        .order('fecha')
        .order('indicador')
        .order('categoria')
        .order('vendedor')
        .order('canal')
        .order('grupo_comercial')
        .order('computa_vendedor')
        .range(offset, offset + LOTE - 1)
      if (error) throw error

      const filas = (data ?? []) as Fila[]
      for (const fila of filas) {
        const { fecha, indicador, categoria, vendedor } = fila
        const siglaGrupo = fila.grupo_comercial || 'SIN CLASIFICAR'
        const nombreGrupo = nombresGrupos.get(siglaGrupo)
        const canal = nombreGrupo ? `${nombreGrupo} (${siglaGrupo})` : siglaGrupo
        const cantidad = Number(fila.cantidad)
        if (!INDICADORES.includes(indicador) || !CATEGORIAS.includes(categoria) ||
            typeof fila.computa_vendedor !== 'boolean' || !Number.isSafeInteger(cantidad) || cantidad < 0) {
          throw new Error('Resultado BAF inválido.')
        }
        if (fila.computa_vendedor) {
          porVendedor[vendedor] ??= totalesVacios()
          porVendedor[vendedor][indicador] += cantidad
        }
        porCanal[canal] ??= { totales: totalesVacios(), vendedores: {} }
        porCanal[canal].totales[indicador] += cantidad
        const etiqueta = fila.computa_vendedor ? vendedor : 'Ventas derivadas desde L1'
        porCanal[canal].vendedores[etiqueta] ??= totalesVacios()
        porCanal[canal].vendedores[etiqueta][indicador] += cantidad
        totales[indicador] += cantidad
        indicadores[indicador][categoria] += cantidad
        diarios[fecha] ??= totalesVacios()
        diarios[fecha][indicador] += cantidad
      }
      if (filas.length < LOTE) break
    }

    return NextResponse.json({ desde, hasta, totales, categorias: indicadores, diarios, porVendedor, porCanal })
  } catch (error) {
    console.error('Dashboard CALL BAF', error)
    return NextResponse.json({ error: 'No se pudieron consultar los indicadores BAF.' }, { status: 500 })
  }
}
