import { NextResponse } from 'next/server'
import { createClient } from '../../../utils/supabase/server'

export const runtime = 'nodejs'

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sesión no válida.' }, { status: 401 })
  const { data, error } = await supabase.rpc('agenda_listar')
  if (error) return NextResponse.json({ error: error.message }, { status: 403 })
  return NextResponse.json({ compromisos: data ?? [] })
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sesión no válida.' }, { status: 401 })
  let body
  try { body = await request.json() } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 })
  }
  const accion = body?.accion
  const id = Number(body?.id)
  if (!Number.isSafeInteger(id) || id <= 0 || !['CREAR','REPROGRAMADO','REALIZADO','CANCELADO'].includes(accion)) {
    return NextResponse.json({ error: 'Parámetros inválidos.' }, { status: 400 })
  }
  let fecha: string | null = null
  if (accion === 'CREAR' || accion === 'REPROGRAMADO') {
    const local = String(body?.fecha_hora ?? '')
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) {
      return NextResponse.json({ error: 'Fecha y hora inválidas.' }, { status: 400 })
    }
    const instante = new Date(local + ':00-03:00')
    if (!Number.isFinite(instante.getTime()) || instante.getTime() <= Date.now()) {
      return NextResponse.json({ error: 'Seleccioná una fecha futura.' }, { status: 400 })
    }
    fecha = instante.toISOString()
  }
  const motivo = String(body?.motivo ?? '').trim()
  if (accion === 'CREAR' && (!motivo || motivo.length > 1000)) {
    return NextResponse.json({ error: 'Ingresá el motivo (máximo 1000 caracteres).' }, { status: 400 })
  }
  const { data, error } = accion === 'CREAR'
    ? await supabase.rpc('agenda_crear', { p_producto_id: id, p_fecha_hora: fecha, p_motivo: motivo })
    : await supabase.rpc('agenda_actualizar', { p_id: id, p_accion: accion, p_fecha_hora: fecha })
  if (error) return NextResponse.json({ error: error.message }, { status: 409 })
  return NextResponse.json({ ok: true, compromiso: data })
}
