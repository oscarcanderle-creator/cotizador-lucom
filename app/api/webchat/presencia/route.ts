import { NextResponse } from 'next/server'
import { autenticarWebchat } from '../../../../lib/webchat/auth'
import { puedeContactar, type PerfilChat } from '../../../../lib/webchat/permisos'

export const dynamic = 'force-dynamic'

export async function POST() {
  try {
    const auth = await autenticarWebchat()

    if ('error' in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      )
    }

    const { error } = await auth.admin
      .from('chat_presencia')
      .upsert(
        {
          usuario_id: auth.user.id,
          ultima_actividad_en: new Date().toISOString(),
        },
        { onConflict: 'usuario_id' }
      )

    if (error) throw error

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Webchat presencia POST:', error)

    return NextResponse.json(
      { error: 'No se pudo actualizar la presencia' },
      { status: 500 }
    )
  }
}

export async function GET() {
  try {
    const auth = await autenticarWebchat()

    if ('error' in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      )
    }

    const limite = new Date(
      Date.now() - 60 * 1000
    ).toISOString()

    const { data, error } = await auth.admin
      .from('chat_presencia')
      .select('usuario_id, ultima_actividad_en')
      .gte('ultima_actividad_en', limite)

    if (error) throw error

    const ids = (data ?? []).map((registro) => registro.usuario_id)
    const autorizados: string[] = []
    const vencimientos: { usuario_id: string; vence_en: string }[] = []
    const vigencias = new Map((data ?? []).map((r) => [r.usuario_id, r.ultima_actividad_en]))

    const { data: propias, error: propiasError } = await auth.admin
      .from('chat_participantes').select('conversacion_id').eq('usuario_id', auth.user.id)
    if (propiasError) throw propiasError
    const adminsConversacion = new Set<string>()
    const conversaciones = (propias ?? []).map(p => p.conversacion_id)
    for (let i = 0; i < conversaciones.length; i += 100) {
      const { data: otros, error: otrosError } = await auth.admin
        .from('chat_participantes').select('usuario_id')
        .in('conversacion_id', conversaciones.slice(i, i + 100))
        .neq('usuario_id', auth.user.id)
      if (otrosError) throw otrosError
      for (const otro of otros ?? []) adminsConversacion.add(otro.usuario_id)
    }

    // Consultar solamente perfiles conectados y aplicar las reglas del chat.
    for (let i = 0; i < ids.length; i += 100) {
      const { data: perfiles, error: perfilesError } = await auth.admin
        .from('profiles')
        .select('id, nombre, vendedor, rol, activo, puede_gestionar_ventas')
        .in('id', ids.slice(i, i + 100))
        .eq('activo', true)

      if (perfilesError) throw perfilesError

      for (const perfil of (perfiles ?? []) as PerfilChat[]) {
        if (puedeContactar(auth.perfil, perfil) ||
            (perfil.rol === 'ADMIN' && adminsConversacion.has(perfil.id))) {
          autorizados.push(perfil.id)
          const actividad = vigencias.get(perfil.id)
          if (actividad) vencimientos.push({
            usuario_id: perfil.id,
            vence_en: new Date(Date.parse(actividad) + 60000).toISOString(),
          })
        }
      }
    }

    return NextResponse.json(
      {
        conectados: autorizados,
        vencimientos,
      },
      {
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    )
  } catch (error) {
    console.error('Webchat presencia GET:', error)

    return NextResponse.json(
      { error: 'No se pudo consultar la presencia' },
      { status: 500 }
    )
  }
}
