import { simDespacho } from '@/lib/simDespacho'
import { movimientoBboo, pinCerrado, ventaValidada } from '@/lib/gestionMovil'
import { liberarBloqueoVenta } from '@/lib/liberarBloqueoVenta'
import { NextResponse } from 'next/server'

import { createAdminClient } from '../../../../utils/supabase/admin'
import { createClient } from '../../../../utils/supabase/server'
import { identificacionVenta } from '../../../../utils/google/identificacionGestion'
import { enviarEmailGmail } from '../../../../utils/google/gmail'
import { validarSimGestion } from '@/lib/validarSim'

export const runtime = 'nodejs'

type Cambio = {
  campo: string
  anterior: string
  nuevo: string
}

type BodyGestionVenta = {
  tipo: 'BAF' | 'PORTA'
  operacion_id: string
  producto_operacion_id?: number | null
  recurso_clave: string
  sesion_token: string

  responsable_id?: string | null
  vendedor_id?: string | null
  motivo_vendedor?: string | null

  estado_baf_id?: number | null
  prospector?: string | null
  cia_celular?: string | null
  sds?: string | null
  orden_trabajo?: string | null
  linea_fija?: string | null
  fecha_instalacion?: string | null
  ciclo_cuenta?: string | null
  motivo_estado?: string | null

  estado_porta_id?: number | null
  estado_bboo_id?: number | null
  bboo_id?: string | null
  sim?: string | null
  plan_cargado?: string | null
  spn?: string | null
  pin_lnva_nro?: string | null
  documentacion_dni?: boolean | null
  medio_despacho_chip_id?: number | null
  numero_seguimiento?: string | null
  legajo_enviado?: boolean | null
  observaciones_gestion?: string | null
}

function texto(valor: unknown) {
  if (valor === null || valor === undefined || valor === '') return '—'
  return String(valor)
}

function booleano(valor: unknown) {
  if (valor === true) return 'Sí'
  if (valor === false) return 'No'
  return '—'
}

function fechaValor(valor: unknown) {
  if (!valor) return '—'

  const fecha = new Date(String(valor))
  if (Number.isNaN(fecha.getTime())) return String(valor)

  return fechaArgentina(fecha)
}

function fechaArgentina(fecha: Date) {
  const partes = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(fecha)

  const valor = (tipo: Intl.DateTimeFormatPartTypes) =>
    partes.find((p) => p.type === tipo)?.value || ''

  return `${valor('day')}/${valor('month')}/${valor('year')} ${valor('hour')}:${valor('minute')}:${valor('second')}`
}

function mensajeError(error: unknown) {
  if (error instanceof Error) return error.message.slice(0, 4000)
  return String(error).slice(0, 4000)
}

function agregarCambio(
  cambios: Cambio[],
  campo: string,
  valorAnterior: unknown,
  valorNuevo: unknown,
  formatear: (valor: any) => string = texto
) {
  const anterior = formatear(valorAnterior)
  const nuevo = formatear(valorNuevo)

  if (anterior !== nuevo) {
    cambios.push({ campo, anterior, nuevo })
  }
}

