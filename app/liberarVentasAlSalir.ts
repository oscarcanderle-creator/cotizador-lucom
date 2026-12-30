'use server'

import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { liberarBloqueoVenta } from '@/lib/liberarBloqueoVenta'

// signOut global. Recuperar también las fichas abandonadas en otras secciones.
// Nunca aceptar identificadores ni exponer tokens de edición al navegador.
export async function liberarVentasAlSalir(): Promise<boolean> {
  try {
    const supabase = await createClient()
    const { data: { user }, error } = await supabase.auth.getUser()
    if (error || !user) return false

    const admin = createAdminClient()
    const ahora = new Date().toISOString()
    let ultimaClave: string | undefined
    let completo = true
    for (;;) {
      const consulta = admin.from('bloqueos_gestion')
        .select('recurso_clave,sesion_token')
        .eq('usuario_id', user.id)
        .eq('tipo_recurso', 'VENTA')
        .gt('vence_en', ahora)
        .order('recurso_clave')
        .limit(50)
      if (ultimaClave !== undefined) consulta.gt('recurso_clave', ultimaClave)
      const { data, error } = await consulta
      if (error || !data) return false
      if (!data.length) return completo

      for (const { recurso_clave, sesion_token } of data) {
        // La RPC autenticada vuelve a validar el token por si la venta ya cambió de dueño.
        if (!await liberarBloqueoVenta(supabase, recurso_clave, sesion_token, 'CANCELADO')) {
          completo = false
        }
      }
      if (data.length < 50) return completo
      ultimaClave = data[data.length - 1].recurso_clave
    }
  } catch {
    return false
  }
}
