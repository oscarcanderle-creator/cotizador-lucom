/** Referencia comercial compartida; no modifica el origen de la venta. */
export function origenComercial(origen: string): string {
  const normalizado = origen.trim().toUpperCase()
  return normalizado === 'TUENTI' ? 'MOVISTAR' : normalizado
}
