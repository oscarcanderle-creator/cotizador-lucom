import { NextResponse } from 'next/server'
import { createClient } from '../../../../../utils/supabase/server'
import { createAdminClient } from '../../../../../utils/supabase/admin'

const LOTE = 500
const norm = (v: unknown) => String(v ?? '').trim().toUpperCase().replace(/\s+/g, ' ')
const claveVendedor = (v: unknown) => norm(String(v ?? '').replace(/\s*<[^<>]*>\s*$/, ''))

export async function GET() {
  try {
    const sb = await createClient()
    const { data: { user }, error: authError } = await sb.auth.getUser()
    if (authError || !user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 })
    const { data: perfil, error: perfilError } = await sb.from('profiles')
      .select('rol,activo').eq('id', user.id).maybeSingle()
    if (perfilError || !perfil?.activo || norm(perfil.rol) !== 'ADMIN')
      return NextResponse.json({ error: 'Sin permisos.' }, { status: 403 })

    const admin = createAdminClient()
    const nombres: Record<string, string> = Object.create(null)
    const grupos: Record<string, string> = Object.create(null)

    for (let offset = 0; ; offset += LOTE) {
      const { data, error } = await admin.from('profiles')
        .select('id,vendedor,nombre')
        .not('vendedor', 'is', null)
        .order('id')
        .range(offset, offset + LOTE - 1)
      if (error) throw error
      for (const fila of data ?? []) {
        const clave = claveVendedor(fila.vendedor)
        if (clave && fila.nombre?.trim()) nombres[clave] = fila.nombre.trim()
      }
      if (!data || data.length < LOTE) break
    }

    for (let offset = 0; ; offset += LOTE) {
      const { data, error } = await admin.from('grupos_comerciales')
        .select('sigla,nombre')
        .order('sigla')
        .range(offset, offset + LOTE - 1)
      if (error) throw error
      for (const fila of data ?? []) {
        const sigla = norm(fila.sigla)
        if (sigla) grupos[sigla] = fila.nombre?.trim() || sigla
      }
      if (!data || data.length < LOTE) break
    }

    return NextResponse.json({ nombres, grupos }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('Catálogos cancelaciones ADMIN', error)
    return NextResponse.json({ error: 'No se pudieron consultar los nombres de vendedores.' }, { status: 500 })
  }
}
