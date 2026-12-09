import { NextResponse } from 'next/server'
import { createClient } from '../../../../utils/supabase/server'

export const runtime = 'nodejs'

type SolicitudTransferencia = {
  producto_operacion_id?: number
  responsable_nuevo_id?: string
  motivo?: string
  recurso_clave?: string
  sesion_token?: string
  responsable_anterior_id?: string
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json({ error: 'Sesión no válida.' }, { status: 401 })
  }

  let body: SolicitudTransferencia
  try {
    body = (await request.json()) as SolicitudTransferencia
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 })
  }

  const productoOperacionId = Number(body?.producto_operacion_id ?? 0)
  const responsableNuevoId = String(body?.responsable_nuevo_id ?? '').trim()
  const motivo = String(body?.motivo ?? '').trim()

  if (!Number.isSafeInteger(productoOperacionId) || productoOperacionId <= 0) {
    return NextResponse.json({ error: 'Producto inválido.' }, { status: 400 })
  }

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(responsableNuevoId)) {
    return NextResponse.json({ error: 'El nuevo Responsable no es válido.' }, { status: 400 })
  }

  const recursoClave = String(body?.recurso_clave ?? '').trim()
  const sesionToken = String(body?.sesion_token ?? '').trim()
  const responsableAnteriorId = String(body?.responsable_anterior_id ?? '').trim()
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (!recursoClave || !uuid.test(sesionToken) || !uuid.test(responsableAnteriorId)) {
    return NextResponse.json({ error: 'Sesión de gestión inválida.' }, { status: 400 })
  }

  if (!motivo || motivo.length > 500) {
    return NextResponse.json(
      { error: 'El motivo de transferencia es obligatorio y no puede superar 500 caracteres.' },
      { status: 400 }
    )
  }

  // La RPC verifica de forma transaccional quién transfiere, el nuevo gestor,
  // el estado final del producto, la asignación y la auditoría.
  const { data, error } = await supabase.rpc('transferir_gestion_producto', {
    p_producto_operacion_id: productoOperacionId,
    p_responsable_nuevo_id: responsableNuevoId,
    p_motivo: motivo,
    p_recurso_clave: recursoClave,
    p_sesion_token: sesionToken,
    p_responsable_anterior_id: responsableAnteriorId,
  })

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 409 })
  }

  return NextResponse.json({ ok: true, transferencia: data })
}
