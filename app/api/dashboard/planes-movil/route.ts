import { NextResponse } from 'next/server'
import { createClient } from '../../../../utils/supabase/server'
import { createAdminClient } from '../../../../utils/supabase/admin'

function siglaVendedor(valor: unknown): string | null {
  const token = String(valor ?? '').trim().split(/\s+/)[0]?.toUpperCase() || ''
  return /^[A-Z0-9]{2}$/.test(token) ? token : null
}
function fechaValida(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false
  const fecha = new Date(`${valor}T12:00:00Z`)
  return !Number.isNaN(fecha.valueOf()) && fecha.toISOString().slice(0, 10) === valor
}
export async function GET(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: errorAuth } = await supabase.auth.getUser()
    if (errorAuth || !user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 })
    const { data: perfil, error: errorPerfil } = await supabase
      .from('profiles').select('rol,activo,vendedor').eq('id', user.id).maybeSingle()
    if (errorPerfil || !perfil?.activo) return NextResponse.json({ error: 'Perfil no habilitado.' }, { status: 403 })
    const rol = String(perfil.rol ?? '').toUpperCase()
    const sigla = siglaVendedor(perfil.vendedor)
    const global = ['ADMIN', 'SUPERVISOR', 'BBOO'].includes(rol) || (rol === 'VENDEDOR' && sigla === 'L1')
    if (!global && !(rol === 'VENDEDOR' && sigla)) {
      return NextResponse.json({ error: 'Sin permisos para consultar el Dashboard.' }, { status: 403 })
    }
    const { searchParams } = new URL(request.url)
    const desde = searchParams.get('desde') ?? ''
    const hasta = searchParams.get('hasta') ?? ''
    if (!fechaValida(desde) || !fechaValida(hasta) || desde > hasta) {
      return NextResponse.json({ error: 'Período inválido.' }, { status: 400 })
    }

    const admin = createAdminClient()
    type Fila = { fecha: string; plan: string; porta: number | string; ln: number | string; fwa: number | string; grupo_comercial: string; vendedor: string; computa_vendedor: boolean }
    const data: Fila[] = []
    for (let offset = 0; ; offset += 500) {
      const { data: lote, error } = await admin.rpc('dashboard_planes_movil_v2', {
        p_desde: desde, p_hasta: hasta, p_sigla: global ? null : sigla,
      }).order('fecha').order('plan').order('grupo_comercial').order('vendedor').order('computa_vendedor').range(offset, offset + 499)
      if (error) throw error
      data.push(...((lote ?? []) as Fila[]))
      if (!lote || lote.length < 500) break
    }
    const { data: grupos, error: errorGrupos } = await admin.from('grupos_comerciales').select('sigla,nombre')
    if (errorGrupos) throw errorGrupos
    const nombresGrupos = new Map((grupos ?? []).map(g => [String(g.sigla), String(g.nombre)]))
    type TotalesMoviles = { porta: number; ln: number; fwa: number }
    type DetalleGrupo = { totales: TotalesMoviles; vendedores: Record<string, TotalesMoviles> }
    const detalleGrupos: Record<string, DetalleGrupo> = Object.create(null)
    const vacios = (): TotalesMoviles => ({ porta: 0, ln: 0, fwa: 0 })
    const sumar = (total: TotalesMoviles, fila: Fila) => {
      total.porta += Number(fila.porta)
      total.ln += Number(fila.ln)
      total.fwa += Number(fila.fwa)
    }
    const porGrupo: Record<string, TotalesMoviles> = Object.create(null)
    const porVendedor: Record<string, { porta: number; ln: number; fwa: number }> = Object.create(null)
    const derivadas: Record<string, { porta: number; ln: number; fwa: number }> = Object.create(null)
    const acumular = (mapa: typeof porGrupo, clave: string, r: Fila) => {
      const t = mapa[clave] ??= { porta: 0, ln: 0, fwa: 0 }
      t.porta += Number(r.porta)
      t.ln += Number(r.ln)
      t.fwa += Number(r.fwa)
    }
    const conteos = new Map<string, { plan: string; porta: number; ln: number }>()
    const diarios: Record<string, Record<string, { porta: number; ln: number }>> = Object.create(null)
    let fwa = 0
    for (const r of data) {
      if (typeof r.computa_vendedor !== 'boolean') throw new Error('Imputación móvil inválida.')
      const siglaGrupo = r.grupo_comercial || 'SIN CLASIFICAR'
      const nombreGrupo = nombresGrupos.get(siglaGrupo)
      const etiquetaGrupo = nombreGrupo ? `${nombreGrupo} (${siglaGrupo})` : siglaGrupo
      const grupo = detalleGrupos[etiquetaGrupo] ??= { totales: vacios(), vendedores: Object.create(null) }
      sumar(grupo.totales, r)
      const vendedor = r.computa_vendedor ? r.vendedor : 'Ventas derivadas desde L1'
      sumar(grupo.vendedores[vendedor] ??= vacios(), r)
      acumular(porGrupo, r.grupo_comercial, r)
      if (r.computa_vendedor) acumular(porVendedor, r.vendedor, r)
      else acumular(derivadas, r.grupo_comercial, r)
      fwa += Number(r.fwa)
      const porta = Number(r.porta)
      const ln = Number(r.ln)
      if (!porta && !ln) continue
      const fila = conteos.get(r.plan) ?? { plan: r.plan, porta: 0, ln: 0 }
      fila.porta += porta
      fila.ln += ln
      conteos.set(r.plan, fila)
      const dia = diarios[r.fecha] ??= Object.create(null)
      const diario = dia[r.plan] ??= { porta: 0, ln: 0 }
      diario.porta += porta
      diario.ln += ln
    }
    const planes = [...conteos.values()].sort((a, b) => {
      const na = Number(a.plan.match(/^\d+/)?.[0] ?? Infinity)
      const nb = Number(b.plan.match(/^\d+/)?.[0] ?? Infinity)
      return na - nb || a.plan.localeCompare(b.plan, 'es')
    })
    const totales = planes.reduce((a, p) => ({ porta: a.porta + p.porta, ln: a.ln + p.ln }), { porta: 0, ln: 0 })
    return NextResponse.json({ desde, hasta, planes, totales, fwa, diarios, porGrupo, porVendedor, derivadas, detalleGrupos })
  } catch (error) {
    console.error('Dashboard detalle planes PORTA-LN', error)
    return NextResponse.json({ error: 'No se pudo consultar el detalle de planes PORTA-LN.' }, { status: 500 })
  }
}
