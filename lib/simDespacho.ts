export function esAndreani(medio: unknown) {
  return String(medio ?? '').trim().toUpperCase() === 'ANDREANI'
}

export function simDespacho(sim: string | null | undefined, medio: unknown) {
  if (String(sim ?? '').trim().toUpperCase() === 'ESIM') return 'ESIM'
  return esAndreani(medio) ? null : sim ?? null
}
