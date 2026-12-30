type PerfilReceptor = {
  activo: boolean
  rol: string
  vendedor: string | null
}

export function puedeRecibirLote(perfil: PerfilReceptor | null, medio: string) {
  if (!perfil?.activo) return false
  if (medio === 'CADETERIA') return perfil.rol === 'CADETERIA'
  if (medio !== 'LUCOM TERRENO' || perfil.rol !== 'TERRENO') return false
  const sigla = String(perfil.vendedor ?? '').trim().toUpperCase().split(/\s+/)[0]
  return sigla === 'LT'
}
