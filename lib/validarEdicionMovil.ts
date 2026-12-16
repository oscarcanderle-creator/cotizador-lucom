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

export function planDisponible(plan: Plan | null | undefined, porta: boolean) {
  return Boolean(plan?.activo && (porta ? plan.disponible_porta && !plan.solo_linea_nueva : plan.disponible_linea_nueva))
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
  if (!planDisponible(plan, porta))
    return 'El plan no está habilitado para este servicio.'
  return null
}

// Ambas rutas leen también referencias inactivas para determinar el segmento original.
export async function catalogoCorreccion(admin: any, productos: Contrato[], movil: any[]) {
    const catalogo = await admin.from('productos').select('id,producto,origen,plan,negocio,catalogo_plan_id')
      .eq('activo',true).order('orden')
    if (catalogo.error) throw catalogo.error
    // El contrato puede apuntar a una referencia técnica o inactiva.
    const moviles = productos.filter((p: any) => ['PORTA','LINEA_NUEVA','FWA'].includes(normalizar(p.tipo_producto)))
    const referencias = moviles.map((p: any) => p.producto_id).filter(Boolean)
    const [originales, planes] = await Promise.all([
      referencias.length ? admin.from('productos').select('id,negocio,origen').in('id', referencias) : { data: [], error: null },
      moviles.length ? admin.from('catalogo_planes_porta').select(columnasPlan) : { data: [], error: null },
    ])
    if (originales.error) throw originales.error
    if (planes.error) throw planes.error
    const porPlan = new Map<number, any>(planes.data.map((p: any) => [Number(p.id), p]))
    const opciones = moviles.map((contrato: any) => {
      const original = originales.data.find((p: any) => Number(p.id) === Number(contrato.producto_id))
      const segmento = segmentoContratado(original)
      const detalle = movil.find((d: any) => Number(d.producto_operacion_id) === Number(contrato.id))
      const ids = catalogo.data.filter((p: any) =>
        !validarPlan(contrato, detalle?.es_fwa === true, segmento, p, porPlan.get(Number(p.catalogo_plan_id)))
      ).map((p: any) => Number(p.id))
      return [contrato.id, { segmento, origen: String(contrato.origen_snapshot ?? '').trim() || original?.origen, ids }]
    })

    return {catalogo: catalogo.data ?? [], opciones: Object.fromEntries(opciones)}
}
