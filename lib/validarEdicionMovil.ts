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
      const categoria = normalizar(elegido.producto).replace('Í', 'I')
      if (categoria !== (porta ? 'PORTABILIDAD' : 'LINEA NUEVA') ||
          esPlanFwa(elegido.producto, elegido.plan) !== fwa)
        return 'El producto no corresponde al servicio contratado.'
      if (!elegido.catalogo_plan_id || !elegido.negocio || elegido.negocio !== actual?.negocio)
        return 'El plan no corresponde al segmento contratado.'

      const { data: plan, error: errorPlan } = await admin.from('catalogo_planes_porta')
        .select('activo,negocio,disponible_porta,solo_linea_nueva,disponible_linea_nueva')
        .eq('id', elegido.catalogo_plan_id).maybeSingle()
      if (errorPlan) throw errorPlan
      if (!plan?.activo || plan.negocio !== elegido.negocio ||
          !(porta ? plan.disponible_porta && !plan.solo_linea_nueva : plan.disponible_linea_nueva))
        return 'El plan no está habilitado para este servicio.'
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
