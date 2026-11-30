import { NextResponse } from 'next/server'
import { createClient } from '../../../../utils/supabase/server'
import { createAdminClient } from '../../../../utils/supabase/admin'

const norm = (v: unknown) => String(v ?? '').trim().toUpperCase()
export async function GET(request: Request) {
  try {
    const sb = await createClient()
    const { data: { user }, error: authError } = await sb.auth.getUser()
    if (authError || !user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 })
    const { data: perfil, error: perfilError } = await sb.from('profiles')
      .select('rol,activo').eq('id', user.id).maybeSingle()
    if (perfilError || !perfil?.activo || !['ADMIN', 'SUPERVISOR'].includes(norm(perfil.rol)))
      return NextResponse.json({ error: 'Sin permisos.' }, { status: 403 })

    const periodo = new URL(request.url).searchParams.get('periodo') ?? ''
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo))
      return NextResponse.json({ error: 'Período inválido. Utilice AAAA-MM.' }, { status: 400 })

    const admin = createAdminClient()
    const { data, error } = await admin.rpc('dashboard_gestion_baf_v1', {
      p_periodo: `${periodo}-01`,
    })
    if (error) throw error
    if (!data || !Array.isArray(data.motivos)) {
      throw new Error('Resultado de Gestión BAF inválido.')
    }
    const motivos = data.motivos as { motivo: string; cantidad: number }[]
    motivos.sort((a, b) => b.cantidad - a.cantidad || a.motivo.localeCompare(b.motivo))

    const { data: maestro, error: errorMaestro } = await admin.from('motivos_cancelacion_baf').select('motivo,clasificacion')
    if (errorMaestro) throw errorMaestro
    const normalizar = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
    const mapa = new Map((maestro ?? []).map(m => [normalizar(m.motivo), m.clasificacion]))
    const responsabilidades = { claro: 0, lucom: 0, sin_clasificar: 0 }
    for (const m of motivos) {
      const clase = mapa.get(normalizar(m.motivo))
      const clave = clase === 'CLARO' ? 'claro' : clase === 'LUCOM' ? 'lucom' : 'sin_clasificar'
      responsabilidades[clave] += Number(m.cantidad)
    }
    return NextResponse.json({ ...data, motivos, responsabilidades }, {
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    console.error('Dashboard Gestión BAF', error)
    return NextResponse.json({ error: 'No se pudieron consultar los indicadores de Gestión BAF.' }, { status: 500 })
  }
}
