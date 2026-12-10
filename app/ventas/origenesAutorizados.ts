import 'server-only'
import { createAdminClient } from '../../utils/supabase/admin'

export async function origenesAutorizados(usuarioId: string): Promise<string[]> {
  const admin = createAdminClient()
  const {data: perfil, error} = await admin.from('profiles')
    .select('vendedor,activo,origenes_autorizados').eq('id',usuarioId).single()
  if(error) throw new Error(error.message)
  if(!perfil?.activo) return []
  const sigla = String(perfil.vendedor ?? '').trim().toUpperCase().split(/\s+/)[0]
  if(!/^[A-Z0-9]{2}$/.test(sigla)) return []
  const {data: grupo,error: errorGrupo} = await admin.from('grupos_comerciales')
    .select('activo,origenes_autorizados,permite_origenes_individuales').eq('sigla',sigla).maybeSingle()
  if(errorGrupo) throw new Error(errorGrupo.message)
  if(!grupo?.activo) return []
  const ids = grupo.permite_origenes_individuales && perfil.origenes_autorizados !== null
    ? perfil.origenes_autorizados : grupo.origenes_autorizados
  if(!Array.isArray(ids)||!ids.length) return []
  const {data,error: errorOrigen} = await admin.from('catalogo_origenes')
    .select('nombre').eq('activo',true).in('id',ids).order('orden').order('nombre')
  if(errorOrigen) throw new Error(errorOrigen.message)
  return (data??[]).map(o=>String(o.nombre))
}
