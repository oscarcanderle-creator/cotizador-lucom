import type { createClient } from '../utils/supabase/server'

// Siempre con la sesión autenticada. Nunca liberar por usuario o por recurso solo.
export async function liberarBloqueoVenta(
  supabase: Awaited<ReturnType<typeof createClient>>,
  clave: string,
  token: string,
  motivo: string,
) {
  const sesion = { p_tipo_recurso: 'VENTA', p_recurso_clave: clave, p_sesion_token: token }
  for (let intento = 0; intento < 2; intento++) {
    try {
      // Un aviso de salida puede llegar después del guardado o de una reapertura.
      const vigente = await supabase.rpc('validar_bloqueo_gestion', sesion)
      if (vigente.error || typeof vigente.data !== 'boolean') continue
      if (!vigente.data) return true
      const { data, error } = await supabase.rpc('liberar_bloqueo_gestion', {
        ...sesion, p_motivo: motivo,
      })
      if (!error && data?.liberado === true) return true
    } catch {
      // Una respuesta perdida puede corresponder a una liberación ya confirmada.
    }
    try {
      const { data, error } = await supabase.rpc('validar_bloqueo_gestion', sesion)
      if (!error && data === false) return true
    } catch {
      // Reintentar únicamente con el token original.
    }
  }
  return false
}
