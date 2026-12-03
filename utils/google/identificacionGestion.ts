export function identificacionVenta(cliente: unknown, gestion: { sds?: unknown; orden_trabajo?: unknown } | null | undefined = {}, nombreAlternativo?: unknown, dniAlternativo?: unknown): string[] {
  const c = (Array.isArray(cliente) ? cliente[0] : cliente) as { nombre?: unknown; apellido?: unknown; dni?: unknown } | null
  const limpio = (v: unknown) => String(v ?? '').trim()
  const nombre = [limpio(c?.nombre), limpio(c?.apellido)].filter(Boolean).join(' ') || limpio(nombreAlternativo)
  const dni = limpio(c?.dni) || limpio(dniAlternativo)
  const sds = limpio(gestion?.sds)
  const ot = limpio(gestion?.orden_trabajo)
  return [nombre && `Cliente: ${nombre}`, dni && `DNI: ${dni}`, sds && `SDS: ${sds}`, ot && `OT: ${ot}`].filter(Boolean)
}
