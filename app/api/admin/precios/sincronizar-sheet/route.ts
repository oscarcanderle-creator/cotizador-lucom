import { sincronizar } from '../../../../../lib/preciosSheet'
import { NextResponse } from 'next/server'
import { createClient } from '../../../../../utils/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST() {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Sesión no válida.' }, { status: 401 })
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('rol, activo')
      .eq('id', user.id)
      .single()

    if (profileError || !profile || !profile.activo || profile.rol !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Solo un usuario ADMIN puede sincronizar la Lista de Precios.' },
        { status: 403 }
      )
    }

    const resultado = await sincronizar('manual')
    return NextResponse.json(resultado, { status: resultado.ok ? 200 : 503 })
  } catch {
    return NextResponse.json({ error: 'No se pudo verificar la sesión.' }, { status: 500 })
  }
}
