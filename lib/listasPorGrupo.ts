import type { createClient } from '../utils/supabase/server'
import type { createAdminClient } from '../utils/supabase/admin'

export type EntregaPreparada = {
  id: number
  estado_entrega_id: number
  medio_despacho_chip_id: number
  updated_at: string | null
}

export const tamanoTanda = 10

export async function confirmarTanda(
  sesion: Awaited<ReturnType<typeof createClient>>,
  admin: ReturnType<typeof createAdminClient>,
  entregas: EntregaPreparada[],
  inicio: number,
) {
  if (!Number.isSafeInteger(inicio) || inicio < 0 || inicio >= entregas.length || inicio % tamanoTanda !== 0) {
    throw new Error('Tanda inválida')
  }
  const tanda = entregas.slice(inicio, inicio + tamanoTanda)
  const {data, error} = await admin.from('gestiones_entrega')
    .select('id,estado_entrega_id,medio_despacho_chip_id,updated_at')
    .in('id', tanda.map(g => g.id))
  if (error || !data) throw new Error('No se pudo verificar el estado de las entregas.')

  let listas = 0
  for (const previa of tanda) {
    const actual = data.find(g => g.id === previa.id)
    if (!actual || actual.estado_entrega_id !== previa.estado_entrega_id ||
        actual.medio_despacho_chip_id !== previa.medio_despacho_chip_id ||
        actual.updated_at !== previa.updated_at) continue
    const resultado = await sesion.rpc('confirmar_gestion_entrega_lista', {
      p_gestion_entrega_id: previa.id,
    })
    if (!resultado.error) listas++
  }
  return listas
}

export function grupoMedio(nombre: unknown) {
  const normalizado = String(nombre ?? '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (normalizado === 'CADETERIA') return 'CADETERIA'
  if (normalizado === 'LUCOM TERRENO' || normalizado === 'TERRENO') return 'LUCOM TERRENO'
  return 'OTROS'
}

export function seleccionarGrupo<T extends {medio?: {nombre?: unknown} | null; estado?: {codigo?: unknown} | null}>(
  filas: T[], grupo: string,
): T[] {
  if (grupo !== 'CADETERIA' && grupo !== 'LUCOM TERRENO') return []
  return filas.filter(g => String(g.estado?.codigo).toUpperCase() === 'EN_PREPARACION' &&
    grupoMedio(g.medio?.nombre) === grupo)
}
