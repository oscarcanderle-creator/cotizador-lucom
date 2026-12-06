'use client'

import {

  useEffect,

  useMemo,

  useRef,

  useState,

} from 'react'

import {

  calcularCotizacion,

  TipoLinea,

  PromocionFlash,

} from '../../lib/cotizador/calcular'

import { toPng } from 'html-to-image'

import jsPDF from 'jspdf'

import AppHeader from '../../components/AppHeader'
import { origenComercial } from '../../lib/cotizador/origenComercial'

type Negocio = 'MASIVO' | 'PYME'

type Producto = {

  id: number

  negocio: string

  producto: string

  origen: string | null

  plan: string

  precio_lista: number

  descuento_normal: number | null

  precio_cliente: number | null

  beneficios: string | null

}

type NovedadPropuesta = {

  id: number

  titulo: string

  contenido: string

  activo: boolean

  orden: number

}

type ModemFwa = {
  id: number
  nombre: string
  precio: number
  maxCuotasFactura: number
}

type Props = {

  productos: Producto[]

  reglas: Record<Negocio, Record<string, number>>

  promocionesFlash: PromocionFlash[]

  novedades: NovedadPropuesta[]

  novedadesCotizador: NovedadPropuesta[]

  usuario: string

  rol: string

  puedeGestionarVentas: boolean

  modemFwa: ModemFwa | null

}

type PortabilidadUI = {

  nim: string

  origen: 'PRE' | 'POS'

}

type LineaUI = {

  id: number

  tipo: TipoLinea

  plan: string

  cantidad: number

  portabilidades: PortabilidadUI[]

  esFwa?: boolean
  formaPagoModem?: '' | 'CONTRA_FACTURA' | 'EFECTIVO' | 'TARJETA'
  cuotasModem?: number
  precioModem?: number

}

type InternetUI = {

  id: number

  plan: string

}

type DatosCliente = {

  nombre: string

  apellido: string

  dni: string

  telefono: string

  email: string

  companiaActual: string

  domicilio: string

  entreCalles: string

  localidad: string

  observacionesDomicilio: string

}

function dinero(valor: number) {

  return new Intl.NumberFormat('es-AR', {

    style: 'currency',

    currency: 'ARS',

    maximumFractionDigits: 0,

  }).format(valor)

}

function esPlanFwa(plan: string) {
  const normalizado = String(plan ?? '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()

  return normalizado.includes('FWA') &&
    normalizado.includes('5G') &&
    normalizado.includes('400')
}

function nombreTipo(tipo: TipoLinea) {

  if (tipo === 'LINEA NUEVA') {

    return 'Línea Nueva'

  }

  return `Port. ${tipo}`

}

function fechaArgentina(fecha: Date) {

  return new Intl.DateTimeFormat('es-AR', {

    timeZone: 'America/Argentina/Buenos_Aires',

    day: '2-digit',

    month: '2-digit',

    year: 'numeric',

  }).format(fecha)

}

function emailValido(email: string) {

  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())

}

function nimValido(nim: string) {

  return /^[1-49][0-9]{9}$/.test(nim.trim())

}

