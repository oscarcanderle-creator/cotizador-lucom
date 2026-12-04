import { NextResponse } from 'next/server'
import { createClient } from '../../../../utils/supabase/server'
import { createAdminClient } from '../../../../utils/supabase/admin'

function fechaValida(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false
  const fecha = new Date(`${valor}T12:00:00Z`)
  return !Number.isNaN(fecha.valueOf()) && fecha.toISOString().slice(0, 10) === valor
}
export async function GET(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 })
    const { data: perfil } = await supabase.from('profiles').select('rol,activo').eq('id', user.id).maybeSingle()
    if (!perfil?.activo || !['ADMIN','SUPERVISOR'].includes(perfil.rol)) return NextResponse.json({ error: 'Sin permisos.' }, { status: 403 })
    const { searchParams } = new URL(request.url)
    const desde = searchParams.get('desde') ?? ''
    const hasta = searchParams.get('hasta') ?? ''
    const grupo = searchParams.get('grupo') ?? ''
    const vendedor = searchParams.get('vendedor') ?? ''
    if (!fechaValida(desde) || !fechaValida(hasta) || desde > hasta) return NextResponse.json({ error: 'Período inválido.' }, { status: 400 })
    const referidas = searchParams.get('modalidad') === 'referidas'
    const admin = createAdminClient()
    const { data, error } = await admin.rpc('dashboard_ranking_ventas_v3', {
      p_desde: desde,
      p_hasta: hasta,
      p_grupo: grupo,
      p_vendedor: vendedor,
      p_referidas: referidas,
    })
    if (error) throw error
    return NextResponse.json({ desde, hasta, filas: data ?? [] })
  } catch(error) {
    console.error('Ranking vendedores y gestores Call',error)
    return NextResponse.json({error:'No se pudo consultar el ranking de vendedores y gestores.'},{status:500})
  }
}
