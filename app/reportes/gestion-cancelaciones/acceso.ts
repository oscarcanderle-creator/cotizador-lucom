import { createClient } from '../../../utils/supabase/server'

export async function obtenerAccesoCancelaciones() {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return { autorizado: false as const, motivo: 'NO_AUTENTICADO' as const }
  const { data: profile, error } = await supabase.from('profiles')
    .select('nombre,rol,activo,puede_gestionar_ventas').eq('id', user.id).single()
  if (error || !profile?.activo || !['ADMIN', 'SUPERVISOR', 'BBOO'].includes(String(profile.rol))) {
    return { autorizado: false as const, motivo: 'SIN_PERMISOS' as const }
  }
  return { autorizado: true as const, supabase, user, profile }
}
