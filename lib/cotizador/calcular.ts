import { origenComercial } from './origenComercial'

export type TipoLinea =
  | 'LINEA NUEVA'
  | 'PERSONAL'
  | 'MOVISTAR'
  | 'TUENTI'

export type PromocionFlash = {
  id: number
  nombre: string
  origen: string
  porcentaje: number
  fecha_desde: string
  fecha_hasta: string
  activo: boolean
}

export type LineaEntrada = {
  id: number
  tipo: TipoLinea
  plan: string
  cantidad: number

  precioLista: number
  descuentoNormal: number
  beneficiosNormal: string | null

  esFwa?: boolean
  aplicaConexionFull?: boolean
  aplicaConvergencia?: boolean
  aplicaClaroPay?: boolean
  aplicaFlash?: boolean
}

export type ServicioBAFEntrada = {
  id: number
  plan: string
  precioLista: number
}

export type EntradaCotizacion = {
  lineas: LineaEntrada[]

  serviciosBAF: ServicioBAFEntrada[]

  clienteTieneBAF: boolean
  clienteTieneLineasClaro: boolean
  cantidadLineasActuales: number

  descuentoConexionFull: number

  convergencia2: number
  convergencia3: number

  /*
   * TV
   */
  contrataTV: boolean
  precioTV: number

  cantidadDecosAdicionales: number
  precioDecoAdicional: number

  /*
   * CLARO PAY
   */
  pagaClaroPay: boolean
  porcentajeClaroPay: number
  topeClaroPay: number

  promocionesFlash: PromocionFlash[]
}

export type LineaResultado = {
  id: number
  tipo: TipoLinea
  plan: string
  cantidad: number

  precioLista: number
  descuentoAplicado: number

  precioUnitario: number
  subtotal: number

  tipoDescuento:
    | 'CONEXION_FULL'
    | 'FLASH'
    | 'NORMAL'

  nombreFlash: string | null

  beneficioConexionFull: boolean

  beneficiosNormal: string | null
}

export type ResultadoCotizacion = {
  lineas: LineaResultado[]

  hayConexionFull: boolean
  hayConvergencia: boolean

  subtotalMoviles: number
  subtotalBAF: number

  /*
   * TV
   */
  subtotalTV: number
  cantidadDecosIncluidos: number
  cantidadDecosAdicionales: number
  subtotalDecosAdicionales: number
  cantidadDecosTotal: number

  subtotalAntesConvergencia: number

  descuentoConvergencia: number

  totalDespuesConvergencia: number

  descuentoClaroPay: number

  total: number
}

