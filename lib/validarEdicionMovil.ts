import type { SupabaseClient } from '@supabase/supabase-js'
import { esPlanFwa, validarCamposMovil } from './camposMovil'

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

// Usar exclusivamente el contrato y detalle leídos por el servidor. El catálogo
// vigente solo condiciona un cambio de plan, no la conservación de históricos.
export async function validarEdicionMovil(
  admin: SupabaseClient, contrato: Contrato, anterior: Record<string, unknown>,
  cambios: Record<string, unknown>, elegido?: Producto
): Promise<string | null> {
  const porta = normalizar(contrato.tipo_producto) === 'PORTA'
  const fwa = contrato.tipo_producto === 'FWA' || anterior.es_fwa === true ||
    esPlanFwa(contrato.producto_snapshot, contrato.plan_snapshot)

  if (!porta && ('compania_actual' in cambios || 'modalidad_actual' in cambios))
    return 'Compañía actual y PRE / POS no se editan en Línea Nueva ni FWA.'

  let origen = elegido ? elegido.origen : contrato.origen_snapshot
  if (elegido || (porta && !normalizar(origen) && 'compania_actual' in cambios)) {
    // El producto contratado puede estar inactivo.
    const { data: actual, error } = contrato.producto_id
      ? await admin.from('productos').select('origen,negocio').eq('id', contrato.producto_id).maybeSingle()
      : { data: null, error: null }
    if (error) throw error
    if (!elegido) origen = actual?.origen
    else {
      const { data: plan, error: errorPlan } = elegido.catalogo_plan_id
        ? await admin.from('catalogo_planes_porta').select(columnasPlan)
            .eq('id', elegido.catalogo_plan_id).maybeSingle()
        : { data: null, error: null }
      if (errorPlan) throw errorPlan
      const errorPlanMovil = validarPlan(contrato, fwa, segmentoContratado(actual), elegido, plan)
      if (errorPlanMovil) return errorPlanMovil
    }
  }

  const mensaje = validarCamposMovil(contrato.tipo_producto, anterior, cambios, origen, !!elegido)
  if (mensaje) return mensaje

  if ('tipo_sim' in cambios && cambios.tipo_sim !== anterior.tipo_sim) {
    const sim = cambios.tipo_sim
    if (fwa && sim !== 'SIMCARD') return 'FWA requiere SIMCARD.'
    if (sim != null && sim !== '' && sim !== 'SIMCARD' && sim !== 'ESIM')
      return 'Tipo de SIM inválido. Debe ser SIMCARD o ESIM.'
  }

  const cambiaModem = ['forma_pago_modem', 'cuotas_modem'].some(
    campo => campo in cambios && cambios[campo] !== anterior[campo]
  )
  if (!fwa) return cambiaModem ? 'El módem solo corresponde a FWA.' : null
  if (!elegido && !cambiaModem) return null

  const detalle = { ...anterior, ...cambios }
  const pago = detalle.forma_pago_modem
  const cuotas = Number(detalle.cuotas_modem)
  if (detalle.tipo_sim !== 'SIMCARD') return 'FWA requiere SIMCARD.'
  if (!Number.isInteger(cuotas) || cuotas < 1 ||
      !['string', 'number'].includes(typeof detalle.cuotas_modem))
    return 'Cantidad de cuotas del módem inválida.'

  const { data: modem, error } = await admin.from('catalogo_modems_fwa')
    .select('max_cuotas_factura').eq('activo', true).order('orden').order('id').limit(1).maybeSingle()
  if (error) throw error
  if (!modem) return 'No hay un módem FWA activo.'
  const maximo = pago === 'CONTRA_FACTURA' ? Number(modem.max_cuotas_factura ?? 24)
    : pago === 'EFECTIVO' ? 1 : pago === 'TARJETA' ? 60 : 0
  return cuotas <= maximo ? null : 'Forma de pago o cuotas del módem FWA inválidas.'
}