export default function Cotizador({

  productos: productosTodos,

  reglas: reglasPorNegocio,

  promocionesFlash,

  novedades,

  novedadesCotizador,

  usuario,

  rol,

  puedeGestionarVentas,

  modemFwa,

}: Props) {

  const propuestaRef = useRef<HTMLDivElement>(null)

  const [exportando, setExportando] = useState(false)

  const [ventaSincronizada, setVentaSincronizada] = useState<string | null>(null)
  const [avisoSincronizacion, setAvisoSincronizacion] = useState<string | null>(null)

  const [negocio, setNegocio] =
    useState<Negocio>('MASIVO')

  const productos = useMemo(
    () =>
      productosTodos.filter(
        (producto) =>
          producto.negocio === negocio
      ),
    [productosTodos, negocio]
  )

  const reglas =
    reglasPorNegocio[negocio] ?? {}

  const promocionesFlashAplicables =
    negocio === 'MASIVO'
      ? promocionesFlash
      : []

  /*

   * Cotizador anónimo:

   * - TERRENO

   * - VENDEDOR sin permiso de Gestión de Ventas

   *

   * ADMIN, SUPERVISOR y VENDEDOR gestor conservan el cotizador completo.

   */

  const cotizadorAnonimo =

    rol === 'TERRENO' ||

    (rol === 'VENDEDOR' && !puedeGestionarVentas)

  /*

   * =====================================================

   * DATOS TEMPORALES DEL CLIENTE

   * =====================================================

   *

   * Estos datos viven solamente durante la cotización.

   * No se guardan en Supabase.

   */

  const [datosCliente, setDatosCliente] =

    useState<DatosCliente>({

      nombre: '',

      apellido: '',

      dni: '',

      telefono: '',

      email: '',

      companiaActual: '',

      domicilio: '',

      entreCalles: '',

      localidad: '',

      observacionesDomicilio: '',

    })

  const [mostrarDatosCliente, setMostrarDatosCliente] = useState(false)

  const fechaEmision = useMemo(

    () => fechaArgentina(new Date()),

    []

  )

  const datosClienteCompletos =

    cotizadorAnonimo ||

    !mostrarDatosCliente ||

    (

      datosCliente.nombre.trim() !== '' &&

      datosCliente.apellido.trim() !== '' &&

      datosCliente.dni.trim() !== '' &&

      datosCliente.telefono.trim() !== '' &&

      emailValido(datosCliente.email) &&

      datosCliente.companiaActual.trim() !== '' &&

      datosCliente.domicilio.trim() !== '' &&

      datosCliente.entreCalles.trim() !== '' &&

      datosCliente.localidad.trim() !== '' &&

      datosCliente.observacionesDomicilio.trim() !== ''

    )

  function actualizarDatoCliente(

    campo: keyof DatosCliente,

    valor: string

  ) {

    setDatosCliente((actual) => ({

      ...actual,

      [campo]: valor,

    }))

  }

  /*

   * =====================================================

   * CLIENTE CLARO

   * =====================================================

   */

  const [

    clienteTieneLineasClaro,

    setClienteTieneLineasClaro,

  ] = useState(false)

  const [

    cantidadLineasActuales,

    setCantidadLineasActuales,

  ] = useState(1)

  const [

    clienteTieneBAF,

    setClienteTieneBAF,

  ] = useState(false)

  /*

   * =====================================================

   * LÍNEAS NUEVAS

   * =====================================================

   */

  const [lineas, setLineas] = useState<LineaUI[]>([])

  const [nextLineaId, setNextLineaId] = useState(1)

  /*

   * =====================================================

   * INTERNET / BAF

   * =====================================================

   */

  const [serviciosInternet, setServiciosInternet] = useState<InternetUI[]>([])

  const [nextInternetId, setNextInternetId] = useState(1)

  /*

   * =====================================================

   * TV

   * =====================================================

   */

  const [

    tvActivo,

    setTvActivo,

  ] = useState(false)

  const [

    cantidadDecosAdicionales,

    setCantidadDecosAdicionales,

  ] = useState(0)

  useEffect(() => {
    const operacionId = new URLSearchParams(window.location.search).get('venta')
    if (!operacionId) return

    let cancelado = false

    async function sincronizarVenta() {
      try {
        setAvisoSincronizacion('Cargando datos de la venta...')

        const respuesta = await fetch(
          `/api/cotizador/sincronizar?operacion=${encodeURIComponent(String(operacionId))}`,
          { cache: 'no-store' }
        )

        const data = await respuesta.json()

        if (!respuesta.ok) {
          throw new Error(data?.error || 'No se pudo sincronizar la venta.')
        }

        if (cancelado) return

        setNegocio(data.negocio === 'PYME' ? 'PYME' : 'MASIVO')
        setDatosCliente(data.cliente)
        setMostrarDatosCliente(true)
        setLineas(data.lineas ?? [])
        setNextLineaId((data.lineas?.length ?? 0) + 1)
        setServiciosInternet(data.internet ?? [])
        setNextInternetId((data.internet?.length ?? 0) + 1)
        setTvActivo(data.tvActivo === true)
        setCantidadDecosAdicionales(Number(data.cantidadDecosAdicionales ?? 0))
        setClienteTieneBAF(data.clienteTieneBAF === true)
        setClienteTieneLineasClaro(data.clienteTieneLineasClaro === true)
        setCantidadLineasActuales(Number(data.cantidadLineasActuales ?? 1))
        setVentaSincronizada(data.operacionId)
        setAvisoSincronizacion(null)
      } catch (error) {
        if (cancelado) return
        setAvisoSincronizacion(
          error instanceof Error
            ? error.message
            : 'No se pudo sincronizar la venta.'
        )
      }
    }

    sincronizarVenta()

    return () => {
      cancelado = true
    }
  }, [])

  /*

   * Si TV se combina con un Internet nuevo,

   * el máximo permitido es 2 decos adicionales.

   * Si se agrega TV sin Internet nuevo,

   * se permiten hasta 3 adicionales.

   */

  useEffect(() => {

    if (

      cantidadDecosAdicionales > 2

    ) {

      setCantidadDecosAdicionales(2)

    }

  }, [

    serviciosInternet.length,

    cantidadDecosAdicionales,

  ])

  /*

   * =====================================================

   * CLARO PAY

   * =====================================================

   */

  const [

    pagaClaroPay,

    setPagaClaroPay,

  ] = useState(true)

  /*

   * =====================================================

   * LISTADOS DE PRODUCTOS

   * =====================================================

   */

  const planesMoviles = useMemo(() => {

    const unicos =

      new Map<string, Producto>()

    productos

      .filter(

        (p) =>

          p.producto ===

            'LINEA NUEVA' &&

          p.origen ===

            'LINEA NUEVA'

      )

      .forEach((p) => {

        unicos.set(p.plan, p)

      })

    return Array.from(

      unicos.values()

    )

  }, [productos])

  const planesInternet =

    useMemo(() => {

      const planes = productos.filter(
        (p) => p.producto === 'Internet Fibra optica'
      )

      if (negocio !== 'PYME') return planes

      const ordenPyme = [
        '200MB',
        '500MB',
        '800MB',
        'BAFE 200MB',
        'BAFE 500MB',
        'BAFE 800MB',
      ]

      const posicion = (plan: string) => {
        const normalizado = plan.toUpperCase().replace(/\s+/g, '')
        const indice = ordenPyme.findIndex(
          (nombre) => nombre.replace(/\s+/g, '') === normalizado
        )
        return indice === -1 ? ordenPyme.length : indice
      }

      return [...planes].sort(
        (a, b) => posicion(a.plan) - posicion(b.plan)
      )

    }, [productos, negocio])

  /*

   * TV

   */

  const productoTV =

    useMemo(() => {

      return productos.find(

        (p) =>

          p.producto ===

          'CLARO TV'

      )

    }, [productos])

  const productoDeco =

    useMemo(() => {

      return productos.find(

        (p) =>

          p.producto ===

          'DECODIFICADOR TV ADICIONAL'

      )

    }, [productos])

  /*

   * PACKS INFORMATIVOS

   */

  const packsDatos =

    useMemo(() => {

      return productos.filter(

        (p) =>

          p.producto ===

          'PACK DATOS'

      )

    }, [productos])

  const packsTV =

    useMemo(() => {

      return productos.filter(

        (p) =>

          p.producto ===

          'PACK TV'

      )

    }, [productos])

  /*

   * =====================================================

   * REGLAS PARAMETRIZADAS

   * =====================================================

   */

  const descuentoConexionFull =

    reglas.COMBO_PORTA ?? 80

  const convergencia2 =

    reglas.CONVERGENCIA_2 ??

    4000

  const convergencia3 =

    reglas.CONVERGENCIA_3 ??

    5000

  const beneficioConvergenciaGB =
    Number(reglas.BENEFICIO_CONVERGENCIA_GB ?? 0)

  const beneficioConvergenciaMeses =
    Number(reglas.BENEFICIO_CONVERGENCIA_MESES ?? 0)

  const beneficioConvergenciaActivo =
    beneficioConvergenciaGB > 0 &&
    beneficioConvergenciaMeses > 0

  const porcentajeClaroPay =

    reglas.CLARO_PAY ?? 15

  const topeClaroPay =

    reglas.CLARO_PAY_TOPE ??

    3000

  const fwaDescuento =
    reglas.FWA_DESCUENTO ?? 0

  const fwaAplicaConexionFull =
    Number(reglas.FWA_APLICA_CONEXION_FULL ?? 0) === 1

  const fwaAplicaConvergencia =
    Number(reglas.FWA_APLICA_CONVERGENCIA ?? 0) === 1

  const fwaAplicaClaroPay =
    Number(reglas.FWA_APLICA_CLARO_PAY ?? 1) === 1

  const fwaAplicaFlash =
    Number(reglas.FWA_APLICA_FLASH ?? 0) === 1

  /*

   * =====================================================

   * MODIFICAR LÍNEAS

   * =====================================================

   */

  function actualizarLinea(

    id: number,

    campo: keyof LineaUI,

    valor: string | number

  ) {

    setLineas((actuales) =>

      actuales.map((linea) => {

        if (linea.id !== id) return linea

        const nuevoTipo =

          campo === 'tipo'

            ? (valor as TipoLinea)

            : linea.tipo

        let portabilidades = linea.portabilidades ?? []

        if (nuevoTipo === 'LINEA NUEVA') {

          portabilidades = []

        } else {

          portabilidades = [

            portabilidades[0] ?? {

              nim: '',

              origen: 'PRE' as const,

            },

          ]

        }

        return {

          ...linea,

          [campo]: valor,

          cantidad: campo === 'cantidad' ? Math.max(1, Math.floor(Number(valor) || 1)) : linea.cantidad,

          portabilidades,

        }

      })

    )

  }

  function actualizarPlanLinea(
    id: number,
    plan: string
  ) {
    setLineas((actuales) =>
      actuales.map((linea) => {
        if (linea.id !== id) return linea

        const fwa = esPlanFwa(plan)

        return {
          ...linea,
          plan,
          esFwa: fwa,
          formaPagoModem: fwa
            ? (linea.formaPagoModem ?? '')
            : '',
          cuotasModem: fwa
            ? (linea.cuotasModem ?? 1)
            : 1,
          precioModem: fwa
            ? Number(linea.precioModem || modemFwa?.precio || 0)
            : 0,
        }
      })
    )
  }

  function actualizarDatoFwa(
    id: number,
    campo: 'formaPagoModem' | 'cuotasModem',
    valor: string | number
  ) {
    setLineas((actuales) =>
      actuales.map((linea) =>
        linea.id === id
          ? {
              ...linea,
              [campo]: valor,
              ...(campo === 'formaPagoModem' && valor === 'EFECTIVO'
                ? { cuotasModem: 1 }
                : {}),
            }
          : linea
      )
    )
  }

  function actualizarPortabilidad(

    lineaId: number,

    indice: number,

    campo: keyof PortabilidadUI,

    valor: string

  ) {

    setLineas((actuales) =>

      actuales.map((linea) =>

        linea.id === lineaId

          ? {

              ...linea,

              portabilidades: linea.portabilidades.map(

                (p, i) =>

                  i === indice

                    ? { ...p, [campo]: valor }

                    : p

              ),

            }

          : linea

      )

    )

  }

  function agregarLinea() {

    setLineas((actuales) => [

      ...actuales,

      {

        id: nextLineaId,

        tipo: 'LINEA NUEVA',

        plan: '7 Gigas',

        cantidad: 1,

        portabilidades: [],

      },

    ])

    setNextLineaId(

      (actual) => actual + 1

    )

  }

  function eliminarLinea(

    id: number

  ) {

    setLineas((actuales) =>

      actuales.filter(

        (linea) =>

          linea.id !== id

      )

    )

  }

  /*

   * =====================================================

   * SERVICIOS INTERNET / BAF

   * =====================================================

   */

  function agregarInternet() {

    setServiciosInternet((actuales) => {

      if (actuales.length >= 2) {

        return actuales

      }

      return [

        ...actuales,

        {

          id: nextInternetId,

          plan: '200 MB',

        },

      ]

    })

    setNextInternetId((actual) => actual + 1)

  }

  function actualizarInternet(

    id: number,

    plan: string

  ) {

    setServiciosInternet((actuales) =>

      actuales.map((servicio) =>

        servicio.id === id

          ? { ...servicio, plan }

          : servicio

      )

    )

  }

  function eliminarInternet(id: number) {

    setServiciosInternet((actuales) =>

      actuales.filter(

        (servicio) =>

          servicio.id !== id

      )

    )

  }

  const productosInternetSeleccionados =

    useMemo(() => {

      return serviciosInternet

        .map((servicio) => {

          const producto = productos.find(

            (p) =>

              p.producto ===

                'Internet Fibra optica' &&

              p.plan === servicio.plan

          )

          if (!producto) {

            return null

          }

          return {

            id: servicio.id,

            plan: servicio.plan,

            producto,

          }

        })

        .filter(

          (

            item

          ): item is {

            id: number

            plan: string

            producto: Producto

          } => item !== null

        )

    }, [

      serviciosInternet,

      productos,

    ])

  /*

   * =====================================================

   * BENEFICIOS MÓVILES

   * Se obtienen desde Reglas Comerciales según el negocio

   * activo (MASIVO / PYME). Si una regla está inactiva,

   * page.tsx no la entrega y el beneficio no se aplica.

   * =====================================================

   */

  function obtenerGbPlan(plan: string) {

    const coincidencia = plan.match(/(\d+(?:[.,]\d+)?)/)

    if (!coincidencia) return 0

    return Number(coincidencia[1].replace(',', '.'))

  }

  function obtenerBeneficioMovil(

    tipo: TipoLinea,

    plan: string

  ): string | null {

    if (esPlanFwa(plan)) return null

    let prefijoRegla: string

    if (tipo === 'LINEA NUEVA') {

      prefijoRegla = 'BENEFICIO_LINEA_NUEVA'

    } else if (tipo === 'PERSONAL') {

      prefijoRegla = 'BENEFICIO_PORTA_PERSONAL'

    } else if (origenComercial(tipo) === 'MOVISTAR') {

      prefijoRegla = 'BENEFICIO_PORTA_MOVISTAR'

    } else {

      return null

    }

    const gb = reglas[`${prefijoRegla}_GB`]

    const meses = reglas[`${prefijoRegla}_MESES`]

    const planMinimo = reglas[`${prefijoRegla}_PLAN_MIN`]

    if (

      gb === undefined ||

      meses === undefined ||

      planMinimo === undefined

    ) {

      return null

    }

    if (obtenerGbPlan(plan) < planMinimo) return null

    return `${gb}Gb x ${meses} meses`

  }

  /*

   * =====================================================

   * ARMAR LÍNEAS PARA EL MOTOR

   * =====================================================

   */

  const lineasMotor =

    useMemo(() => {

      return lineas.map(

        (linea) => {

          let producto:

            | Producto

            | undefined

          if (

            linea.tipo ===

            'LINEA NUEVA'

          ) {

            producto =

              productos.find(

                (p) =>

                  p.producto ===

                    'LINEA NUEVA' &&

                  p.origen ===

                    'LINEA NUEVA' &&

                  p.plan ===

                    linea.plan

              )

          } else {

            producto =

              productos.find(

                (p) =>

                  p.producto ===

                    'PORTABILIDAD' &&

                  p.origen ===

                    linea.tipo &&

                  p.plan ===

                    linea.plan

              )

          }

          const esFwa = esPlanFwa(linea.plan)
          if (linea.tipo === 'TUENTI') {
            producto = productos.find(p => p.producto === 'PORTABILIDAD' && p.origen === origenComercial(linea.tipo) && p.plan === linea.plan) ?? producto
          }

          return {

            id: linea.id,

            tipo: linea.tipo,

            plan: linea.plan,

            cantidad: Math.max(1, Number(linea.cantidad) || 1),

            precioLista:

              Number(

                producto

                  ?.precio_lista ??

                  0

              ),

            descuentoNormal:

              esFwa
                ? Number(fwaDescuento)
                : Number(
                    producto
                      ?.descuento_normal ??
                      0
                  ),

            beneficiosNormal:

              obtenerBeneficioMovil(

                linea.tipo,

                linea.plan

              ),

            esFwa,

            aplicaConexionFull:
              esFwa ? fwaAplicaConexionFull : true,

            aplicaConvergencia:
              esFwa ? fwaAplicaConvergencia : true,

            aplicaClaroPay:
              esFwa ? fwaAplicaClaroPay : true,

            aplicaFlash:
              esFwa ? fwaAplicaFlash : true,

          }

        }

      )

    }, [

      lineas,

      productos,

      reglas,
      fwaDescuento,
      fwaAplicaConexionFull,
      fwaAplicaConvergencia,
      fwaAplicaClaroPay,
      fwaAplicaFlash,

    ])

  /*

   * =====================================================

   * MOTOR DE CÁLCULO

   * =====================================================

   */

  const resultado =

    calcularCotizacion({

      lineas:

        lineasMotor,

      serviciosBAF:

        productosInternetSeleccionados.map(

          (servicio) => ({

            id: servicio.id,

            plan: servicio.plan,

            precioLista: Number(

              servicio.producto.precio_lista ?? 0

            ),

          })

        ),

      clienteTieneBAF,

      clienteTieneLineasClaro,

      cantidadLineasActuales,

      descuentoConexionFull,

      convergencia2,

      convergencia3,

      /*

       * TV

       */

      contrataTV:

        tvActivo,

      precioTV:

        Number(

          productoTV

            ?.precio_lista ??

            0

        ),

      cantidadDecosAdicionales,

      precioDecoAdicional:

        Number(

          productoDeco

            ?.precio_lista ??

            0

        ),

      /*

       * CLARO PAY

       */

      pagaClaroPay,

      porcentajeClaroPay,

      topeClaroPay,

      promocionesFlash:
        promocionesFlashAplicables,

    })

  /*

   * =====================================================

   * EXPORTAR / COMPARTIR PROPUESTA

   * =====================================================

   */

  function nombreArchivo(extension: 'jpg' | 'pdf') {

    if (cotizadorAnonimo || !mostrarDatosCliente) {

      return `Propuesta-Claro-${fechaEmision.replace(/\//g, '-')}.${extension}`

    }

    const cliente =

      `${datosCliente.apellido}-${datosCliente.nombre}`

        .trim()

        .replace(/\s+/g, '-')

        .replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ-]/g, '')

    return `Propuesta-Claro-${cliente || 'Cliente'}-${fechaEmision.replace(/\//g, '-')}.${extension}`

  }

  async function imagenPropuesta() {

    if (!propuestaRef.current) {

      throw new Error('No se encontró la propuesta.')

    }

    return toPng(propuestaRef.current, {

      cacheBust: true,

      pixelRatio: 2,

      backgroundColor: '#ffffff',

    })

  }

  async function descargarJPG() {

    try {

      setExportando(true)

      const dataUrl = await imagenPropuesta()

      const enlace = document.createElement('a')

      enlace.download = nombreArchivo('jpg')

      enlace.href = dataUrl

      enlace.click()

    } catch (error) {

      console.error(error)

      window.alert('No se pudo generar el JPG de la propuesta.')

    } finally {

      setExportando(false)

    }

  }

  async function descargarPDF() {

    try {

      setExportando(true)

      const dataUrl = await imagenPropuesta()

      if (!propuestaRef.current) return

      const ancho = propuestaRef.current.offsetWidth

      const alto = propuestaRef.current.offsetHeight

      const pdf = new jsPDF({

        orientation: alto > ancho ? 'portrait' : 'landscape',

        unit: 'px',

        format: [ancho, alto],

        hotfixes: ['px_scaling'],

      })

      pdf.addImage(dataUrl, 'PNG', 0, 0, ancho, alto)

      pdf.save(nombreArchivo('pdf'))

    } catch (error) {

      console.error(error)

      window.alert('No se pudo generar el PDF de la propuesta.')

    } finally {

      setExportando(false)

    }

  }