export async function POST(request: Request) {
  const perfInicio = performance.now()
  let perfAnterior = perfInicio
  const perf = (etapa: string) => {
    const ahoraPerf = performance.now()
    console.log(`[VENTA PERF] ${etapa}: ${Math.round(ahoraPerf - perfAnterior)}ms | acumulado ${Math.round(ahoraPerf - perfInicio)}ms`)
    perfAnterior = ahoraPerf
  }
  const perfTotal = () => {
    console.log(`[VENTA PERF] TOTAL: ${Math.round(performance.now() - perfInicio)}ms`)
  }

  const supabase = await createClient()
  const adminClient = createAdminClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Sesión no válida.' }, { status: 401 })
  }

  let body: BodyGestionVenta

  try {
    body = (await request.json()) as BodyGestionVenta
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 })
  }

  const operacionId = String(body.operacion_id ?? '').trim()
  const tipo = String(body.tipo ?? '').trim().toUpperCase()

  const recibidos = { ...body }
  // Validaciones de campos operativos. Son opcionales, pero si se informan
  // deben respetar exactamente el formato definido.
  const sds = body.sds == null ? null : String(body.sds).trim().toUpperCase() || null
  const ordenTrabajo = body.orden_trabajo == null ? null : String(body.orden_trabajo).trim() || null
  const sim = body.sim == null ? null : String(body.sim).trim() || null

  if (sds && !/^\d{8}[A-Z]{3}$/.test(sds)) {
    return NextResponse.json(
      { error: 'El SDS debe contener exactamente 8 números seguidos de 3 letras. Ejemplo: 12345678FAE.' },
      { status: 400 }
    )
  }

  if (ordenTrabajo && !/^\d{8}$/.test(ordenTrabajo)) {
    return NextResponse.json(
      { error: 'La Orden de Trabajo debe contener exactamente 8 dígitos.' },
      { status: 400 }
    )
  }

  body.sds = sds
  body.orden_trabajo = ordenTrabajo
  body.sim = sim

  if (!operacionId || !['BAF', 'PORTA'].includes(tipo)) {
    return NextResponse.json({ error: 'Venta inválida.' }, { status: 400 })
  }

  // La identidad se valida con la sesión del usuario, pero la lectura de la
  // operación se hace con adminClient porque BBOO puede estar autorizado para
  // gestionar una venta aunque las RLS de operaciones no le permitan leerla
  // directamente con el cliente de sesión.
  const { data: operacion, error: operacionError } = await adminClient
    .from('operaciones')
    .select('id_operacion,tipo,usuario_id,vendedor,grupo_operacion,cliente:clientes(nombre,apellido,dni)')
    .eq('id_operacion', operacionId)
    .single()
  if (operacionError || !operacion) {
    return NextResponse.json(
      { error: operacionError?.message || 'No se encontró la Venta.' },
      { status: 404 }
    )
  }

  // ================================================================
  // NUEVA ARQUITECTURA MULTIPRODUCTO
  // Si llega producto_operacion_id, la gestión se resuelve por producto y
  // NO por operaciones.tipo. El flujo legacy queda intacto más abajo.
  // ================================================================
  // Guardar y liberar son dos RPC distintas. No repetir un guardado confirmado.
  let bloqueoLiberado = false
  const productoOperacionId = Number(body.producto_operacion_id ?? 0)

  if (Number.isInteger(productoOperacionId) && productoOperacionId > 0) {
    // Producto, validación del bloqueo y perfil del actor no dependen entre sí.
    // Se ejecutan en paralelo para evitar tres esperas consecutivas a Supabase.
    const recursoClaveCanonicoProducto = String(operacion.id_operacion)
    const recursoClaveProducto = String(body.recurso_clave ?? '').trim()
    const sesionTokenProducto = String(body.sesion_token ?? '').trim()

    if (
      !recursoClaveProducto ||
      !sesionTokenProducto ||
      recursoClaveProducto !== recursoClaveCanonicoProducto
    ) {
      return NextResponse.json(
        { error: 'La sesión de gestión no corresponde a esta Venta.' },
        { status: 409 }
      )
    }

    const [productoResult, bloqueoResult, actorResult] = await Promise.all([
      adminClient
        .from('operacion_productos')
        .select('id,operacion_id,tipo_producto,responsable_id,producto_snapshot,plan_snapshot')
        .eq('id', productoOperacionId)
        .eq('operacion_id', operacionId)
        .eq('activo', true)
        .maybeSingle(),
      supabase.rpc('validar_bloqueo_gestion', {
        p_tipo_recurso: 'VENTA',
        p_recurso_clave: recursoClaveCanonicoProducto,
        p_sesion_token: sesionTokenProducto,
      }),
      adminClient
        .from('profiles')
        .select('rol,activo,puede_gestionar_ventas,nombre,vendedor')
        .eq('id', user.id)
        .maybeSingle(),
    ])
    const { data: productoOperacion, error: productoOperacionError } = productoResult
    const { data: bloqueoValidoProducto, error: bloqueoProductoError } = bloqueoResult
    const { data: actorProducto, error: actorProductoError } = actorResult

    if (productoOperacionError || !productoOperacion) {
      return NextResponse.json(
        { error: productoOperacionError?.message || 'No se encontró el producto de la Venta.' },
        { status: 404 }
      )
    }

    if (bloqueoProductoError || bloqueoValidoProducto !== true) {
      return NextResponse.json(
        { error: 'No se puede guardar: esta sesión ya no posee el bloqueo de gestión de la Venta.' },
        { status: 409 }
      )
    }

    if (actorProductoError || !actorProducto?.activo) {
      return NextResponse.json({ error: 'No se pudo validar el perfil del usuario.' }, { status: 403 })
    }

    const tipoProducto = String(productoOperacion.tipo_producto ?? '').toUpperCase()
    const esBafProducto = tipoProducto === 'BAF'
    const esMovilProducto = ['PORTA', 'LINEA_NUEVA'].includes(tipoProducto)

    if (!esBafProducto && !esMovilProducto) {
      return NextResponse.json(
        { error: `El producto ${tipoProducto || 'sin tipo'} todavía no tiene gestión implementada.` },
        { status: 400 }
      )
    }

    if ((esBafProducto && tipo !== 'BAF') || (esMovilProducto && tipo !== 'PORTA')) {
      return NextResponse.json(
        { error: 'El tipo de gestión no corresponde al producto seleccionado.' },
        { status: 400 }
      )
    }

    const liberarBloqueoProducto = async () => {
      bloqueoLiberado = await liberarBloqueoVenta(supabase, recursoClaveCanonicoProducto, sesionTokenProducto, 'GUARDADO')
    }

    const rolActor = String(actorProducto.rol ?? '')
    const autorizado =
      ['ADMIN', 'SUPERVISOR', 'BBOO'].includes(rolActor) ||
      (rolActor === 'VENDEDOR' && actorProducto.puede_gestionar_ventas === true)

    if (!autorizado) {
      return NextResponse.json({ error: 'No tiene permisos para gestionar esta Venta.' }, { status: 403 })
    }

    const tablaGestionProducto = esBafProducto
      ? 'gestion_producto_baf'
      : 'gestion_producto_movil'

    // La habilitación móvil y la lectura de la gestión anterior son independientes.
    const [habilitacionResult, anteriorResult] = await Promise.all([
      esMovilProducto
        ? adminClient.rpc('validar_habilitacion_producto_movil', {
            p_producto_operacion_id: productoOperacionId,
          })
        : Promise.resolve({ error: null }),
      adminClient
        .from(tablaGestionProducto)
        .select(esMovilProducto ? '*,estados_porta(codigo,nombre),estados_bboo(codigo,nombre)' : '*')
        .eq('producto_operacion_id', productoOperacionId)
        .maybeSingle(),
    ])
    if (habilitacionResult.error) {
      return NextResponse.json(
        { error: habilitacionResult.error.message },
        { status: 409 }
      )
    }

    const { data: anteriorProducto, error: anteriorProductoError }: any = anteriorResult
    if (anteriorProductoError) {
      return NextResponse.json({ error: anteriorProductoError.message }, { status: 400 })
    }

    const responsableAnterior = productoOperacion.responsable_id ?? null
    let responsableNuevo = responsableAnterior

    const esGestorComercial = rolActor === 'VENDEDOR' && actorProducto.puede_gestionar_ventas === true
    if (esGestorComercial && esMovilProducto && ventaValidada(anteriorProducto?.estados_porta)) {
      return NextResponse.json({ error: 'Venta Validada. Solo consulta.' }, { status: 403 })
    }
    if (esMovilProducto && rolActor === 'BBOO' && !('pin_lnva_nro' in recibidos)) {
      body.pin_lnva_nro = anteriorProducto?.pin_lnva_nro ?? null
    }
    const movimiento = esMovilProducto && rolActor === 'BBOO'
      ? movimientoBboo(recibidos, anteriorProducto) : 'gestion'
    if (movimiento === 'ninguno') {
      await liberarBloqueoProducto()
      return NextResponse.json({ ok: true, bloqueoLiberado, cambios: 0, notificacion: 'NO_CAMBIOS' })
    }
    if (rolActor === 'BBOO' && esMovilProducto &&
        (body.pin_lnva_nro ?? null) !== (anteriorProducto?.pin_lnva_nro ?? null) &&
        pinCerrado(anteriorProducto?.estados_porta, anteriorProducto?.estados_bboo)) {
      return NextResponse.json({ error: 'No se puede cambiar el PIN en un estado final.' }, { status: 403 })
    }
    const estadosFinales = esBafProducto ? [1, 2] : [23, 26]
    const estadoAnterior = Number(esBafProducto ? anteriorProducto?.estado_baf_id : anteriorProducto?.estado_porta_id)
    const gestionFinalizada = estadosFinales.includes(estadoAnterior)

    if (esGestorComercial) {
      if (gestionFinalizada && responsableAnterior !== user.id) {
        return NextResponse.json(
          { error: 'La gestión finalizada pertenece a otro Responsable.' },
          { status: 409 }
        )
      }
      responsableNuevo = responsableAnterior ?? user.id
    } else if (body.responsable_id && rolActor !== 'BBOO') {
      // La ficha de Gestión envía responsable_id null cuando no tiene selector.
      // Eso no implica desasignar al Responsable existente, especialmente
      // si ya hubo una transferencia. Las transferencias usan su propia RPC.
      responsableNuevo = String(body.responsable_id)
    }

    const ahora = new Date().toISOString()
    let payloadGestion: Record<string, unknown>
    let tipoVisibleProducto = tipoProducto === 'LINEA_NUEVA' ? 'Línea Nueva' : tipoProducto
    let puedeEditarPinMedio = false
    let medioEfectivo: number | null = null

    if (esBafProducto) {
      const sdsBaf = body.sds == null ? null : String(body.sds).trim().toUpperCase() || null
      const ot = body.orden_trabajo == null ? null : String(body.orden_trabajo).trim() || null

      if (ot && !/^\d{8}$/.test(ot)) {
        return NextResponse.json(
          { error: 'La Orden de Trabajo debe contener exactamente 8 dígitos.' },
          { status: 400 }
        )
      }

      // SDS y OT identifican de forma única una gestión BAF.
      // Se excluye el producto actual para permitir guardar sus propios valores.
      if (sdsBaf) {
        const { data: duplicadoSds, error: duplicadoSdsError } = await adminClient
          .from('gestion_producto_baf')
          .select('producto_operacion_id')
          .eq('sds', sdsBaf)
          .neq('producto_operacion_id', productoOperacionId)
          .limit(1)
          .maybeSingle()

        if (duplicadoSdsError) {
          return NextResponse.json(
            { error: `No se pudo validar la SDS: ${duplicadoSdsError.message}` },
            { status: 400 }
          )
        }

        if (duplicadoSds) {
          return NextResponse.json(
            { error: `La SDS ${sdsBaf} ya está registrada en otra venta BAF.` },
            { status: 409 }
          )
        }
      }

      if (ot) {
        const { data: duplicadoOt, error: duplicadoOtError } = await adminClient
          .from('gestion_producto_baf')
          .select('producto_operacion_id')
          .eq('orden_trabajo', ot)
          .neq('producto_operacion_id', productoOperacionId)
          .limit(1)
          .maybeSingle()

        if (duplicadoOtError) {
          return NextResponse.json(
            { error: `No se pudo validar la Orden de Trabajo: ${duplicadoOtError.message}` },
            { status: 400 }
          )
        }

        if (duplicadoOt) {
          return NextResponse.json(
            { error: `La OT ${ot} ya está registrada en otra venta BAF.` },
            { status: 409 }
          )
        }
      }

      payloadGestion = {
        responsable_id: responsableNuevo,
        fecha_gestion: ahora,
        prospector: body.prospector ?? null,
        cia_celular: body.cia_celular ?? null,
        sds: sdsBaf,
        orden_trabajo: ot,
        linea_fija: body.linea_fija ?? null,
        fecha_instalacion: body.fecha_instalacion ?? null,
        ciclo_cuenta: body.ciclo_cuenta !== undefined ? body.ciclo_cuenta : (anteriorProducto?.ciclo_cuenta ?? null),
        motivo_estado: body.motivo_estado ?? null,
        estado_baf_id: body.estado_baf_id ?? null,
        updated_at: ahora,
        updated_by: user.id,
      }
    } else if (movimiento === 'pin') {
      // La RPC aplica el parche sobre la fila bloqueada. No disparar logística ni asignaciones.
      payloadGestion = { pin_lnva_nro: body.pin_lnva_nro ?? null }
    } else {
      // ------------------------------------------------------------
      // SIM operativo
      // tipo_sim = acuerdo comercial original: ESIM / SIMCARD
      // sim      = SIM operativo: ESIM o ICCID físico de 19 dígitos
      // ------------------------------------------------------------
      const { data: detalleMovil, error: detalleMovilError } = await adminClient
        .from('operacion_producto_movil')
        .select('tipo_sim')
        .eq('producto_operacion_id', productoOperacionId)
        .maybeSingle()

      if (detalleMovilError) {
        return NextResponse.json(
          { error: `No se pudo validar el Tipo SIM: ${detalleMovilError.message}` },
          { status: 400 }
        )
      }

      const tipoSimOriginal = String(detalleMovil?.tipo_sim ?? '')
        .trim()
        .toUpperCase()

      const esEsim = tipoSimOriginal === 'ESIM' || body.sim?.toUpperCase() === 'ESIM'

      const estadoPortaEfectivo =
        rolActor === 'BBOO'
          ? anteriorProducto?.estado_porta_id ?? null
          : body.estado_porta_id ?? null

      const estadoBbooEfectivo =
        rolActor === 'VENDEDOR'
          ? anteriorProducto?.estado_bboo_id ?? null
          : body.estado_bboo_id ?? null

      if (rolActor === 'BBOO' && anteriorProducto?.bboo_id && anteriorProducto.bboo_id !== user.id) {
        return NextResponse.json({ error: 'La gestión está asignada a otro BBOO. Solicitá una reasignación.' }, { status: 403 })
      }

      // Permisos finos de logística móvil.
      // PIN y Medio: Vendedor gestor o BBOO (ADMIN/SUPERVISOR conservan acceso general).
      // Seguimiento y Legajo Enviado: exclusivamente BBOO.
      puedeEditarPinMedio =
        rolActor === 'BBOO' ||
        (rolActor === 'VENDEDOR' && actorProducto.puede_gestionar_ventas === true) ||
        ['ADMIN','SUPERVISOR'].includes(rolActor)

      const pinEfectivo = puedeEditarPinMedio
        ? body.pin_lnva_nro ?? null
        : anteriorProducto?.pin_lnva_nro ?? null
      // eSIM es exclusivamente virtual: no conserva ni acepta medio físico.
      medioEfectivo = esEsim
        ? null
        : puedeEditarPinMedio
          ? body.medio_despacho_chip_id ?? null
          : anteriorProducto?.medio_despacho_chip_id ?? null

      let seguimientoEfectivo = anteriorProducto?.numero_seguimiento ?? null
      let legajoEnviadoEfectivo = anteriorProducto?.legajo_enviado ?? false
      let fechaLegajoEnviadoEfectiva =
        anteriorProducto?.fecha_legajo_enviado ?? null
      let idEnvioEfectivo: string | null = anteriorProducto?.id_envio ?? null

      let nombreMedio = ''
      if (medioEfectivo != null) {
        const { data: medioDb, error: medioDbError } = await adminClient
          .from('medios_despacho_chip')
          .select('nombre')
          .eq('id', medioEfectivo)
          .maybeSingle()
        if (medioDbError) {
          return NextResponse.json({ error: `No se pudo validar el Medio de despacho CHIP: ${medioDbError.message}` }, { status: 400 })
        }
        nombreMedio = String(medioDb?.nombre ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase()
      }

      const validacionSim = await validarSimGestion(
        adminClient,
        simDespacho(esEsim ? 'ESIM' : body.sim, nombreMedio),
        productoOperacionId
      )
      if (!validacionSim.ok) {
        return NextResponse.json({ error: validacionSim.error }, { status: 409 })
      }
      const simEfectivo = validacionSim.sim

      const medioPermiteSeguimiento = ['ANDREANI','CADETERIA','LUCOM TERRENO'].includes(nombreMedio)
      const medioGeneraId = ['CADETERIA','LUCOM TERRENO'].includes(nombreMedio)

      if (rolActor === 'BBOO') {
        seguimientoEfectivo = medioPermiteSeguimiento ? (body.numero_seguimiento ?? null) : null

        // LEGAJO ENVIADO es un hito irreversible.
        // Una vez guardado en true nunca puede volver a false.
        const legajoSeMarcaAhora =
          anteriorProducto?.legajo_enviado !== true &&
          body.legajo_enviado === true

        legajoEnviadoEfectivo =
          anteriorProducto?.legajo_enviado === true ||
          body.legajo_enviado === true

        if (legajoSeMarcaAhora && !fechaLegajoEnviadoEfectiva) {
          fechaLegajoEnviadoEfectiva = ahora
        }
      }

      if (!medioPermiteSeguimiento && rolActor !== 'BBOO') {
        // Si un vendedor cambia el medio a uno que no admite seguimiento,
        // no conserva un seguimiento incompatible.
        seguimientoEfectivo = null
      }

      if (simEfectivo === 'ESIM') {
        seguimientoEfectivo = null
        idEnvioEfectivo = null
      }

      // El ID propio de envío NO nace durante la validación del vendedor.
      // Solo BBOO lo genera cuando la PORTA ya está CARGADO STL, existe SDS y
      // el medio es CADETERIA o LUCOM TERRENO. Andreani usa su propio Seguimiento.
      let estadoBbooNombre = ''
      if (estadoBbooEfectivo != null) {
        const { data: estadoBbooDb, error: estadoBbooError } = await adminClient
          .from('estados_bboo')
          .select('nombre')
          .eq('id', estadoBbooEfectivo)
          .maybeSingle()
        if (estadoBbooError) {
          return NextResponse.json({ error: estadoBbooError.message }, { status: 400 })
        }
        estadoBbooNombre = String(estadoBbooDb?.nombre ?? '')
          .normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase()
      }

      // Seguridad adicional: el envío físico solo nace después de que
      // el vendedor haya validado previamente la venta.
      let estadoVendedorNombre = ''
      if (estadoPortaEfectivo != null) {
        const { data: estadoVendedorDb, error: estadoVendedorError } = await adminClient
          .from('estados_porta')
          .select('nombre')
          .eq('id', estadoPortaEfectivo)
          .maybeSingle()
        if (estadoVendedorError) {
          return NextResponse.json({ error: estadoVendedorError.message }, { status: 400 })
        }
        estadoVendedorNombre = String(estadoVendedorDb?.nombre ?? '')
          .normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase()
      }

      const estaCargadoStl = estadoBbooNombre === 'CARGADO STL'
      const ventaValidada = estadoVendedorNombre === 'VENTA VALIDADA'
      const sdsEnvio = String(body.sds ?? anteriorProducto?.sds ?? '').trim().toUpperCase()

      // BBOO no puede gestionar una Portabilidad hasta que el vendedor
      // haya llevado previamente la venta al estado VENTA VALIDADA.
      // Esta restricción no aplica a Línea Nueva.
      if (
        rolActor === 'BBOO' &&
        tipoProducto === 'PORTA' &&
        !ventaValidada
      ) {
        return NextResponse.json(
          {
            error:
              'La Portabilidad debe estar en Venta Validada antes de iniciar la gestión BBOO.',
          },
          { status: 403 }
        )
      }

      if (
        rolActor === 'BBOO' &&
        medioGeneraId &&
        estaCargadoStl &&
        ventaValidada &&
        sdsEnvio
      ) {
        const { data: productosHermanos, error: hermanosError } = await adminClient
          .from('operacion_productos')
          .select('id,tipo_producto')
          .eq('operacion_id', operacionId)
          .eq('activo', true)

        if (hermanosError) {
          return NextResponse.json({ error: hermanosError.message }, { status: 400 })
        }

        const idsPorta = (productosHermanos ?? [])
          .filter((p:any)=>String(p.tipo_producto??'').toUpperCase()==='PORTA')
          .map((p:any)=>Number(p.id))

        let nimTitular: string | null = null

        if (idsPorta.length) {
          const { data: detallesPorta, error: detallePortaError } = await adminClient
            .from('operacion_producto_movil')
            .select('producto_operacion_id,nim,numero_linea,linea_titular')
            .in('producto_operacion_id', idsPorta)

          if (detallePortaError) {
            return NextResponse.json({ error: detallePortaError.message }, { status: 400 })
          }

          const titulares=(detallesPorta??[]).filter((d:any)=>d.linea_titular===true)

          // En históricos múltiples sin titular no inventamos una línea.
          // Se permite guardar; el ID queda pendiente hasta corregir Titular.
          if (titulares.length === 1) {
            nimTitular=String(titulares[0].nim ?? titulares[0].numero_linea ?? '').replace(/\D/g,'')
          }
        }

        if (nimTitular) {
          idEnvioEfectivo=`${sdsEnvio}-${nimTitular}`
        }
      }

      // Fuera de Cadetería/Terreno no existe ID interno Lucom.
      if (!medioGeneraId) {
        idEnvioEfectivo=null
      }

      // Fechas automáticas de gestión móvil.
      // Se registran una sola vez: cambiar posteriormente de estado no borra
      // ni reemplaza la primera fecha alcanzada.
      let fechaCargaStlEfectiva = anteriorProducto?.fecha_carga_stl ?? null
      let fechaPortaEfectiva = anteriorProducto?.fecha_porta ?? null

      // Las validaciones de Estado Vendedor y Estado BBOO son independientes.
      // Si ambos estados están informados, se resuelven en paralelo.
      const [estadoPortaResult, estadoBbooResult] = await Promise.all([
        estadoPortaEfectivo != null
          ? adminClient
              .from('estados_porta')
              .select('codigo,nombre')
              .eq('id', estadoPortaEfectivo)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        estadoBbooEfectivo != null
          ? adminClient
              .from('estados_bboo')
              .select('codigo,nombre')
              .eq('id', estadoBbooEfectivo)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ])
      if (estadoPortaResult.error) {
        return NextResponse.json(
          { error: `No se pudo validar el Estado Vendedor: ${estadoPortaResult.error.message}` },
          { status: 400 }
        )
      }

      if (estadoBbooResult.error) {
        return NextResponse.json(
          { error: `No se pudo validar el Estado BBOO: ${estadoBbooResult.error.message}` },
          { status: 400 }
        )
      }

      if (estadoBbooEfectivo != null) {
        const normalizarEstado = (valor: unknown) =>
          String(valor ?? '')
            .trim()
            .toUpperCase()
            .replace(/[_-]+/g, ' ')
            .replace(/\s+/g, ' ')

        const codigoBboo = normalizarEstado(estadoBbooResult.data?.codigo)
        const nombreBboo = normalizarEstado(estadoBbooResult.data?.nombre)

        const esCargadoStl =
          codigoBboo === 'CARGADO STL' || nombreBboo === 'CARGADO STL'

        if (esCargadoStl) {
          const sdsEfectiva = String(
            body.sds ?? anteriorProducto?.sds ?? ''
          ).trim()

          if (!sdsEfectiva) {
            return NextResponse.json(
              { error: 'Para registrar CARGADO STL es obligatorio informar la SDS.' },
              { status: 400 }
            )
          }

          if (!fechaCargaStlEfectiva) {
            fechaCargaStlEfectiva = ahora
          }
        }

        if (
          (codigoBboo === 'ACTIVA NRO PORTADO' || nombreBboo === 'ACTIVA NRO PORTADO') &&
          !fechaPortaEfectiva
        ) {
          fechaPortaEfectiva = ahora
        }
      }

      payloadGestion = {
        responsable_id: responsableNuevo,
        bboo_id: anteriorProducto?.bboo_id ?? null,
        fecha_carga_stl: fechaCargaStlEfectiva,
        sim: simEfectivo,
        plan_cargado: body.plan_cargado ?? null,
        sds: body.sds ?? anteriorProducto?.sds ?? null,
        spn: anteriorProducto?.spn ?? null,
        pin_lnva_nro: pinEfectivo,
        documentacion_dni: body.documentacion_dni ?? null,
        fecha_porta: fechaPortaEfectiva,
        numero_seguimiento: seguimientoEfectivo,
        id_envio: idEnvioEfectivo,
        legajo_enviado: legajoEnviadoEfectivo,
        fecha_legajo_enviado: fechaLegajoEnviadoEfectiva,
        observaciones_gestion: body.observaciones_gestion ?? null,
        estado_porta_id: estadoPortaEfectivo,
        estado_bboo_id: estadoBbooEfectivo,
        updated_at: ahora,
        updated_by: user.id,
      }
    }

    // Revalidar tras normalizar SIM, seguimiento y legajo irreversible.
    if (esMovilProducto && rolActor === 'BBOO' && movimiento === 'gestion') {
      const efectivo = movimientoBboo({ ...payloadGestion, medio_despacho_chip_id: medioEfectivo }, anteriorProducto)
      if (efectivo === 'ninguno') {
        await liberarBloqueoProducto()
        return NextResponse.json({ ok: true, bloqueoLiberado, cambios: 0, notificacion: 'NO_CAMBIOS' })
      }
      if (efectivo === 'pin') {
        payloadGestion = { pin_lnva_nro: body.pin_lnva_nro ?? null }
        puedeEditarPinMedio = false
      } else {
        payloadGestion.bboo_id = anteriorProducto?.bboo_id ?? user.id
      }
    }

    // El cierre comercial atribuye la gestión al actor que establece el estado final.
    if (esGestorComercial) {
      const estadoEfectivo = Number(esBafProducto ? payloadGestion.estado_baf_id : payloadGestion.estado_porta_id)
      if (!gestionFinalizada && estadosFinales.includes(estadoEfectivo)) {
        responsableNuevo = user.id
      }
      payloadGestion.responsable_id = responsableNuevo
    }

    // Guardado transaccional: valida bloqueo, Responsable y version de la gestión
    // en la misma transacción que escribe el producto. No permite guardar
    // una ficha desactualizada después de una transferencia.
    const resultadoGuardar = await adminClient.rpc('guardar_gestion_producto_atomica', {
      p_producto_operacion_id: productoOperacionId,
      p_recurso_clave: recursoClaveCanonicoProducto,
      p_sesion_token: sesionTokenProducto,
      p_actor_id: user.id,
      p_responsable_esperado: responsableAnterior,
      p_responsable_nuevo: responsableNuevo,
      p_gestion_updated_at_esperada: anteriorProducto?.updated_at ?? null,
      p_payload: payloadGestion,
    })

    const posteriorProducto = resultadoGuardar.data
    const guardarError = resultadoGuardar.error

    if (guardarError) {
      // Los índices UNIQUE de PostgreSQL son la protección definitiva ante
      // guardados concurrentes que superen la validación previa.
      if (esBafProducto && guardarError.code === '23505') {
        const detalleError = `${guardarError.message ?? ''} ${guardarError.details ?? ''}`

        if (detalleError.includes('gestion_producto_baf_sds_unique')) {
          return NextResponse.json(
            { error: 'La SDS ingresada ya está registrada en otra venta BAF.' },
            { status: 409 }
          )
        }

        if (detalleError.includes('gestion_producto_baf_ot_unique')) {
          return NextResponse.json(
            { error: 'La OT ingresada ya está registrada en otra venta BAF.' },
            { status: 409 }
          )
        }

        return NextResponse.json(
          { error: 'La SDS o la OT ingresada ya está registrada en otra venta BAF.' },
          { status: 409 }
        )
      }

      return NextResponse.json({ error: guardarError.message }, { status: 400 })
    }

    if (!posteriorProducto) {
      return NextResponse.json(
        { error: 'No se pudo recuperar la gestión guardada.' },
        { status: 400 }
      )
    }

    // ----------------------------------------------------------------
    // Medio de despacho único por operación multiproducto.
    // La gestión normal NO escribe este campo: la RPC es la única responsable
    // de sincronizarlo y auditarlo en todos los productos móviles vigentes.
    // ----------------------------------------------------------------
    const medioAnteriorOperacion = anteriorProducto?.medio_despacho_chip_id ?? null
    const huboCambioMedioOperacion =
      esMovilProducto &&
      puedeEditarPinMedio &&
      String(medioAnteriorOperacion ?? '') !== String(medioEfectivo ?? '') &&
      // El medio compartido corresponde a SIMCARD físicas; no sincronizar
      // un valor nulo de eSIM sobre los otros productos de una venta mixta.
      !(String(posteriorProducto?.sim ?? '').toUpperCase() === 'ESIM')

    if (huboCambioMedioOperacion) {
      const { error: sincronizacionMedioError } = await supabase.rpc(
        'sincronizar_medio_despacho_operacion',
        {
          p_operacion_id: operacionId,
          p_producto_operacion_id: productoOperacionId,
          p_medio_despacho_chip_id: medioEfectivo,
        }
      )

      if (sincronizacionMedioError) {
        return NextResponse.json(
          {
            error:
              `La gestión se guardó, pero no se pudo sincronizar el Medio de despacho CHIP en toda la operación: ${sincronizacionMedioError.message}`,
          },
          { status: 400 }
        )
      }
    }

    const cambiosProducto: Cambio[] = []

    // Historial operativo reducido: solo cambios relevantes para la gestión.
    const camposProducto = esBafProducto
      ? [
          ['responsable_id', 'Responsable'],
          ['estado_baf_id', 'Estado BAF'],
          ['sds', 'SDS'],
          ['orden_trabajo', 'Orden Trabajo'],
        ]
      : [
          ['responsable_id', 'Responsable'],
          ['estado_porta_id', 'Estado Vendedor'],
          ['estado_bboo_id', 'Estado BBOO'],
          ['bboo_id', 'BBOO'],
          ['sim', 'SIM'],
          ['sds', 'SDS'],
          ['pin_lnva_nro', 'PIN / LNVA NRO'],
          ['numero_seguimiento', 'Número de seguimiento'],
          ['observaciones_gestion', 'Observaciones gestión'],
        ]

    // Resolver nombres legibles para estados y asignaciones antes de auditar.
    const idsEstadoBaf = esBafProducto
      ? [anteriorProducto?.estado_baf_id, posteriorProducto?.estado_baf_id].filter((id): id is number => id != null)
      : []
    const idsEstadoVendedor = esMovilProducto
      ? [anteriorProducto?.estado_porta_id, posteriorProducto?.estado_porta_id].filter((id): id is number => id != null)
      : []
    const idsEstadoBboo = esMovilProducto
      ? [anteriorProducto?.estado_bboo_id, posteriorProducto?.estado_bboo_id].filter((id): id is number => id != null)
      : []
    const idsPerfiles = Array.from(new Set(
      [responsableAnterior, responsableNuevo, anteriorProducto?.bboo_id, posteriorProducto?.bboo_id]
        .filter((id): id is string => Boolean(id))
    ))

    const [estadosBafResult, estadosVendedorResult, estadosBbooResult, perfilesResult] = await Promise.all([
      idsEstadoBaf.length
        ? adminClient.from('estados_baf').select('id,nombre').in('id', Array.from(new Set(idsEstadoBaf)))
        : Promise.resolve({ data: [] as Array<{ id: number; nombre: string }> }),
      idsEstadoVendedor.length
        ? adminClient.from('estados_porta').select('id,nombre').in('id', Array.from(new Set(idsEstadoVendedor)))
        : Promise.resolve({ data: [] as Array<{ id: number; nombre: string }> }),
      idsEstadoBboo.length
        ? adminClient.from('estados_bboo').select('id,nombre,notificar_bboo').in('id', Array.from(new Set(idsEstadoBboo)))
        : Promise.resolve({ data: [] as Array<{ id: number; nombre: string }> }),
      idsPerfiles.length
        ? adminClient.from('profiles').select('id,nombre,vendedor').in('id', idsPerfiles)
        : Promise.resolve({ data: [] as Array<{ id: string; nombre: string | null; vendedor: string | null }> }),
    ])
    const nombresEstadoBaf = new Map<number, string>()
    const nombresEstadoVendedor = new Map<number, string>()
    const nombresEstadoBboo = new Map<number, string>()
    const nombresPerfil = new Map<string, string>()

    for (const estado of estadosBafResult.data || []) nombresEstadoBaf.set(Number(estado.id), estado.nombre)
    for (const estado of estadosVendedorResult.data || []) nombresEstadoVendedor.set(Number(estado.id), estado.nombre)
    for (const estado of estadosBbooResult.data || []) nombresEstadoBboo.set(Number(estado.id), estado.nombre)
    for (const perfil of perfilesResult.data || []) {
      nombresPerfil.set(perfil.id, perfil.vendedor?.trim() || perfil.nombre?.trim() || perfil.id)
    }

    const formateadorCampo = (campo: string) => {
      if (campo === 'estado_baf_id') return (id: any) => id == null ? 'Sin estado' : nombresEstadoBaf.get(Number(id)) || `Estado #${id}`
      if (campo === 'estado_porta_id') return (id: any) => id == null ? 'Sin estado' : nombresEstadoVendedor.get(Number(id)) || `Estado #${id}`
      if (campo === 'estado_bboo_id') return (id: any) => id == null ? 'Sin estado' : nombresEstadoBboo.get(Number(id)) || `Estado #${id}`
      if (campo === 'responsable_id' || campo === 'bboo_id') return (id: any) => id ? nombresPerfil.get(String(id)) || String(id) : 'Sin asignar'
      return texto
    }

    for (const [campo, etiqueta] of camposProducto) {
      const anteriorValor = campo === 'responsable_id'
        ? responsableAnterior
        : anteriorProducto?.[campo] ?? null
      const nuevoValor = campo === 'responsable_id'
        ? responsableNuevo
        : posteriorProducto?.[campo] ?? null
      agregarCambio(cambiosProducto, etiqueta, anteriorValor, nuevoValor, formateadorCampo(campo))
    }

    const filasHistorial = [
      ...cambiosProducto.map((cambio) => ({
        producto_operacion_id: productoOperacionId,
        tipo_accion: 'MODIFICACION',
        campo: cambio.campo,
        etiqueta: cambio.campo,
        valor_anterior: cambio.anterior,
        valor_nuevo: cambio.nuevo,
        usuario_id: user.id,
        rol_actor: rolActor,
      })),
    ]

    // Historial específico de estados: un evento independiente por tipo de estado.
    const filasHistorialEstado: Array<Record<string, unknown>> = []
    const agregarEstado = (tipoEstado: 'BAF' | 'VENDEDOR' | 'BBOO', anterior: unknown, nuevo: unknown) => {
      if (String(anterior ?? '') === String(nuevo ?? '')) return
      filasHistorialEstado.push({
        producto_operacion_id: productoOperacionId,
        tipo_producto: tipoProducto,
        tipo_estado: tipoEstado,
        estado_anterior: anterior == null ? null : String(anterior),
        estado_nuevo: nuevo == null ? 'SIN_ESTADO' : String(nuevo),
        usuario_id: user.id,
        observacion: 'Cambio registrado desde Gestión de Ventas',
      })
    }

    if (esBafProducto) {
      agregarEstado('BAF', anteriorProducto?.estado_baf_id ?? null, posteriorProducto?.estado_baf_id ?? null)
    } else {
      agregarEstado('VENDEDOR', anteriorProducto?.estado_porta_id ?? null, posteriorProducto?.estado_porta_id ?? null)
      agregarEstado('BBOO', anteriorProducto?.estado_bboo_id ?? null, posteriorProducto?.estado_bboo_id ?? null)
    }

    // Ambos historiales son independientes entre sí: escribirlos en paralelo.
    const [historialResult, historialEstadoResult] = await Promise.all([
      filasHistorial.length > 0
        ? adminClient.from('historial_producto').insert(filasHistorial)
        : Promise.resolve({ error: null }),
      filasHistorialEstado.length > 0
        ? adminClient.from('historial_estados_producto').insert(filasHistorialEstado)
        : Promise.resolve({ error: null }),
    ])

    if (historialResult.error) {
      console.error('Gestión guardada, pero no se pudo registrar historial_producto:', historialResult.error)
    }
    if (historialEstadoResult.error) {
      console.error('No se pudo registrar historial_estados_producto:', historialEstadoResult.error)
    }
    const ccBboo = esMovilProducto && posteriorProducto?.estado_bboo_id != null && estadosBbooResult.data?.some(e => Number(e.id) === Number(posteriorProducto.estado_bboo_id) && 'notificar_bboo' in e && e.notificar_bboo === true) ? 'bboo@lucom.com.ar' : null

    const cantidadCambiosGestion =
      cambiosProducto.length + (huboCambioMedioOperacion ? 1 : 0)

    if (cantidadCambiosGestion === 0) {
      await liberarBloqueoProducto()
      return NextResponse.json({ ok: true, bloqueoLiberado, cambios: 0, notificacion: 'NO_CAMBIOS' })
    }

    // El email de Venta se dispara exclusivamente por una transición real de estado
    // y nunca cuando quien realizó el cambio es el propio Vendedor originante.
    const huboCambioEstado = filasHistorialEstado.length > 0
    const vendedorId = operacion.usuario_id

    if (!huboCambioEstado || !vendedorId || user.id === vendedorId) {
      await liberarBloqueoProducto()
      return NextResponse.json({
        ok: true, bloqueoLiberado,
        cambios: cantidadCambiosGestion,
        notificacion: 'NO_REQUERIDA',
      })
    }

    // Notificación al Vendedor originante. El guardado nunca se revierte si el email falla.
    const responsableNombre =
      actorProducto.vendedor?.trim() || actorProducto.nombre?.trim() || user.email || 'Usuario'
    const asunto = `Notificación de Gestión ${tipoVisibleProducto}`
    const referencia = `Operación: ${operacionId}`
    const mensaje = [
      asunto,
      '',
      referencia,
      ...identificacionVenta(operacion.cliente, posteriorProducto),
      `Producto: ${productoOperacion.producto_snapshot || tipoVisibleProducto} · ${productoOperacion.plan_snapshot || ''}`.trim(),
      `Vendedor: ${operacion.vendedor || '—'}`,
      `Fecha de gestión: ${fechaArgentina(new Date())}`,
      `Responsable: ${responsableNombre}`,
      '',
      'Cambios realizados:',
      ...cambiosProducto.map((cambio) => `${cambio.campo}: ${cambio.anterior} → ${cambio.nuevo}`),
    ].join('\n')

    let destinatario: string | null = null
    let errorDestinatario: string | null = null

    if (vendedorId) {
      try {
        const { data: vendedorAuth, error: vendedorAuthError } =
          await adminClient.auth.admin.getUserById(vendedorId)
        if (vendedorAuthError) throw vendedorAuthError
        destinatario = vendedorAuth.user?.email?.trim().toLowerCase() || null
        if (!destinatario) throw new Error('El Vendedor no tiene email configurado en Supabase Auth.')
      } catch (error) {
        errorDestinatario = mensajeError(error)
      }
    } else {
      errorDestinatario = 'La Venta no tiene Vendedor asignado.'
    }
    const { data: notificacion, error: notificacionError } = await adminClient
      .from('notificaciones')
      .insert({
        operacion_id: operacionId,
        usuario_id: vendedorId,
        canal: 'EMAIL',
        asunto,
        mensaje,
        destinatario,
        destinatario_cc: ccBboo,
        estado: errorDestinatario ? 'ERROR' : 'PENDIENTE',
        error_envio: errorDestinatario,
        tipo_gestion: 'VENTA',
        registro_id: String(productoOperacionId),
        referencia,
        cambios: cambiosProducto,
        responsable_id: user.id,
        responsable_nombre: responsableNombre,
        intentos: errorDestinatario ? 1 : 0,
      })
      .select('id')
      .single()
    if (notificacionError || !notificacion) {
      console.error('Gestión guardada, pero no se pudo registrar la notificación:', notificacionError)
      await liberarBloqueoProducto()
      return NextResponse.json({
        ok: true, bloqueoLiberado,
        cambios: cantidadCambiosGestion,
        notificacion: 'ERROR',
        aviso: 'La gestión se guardó, pero no se pudo registrar la notificación.',
      })
    }

    if (errorDestinatario || !destinatario) {
      await liberarBloqueoProducto()
      return NextResponse.json({
        ok: true, bloqueoLiberado,
        cambios: cantidadCambiosGestion,
        notificacion: 'ERROR',
        aviso: errorDestinatario || 'No hay destinatario para la notificación.',
      })
    }

    try {
      await enviarEmailGmail({ destinatario, cc: ccBboo, asunto, mensaje })
      // La actualización de la notificación y la liberación del bloqueo no
      // dependen entre sí; hacerlas en paralelo reduce la cola posterior al email.
      await Promise.all([
        adminClient
          .from('notificaciones')
          .update({
            estado: 'ENVIADA',
            fecha_envio: new Date().toISOString(),
            error_envio: null,
            intentos: 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id', notificacion.id),
        liberarBloqueoProducto(),
      ])
      return NextResponse.json({
        ok: true, bloqueoLiberado,
        cambios: cantidadCambiosGestion,
        notificacion: 'ENVIADA',
      })
    } catch (error) {
      const detalleError = mensajeError(error)
      await Promise.all([
        adminClient
          .from('notificaciones')
          .update({
            estado: 'ERROR',
            error_envio: detalleError,
            intentos: 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id', notificacion.id),
        liberarBloqueoProducto(),
      ])
      return NextResponse.json({
        ok: true, bloqueoLiberado,
        cambios: cantidadCambiosGestion,
        notificacion: 'ERROR',
        aviso: 'La gestión se guardó, pero no se pudo enviar el email.',
      })
    }
  }

  // Una operación multiproducto nunca debe guardarse mediante el circuito legacy.
  const { data: productosActivos, error: productosActivosError } = await adminClient
    .from('operacion_productos')
    .select('id')
    .eq('operacion_id', operacionId)
    .eq('activo', true)
    .limit(1)

  if (productosActivosError) {
    return NextResponse.json(
      { error: 'No se pudo verificar la arquitectura de la Venta.' },
      { status: 500 }
    )
  }

  if (productosActivos?.length) {
    return NextResponse.json(
      { error: 'Esta Venta requiere gestionar un producto específico. Actualizá la ficha.' },
      { status: 409 }
    )
  }

  if (operacion.tipo !== tipo) {
    return NextResponse.json(
      { error: 'El tipo de gestión no corresponde a la Venta.' },
      { status: 400 }
    )
  }

  const recursoClaveCanonico =
    operacion.tipo === 'PORTA' && operacion.grupo_operacion
      ? String(operacion.grupo_operacion)
      : String(operacion.id_operacion)
  const recursoClave = String(body.recurso_clave ?? '').trim()
  const sesionToken = String(body.sesion_token ?? '').trim()

  if (!recursoClave || !sesionToken || recursoClave !== recursoClaveCanonico) {
    return NextResponse.json(
      { error: 'La sesión de gestión no corresponde a esta Venta.' },
      { status: 409 }
    )
  }

  const { data: bloqueoValido, error: bloqueoError } = await supabase.rpc(
    'validar_bloqueo_gestion',
    {
      p_tipo_recurso: 'VENTA',
      p_recurso_clave: recursoClaveCanonico,
      p_sesion_token: sesionToken,
    }
  )

  if (bloqueoError || bloqueoValido !== true) {
    return NextResponse.json(
      { error: 'No se puede guardar: esta sesión ya no posee el bloqueo de gestión de la Venta.' },
      { status: 409 }
    )
  }

  const liberarBloqueo = async () => {
    bloqueoLiberado = await liberarBloqueoVenta(supabase, recursoClaveCanonico, sesionToken, 'GUARDADO')
  }

  const { data: actorProfilePermisos, error: actorProfilePermisosError } = await adminClient
    .from('profiles')
    .select('rol,activo,puede_gestionar_ventas')
    .eq('id', user.id)
    .maybeSingle()

  if (actorProfilePermisosError || !actorProfilePermisos?.activo) {
    return NextResponse.json(
      { error: 'No se pudo validar el perfil del usuario.' },
      { status: 403 }
    )
  }

  let ccBboo: string | null = null
  const tablaGestion = tipo === 'BAF' ? 'gestion_baf' : 'gestion_porta'
  const { data: asignacionAnterior } = await adminClient
    .from(tablaGestion)
    .select('responsable_id')
    .eq('operacion_id', operacionId)
    .maybeSingle()

  const responsableAnteriorId = asignacionAnterior?.responsable_id ?? null
  const vendedorAnteriorId = operacion.usuario_id ?? null
  const vendedorAnteriorNombre = operacion.vendedor ?? null

  const { data: operacionesGrupo, error: operacionesGrupoError } =
    tipo === 'PORTA' && operacion.grupo_operacion
      ? await adminClient
          .from('operaciones')
          .select('id_operacion')
          .eq('grupo_operacion', operacion.grupo_operacion)
          .eq('tipo', 'PORTA')
      : { data: [{ id_operacion: operacionId }], error: null }

  if (operacionesGrupoError) {
    return NextResponse.json(
      { error: `No se pudieron identificar las líneas relacionadas: ${operacionesGrupoError.message}` },
      { status: 400 }
    )
  }

  const idsObjetivo = (operacionesGrupo ?? []).map((item: any) => String(item.id_operacion))
  if (idsObjetivo.length === 0) idsObjetivo.push(operacionId)

  // Vendedor y Responsable forman parte de la misma confirmación de Guardar.
  // SUPER/ADMIN usan la RPC de reasignación; los demás gestores solo pueden
  // actualizar Responsable mediante la RPC ya existente para gestores.
  if (body.vendedor_id !== undefined) {
    if (!['ADMIN', 'SUPERVISOR'].includes(String(actorProfilePermisos.rol))) {
      return NextResponse.json(
        { error: 'No tiene permisos para cambiar el Vendedor de esta Venta.' },
        { status: 403 }
      )
    }

    const vendedorId = String(body.vendedor_id ?? '').trim()
    if (!vendedorId) {
      return NextResponse.json({ error: 'El Vendedor es obligatorio.' }, { status: 400 })
    }

    for (const idObjetivo of idsObjetivo) {
      const { error } = await supabase.rpc('super_reasignar_venta', {
        p_operacion_id: idObjetivo,
        p_vendedor_id: vendedorId,
        p_responsable_id: body.responsable_id ?? null,
        p_motivo_vendedor: body.motivo_vendedor ?? null,
      })

      if (error) {
        return NextResponse.json(
          { error: `No se pudieron guardar las asignaciones de ${idObjetivo}: ${error.message}` },
          { status: 400 }
        )
      }
    }
  } else if (
    body.responsable_id !== undefined &&
    !['BBOO', 'VENDEDOR'].includes(String(actorProfilePermisos.rol))
  ) {
    const responsableSolicitadoId = body.responsable_id ?? null

    // Para VENDEDOR gestor / otros actores autorizados, solo ejecutar una
    // reasignación si el Responsable realmente cambió.
    //
    // BBOO queda excluido de esta rama: al gestionar una venta debe conservar
    // el Responsable existente y solamente registrarse en gestion_porta.bboo_id.
    if (responsableSolicitadoId !== responsableAnteriorId) {
      for (const idObjetivo of idsObjetivo) {
        const { error } = await supabase.rpc('gestor_asignar_responsable_venta', {
          p_operacion_id: idObjetivo,
          p_responsable_id: responsableSolicitadoId,
        })

        if (error) {
          return NextResponse.json(
            { error: `No se pudo guardar el Responsable de ${idObjetivo}: ${error.message}` },
            { status: 400 }
          )
        }
      }
    }
  }

  let referenciasGestion: { sds?: unknown; orden_trabajo?: unknown } = {}
  const cambios: Cambio[] = []
  let tipoVisible = tipo === 'BAF' ? 'BAF' : 'PORTA'

  if (tipo === 'BAF') {
    const { data: anterior, error: anteriorError } = await adminClient
      .from('gestion_baf')
      .select(`
        estado_baf_id,
        prospector,
        cia_celular,
        sds,
        orden_trabajo,
        linea_fija,
        fecha_instalacion,
        ciclo_cuenta,
        motivo_estado
      `)
      .eq('operacion_id', operacionId)
      .maybeSingle()

    if (anteriorError) {
      return NextResponse.json({ error: anteriorError.message }, { status: 400 })
    }

    const { error: rpcError } = await supabase.rpc('super_guardar_gestion_baf', {
      p_operacion_id: operacionId,
      p_estado_baf_id: body.estado_baf_id ?? null,
      p_prospector: body.prospector ?? null,
      p_cia_celular: body.cia_celular ?? null,
      p_sds: body.sds ?? null,
      p_orden_trabajo: body.orden_trabajo ?? null,
      p_linea_fija: body.linea_fija ?? null,
      p_fecha_instalacion: body.fecha_instalacion ?? null,
      p_ciclo_cuenta: body.ciclo_cuenta !== undefined ? body.ciclo_cuenta : (anterior?.ciclo_cuenta ?? null),
      p_motivo_estado: body.motivo_estado ?? null,
    })

    if (rpcError) {
      return NextResponse.json({ error: rpcError.message }, { status: 400 })
    }

    const { data: posterior, error: posteriorError } = await adminClient
      .from('gestion_baf')
      .select(`
        estado_baf_id,
        prospector,
        cia_celular,
        sds,
        orden_trabajo,
        linea_fija,
        fecha_instalacion,
        ciclo_cuenta,
        motivo_estado
      `)
      .eq('operacion_id', operacionId)
      .single()

    if (posteriorError || !posterior) {
      console.error(
        'Venta BAF guardada, pero no se pudo releer para notificar:',
        posteriorError
      )

      await liberarBloqueo()
      return NextResponse.json({
        ok: true, bloqueoLiberado,
        cambios: 0,
        notificacion: 'ERROR',
        aviso: 'La gestión se guardó, pero no se pudo generar la notificación.',
      })
    }

    referenciasGestion = posterior
    const idsEstado = Array.from(
      new Set(
        [anterior?.estado_baf_id, posterior.estado_baf_id].filter(
          (id): id is number => id != null
        )
      )
    )

    const nombresEstado = new Map<number, string>()

    if (idsEstado.length > 0) {
      const { data: estados } = await adminClient
        .from('estados_baf')
        .select('id,nombre')
        .in('id', idsEstado)

      for (const estado of estados || []) {
        nombresEstado.set(Number(estado.id), estado.nombre)
      }
    }

    const nombreEstado = (id: number | null) =>
      id == null ? 'Sin estado' : nombresEstado.get(Number(id)) || `Estado #${id}`

    agregarCambio(
      cambios,
      'Estado BAF',
      anterior?.estado_baf_id,
      posterior.estado_baf_id,
      nombreEstado
    )
    agregarCambio(cambios, 'Prospector', anterior?.prospector, posterior.prospector)
    agregarCambio(cambios, 'CIA Celular', anterior?.cia_celular, posterior.cia_celular)
    agregarCambio(cambios, 'SDS', anterior?.sds, posterior.sds)
    agregarCambio(
      cambios,
      'Orden Trabajo',
      anterior?.orden_trabajo,
      posterior.orden_trabajo
    )
    agregarCambio(cambios, 'Línea Fija', anterior?.linea_fija, posterior.linea_fija)
    agregarCambio(
      cambios,
      'Fecha Instalación',
      anterior?.fecha_instalacion,
      posterior.fecha_instalacion
    )
    agregarCambio(cambios, 'Ciclo Cuenta', anterior?.ciclo_cuenta, posterior.ciclo_cuenta)
    agregarCambio(
      cambios,
      'Motivo Estado',
      anterior?.motivo_estado,
      posterior.motivo_estado
    )
  } else {
    const [portaBaseResult, anteriorResult] = await Promise.all([
      adminClient
        .from('operaciones_porta')
        .select('es_linea_nueva')
        .eq('operacion_id', operacionId)
        .maybeSingle(),
      adminClient
        .from('gestion_porta')
        .select(`
          estados_porta(codigo,nombre),
          estados_bboo(codigo,nombre),
          estado_porta_id,
          estado_bboo_id,
          bboo_id,
          fecha_carga_stl,
          sim,
          plan_cargado,
          sds,
          spn,
          pin_lnva_nro,
          documentacion_dni,
          medio_despacho_chip_id,
          fecha_porta,
          numero_seguimiento,
          observaciones_gestion
        `)
        .eq('operacion_id', operacionId)
        .maybeSingle(),
    ])

    const portaBase = portaBaseResult.data
    const { data: anterior, error: anteriorError }: any = anteriorResult

    tipoVisible = portaBase?.es_linea_nueva ? 'Línea Nueva' : 'PORTA'

    if (anteriorError) {
      return NextResponse.json({ error: anteriorError.message }, { status: 400 })
    }

    const rolActor = String(actorProfilePermisos.rol)
    if (rolActor === 'VENDEDOR' && ventaValidada(anterior?.estados_porta)) {
      return NextResponse.json({ error: 'Venta Validada. Solo consulta.' }, { status: 403 })
    }
    if (rolActor === 'BBOO' && !('pin_lnva_nro' in recibidos)) {
      body.pin_lnva_nro = anterior?.pin_lnva_nro ?? null
    }
    const movimiento = rolActor === 'BBOO' ? movimientoBboo(recibidos, anterior) : 'gestion'
    if (movimiento === 'ninguno') {
      await liberarBloqueo()
      return NextResponse.json({ ok: true, bloqueoLiberado, cambios: 0, notificacion: 'NO_CAMBIOS' })
    }
    if (rolActor === 'BBOO' && (body.pin_lnva_nro ?? null) !== (anterior?.pin_lnva_nro ?? null)
        && pinCerrado(anterior?.estados_porta, anterior?.estados_bboo)) {
      return NextResponse.json({ error: 'No se puede cambiar el PIN en un estado final.' }, { status: 403 })
    }
    const soloPin = movimiento === 'pin'
    if (rolActor === 'BBOO' && !soloPin && !portaBase?.es_linea_nueva && !ventaValidada(anterior?.estados_porta)) {
      return NextResponse.json({ error: 'La Portabilidad debe estar en Venta Validada para gestionar otros campos BBOO.' }, { status: 403 })
    }
    const datos = soloPin ? anterior : body
    const estadoPortaEfectivo =
      rolActor === 'BBOO'
        ? anterior?.estado_porta_id ?? null
        : datos?.estado_porta_id ?? null

    const estadoBbooEfectivo =
      rolActor === 'VENDEDOR'
        ? anterior?.estado_bboo_id ?? null
        : datos?.estado_bboo_id ?? null

    // Solo una gestión efectiva puede tomar una venta sin BBOO.
    if (!soloPin && rolActor === 'BBOO' && anterior?.bboo_id && anterior.bboo_id !== user.id) {
      return NextResponse.json({ error: 'La gestión está asignada a otro BBOO. Solicitá una reasignación.' }, { status: 403 })
    }
    const bbooIdEfectivo = anterior?.bboo_id ?? (!soloPin && rolActor === 'BBOO' ? user.id : null)

    // SPN ya no se edita desde la interfaz, pero aún existe en la base.
    // Se conserva sin cambios hasta decidir su eliminación definitiva.
    const spnEfectivo = anterior?.spn ?? null

    let simLegacy = datos?.sim ?? null
    if (!soloPin && simLegacy && datos?.medio_despacho_chip_id != null) {
      const { data: medio, error } = await adminClient.from('medios_despacho_chip')
        .select('nombre').eq('id', datos.medio_despacho_chip_id).single()
      if (error || !medio) {
        return NextResponse.json({ error: 'No se pudo validar el medio de despacho.' }, { status: 400 })
      }
      simLegacy = simDespacho(simLegacy, medio.nombre)
    }

    const { error: rpcError } = await supabase.rpc('super_guardar_gestion_porta', {
      p_operacion_id: operacionId,
      p_estado_porta_id: estadoPortaEfectivo,
      p_estado_bboo_id: estadoBbooEfectivo,
      p_bboo_id: bbooIdEfectivo,
      p_sim: simLegacy,
      p_plan_cargado: datos?.plan_cargado ?? null,
      p_sds: datos?.sds ?? null,
      p_spn: spnEfectivo,
      p_pin_lnva_nro: body.pin_lnva_nro ?? null,
      p_documentacion_dni: datos?.documentacion_dni ?? null,
      p_medio_despacho_chip_id: datos?.medio_despacho_chip_id ?? null,
      p_numero_seguimiento: datos?.numero_seguimiento ?? null,
      p_observaciones_gestion: datos?.observaciones_gestion ?? null,
    })

    if (rpcError) {
      return NextResponse.json({ error: rpcError.message }, { status: 400 })
    }

    const { data: posterior, error: posteriorError } = await adminClient
      .from('gestion_porta')
      .select(`
        estado_porta_id,
        estado_bboo_id,
        bboo_id,
        fecha_carga_stl,
        sim,
        plan_cargado,
        sds,
        spn,
        pin_lnva_nro,
        documentacion_dni,
        medio_despacho_chip_id,
        fecha_porta,
        numero_seguimiento,
        observaciones_gestion
      `)
      .eq('operacion_id', operacionId)
      .single()

    if (posteriorError || !posterior) {
      console.error(
        'Venta PORTA/Línea Nueva guardada, pero no se pudo releer para notificar:',
        posteriorError
      )

      await liberarBloqueo()
      return NextResponse.json({
        ok: true, bloqueoLiberado,
        cambios: 0,
        notificacion: 'ERROR',
        aviso: 'La gestión se guardó, pero no se pudo generar la notificación.',
      })
    }

    referenciasGestion = posterior
    const idsEstadoVendedor = Array.from(
      new Set(
        [anterior?.estado_porta_id, posterior.estado_porta_id].filter(
          (id): id is number => id != null
        )
      )
    )
    const idsEstadoBboo = Array.from(
      new Set(
        [anterior?.estado_bboo_id, posterior.estado_bboo_id].filter(
          (id): id is number => id != null
        )
      )
    )
    const idsBboo = Array.from(
      new Set(
        [anterior?.bboo_id, posterior.bboo_id].filter(
          (id): id is string => Boolean(id)
        )
      )
    )
    const idsMedio = Array.from(
      new Set(
        [anterior?.medio_despacho_chip_id, posterior.medio_despacho_chip_id].filter(
          (id): id is number => id != null
        )
      )
    )

    const nombresEstadoVendedor = new Map<number, string>()
    const nombresEstadoBboo = new Map<number, string>()
    const nombresBboo = new Map<string, string>()
    const nombresMedio = new Map<number, string>()

    const [estadosVendedorResult, estadosBbooResult, perfilesResult, mediosResult] =
      await Promise.all([
        idsEstadoVendedor.length > 0
          ? adminClient.from('estados_porta').select('id,nombre').in('id', idsEstadoVendedor)
          : Promise.resolve({ data: [] as Array<{ id: number; nombre: string }> }),
        idsEstadoBboo.length > 0
          ? adminClient.from('estados_bboo').select('id,nombre,notificar_bboo').in('id', idsEstadoBboo)
          : Promise.resolve({ data: [] as Array<{ id: number; nombre: string }> }),
        idsBboo.length > 0
          ? adminClient.from('profiles').select('id,nombre,vendedor').in('id', idsBboo)
          : Promise.resolve({
              data: [] as Array<{ id: string; nombre: string | null; vendedor: string | null }>,
            }),
        idsMedio.length > 0
          ? adminClient.from('medios_despacho_chip').select('id,nombre').in('id', idsMedio)
          : Promise.resolve({ data: [] as Array<{ id: number; nombre: string }> }),
      ])

    for (const estado of estadosVendedorResult.data || []) {
      nombresEstadoVendedor.set(Number(estado.id), estado.nombre)
    }

    for (const estado of estadosBbooResult.data || []) {
      nombresEstadoBboo.set(Number(estado.id), estado.nombre)
      if (posterior.estado_bboo_id != null && Number(estado.id) === Number(posterior.estado_bboo_id) && 'notificar_bboo' in estado && estado.notificar_bboo === true) ccBboo = 'bboo@lucom.com.ar'
    }

    for (const perfil of perfilesResult.data || []) {
      nombresBboo.set(
        perfil.id,
        perfil.vendedor?.trim() || perfil.nombre?.trim() || perfil.id
      )
    }

    for (const medio of mediosResult.data || []) {
      nombresMedio.set(Number(medio.id), medio.nombre)
    }

    const nombreEstadoVendedor = (id: number | null) =>
      id == null
        ? 'Sin estado'
        : nombresEstadoVendedor.get(Number(id)) || `Estado #${id}`

    const nombreEstadoBboo = (id: number | null) =>
      id == null
        ? 'Sin estado'
        : nombresEstadoBboo.get(Number(id)) || `Estado #${id}`

    const nombreBboo = (id: string | null) =>
      id == null ? 'Sin asignar' : nombresBboo.get(id) || id

    const nombreMedio = (id: number | null) =>
      id == null ? 'Sin asignar' : nombresMedio.get(Number(id)) || `Medio #${id}`

    agregarCambio(
      cambios,
      'Estado Vendedor',
      anterior?.estado_porta_id,
      posterior.estado_porta_id,
      nombreEstadoVendedor
    )
    agregarCambio(
      cambios,
      'Estado BBOO',
      anterior?.estado_bboo_id,
      posterior.estado_bboo_id,
      nombreEstadoBboo
    )
    agregarCambio(cambios, 'BBOO', anterior?.bboo_id, posterior.bboo_id, nombreBboo)
    agregarCambio(
      cambios,
      'Fecha Carga STL',
      anterior?.fecha_carga_stl,
      posterior.fecha_carga_stl,
      fechaValor
    )
    agregarCambio(cambios, 'SIM', anterior?.sim, posterior.sim)
    agregarCambio(
      cambios,
      'Plan cargado',
      anterior?.plan_cargado,
      posterior.plan_cargado
    )
    agregarCambio(cambios, 'SDS', anterior?.sds, posterior.sds)
    agregarCambio(
      cambios,
      'PIN / LNVA NRO',
      anterior?.pin_lnva_nro,
      posterior.pin_lnva_nro
    )
    agregarCambio(
      cambios,
      'Documentación DNI',
      anterior?.documentacion_dni,
      posterior.documentacion_dni,
      booleano
    )
    agregarCambio(
      cambios,
      'Medio de despacho CHIP',
      anterior?.medio_despacho_chip_id,
      posterior.medio_despacho_chip_id,
      nombreMedio
    )
    agregarCambio(
      cambios,
      'Fecha PORTA',
      anterior?.fecha_porta,
      posterior.fecha_porta,
      fechaValor
    )
    agregarCambio(
      cambios,
      'Número de seguimiento',
      anterior?.numero_seguimiento,
      posterior.numero_seguimiento
    )
    agregarCambio(
      cambios,
      'Observaciones gestión',
      anterior?.observaciones_gestion,
      posterior.observaciones_gestion
    )
  }

  const [{ data: operacionAsignada }, { data: gestionAsignada }] = await Promise.all([
    adminClient
      .from('operaciones')
      .select('usuario_id,vendedor')
      .eq('id_operacion', operacionId)
      .maybeSingle(),
    adminClient
      .from(tablaGestion)
      .select('responsable_id')
      .eq('operacion_id', operacionId)
      .maybeSingle(),
  ])

  const responsablePosteriorId = gestionAsignada?.responsable_id ?? null
  const vendedorPosteriorId = operacionAsignada?.usuario_id ?? null
  const vendedorPosteriorNombre = operacionAsignada?.vendedor ?? null

  const idsPerfilesAsignacion = Array.from(
    new Set(
      [responsableAnteriorId, responsablePosteriorId]
        .filter((id): id is string => Boolean(id))
    )
  )
  const nombresResponsables = new Map<string, string>()

  if (idsPerfilesAsignacion.length > 0) {
    const { data: perfilesAsignacion } = await adminClient
      .from('profiles')
      .select('id,nombre,vendedor')
      .in('id', idsPerfilesAsignacion)

    for (const perfil of perfilesAsignacion || []) {
      nombresResponsables.set(
        perfil.id,
        perfil.vendedor?.trim() || perfil.nombre?.trim() || perfil.id
      )
    }
  }

  const nombreResponsable = (id: string | null) =>
    id ? nombresResponsables.get(id) || id : 'Sin asignar'

  agregarCambio(
    cambios,
    'Responsable',
    responsableAnteriorId,
    responsablePosteriorId,
    nombreResponsable
  )

  if (vendedorAnteriorId !== vendedorPosteriorId || vendedorAnteriorNombre !== vendedorPosteriorNombre) {
    agregarCambio(
      cambios,
      'Vendedor',
      vendedorAnteriorNombre || vendedorAnteriorId,
      vendedorPosteriorNombre || vendedorPosteriorId
    )
  }

  if (cambios.length === 0) {
    await liberarBloqueo()
    return NextResponse.json({
      ok: true, bloqueoLiberado,
      cambios: 0,
      notificacion: 'NO_CAMBIOS',
    })
  }

  // Releemos la operación DESPUÉS del guardado. De esta manera la
  // notificación siempre se dirige al Vendedor actual de la Venta.
  const [operacionPosteriorResult, actorProfileResult] = await Promise.all([
    adminClient
      .from('operaciones')
      .select('id_operacion,usuario_id,vendedor,cliente:clientes(nombre,apellido,dni)')
      .eq('id_operacion', operacionId)
      .single(),
    adminClient
      .from('profiles')
      .select('nombre,vendedor')
      .eq('id', user.id)
      .maybeSingle(),
  ])

  const {
    data: operacionPosterior,
    error: operacionPosteriorError,
  } = operacionPosteriorResult
  const actorProfile = actorProfileResult.data

  if (operacionPosteriorError || !operacionPosterior) {
    console.error(
      'Venta guardada, pero no se pudo releer el Vendedor:',
      operacionPosteriorError
    )

    await liberarBloqueo()
    return NextResponse.json({
      ok: true, bloqueoLiberado,
      cambios: cambios.length,
      notificacion: 'ERROR',
      aviso: 'La gestión se guardó, pero no se pudo identificar al Vendedor.',
    })
  }

  const vendedorId = operacionPosterior.usuario_id

  const responsableNombre =
    actorProfile?.vendedor?.trim() ||
    actorProfile?.nombre?.trim() ||
    user.email ||
    'Usuario'

  const asunto = `Notificación de Gestión ${tipoVisible}`
  const referencia = `Operación: ${operacionId}`
  const fechaGestion = new Date()

  const mensaje = [
    asunto,
    '',
    referencia,
    ...identificacionVenta(operacionPosterior.cliente, referenciasGestion),
    `Vendedor: ${operacionPosterior.vendedor || '—'}`,
    `Fecha de gestión: ${fechaArgentina(fechaGestion)}`,
    `Responsable: ${responsableNombre}`,
    '',
    'Cambios realizados:',
    ...cambios.map(
      (cambio) => `${cambio.campo}: ${cambio.anterior} → ${cambio.nuevo}`
    ),
  ].join('\n')

  let destinatario: string | null = null
  let errorDestinatario: string | null = null

  if (!vendedorId) {
    errorDestinatario = 'La Venta no tiene Vendedor asignado.'
  } else {
    try {
      const { data: vendedorAuth, error: vendedorAuthError } =
        await adminClient.auth.admin.getUserById(vendedorId)

      if (vendedorAuthError) throw vendedorAuthError

      destinatario = vendedorAuth.user?.email?.trim().toLowerCase() || null

      if (!destinatario) {
        throw new Error('El Vendedor no tiene email configurado en Supabase Auth.')
      }
    } catch (error) {
      errorDestinatario = mensajeError(error)
    }
  }

  const estadoInicial = errorDestinatario ? 'ERROR' : 'PENDIENTE'

  const { data: notificacion, error: notificacionError } = await adminClient
    .from('notificaciones')
    .insert({
      operacion_id: operacionId,
      usuario_id: vendedorId,
      canal: 'EMAIL',
      asunto,
      mensaje,
      destinatario,
      destinatario_cc: ccBboo,
      estado: estadoInicial,
      error_envio: errorDestinatario,
      tipo_gestion: 'VENTA',
      registro_id: operacionId,
      referencia,
      cambios,
      responsable_id: user.id,
      responsable_nombre: responsableNombre,
      intentos: errorDestinatario ? 1 : 0,
    })
    .select('id')
    .single()

  if (notificacionError || !notificacion) {
    console.error(
      'Venta guardada, pero no se pudo registrar la notificación:',
      notificacionError
    )

    await liberarBloqueo()
    return NextResponse.json({
      ok: true, bloqueoLiberado,
      cambios: cambios.length,
      notificacion: 'ERROR',
      aviso: 'La gestión se guardó, pero no se pudo registrar la notificación.',
    })
  }

  if (errorDestinatario || !destinatario) {
    await liberarBloqueo()
    return NextResponse.json({
      ok: true, bloqueoLiberado,
      cambios: cambios.length,
      notificacion: 'ERROR',
      aviso: errorDestinatario
        ? `La gestión se guardó, pero no se pudo enviar el email: ${errorDestinatario}`
        : 'La gestión se guardó, pero el Vendedor no tiene un email utilizable.',
    })
  }

  try {
    await enviarEmailGmail({
      destinatario,
      cc: ccBboo,
      asunto,
      mensaje,
    })

    const ahora = new Date().toISOString()

    const { error: updateError } = await adminClient
      .from('notificaciones')
      .update({
        estado: 'ENVIADA',
        fecha_envio: ahora,
        error_envio: null,
        intentos: 1,
        updated_at: ahora,
      })
      .eq('id', notificacion.id)

    if (updateError) {
      console.error(
        'Email enviado, pero no se pudo marcar la notificación como ENVIADA:',
        updateError
      )
    }

    await liberarBloqueo()
    return NextResponse.json({
      ok: true, bloqueoLiberado,
      cambios: cambios.length,
      notificacion: 'ENVIADA',
    })
  } catch (error) {
    const detalleError = mensajeError(error)
    const ahora = new Date().toISOString()

    const { error: updateError } = await adminClient
      .from('notificaciones')
      .update({
        estado: 'ERROR',
        error_envio: detalleError,
        intentos: 1,
        updated_at: ahora,
      })
      .eq('id', notificacion.id)

    if (updateError) {
      console.error(
        'No se pudo guardar el error de envío de la notificación:',
        updateError
      )
    }

    await liberarBloqueo()
    return NextResponse.json({
      ok: true, bloqueoLiberado,
      cambios: cambios.length,
      notificacion: 'ERROR',
      aviso: 'La gestión se guardó, pero no se pudo enviar el email.',
    })
  }
}