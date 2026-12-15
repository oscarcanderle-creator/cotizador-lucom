import type { SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

// Sólo el cliente con la sesión del usuario. La RPC deriva el actor del JWT.
export async function enviarCorreccion(supabase: SupabaseClient,
  rpc: 'corregir_datos_venta' | 'resolver_correccion_venta', args: Record<string, unknown>) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sesión no válida.' }, { status: 401 })
  if (!args.p_clave || !args.p_operacion_id)
    return NextResponse.json({ error: 'Faltan la operación o la clave del intento.' }, { status: 400 })
  const { data, error } = await supabase.rpc(rpc, args)
  if (error) {
    const conflicto = ['PT409','40001','40P01','55P03'].includes(error.code)
    const status = conflicto ? 409 : error.code === '42501' ? 403 :
      error.code === 'P0002' ? 404 : error.code === 'P0001' || error.code.startsWith('22') ? 400 : 500
    const mensaje = error.code === 'P0001' || error.code === 'PT409' ? error.message :
      conflicto ? 'Edición concurrente. Actualizá la ficha.' :
      status === 403 ? 'No tenés permiso para esta corrección.' :
      status === 404 ? 'No se encontró el registro de la corrección.' :
      status === 400 ? 'Revisá los valores de la corrección.' : 'No se pudo confirmar la corrección.'
    return NextResponse.json({ error: mensaje }, { status })
  }
  if (!data?.ok || data.clave !== args.p_clave)
    return NextResponse.json({ error: 'Falta la confirmación de la corrección.' }, { status: 502 })
  return NextResponse.json(data)
}