function limpiarCotizacion() {

  const confirmar = window.confirm(
    '¿Limpiar todos los datos del cliente, domicilio y productos para iniciar una nueva cotización?'
  )

  if (!confirmar) return

  setDatosCliente({
    nombre: '',
    apellido: '',
    dni: '',
    telefono: '',
    email: '',
    companiaActual: '',
    domicilio: '',
    entreCalles: '',
    localidad: '',
    observacionesDomicilio: '',
  })
  setMostrarDatosCliente(false)

  setClienteTieneLineasClaro(false)
  setCantidadLineasActuales(1)
  setClienteTieneBAF(false)

  setLineas([])
  setNextLineaId(1)

  setServiciosInternet([])
  setNextInternetId(1)

  setTvActivo(false)
  setCantidadDecosAdicionales(0)
  setPagaClaroPay(true)
  setVentaSincronizada(null)
  setAvisoSincronizacion(null)
}

async function compartirPropuesta() {

  if (cotizadorAnonimo || !mostrarDatosCliente) {

    try {

      setExportando(true)

      const dataUrl = await imagenPropuesta()

      const respuesta = await fetch(dataUrl)

      const blob = await respuesta.blob()

      const archivo = new File(

        [blob],

        nombreArchivo('jpg'),

        { type: 'image/png' }

      )

      const texto =

        `Propuesta Comercial Claro por ${dinero(resultado.total)}. ` +

        `Es válida únicamente durante el día ${fechaEmision}. ` +

        'Por favor revisá los productos, beneficios e importes detallados.'

      if (

        navigator.share &&

        navigator.canShare?.({ files: [archivo] })

      ) {

        await navigator.share({

          title: 'Propuesta Comercial Claro',

          text: texto,

          files: [archivo],

        })

        return

      }

      const enlace = document.createElement('a')

      enlace.download = nombreArchivo('jpg')

      enlace.href = dataUrl

      enlace.click()

      window.alert(

        'La propuesta se descargó como imagen para que puedas compartirla.'

      )

    } catch (error) {

      if (

        error instanceof DOMException &&

        error.name === 'AbortError'

      ) {

        return

      }

      console.error(error)

      window.alert('No se pudo compartir la propuesta.')

    } finally {

      setExportando(false)

    }

    return

  }

  const telefono =

    datosCliente.telefono.replace(/\D/g, '')

  const texto =

    `Hola ${datosCliente.nombre}, te envío la Propuesta Comercial Claro por ${dinero(resultado.total)}. ` +

    `Es válida únicamente durante el día ${fechaEmision}. ` +

    'Por favor revisá los productos, beneficios e importes detallados. ' +

    'Si estás de acuerdo, respondé OK a este mensaje.'

  const urlWhatsApp =

    `https://wa.me/${telefono}?text=${encodeURIComponent(texto)}`

  window.open(

    urlWhatsApp,

    '_blank',

    'noopener,noreferrer'

  )

}

  /*

   * =====================================================

   * INTERFAZ

   * =====================================================

   */

  return (

    <main className="min-h-screen bg-gray-50 dark:bg-slate-950 text-gray-900 dark:text-slate-100 overflow-x-hidden">

      {/* CABECERA COMÚN */}

      <AppHeader

        rol={rol}

        usuario={usuario}

        actual="COTIZADOR"

        puedeGestionarVentas={puedeGestionarVentas}

      />

      <div className="pgl-contenedor max-w-7xl mx-auto px-3 py-3 sm:px-5 sm:py-4 grid grid-cols-1 lg:grid-cols-[1fr_440px] gap-4 lg:gap-5">

        {/* ==================================================

            PANEL IZQUIERDO

        ================================================== */}

        <section>

          {ventaSincronizada && (
            <div className="mb-3 rounded-xl border border-green-300 dark:border-green-800 bg-green-50 dark:bg-green-950/35 px-4 py-3 text-sm text-green-800 dark:text-green-200">
              <div className="font-bold">Datos sincronizados desde Mis Ventas</div>
              <div className="mt-1 font-mono text-xs">{ventaSincronizada}</div>
              <div className="mt-1 text-xs">
                Revisá los datos y la propuesta antes de comunicar el acuerdo final al cliente.
              </div>
            </div>
          )}

          {avisoSincronizacion && (
            <div className="mb-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
              {avisoSincronizacion}
            </div>
          )}

          {/* MASIVO / PYME */}

          <div className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_auto] gap-2 mb-2">

            <button
              type="button"
              onClick={() => setNegocio('MASIVO')}
              className={`font-semibold rounded-lg py-2 transition-colors ${
                negocio === 'MASIVO'
                  ? 'bg-red-600 text-white'
                  : 'bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 text-gray-500 dark:text-slate-400 hover:bg-gray-50 dark:hover:bg-slate-700'
              }`}
            >
              MASIVO
            </button>

            <button
              type="button"
              onClick={() => setNegocio('PYME')}
              className={`font-semibold rounded-lg py-2 transition-colors ${
                negocio === 'PYME'
                  ? 'bg-red-600 text-white'
                  : 'bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 text-gray-500 dark:text-slate-400 hover:bg-gray-50 dark:hover:bg-slate-700'
              }`}
            >
              PYME
            </button>

            <button
              type="button"
              onClick={limpiarCotizacion}
              className="col-span-2 sm:col-span-1 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2 font-semibold text-gray-600 dark:text-slate-300 transition-colors hover:border-red-300 hover:bg-red-50 dark:hover:bg-red-900 hover:text-red-600 dark:hover:text-red-200"
            >
              Limpiar
            </button>

          </div>

          {negocio === 'PYME' && (
            <div className="mb-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-sm font-medium text-amber-800 dark:text-amber-200">
              PYME · Precios sin Impuestos
            </div>
          )}

          {/* NOVEDADES INTERNAS DEL COTIZADOR */}

          {novedadesCotizador.length > 0 && (

            <div className="mb-3">

              <h2 className="text-base font-semibold mb-2">
                Novedades
              </h2>

              <div className="space-y-2">

                {novedadesCotizador.map((novedad) => (

                  <div
                    key={novedad.id}
                    className="bg-yellow-50 dark:bg-yellow-950/35 border border-yellow-300 dark:border-yellow-800 rounded-xl px-4 py-3 shadow-sm"
                  >

                    <div className="text-sm font-bold text-gray-900 dark:text-slate-100">
                      {novedad.titulo}
                    </div>

                    <div className="text-sm text-gray-600 dark:text-slate-300 mt-1 leading-relaxed whitespace-pre-line">
                      {novedad.contenido}
                    </div>

                  </div>

                ))}

              </div>

            </div>

          )}

          {!cotizadorAnonimo && (
            <div className="mb-4 flex items-center justify-between gap-4 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3">
              <div>
                <div className="font-semibold text-gray-900 dark:text-slate-100">
                  Datos del cliente y domicilio
                </div>
                <div className="mt-1 text-sm text-gray-500 dark:text-slate-400">
                  Activar para completar los datos necesarios para generar y compartir la propuesta.
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={mostrarDatosCliente}
                onClick={() => setMostrarDatosCliente((actual) => !actual)}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                  mostrarDatosCliente ? 'bg-red-600' : 'bg-gray-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-slate-800 shadow transition-transform ${
                    mostrarDatosCliente ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}

          {/* ==================================================

              DATOS DEL CLIENTE

          ================================================== */}

          {!cotizadorAnonimo && mostrarDatosCliente && (

            <>

          <div className="mb-4">

            <div className="flex items-start justify-between gap-3 mb-2">

              <div>

                <h2 className="text-lg font-semibold">

                  Datos del Cliente

                </h2>

                <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">

                  Obligatorios para generar y compartir la propuesta.

                </p>

              </div>

              <div className="text-right text-sm">

                <div className="text-gray-500 dark:text-slate-400">

                  Vendedor

                </div>

                <div className="font-semibold text-gray-800 dark:text-slate-200">

                  {usuario}

                </div>

              </div>

            </div>

            <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl px-3 py-2 sm:p-4">

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">

                <div>

                  <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                    Nombre *

                  </label>

                  <input

                    type="text"

                    value={datosCliente.nombre}

                    onChange={(e) =>

                      actualizarDatoCliente(

                        'nombre',

                        e.target.value

                      )

                    }

                    className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                  />

                </div>

                <div>

                  <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                    Apellido *

                  </label>

                  <input

                    type="text"

                    value={datosCliente.apellido}

                    onChange={(e) =>

                      actualizarDatoCliente(

                        'apellido',

                        e.target.value

                      )

                    }

                    className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                  />

                </div>

                <div>

                  <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                    DNI *

                  </label>

                  <input

                    type="text"

                    inputMode="numeric"

                    value={datosCliente.dni}

                    onChange={(e) =>

                      actualizarDatoCliente(

                        'dni',

                        e.target.value

                      )

                    }

                    className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                  />

                </div>

                <div>

                  <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                    Teléfono *

                  </label>

                  <input

                    type="tel"

                    value={datosCliente.telefono}

                    onChange={(e) =>

                      actualizarDatoCliente(

                        'telefono',

                        e.target.value

                      )

                    }

                    className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                  />

                </div>

                <div className="sm:col-span-2 lg:col-span-4 grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">

                <div>

                  <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                    Domicilio *

                  </label>

                  <input

                    type="text"

                    value={datosCliente.domicilio}

                    onChange={(e) =>

                      actualizarDatoCliente(

                        'domicilio',

                        e.target.value

                      )

                    }

                    className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                  />

                </div>

                <div>

                  <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                    Entre calles *

                  </label>

                  <input

                    type="text"

                    value={datosCliente.entreCalles}

                    onChange={(e) =>

                      actualizarDatoCliente(

                        'entreCalles',

                        e.target.value

                      )

                    }

                    className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                  />

                </div>

                <div className="">

                  <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                    Localidad *

                  </label>

                  <input

                    type="text"

                    value={datosCliente.localidad}

                    onChange={(e) =>

                      actualizarDatoCliente(

                        'localidad',

                        e.target.value

                      )

                    }

                    className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                  />

                </div>

                </div>

                <div className="sm:col-span-2 lg:col-span-2">

                  <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                    Email *

                  </label>

                  <input

                    type="email"

                    value={datosCliente.email}

                    onChange={(e) =>

                      actualizarDatoCliente(

                        'email',

                        e.target.value

                      )

                    }

                    className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                  />

                  {datosCliente.email.trim() !== '' &&

                    !emailValido(datosCliente.email) && (

                    <div className="text-xs text-red-600 dark:text-red-300 mt-1">

                      Ingresá una dirección de email válida.

                    </div>

                  )}

                </div>

                <div className="sm:col-span-2 lg:col-span-2">

                  <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                    Compañía Actual *

                  </label>

                  <input

                    type="text"

                    value={datosCliente.companiaActual}

                    onChange={(e) =>

                      actualizarDatoCliente(

                        'companiaActual',

                        e.target.value

                      )

                    }

                    className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                  />

                </div>

                <div className="sm:col-span-2 lg:col-span-4">

                  <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                    Observaciones del domicilio *

                  </label>

                  <textarea

                    rows={2}

                    value={

                      datosCliente.observacionesDomicilio

                    }

                    onChange={(e) =>

                      actualizarDatoCliente(

                        'observacionesDomicilio',

                        e.target.value

                      )

                    }

                    className="w-full border border-gray-300 dark:border-slate-600 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 resize-y"

                  />

                </div>

              </div>

              <div className="border-t border-gray-100 dark:border-slate-700 mt-3 pt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs sm:text-sm">

                <div>

                  <span className="text-gray-500 dark:text-slate-400">

                    Fecha de emisión:{' '}

                  </span>

                  <strong>{fechaEmision}</strong>

                </div>



              </div>

              <div

                className={

                  datosClienteCompletos

                    ? 'mt-3 rounded-lg bg-green-50 dark:bg-green-950/35 border border-green-200 dark:border-green-800 px-3 py-2 text-xs sm:text-sm text-green-700 dark:text-green-300'

                    : 'mt-3 rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 px-3 py-2 text-xs sm:text-sm text-amber-700 dark:text-amber-300'

                }

              >

                {datosClienteCompletos

                  ? 'Datos completos.'

                  : 'Podés completar los datos disponibles del cliente y domicilio.'}

              </div>

            </div>

          </div>

            </>

          )}

          {/* CLIENTE CLARO */}

          <div className="mb-3">

            <h2 className="text-base font-semibold mb-2">

              Cliente Claro

            </h2>

            <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl px-3 py-2">

              <div className="flex flex-wrap items-center gap-x-4 sm:gap-x-6 gap-y-2">

                <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-slate-200 cursor-pointer">

                  <input

                    type="checkbox"

                    checked={clienteTieneLineasClaro}

                    onChange={(e) =>

                      setClienteTieneLineasClaro(

                        e.target.checked

                      )

                    }

                    className="sr-only peer"

                  />

                  <span className="relative w-9 h-5 rounded-full bg-gray-300 dark:bg-slate-600 transition-colors peer-checked:bg-green-500 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:after:translate-x-4" />

                  Tiene Líneas Mov.?

                </label>

                {clienteTieneLineasClaro && (

                  <label className="flex items-center gap-2 text-xs text-gray-500 dark:text-slate-400">

                    Cant.

                    <input

                      type="number"

                      min="1"

                      value={cantidadLineasActuales}

                      onChange={(e) =>

                        setCantidadLineasActuales(

                          Math.max(

                            1,

                            Number(e.target.value)

                          )

                        )

                      }

                      className="w-16 border border-gray-300 dark:border-slate-600 rounded-md px-2 py-1 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                    />

                  </label>

                )}

                <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-slate-200 cursor-pointer">

                  <input

                    type="checkbox"

                    checked={clienteTieneBAF}

                    onChange={(e) =>

                      setClienteTieneBAF(

                        e.target.checked

                      )

                    }

                    className="sr-only peer"

                  />

                  <span className="relative w-9 h-5 rounded-full bg-gray-300 dark:bg-slate-600 transition-colors peer-checked:bg-green-500 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:after:translate-x-4" />

                  Tiene BAF?

                </label>

              </div>

            </div>

          </div>

          {/* ==================================================

              LÍNEAS MÓVILES

          ================================================== */}

          <div className="flex items-center justify-between mb-1.5">

            <h2 className="text-lg font-semibold">

              Líneas Móviles

            </h2>

            <button

              type="button"

              onClick={

                agregarLinea

              }

              className="text-red-600 dark:text-red-300 bg-red-50 dark:bg-red-950/35 hover:bg-red-100 dark:hover:bg-red-900 px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium"

            >

              + Agregar línea

            </button>

          </div>

          <div className="space-y-1.5">

            {lineas.length === 0 && (

              <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-6 text-gray-400 dark:text-slate-400 italic">

                Sin líneas móviles configuradas

              </div>

            )}

            {lineas.map(

              (linea) => (

                <div

                  key={linea.id}

                  className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg px-3 py-2.5"

                >

                  <div className={ventaSincronizada ? "grid grid-cols-1 sm:grid-cols-[1.15fr_.95fr_auto] gap-2 items-end" : "grid grid-cols-1 sm:grid-cols-[minmax(0,1.15fr)_85px_minmax(0,.95fr)_36px]"}>

                    {/* PLAN */}

                    <div>

                      <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                        Plan

                      </label>

                      <select

                        value={

                          linea.plan

                        }

                        onChange={(e) =>

                          actualizarPlanLinea(

                            linea.id,

                            e.target.value

                          )

                        }

                        className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                      >

                        {linea.plan &&
                          !planesMoviles.some((p) => p.plan === linea.plan) && (
                            <option value={linea.plan}>
                              {linea.plan} - Revisar plan
                            </option>
                          )}
                        {planesMoviles.map(

                          (p) => (

                            <option

                              key={p.id}

                              value={p.plan}

                            >

                              {p.plan}

                              {' - '}

                              {dinero(

                                Number(

                                  p.precio_lista

                                )

                              )}

                            </option>

                          )

                        )}

                      </select>

                    </div>

                    {/* CANTIDAD */}
                    {!ventaSincronizada && (
                      <div>
                        <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">
                          Cant.
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          step={1}
                          value={linea.cantidad}
                          onChange={(e) =>
                            actualizarLinea(
                              linea.id,
                              "cantidad",
                              Math.min(999, Math.max(1, Number(e.target.value) || 1))
                            )
                          }
                          className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 text-center"
                        />
                      </div>
                    )}

                    {/* TIPO */}

                    <div>

                      <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                        Tipo

                      </label>

                      <select

                        value={

                          linea.tipo

                        }

                        onChange={(e) =>

                          actualizarLinea(

                            linea.id,

                            'tipo',

                            e.target

                              .value as TipoLinea

                          )

                        }

                        className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                      >

                        <option value="LINEA NUEVA">

                          Línea nueva

                        </option>

                        <option value="PERSONAL">

                          Port. Personal

                        </option>

                        <option value="MOVISTAR">

                          Port. Movistar

                        </option>

                        <option value="TUENTI">

                          Port. Tuenti

                        </option>

                      </select>

                    </div>

                    {/* ELIMINAR */}

                    <button

                      type="button"

                      onClick={() =>

                        eliminarLinea(

                          linea.id

                        )

                      }

                      className="h-8 w-full sm:w-9 px-2 border border-gray-300 dark:border-slate-600 rounded-md text-gray-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-200 hover:border-red-300"

                    >

                      ×

                    </button>

                  </div>

                  {linea.tipo === 'LINEA NUEVA' && esPlanFwa(linea.plan) && (
                    <div className="mt-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-3">
                      <div className="text-sm font-bold text-amber-900 dark:text-amber-200">
                        Pago del Módem FWA 5G
                      </div>
                      <div className="mt-1 text-xs text-amber-800 dark:text-amber-200">
                        Cargo único: {dinero(Number(linea.precioModem || modemFwa?.precio || 0))}
                      </div>
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <select
                          value={linea.formaPagoModem ?? ''}
                          onChange={(e) =>
                            actualizarDatoFwa(
                              linea.id,
                              'formaPagoModem',
                              e.target.value
                            )
                          }
                          className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                        >
                          <option value="">Seleccionar forma de pago</option>
                          <option value="CONTRA_FACTURA">Contra Factura en Cuotas (sujeto a scoring)</option>
                          <option value="EFECTIVO">Pago Efectivo</option>
                          <option value="TARJETA">Pago en Cuotas con tarjeta del Cliente</option>
                        </select>

                        {(linea.formaPagoModem === 'CONTRA_FACTURA' ||
                          linea.formaPagoModem === 'TARJETA') && (
                          <input
                            type="number"
                            min="1"
                            max={
                              linea.formaPagoModem === 'CONTRA_FACTURA'
                                ? Number(modemFwa?.maxCuotasFactura ?? 24)
                                : 60
                            }
                            step="1"
                            value={Number(linea.cuotasModem ?? 1)}
                            onChange={(e) =>
                              actualizarDatoFwa(
                                linea.id,
                                'cuotasModem',
                                Math.max(1, Number(e.target.value))
                              )
                            }
                            className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {ventaSincronizada && linea.tipo !== 'LINEA NUEVA' && linea.portabilidades[0] && (

                    <div className="mt-1.5 pt-1.5 border-t border-gray-100 dark:border-slate-700">

                      <div className="mb-1 text-xs font-medium text-gray-600 dark:text-slate-300">

                        NIM a Portar

                      </div>

                      <div className="grid grid-cols-[1fr_72px] gap-1.5 items-center">

                        <input

                          type="tel"

                          inputMode="numeric"

                          maxLength={10}

                          placeholder="10 dígitos"

                          value={linea.portabilidades[0].nim}

                          onChange={(e) =>

                            actualizarPortabilidad(

                              linea.id,

                              0,

                              'nim',

                              e.target.value

                                .replace(/\D/g, '')

                                .replace(/^[05]+/, '')

                                .slice(0, 10)

                            )

                          }

                          className={`min-w-0 w-full border rounded-md px-2 py-1 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 ${

                            linea.portabilidades[0].nim !== '' &&

                            !nimValido(linea.portabilidades[0].nim)

                              ? 'border-red-400'

                              : 'border-gray-300 dark:border-slate-600'

                          }`}

                        />

                        <select

                          value={linea.portabilidades[0].origen}

                          onChange={(e) =>

                            actualizarPortabilidad(

                              linea.id,

                              0,

                              'origen',

                              e.target.value

                            )

                          }

                          className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2 py-1 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                        >

                          <option value="PRE">PRE</option>

                          <option value="POS">POS</option>

                        </select>

                      </div>

                      {linea.portabilidades[0].nim !== '' &&

                        !nimValido(linea.portabilidades[0].nim) && (

                          <div className="mt-1 text-[11px] text-red-600 dark:text-red-300">

                            Debe tener 10 dígitos y no comenzar con 0 ni 5.

                          </div>

                        )}

                    </div>

                  )}

                </div>

              )

            )}

          </div>

          {/* ==================================================

              INTERNET / BAF

          ================================================== */}

          <div className="mt-4">

            <div className="flex items-center justify-between mb-1.5">

              <h2 className="text-lg font-semibold">

                Internet WiFi

              </h2>

              <button

                type="button"

                onClick={agregarInternet}

                disabled={serviciosInternet.length >= 2}

                className={`px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium ${

                  serviciosInternet.length >= 2

                    ? 'bg-gray-100 dark:bg-slate-900 text-gray-400 dark:text-slate-400 cursor-not-allowed'

                    : 'text-red-600 dark:text-red-300 bg-red-50 dark:bg-red-950/35 hover:bg-red-100 dark:hover:bg-red-900'

                }`}

              >

                + Agregar Internet

              </button>

            </div>

            <div className="space-y-1.5">

              {serviciosInternet.length === 0 && (

                <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-6 text-gray-400 dark:text-slate-400 italic">

                  Sin servicios de Internet configurados

                </div>

              )}

              {serviciosInternet.map(

                (servicio, indice) => (

                  <div

                    key={servicio.id}

                    className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg px-3 py-2.5"

                  >

                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">

                      <div>

                        <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                          Internet {indice + 1}

                        </label>

                        <select

                          value={servicio.plan}

                          onChange={(e) =>

                            actualizarInternet(

                              servicio.id,

                              e.target.value

                            )

                          }

                          className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                        >

                          {servicio.plan &&
                            !planesInternet.some((p) => p.plan === servicio.plan) && (
                              <option value={servicio.plan}>
                                {servicio.plan} - Revisar plan
                              </option>
                            )}
                          {planesInternet.map(

                            (p) => (

                              <option

                                key={p.id}

                                value={p.plan}

                              >

                                {p.plan}

                                {' - '}

                                {dinero(

                                  Number(

                                    p.precio_lista

                                  )

                                )}

                              </option>

                            )

                          )}

                        </select>

                      </div>

                      <button

                        type="button"

                        onClick={() =>

                          eliminarInternet(

                            servicio.id

                          )

                        }

                        className="h-8 w-full sm:w-9 px-2 border border-gray-300 dark:border-slate-600 rounded-md text-gray-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-200 hover:border-red-300"

                      >

                        ×

                      </button>

                    </div>

                  </div>

                )

              )}

            </div>

          </div>

          {/* ==================================================

              CLARO TV

          ================================================== */}

          <div className="mt-4">

            <div className="flex items-center justify-between mb-1.5">

              <div>

                <h2 className="text-lg font-semibold">

                  Claro TV

                </h2>

              </div>

              <label className="relative inline-flex items-center cursor-pointer">

                <input

                  type="checkbox"

                  checked={tvActivo}

                  onChange={(e) =>

                    setTvActivo(e.target.checked)

                  }

                  className="sr-only peer"

                />

                <span className="relative w-9 h-5 rounded-full bg-gray-300 dark:bg-slate-600 transition-colors peer-checked:bg-green-500 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:after:translate-x-4" />

              </label>

            </div>

            {tvActivo && (

              <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg px-3 py-2.5">

                <div className="flex flex-col sm:flex-row sm:justify-between gap-1 sm:gap-4">

                  <div>

                    <div className="font-medium">

                      {productoTV?.plan ??

                        'TV FULL HD'}

                    </div>

                    <div className="text-sm text-gray-500 dark:text-slate-400 mt-1">

                      Incluye 1 decodificador sin cargo

                    </div>

                  </div>

                  <div className="font-semibold">

                    {dinero(

                      Number(

                        productoTV

                          ?.precio_lista ??

                          0

                      )

                    )}

                  </div>

                </div>

                <div className="mt-4">

                  <label className="block text-xs text-gray-500 dark:text-slate-400 mb-0.5">

                    Decodificadores adicionales

                  </label>

                  <select

                    value={

                      cantidadDecosAdicionales

                    }

                    onChange={(e) =>

                      setCantidadDecosAdicionales(

                        Number(

                          e.target.value

                        )

                      )

                    }

                    className="w-full border border-gray-300 dark:border-slate-600 rounded-md px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"

                  >

                    <option value="0">

                      0 adicionales

                    </option>

                    <option value="1">

                      1 adicional

                    </option>

                    <option value="2">

                      2 adicionales

                    </option>



                  </select>

                  <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">

                    Cada deco adicional:{' '}

                    <strong>

                      {dinero(

                        Number(

                          productoDeco

                            ?.precio_lista ??

                            0

                        )

                      )}

                    </strong>

                  </div>

                  <div className="text-xs text-gray-400 dark:text-slate-400 mt-1">

                    Máximo 3 decodificadores: 1 incluido sin cargo y hasta 2 adicionales.

                  </div>

                </div>

              </div>

            )}

          </div>

          {/* CLARO PAY */}

          <div className="mt-4">

            <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl px-4 py-3">

              <label className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-slate-100">

                <input

                  type="checkbox"

                  checked={pagaClaroPay}

                  onChange={(e) =>

                    setPagaClaroPay(

                      e.target.checked

                    )

                  }

                  className="w-4 h-4"

                />

                ClaroPay ({porcentajeClaroPay}% Desc.)

              </label>

            </div>

          </div>

          {/* PACKS INFORMATIVOS */}

          <div className="mt-4">

            <div className="flex items-baseline justify-between gap-3 mb-1">

              <h2 className="text-base font-semibold">

                Packs · Información

              </h2>

              <span className="text-xs text-gray-400 dark:text-slate-400">

                Autogestión

              </span>

            </div>

            <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-3">

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">

                <div>

                  <div className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase mb-1">

                    Datos

                  </div>

                  {packsDatos.map((pack) => (

                    <div

                      key={pack.id}

                      className="flex flex-wrap justify-between gap-2 gap-3 text-xs sm:text-sm py-0.5"

                    >

                      <span>{pack.plan}</span>

                      <span className="font-semibold">

                        {dinero(Number(pack.precio_lista))}

                      </span>

                    </div>

                  ))}

                </div>

                <div className="sm:border-l sm:border-gray-200 dark:sm:border-slate-700 sm:pl-4">

                  <div className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase mb-1">

                    TV

                  </div>

                  {packsTV.map((pack) => (

                    <div

                      key={pack.id}

                      className="flex flex-wrap justify-between gap-2 gap-3 text-xs sm:text-sm py-0.5"

                    >

                      <span>{pack.plan}</span>

                      <span className="font-semibold">

                        {dinero(Number(pack.precio_lista))}

                      </span>

                    </div>

                  ))}

                </div>

              </div>

              <div className="border-t border-gray-100 dark:border-slate-700 mt-1 pt-1 text-[10px] text-gray-400 dark:text-slate-400">

                Valores informativos · No se suman a la propuesta.

              </div>

            </div>

          </div>

        </section>

        {/* ==================================================

            PRESUPUESTO

        ================================================== */}

        <aside className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl p-3 sm:p-4 shadow-sm h-fit lg:sticky lg:top-3">

          <div ref={propuestaRef} className="bg-white text-gray-900 [color-scheme:light] dark:rounded-xl dark:p-3">

          <div className="border-b border-gray-200 pb-2 mb-3">

            <div className="text-xl sm:text-2xl font-bold text-red-600">

              Claro

            </div>

            <h2 className="text-lg sm:text-lg font-bold mt-0.5">

              Propuesta Comercial

            </h2>

<div className="text-xs sm:text-sm font-bold text-gray-900 mt-0.5">

  Lucom Agente Oficial Claro

</div>

            <div className="text-xs font-semibold text-gray-600 mt-1">
              {negocio}
              {negocio === 'PYME' && ' · Precios sin Impuestos'}
            </div>

          </div>

          {/* DATOS DEL CLIENTE */}

          {cotizadorAnonimo || !mostrarDatosCliente ? (

            <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 mb-3">

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 text-xs sm:text-sm">

                <div className="sm:col-span-2">

                  <span className="text-gray-500">

                    Vendedor:{' '}

                  </span>

                  <span className="font-medium">

                    {usuario}

                  </span>

                </div>

                <div>

                  <span className="text-gray-500">

                    Emisión:{' '}

                  </span>

                  <span>{fechaEmision}</span>

                </div>



              </div>

            </div>

          ) : (

            <>

          <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 mb-3">

            <div className="text-[10px] font-semibold text-gray-500 mb-1.5">

              DATOS DEL CLIENTE

            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 text-xs sm:text-sm">

              <div>

                <span className="text-gray-500">

                  Cliente:{' '}

                </span>

                <span className="font-medium">

                  {datosCliente.nombre || '—'}{' '}

                  {datosCliente.apellido || ''}

                </span>

              </div>

              <div>

                <span className="text-gray-500">

                  DNI:{' '}

                </span>

                <span>

                  {datosCliente.dni || '—'}

                </span>

              </div>

              <div>

                <span className="text-gray-500">

                  Teléfono:{' '}

                </span>

                <span>

                  {datosCliente.telefono || '—'}

                </span>

              </div>

              <div>

                <span className="text-gray-500">

                  Email:{' '}

                </span>

                <span className="break-all">

                  {datosCliente.email || '—'}

                </span>

              </div>

              <div>

                <span className="text-gray-500">

                  Compañía Actual:{' '}

                </span>

                <span>

                  {datosCliente.companiaActual || '—'}

                </span>

              </div>

              <div>

                <span className="text-gray-500">

                  Domicilio:{' '}

                </span>

                <span>

                  {datosCliente.domicilio || '—'}

                </span>

              </div>

              <div>

                <span className="text-gray-500">

                  Entre calles:{' '}

                </span>

                <span>

                  {datosCliente.entreCalles || '—'}

                </span>

              </div>

              <div>

                <span className="text-gray-500">

                  Localidad:{' '}

                </span>

                <span>

                  {datosCliente.localidad || '—'}

                </span>

              </div>

              <div>

                <span className="text-gray-500">

                  Obs. domicilio:{' '}

                </span>

                <span>

                  {datosCliente.observacionesDomicilio || '—'}

                </span>

              </div>

              <div className="sm:col-span-2 border-t border-gray-200 pt-1 mt-1">

                <span className="text-gray-500">

                  Vendedor:{' '}

                </span>

                <span className="font-medium">

                  {usuario}

                </span>

              </div>

              <div>

                <span className="text-gray-500">

                  Emisión:{' '}

                </span>

                <span>

                  {fechaEmision}

                </span>

              </div>



            </div>

          </div>

            </>

          )}

          {/* MÓVILES */}

          {resultado.lineas.length >

            0 && (

            <>

              <div className="text-[10px] font-semibold text-gray-500 mb-1.5">

                LÍNEAS MÓVILES

              </div>

              <div className="space-y-1.5">

                {(ventaSincronizada
                  ? resultado.lineas
                  : resultado.lineas.reduce<typeof resultado.lineas>(
                      (agrupadas, linea) => {
                        const original = lineas.find(
                          (item) => item.id === linea.id
                        )

                        const existente = agrupadas.find((item) => {
                          const originalExistente = lineas.find(
                            (l) => l.id === item.id
                          )

                          return (
                            item.plan === linea.plan &&
                            item.tipo === linea.tipo &&
                            item.precioLista === linea.precioLista &&
                            item.descuentoAplicado === linea.descuentoAplicado &&
                            item.precioUnitario === linea.precioUnitario &&
                            item.tipoDescuento === linea.tipoDescuento &&
                            item.nombreFlash === linea.nombreFlash &&
                            item.beneficiosNormal === linea.beneficiosNormal &&
                            originalExistente?.formaPagoModem === original?.formaPagoModem &&
                            originalExistente?.cuotasModem === original?.cuotasModem &&
                            originalExistente?.precioModem === original?.precioModem
                          )
                        })

                        if (existente) {
                          existente.cantidad += linea.cantidad
                          existente.subtotal += linea.subtotal
                        } else {
                          agrupadas.push({ ...linea })
                        }

                        return agrupadas
                      },
                      []
                    )
                ).map(

                  (linea) => (

                    <div

                      key={linea.id}

                      className="bg-gray-50 rounded-md px-3 py-2"

                    >

                      <div className="flex flex-col sm:flex-row sm:justify-between gap-1 sm:gap-4">

                        <div>

                          <span className="font-medium">

                            {!ventaSincronizada && linea.cantidad > 1
                              ? `${linea.cantidad} × `
                              : ''}
                            {linea.plan}

                          </span>

                          <span className="ml-2 text-red-600">

                            {nombreTipo(

                              linea.tipo

                            )}

                          </span>

                        </div>

                        <div className="font-semibold">

                          {dinero(

                            linea.subtotal

                          )}

                        </div>

                      </div>

                      {ventaSincronizada && linea.tipo !== 'LINEA NUEVA' && (

                        <div className="mt-0.5 text-[11px] text-gray-600">

                          NIM:{' '}

                          <strong>

                            {lineas.find((l) => l.id === linea.id)

                              ?.portabilidades[0]?.nim || '—'}

                          </strong>

                          {' · '}

                          {lineas.find((l) => l.id === linea.id)

                            ?.portabilidades[0]?.origen || 'PRE'}

                        </div>

                      )}

                      <div className="text-xs sm:text-sm mt-1">

                        <span className="line-through text-gray-400">

                          {dinero(

                            linea.precioLista

                          )}

                        </span>

                        <span className="ml-2 text-red-600">

                          -

                          {

                            linea.descuentoAplicado

                          }

                          %

                        </span>

                        <span className="ml-2">

                          {dinero(

                            linea.precioUnitario

                          )}

                          {' por línea'}

                        </span>

                      </div>

                      {linea.tipoDescuento ===

                        'CONEXION_FULL' && beneficioConvergenciaActivo && (

                        <div className="mt-1.5 flex items-center gap-1.5 text-sm sm:text-base font-bold text-green-800">

                          <span aria-hidden="true">🎁</span>

                          <span>

                            Conexión Full - {beneficioConvergenciaGB} GB de Regalo x {beneficioConvergenciaMeses} meses

                          </span>

                        </div>

                      )}

                      {linea.tipoDescuento ===

                        'FLASH' && (

                        <div className="text-xs sm:text-sm text-amber-600 mt-1">

                          ⚡{' '}

                          {linea.nombreFlash ??

                            'Promo Flash'}

                        </div>

                      )}

                    {linea.beneficiosNormal && (
  <div className="text-xs sm:text-sm text-red-600 mt-1">
    🎁{' '}
    {
      linea.beneficiosNormal
    }
  </div>
)}

                    </div>

                  )

                )}

              </div>

              <div className="bg-gray-100 rounded-lg px-3 py-2 mt-2 flex flex-wrap justify-between gap-2 text-sm font-semibold">

                <span>

                  Subtotal Móvil

                </span>

                <span>

                  {dinero(

                    resultado

                      .subtotalMoviles

                  )}

                </span>

              </div>

            </>

          )}

{lineas.some((linea) => linea.tipo === 'LINEA NUEVA' && esPlanFwa(linea.plan)) && (
  <>
    <div className="text-[11px] font-semibold text-gray-500 mt-4 mb-2">
      MÓDEM FWA 5G · CARGO ÚNICO
    </div>
    <div className="space-y-2">
      {lineas
        .filter((linea) => linea.tipo === 'LINEA NUEVA' && esPlanFwa(linea.plan))
        .map((linea) => {
          const precioModem = Number(linea.precioModem || modemFwa?.precio || 0)
          const forma =
            linea.formaPagoModem === 'CONTRA_FACTURA'
              ? `Contra Factura · ${linea.cuotasModem ?? 1} cuota(s) · sujeto a scoring`
              : linea.formaPagoModem === 'EFECTIVO'
                ? 'Efectivo · pago único'
                : linea.formaPagoModem === 'TARJETA'
                  ? `Tarjeta del Cliente · ${linea.cuotasModem ?? 1} cuota(s)`
                  : 'Forma de pago pendiente'

          return (
            <div key={`modem-${linea.id}`} className="bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
              <div className="flex flex-wrap justify-between gap-2">
                <span>Módem FWA 5G</span>
                <span className="font-semibold">{dinero(precioModem)}</span>
              </div>
              <div className="mt-1 text-xs text-gray-700">{forma}</div>
              {linea.formaPagoModem === 'CONTRA_FACTURA' && Number(linea.cuotasModem ?? 0) > 0 && (
                <div className="mt-1 text-xs text-gray-600">
                  Valor de referencia por cuota: {dinero(precioModem / Number(linea.cuotasModem))}
                </div>
              )}
            </div>
          )
        })}
    </div>
    <div className="mt-2 text-[11px] text-gray-500">
      Este cargo no integra el total mensual de servicios.
    </div>
  </>
)}

{/* INTERNET */}

{productosInternetSeleccionados.length > 0 && (

  <>

    <div className="text-[11px] font-semibold text-gray-500 mt-4 mb-2">

      INTERNET WIFI

    </div>

    <div className="space-y-2">

      {productosInternetSeleccionados.map(

        (servicio, indice) => (

          <div

            key={servicio.id}

            className="bg-gray-50 rounded-md px-3 py-2"

          >

            <div className="flex flex-wrap justify-between gap-2">

              <span>

                Internet {indice + 1} · {servicio.plan}

              </span>

              <span className="font-semibold">

                {dinero(

                  Number(

                    servicio.producto.precio_lista ??

                    0

                  )

                )}

              </span>

            </div>

            <div className="text-xs sm:text-sm text-amber-600 mt-1">

              🎁 Instalación + 1er mes GRATIS

            </div>

            <div className="text-xs sm:text-sm text-gray-700 mt-1">

              ☎️ Gratis 8000 minutos, destinos fijos Local y Nacional

            </div>

          </div>

        )

      )}

    </div>

    <div className="bg-gray-100 rounded-lg px-3 py-2 mt-2 flex flex-wrap justify-between gap-2 text-sm font-semibold">

      <span>

        Subtotal Internet

      </span>

      <span>

        {dinero(

          resultado.subtotalBAF

        )}

      </span>

    </div>

  </>

)}

          {/* TV */}

          {resultado.subtotalTV >

            0 && (

            <>

              <div className="text-[11px] font-semibold text-gray-500 mt-4 mb-2">

                CLARO TV

              </div>

              <div className="bg-gray-50 rounded-md px-3 py-2">

                <div className="flex flex-wrap justify-between gap-2">

                  <span>

                    TV FULL HD

                  </span>

                  <span className="font-semibold">

                    {dinero(

                      resultado

                        .subtotalTV

                    )}

                  </span>

                </div>

                <div className="text-xs sm:text-sm text-green-600 mt-1">

                  ✓ 1 decodificador incluido sin cargo

                </div>

                {resultado

                  .cantidadDecosAdicionales >

                  0 && (

                  <div className="flex flex-wrap justify-between gap-2 mt-3 text-sm">

                    <span>

                      {

                        resultado

                          .cantidadDecosAdicionales

                      }{' '}

                      deco(s) adicional(es)

                    </span>

                    <span>

                      {dinero(

                        resultado

                          .subtotalDecosAdicionales

                      )}

                    </span>

                  </div>

                )}

                <div className="text-xs text-gray-400 mt-2">

                  Total de decos:{' '}

                  {

                    resultado

                      .cantidadDecosTotal

                  }

                </div>

              </div>

            </>

          )}

          {/* CONEXIÓN FULL */}

          {resultado

            .hayConexionFull && (

            <div className="mt-3 bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-green-700 text-xs sm:text-sm">

              Beneficios de Conexión Full aplicados.

            </div>

          )}

          {/* TOTALES */}

          <div className="border-t border-gray-200 mt-4 pt-3">

            <div className="flex flex-wrap justify-between gap-2 text-gray-600">

              <span>

                Subtotal

              </span>

              <span>

                {dinero(

                  resultado

                    .subtotalAntesConvergencia

                )}

              </span>

            </div>

            {resultado

              .hayConvergencia && (

              <div className="flex flex-wrap justify-between gap-2 text-green-600 mt-2">

                <span>

                  Descuento Convergente

                </span>

                <span>

                  -

                  {dinero(

                    resultado

                      .descuentoConvergencia

                  )}

                </span>

              </div>

            )}

            {resultado

              .hayConvergencia && (

              <div className="flex flex-wrap justify-between gap-2 text-gray-600 mt-2">

                <span>

                  Subtotal con Convergencia

                </span>

                <span>

                  {dinero(

                    resultado

                      .totalDespuesConvergencia

                  )}

                </span>

              </div>

            )}

            {pagaClaroPay && (

              <div className="mt-4">

                <div className="flex flex-wrap justify-between gap-2 text-green-600">

                  <span>

                    Claro Pay{' '}

                    {

                      porcentajeClaroPay

                    }

                    %

                  </span>

                  <span>

                    -

                    {dinero(

                      resultado

                        .descuentoClaroPay

                    )}

                  </span>

                </div>

                {resultado

                  .descuentoClaroPay >=

                  topeClaroPay && (

                  <div className="text-xs text-gray-400 mt-1">

                    Tope máximo aplicado:{' '}

                    {dinero(

                      topeClaroPay

                    )}

                  </div>

                )}

              </div>

            )}

            <div className="bg-red-600 text-white rounded-lg px-4 py-3 mt-3 flex justify-between items-center gap-3">

              <span className="text-lg font-bold">

                Total

              </span>

              <span className="text-lg font-bold">

                {dinero(

                  resultado.total

                )}

              </span>

            </div>

          </div>

          {/* NOVEDADES / BENEFICIOS */}

          {novedades.length > 0 && (

            <div className="mt-3 space-y-2">

              {novedades.map((novedad) => (

                <div

                  key={novedad.id}

                  className="border border-red-200 bg-red-50 rounded-lg px-3 py-2"

                >

                  <div className="text-sm font-semibold text-red-700">

                    {novedad.titulo}

                  </div>

                  <div className="text-xs sm:text-sm text-gray-700 mt-0.5 leading-snug whitespace-pre-line">

                    {novedad.contenido}

                  </div>

                </div>

              ))}

            </div>

          )}

          <div className="mt-5 border border-gray-200 bg-gray-50 rounded-lg p-3 text-xs leading-relaxed text-gray-600">

            <strong className="text-gray-800">

              Conformidad:

            </strong>{' '}

            La respuesta “OK” a esta propuesta implica la aceptación de los productos, beneficios y descuentos detallados. Los importes resultantes se calculan aplicando los descuentos porcentuales sobre los precios de lista vigentes al momento de emitir esta propuesta.

            <p className="mt-2">
              Los descuentos porcentuales acordados se mantendrán durante los períodos establecidos. <strong>Los precios finales no son fijos y podrán variar conforme se actualicen los precios de lista.</strong>
            </p>

            <p className="mt-2">
              Esta propuesta es válida únicamente durante el día de su emisión. Una vez aceptada, los descuentos y beneficios conservarán los períodos de vigencia establecidos.
            </p>

          </div>

          </div>

          <div className="border-t border-gray-100 dark:border-slate-700 mt-3 pt-3">

            <div className="grid grid-cols-3 gap-2">

              <button

                type="button"

                onClick={descargarJPG}

                disabled={exportando}

                className="rounded-md bg-red-600 text-white font-medium text-xs sm:text-sm px-2 sm:px-3 py-2 disabled:opacity-40 disabled:cursor-not-allowed"

              >

                {exportando ? 'Generando...' : 'JPG'}

              </button>

              <button

                type="button"

                onClick={descargarPDF}

                disabled={exportando}

                className="rounded-md bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 text-gray-800 dark:text-slate-200 font-medium text-xs sm:text-sm px-2 sm:px-3 py-2 disabled:opacity-40 disabled:cursor-not-allowed"

              >

                PDF

              </button>

              <button

                type="button"

                onClick={compartirPropuesta}

                disabled={exportando}

                className="rounded-md bg-green-600 text-white font-medium text-xs sm:text-sm px-2 sm:px-3 py-2 disabled:opacity-40 disabled:cursor-not-allowed"

              >

                Compartir

              </button>

            </div>

          </div>

        </aside>

      </div>

    </main>

  )

}