export function calcularCotizacion(
  entrada: EntradaCotizacion
): ResultadoCotizacion {
  const {
    lineas,

    serviciosBAF,

    clienteTieneBAF,
    clienteTieneLineasClaro,
    cantidadLineasActuales,

    descuentoConexionFull,

    convergencia2,
    convergencia3,

    contrataTV,
    precioTV,

    cantidadDecosAdicionales,
    precioDecoAdicional,

    pagaClaroPay,
    porcentajeClaroPay,
    topeClaroPay,

    promocionesFlash,
  } = entrada

  const ahora = new Date()

  /*
   * =====================================================
   * LÍNEAS MÓVILES NUEVAS
   * =====================================================
   */

  const cantidadMovilesNuevas =
    lineas.reduce(
      (total, linea) =>
        total + linea.cantidad,
      0
    )

  const hayLineasNuevas =
    cantidadMovilesNuevas > 0

  const cantidadMovilesConexion =
    lineas.reduce(
      (total, linea) =>
        total +
        ((linea.aplicaConexionFull ?? true)
          ? linea.cantidad
          : 0),
      0
    )

  const hayLineasNuevasConexion =
    cantidadMovilesConexion > 0

  const cantidadMovilesConvergencia =
    lineas.reduce(
      (total, linea) =>
        total +
        ((linea.aplicaConvergencia ?? true)
          ? linea.cantidad
          : 0),
      0
    )

  /*
   * =====================================================
   * INTERNET / BAF NUEVOS
   * =====================================================
   */

  const cantidadBAFNuevos =
    Math.min(
      2,
      serviciosBAF.length
    )

  const contrataBAF =
    cantidadBAFNuevos > 0

  /*
   * =====================================================
   * CONEXIÓN FULL / COMBO
   * =====================================================
   *
   * CASO 1
   *
   * Cliente que NO tiene productos Claro:
   *
   * Internet nuevo
   * +
   * Portabilidad y/o Línea Nueva
   *
   *
   * CASO 2
   *
   * Cliente que YA tiene Internet Claro:
   *
   * Portabilidad y/o Línea Nueva
   *
   *
   * BENEFICIO:
   *
   * 80% sobre las nuevas líneas
   * +
   * 10 GB x 12 meses
   *
   *
   * IMPORTANTE:
   *
   * Cliente que ya tiene línea Claro
   * y agrega Internet:
   *
   * tiene Convergencia
   * pero NO Conexión Full sobre
   * la línea que ya poseía.
   */

  const clienteNoClaro =
    !clienteTieneBAF &&
    !clienteTieneLineasClaro

  const conexionFullClienteNuevo =
    clienteNoClaro &&
    contrataBAF &&
    hayLineasNuevasConexion

  const conexionFullClienteConBAF =
    clienteTieneBAF &&
    hayLineasNuevasConexion

  const hayConexionFull =
    conexionFullClienteNuevo ||
    conexionFullClienteConBAF

  /*
   * =====================================================
   * CALCULAR CADA LÍNEA
   * =====================================================
   */

  const lineasResultado: LineaResultado[] =
    lineas.map((linea) => {
      let descuentoAplicado =
        linea.descuentoNormal

      let tipoDescuento:
        | 'CONEXION_FULL'
        | 'FLASH'
        | 'NORMAL' = 'NORMAL'

      let nombreFlash: string | null =
        null

      /*
       * PRIORIDAD:
       *
       * CONEXIÓN FULL
       * >
       * FLASH
       * >
       * NORMAL
       */

      if (
        hayConexionFull &&
        (linea.aplicaConexionFull ?? true)
      ) {
        descuentoAplicado =
          descuentoConexionFull

        tipoDescuento =
          'CONEXION_FULL'
      } else {
        const flashVigente =
          (linea.aplicaFlash ?? true)
            ? promocionesFlash.find(
            (promo) => {
              if (!promo.activo) {
                return false
              }

              if (
                origenComercial(promo.origen) !==
                origenComercial(linea.tipo)
              ) {
                return false
              }

              const desde =
                new Date(
                  promo.fecha_desde
                )

              const hasta =
                new Date(
                  promo.fecha_hasta
                )

              return (
                ahora >= desde &&
                ahora <= hasta
              )
            }
          )
            : undefined

        if (flashVigente) {
          descuentoAplicado =
            Number(
              flashVigente.porcentaje
            )

          tipoDescuento =
            'FLASH'

          nombreFlash =
            flashVigente.nombre
        }
      }

      const precioUnitario =
        linea.precioLista *
        (1 -
          descuentoAplicado / 100)

      const subtotal =
        precioUnitario *
        linea.cantidad

      return {
        id: linea.id,
        tipo: linea.tipo,
        plan: linea.plan,
        cantidad: linea.cantidad,

        precioLista:
          linea.precioLista,

        descuentoAplicado,

        precioUnitario,
        subtotal,

        tipoDescuento,

        nombreFlash,

        beneficioConexionFull:
          tipoDescuento ===
          'CONEXION_FULL',

        beneficiosNormal:
          tipoDescuento === 'CONEXION_FULL'
            ? null
            : linea.beneficiosNormal,
      }
    })

  /*
   * =====================================================
   * SUBTOTAL MÓVILES
   * =====================================================
   */

  const subtotalMoviles =
    lineasResultado.reduce(
      (total, linea) =>
        total + linea.subtotal,
      0
    )

  /*
   * =====================================================
   * INTERNET / BAF
   * =====================================================
   */

  const subtotalBAF =
    serviciosBAF
      .slice(0, 2)
      .reduce(
        (total, servicio) =>
          total +
          Number(
            servicio.precioLista ?? 0
          ),
        0
      )

  /*
   * =====================================================
   * CLARO TV
   * =====================================================
   *
   * TV puede contratarse como producto independiente.
   * No requiere que el cliente tenga BAF ni que
   * esté contratando un nuevo servicio de Internet.
   */

  const tvValido =
    contrataTV

  const subtotalTV =
    tvValido
      ? precioTV
      : 0

  /*
   * CLARO TV incluye siempre
   * UN DECODIFICADOR SIN CARGO.
   */

  const cantidadDecosIncluidos =
    tvValido
      ? 1
      : 0

  /*
   * Máximo de decodificadores adicionales:
   *
   * - Internet nuevo + TV: hasta 2 adicionales.
   * - Añadir TV sin Internet nuevo: hasta 3 adicionales.
   *
   * La opción de Añadir TV sin Internet nuevo
   * aplica únicamente a servicios 2Play existentes.
   *
   * Aunque la interfaz también limite el selector,
   * el motor vuelve a validar el máximo.
   */

  const maxDecosAdicionales =
    contrataBAF
      ? 2
      : 3

  const decosAdicionalesValidos =
    tvValido
      ? Math.min(
          maxDecosAdicionales,
          Math.max(
            0,
            cantidadDecosAdicionales
          )
        )
      : 0

  const subtotalDecosAdicionales =
    decosAdicionalesValidos *
    precioDecoAdicional

  const cantidadDecosTotal =
    cantidadDecosIncluidos +
    decosAdicionalesValidos

  /*
   * =====================================================
   * SUBTOTAL GENERAL
   * =====================================================
   */

  const subtotalAntesConvergencia =
    subtotalMoviles +
    subtotalBAF +
    subtotalTV +
    subtotalDecosAdicionales

  /*
   * =====================================================
   * CONVERGENCIA
   * =====================================================
   *
   * La Convergencia se determina por
   * coexistencia de servicios:
   *
   * INTERNET / BAF
   * +
   * LÍNEAS MÓVILES
   *
   * Cada nuevo BAF cuenta como un servicio.
   * Por ejemplo, 2 BAF + 1 línea móvil
   * totalizan 3 servicios y aplican
   * Convergencia 3.
   *
   * TV NO crea por sí mismo
   * una condición de Convergencia.
   */

  const movilesExistentes =
    clienteTieneLineasClaro
      ? Math.max(
          1,
          cantidadLineasActuales
        )
      : 0

  const totalMoviles =
    movilesExistentes +
    cantidadMovilesConvergencia

  let totalBAF = 0

  if (clienteTieneBAF) {
    totalBAF += 1
  }

  totalBAF +=
    cantidadBAFNuevos

  const hayConvergencia =
    totalMoviles > 0 &&
    totalBAF > 0

  const cantidadServicios =
    totalMoviles +
    totalBAF

  let descuentoConvergencia = 0

  if (hayConvergencia) {
    descuentoConvergencia =
      cantidadServicios >= 3
        ? convergencia3
        : convergencia2
  }

  /*
   * Convergencia se descuenta
   * una sola vez sobre el total.
   */

  const totalDespuesConvergencia =
    Math.max(
      0,
      subtotalAntesConvergencia -
        descuentoConvergencia
    )

  /*
   * =====================================================
   * CLARO PAY
   * =====================================================
   *
   * Se aplica después de Convergencia.
   *
   * TV y decos forman parte
   * del total sobre el cual
   * se calcula Claro Pay.
   */

  const subtotalMovilesNoClaroPay =
    lineasResultado.reduce(
      (total, lineaResultado) => {
        const entradaLinea =
          lineas.find(
            (linea) =>
              linea.id === lineaResultado.id
          )

        return (entradaLinea?.aplicaClaroPay ?? true)
          ? total
          : total + lineaResultado.subtotal
      },
      0
    )

  const baseClaroPay =
    Math.max(
      0,
      totalDespuesConvergencia -
        subtotalMovilesNoClaroPay
    )

  const calculoClaroPay =
    baseClaroPay *
    (porcentajeClaroPay / 100)

  const descuentoClaroPay =
    pagaClaroPay
      ? Math.min(
          calculoClaroPay,
          topeClaroPay
        )
      : 0

  /*
   * =====================================================
   * TOTAL FINAL
   * =====================================================
   */

  const total =
    Math.max(
      0,
      totalDespuesConvergencia -
        descuentoClaroPay
    )

  return {
    lineas:
      lineasResultado,

    hayConexionFull,
    hayConvergencia,

    subtotalMoviles,
    subtotalBAF,

    subtotalTV,

    cantidadDecosIncluidos,

    cantidadDecosAdicionales:
      decosAdicionalesValidos,

    subtotalDecosAdicionales,

    cantidadDecosTotal,

    subtotalAntesConvergencia,

    descuentoConvergencia,

    totalDespuesConvergencia,

    descuentoClaroPay,

    total,
  }
}
