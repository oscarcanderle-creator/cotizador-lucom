import { esPlanFwa } from './camposMovil'

type Contrato = {
  id: number
  tipo_producto: string
  producto_id: number | null
  origen_snapshot: string | null
  producto_snapshot: string | null
  plan_snapshot: string | null
}

type Producto = {
  producto: string
  plan: string
  negocio: string
  origen: string | null
  catalogo_plan_id: number | null
}

const normalizar = (v: unknown) => String(v ?? '').trim().toUpperCase()

type Plan = {
  activo: boolean
  negocio: string
  disponible_porta: boolean
  solo_linea_nueva: boolean
  disponible_linea_nueva: boolean
}

export const columnasPlan = 'id,activo,negocio,disponible_porta,solo_linea_nueva,disponible_linea_nueva'

export function segmentoContratado(producto?: { negocio: string | null } | null) {
  const segmento = normalizar(producto?.negocio)
  return ['MASIVO', 'PYME'].includes(segmento) ? segmento : null
}

export function validarPlan(contrato: Contrato, esFwa: boolean, segmento: string | null,
  elegido: Producto, plan?: Plan | null) {
  const porta = normalizar(contrato.tipo_producto) === 'PORTA'
  const fwa = contrato.tipo_producto === 'FWA' || esFwa ||
    esPlanFwa(contrato.producto_snapshot, contrato.plan_snapshot)
  const categoria = normalizar(elegido.producto).replace('Í', 'I')
  if (categoria !== (porta ? 'PORTABILIDAD' : 'LINEA NUEVA') ||
      esPlanFwa(elegido.producto, elegido.plan) !== fwa)
    return 'El producto no corresponde al servicio contratado.'
  if (!segmento) return 'No se pudo determinar el segmento contratado. Conservá el plan original.'
  if (!elegido.catalogo_plan_id || !plan || !segmentoContratado(elegido) ||
      normalizar(plan.negocio) !== normalizar(elegido.negocio))
    return 'El producto no tiene una vinculación válida con el catálogo de planes.'
  if (normalizar(elegido.negocio) !== segmento)
    return `El plan es incompatible con el segmento contratado (${segmento}).`
  if (!plan.activo || !(porta ? plan.disponible_porta && !plan.solo_linea_nueva : plan.disponible_linea_nueva))
    return 'El plan no está habilitado para este servicio.'
  return null
}
