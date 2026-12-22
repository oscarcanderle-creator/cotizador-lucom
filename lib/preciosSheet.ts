import { origenComercial } from './cotizador/origenComercial'
import { google, type sheets_v4 } from 'googleapis'
import { createAdminClient } from '../utils/supabase/admin'

const SPREADSHEET_ID = '1zVmiFIvTx9FlAuijQd_3QndOOR4Sui7iQTiOBvoVvTA'
const HOJA = 'Precios'

type Producto = {
  producto: string
  origen: string
  plan: string
  precio_lista: number | null
  descuento_normal: number | null
  activo: boolean
}

type PromocionFlash = {
  origen: string
  porcentaje: number | null
  fecha_desde: string
  fecha_hasta: string
  activo: boolean
}

function normalizar(value: string | null | undefined) {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/GIGAS/g, 'GB')
    .replace(/MB/g, 'M')
}

function googleSheetsClient() {
  const json = process.env.GOOGLE_SERVICE_ACCOUNT_JSON

  if (json) {
    let credentials: Record<string, unknown>
    try {
      credentials = JSON.parse(json)
    } catch {
      throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON no contiene un JSON válido.')
    }

    const auth = new google.auth.GoogleAuth({
      credentials,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    })
    return google.sheets({ version: 'v4', auth })
  }

  const keyFile =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    '/Users/oscarcanderle/Downloads/cotizador-claro-489714-b4400a0716ca.json'

  const auth = new google.auth.GoogleAuth({
    keyFile,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  })

  return google.sheets({ version: 'v4', auth })
}

function buscarProducto(
  productos: Producto[],
  predicate: (p: Producto) => boolean,
  etiqueta: string
) {
  const encontrado = productos.find((p) => p.activo && predicate(p))
  if (!encontrado) {
    throw new Error(`No se encontró un producto activo para ${etiqueta}.`)
  }
  return encontrado
}

function obtenerFlashVigente(
  promociones: PromocionFlash[],
  origen: string,
  ahora: Date
) {
  return promociones
    .filter((promo) => {
      if (!promo.activo) return false
      if (origenComercial(promo.origen) !== origenComercial(origen)) return false

      const desde = new Date(promo.fecha_desde)
      const hasta = new Date(promo.fecha_hasta)

      // La vigencia comienza inclusive en DESDE y termina al alcanzar HASTA.
      return ahora >= desde && ahora < hasta
    })
    .sort(
      (a, b) =>
        new Date(b.fecha_desde).getTime() - new Date(a.fecha_desde).getTime()
    )[0]
}

type Base = ReturnType<typeof createAdminClient>

async function enviar(datos: sheets_v4.Params$Resource$Spreadsheets$Values$Batchupdate) {
  await googleSheetsClient().spreadsheets.values.batchUpdate(datos, { timeout: 15000, retry: false })
}

export async function publicarPrecios(supabase: Base, escribir = enviar, reloj = () => new Date()) {
  const { data: productosData, error: productosError } = await supabase
    .from('productos')
    .select('producto, origen, plan, precio_lista, descuento_normal, activo')
    .eq('negocio', 'MASIVO')
    .eq('activo', true)

  if (productosError) throw new Error(productosError.message)

  const { data: promocionesData, error: promocionesError } = await supabase
    .from('promociones_flash')
    .select('origen, porcentaje, fecha_desde, fecha_hasta, activo')
    .eq('negocio', 'MASIVO')
    .eq('activo', true)

  if (promocionesError) throw new Error(promocionesError.message)

  const { data: reglasData, error: reglasError } = await supabase
    .from('reglas_comerciales')
    .select('codigo, valor, activo')
    .eq('negocio', 'MASIVO')
    .in('codigo', ['CONVERGENCIA_2', 'CONVERGENCIA_3'])
    .eq('activo', true)

  if (reglasError) throw new Error(reglasError.message)

  const { data: modemsFwaData, error: modemsFwaError } = await supabase
    .from('catalogo_modems_fwa')
    .select('nombre,precio,activo,orden')
    .eq('activo', true)
    .order('orden', { ascending: true })
    .order('id', { ascending: true })
    .limit(1)

  if (modemsFwaError) throw new Error(modemsFwaError.message)

  const modemFwa = modemsFwaData?.[0]
  if (!modemFwa) throw new Error('No hay un Módem FWA 5G activo en Administración.')

  const productos = (productosData ?? []) as Producto[]
  const promociones = (promocionesData ?? []) as PromocionFlash[]
  const reglas = reglasData ?? []
  const ahora = reloj()

  const flashPorOrigen = new Map<string, PromocionFlash>()

  for (const origen of ['MOVISTAR', 'PERSONAL']) {
    const flash = obtenerFlashVigente(promociones, origen, ahora)
    if (flash) flashPorOrigen.set(origen, flash)
  }

  // TUENTI comparte la promoción comercial de MOVISTAR.
  // Si hay Flash MOVISTAR vigente, el mismo porcentaje se aplica a TUENTI.
  const flashMovistar = flashPorOrigen.get('MOVISTAR')
  if (flashMovistar) {
    flashPorOrigen.set('TUENTI', flashMovistar)
  }

  const planesMoviles = ['2GB', '4GB', '7GB', '10GB', '30GB', '50GB']

  // E2:E25 conserva el orden histórico:
  // MOVISTAR (6), PERSONAL (6), TUENTI (6), LINEA NUEVA (6).
  //
  // Flash reemplaza temporalmente el descuento de PORTABILIDAD:
  // - PERSONAL usa Flash PERSONAL.
  // - MOVISTAR usa Flash MOVISTAR.
  // - TUENTI hereda la Flash MOVISTAR.
  // El descuento_normal de productos nunca se modifica.
  const descuentos: number[][] = []

  for (const origen of ['MOVISTAR', 'PERSONAL', 'TUENTI']) {
    for (const plan of planesMoviles) {
      const p = buscarProducto(
        productos,
        (x) =>
          x.producto === 'PORTABILIDAD' &&
          x.origen === origen &&
          normalizar(x.plan) === plan,
        `${origen} ${plan}`
      )

      const flash = flashPorOrigen.get(origen)

      // Regla comercial: TUENTI utiliza siempre el mismo descuento que MOVISTAR,
      // tanto en condiciones normales como durante una promoción Flash.
      const productoBaseDescuento =
        origen === 'TUENTI'
          ? buscarProducto(
              productos,
              (x) =>
                x.producto === 'PORTABILIDAD' &&
                x.origen === 'MOVISTAR' &&
                normalizar(x.plan) === plan,
              `MOVISTAR ${plan} para TUENTI`
            )
          : p

      const descuentoEfectivo =
        flash && Number.isFinite(Number(flash.porcentaje))
          ? Number(flash.porcentaje)
          : Number(productoBaseDescuento.descuento_normal ?? 0)

      descuentos.push([descuentoEfectivo])
    }
  }

  for (const plan of planesMoviles) {
    const p = buscarProducto(
      productos,
      (x) =>
        x.producto === 'LINEA NUEVA' &&
        x.origen === 'LINEA NUEVA' &&
        normalizar(x.plan) === plan,
      `LÍNEA NUEVA ${plan}`
    )
    descuentos.push([Number(p.descuento_normal ?? 0)])
  }

  const precios: Array<[string, number]> = []

  // 1-6: planes móviles. El precio de lista es común; usamos MOVISTAR como referencia.
  for (const plan of planesMoviles) {
    const p = buscarProducto(
      productos,
      (x) =>
        x.producto === 'PORTABILIDAD' &&
        x.origen === 'MOVISTAR' &&
        normalizar(x.plan) === plan,
      `precio móvil ${plan}`
    )
    precios.push([plan, Number(p.precio_lista ?? 0)])
  }

  // 7-9: Internet.
  for (const [planSheet, planDb] of [
    ['200M', '200M'],
    ['500M', '500M'],
    ['800M', '800M'],
  ] as const) {
    const p = buscarProducto(
      productos,
      (x) =>
        x.producto === 'Internet Fibra optica' &&
        x.origen === 'BAF' &&
        normalizar(x.plan) === planDb,
      `Internet ${planSheet}`
    )
    precios.push([planSheet, Number(p.precio_lista ?? 0)])
  }

  // 10: IPTV.
  const tv = buscarProducto(
    productos,
    (x) => x.producto === 'CLARO TV',
    'TVHD'
  )
  precios.push(['TVHD', Number(tv.precio_lista ?? 0)])

  // 11: Deco adicional.
  const deco = buscarProducto(
    productos,
    (x) => x.producto === 'DECODIFICADOR TV ADICIONAL',
    'DECO ADIC'
  )
  precios.push(['DECO ADIC', Number(deco.precio_lista ?? 0)])

  // 12-15: Packs TV.
  for (const nombre of ['FUTBOL', 'MAX', 'ADULT', 'UNIVERSAL']) {
    const p = buscarProducto(
      productos,
      (x) => x.producto === 'PACK TV' && normalizar(x.plan) === normalizar(nombre),
      `Pack TV ${nombre}`
    )
    precios.push([nombre, Number(p.precio_lista ?? 0)])
  }

  // 16-17: Packs de datos.
  for (const [etiqueta, plan] of [
    ['PACK 10GB', '10GB'],
    ['PACK 15GB', '15GB'],
  ] as const) {
    const p = buscarProducto(
      productos,
      (x) => x.producto === 'PACK DATOS' && normalizar(x.plan) === plan,
      etiqueta
    )
    precios.push([etiqueta, Number(p.precio_lista ?? 0)])
  }

  // 18-19: reglas comerciales, sin duplicarlas en productos.
  const convergencia2 = reglas.find((r) => r.codigo === 'CONVERGENCIA_2')
  const convergencia3 = reglas.find((r) => r.codigo === 'CONVERGENCIA_3')

  if (!convergencia2 || !convergencia3) {
    throw new Error('No se encontraron activas las reglas CONVERGENCIA_2 y CONVERGENCIA_3.')
  }

  precios.push(['CONVERG1', Number(convergencia2.valor ?? 0)])
  precios.push(['CONVERG2', Number(convergencia3.valor ?? 0)])

  // 20: FWA 5G 400G. Precio mensual final, sin descuento propio.
  const fwa = buscarProducto(
    productos,
    (x) =>
      x.producto === 'LINEA NUEVA' &&
      x.origen === 'LINEA NUEVA' &&
      normalizar(x.plan).includes('FWA5G400G'),
    'FWA 5G 400G'
  )
  precios.push(['FWA 5G 400G', Number(fwa.precio_lista ?? 0)])

  // 21: Módem FWA 5G. Cargo único administrado en su ABM.
  precios.push(['MODEM FWA 5G', Number(modemFwa.precio ?? 0)])

  if (descuentos.length !== 24) {
    throw new Error(`Se esperaban 24 descuentos y se generaron ${descuentos.length}.`)
  }
  if (precios.length !== 21) {
    throw new Error(`Se esperaban 21 precios y se generaron ${precios.length}.`)
  }

  await escribir({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      valueInputOption: 'USER_ENTERED',
      data: [
        {
          range: `${HOJA}!E2:E25`,
          majorDimension: 'ROWS',
          values: descuentos,
        },
        {
          range: `${HOJA}!H2:I22`,
          majorDimension: 'ROWS',
          values: precios,
        },
      ],
    },
  })

  return {
    ok: true,
    message: 'Google Sheets sincronizado correctamente.',
    spreadsheetId: SPREADSHEET_ID,
    hoja: HOJA,
    rangos: [`${HOJA}!E2:E25`, `${HOJA}!H2:I22`],
    descuentosEscritos: descuentos.length,
    preciosEscritos: precios.length,
    fechaEvaluacion: ahora.toISOString(),
    flashVigentes: Array.from(flashPorOrigen.entries()).map(
      ([origen, promo]) => ({
        origen,
        porcentaje: Number(promo.porcentaje),
        fecha_desde: promo.fecha_desde,
        fecha_hasta: promo.fecha_hasta,
      })
    ),
  }
}

export function automatizacion() {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') return null
  const clave = process.env.PGL_SHEETS_CRON_SECRET
  return clave && clave.length >= 32 ? clave : null
}

function fallo(error: string) {
  console.error('[precios-sheet]', error)
  return { ok: false, error }
}

export async function sincronizar(
  origen: 'manual' | 'horaria' | 'cambio',
  publicar = publicarPrecios,
  conectar = createAdminClient,
) {
  const token = crypto.randomUUID()
  try {
    const db = conectar()
    const inicio = performance.now()
    const bloqueo = await db.rpc('pgl_sheet_iniciar', { p_token: token, p_origen: origen })
    // Compatibilidad durante el despliegue inicial, antes de instalar la migración.
    if (bloqueo.error?.code === 'PGRST202' && origen === 'manual' && !automatizacion()) {
      return await publicar(db)
    }
    if (bloqueo.error) throw bloqueo.error
    if (!bloqueo.data) return { ok: false, error: 'Sincronización en curso. Se solicitó una nueva lectura.' }

    for (let intento = 0; intento < 3; intento++) {
      let resultado
      let error: string | null = null
      try {
        resultado = await publicar(db, async datos => {
          // No iniciar una escritura tardía si la lectura agotó el margen del bloqueo.
          if (performance.now() - inicio > 120000) throw new Error('Lectura vencida')
          await enviar(datos)
        })
      } catch {
        error = 'No se pudo actualizar Google Sheets. Revisá el catálogo, las credenciales y la conexión.'
      }
      const cierre = await db.rpc('pgl_sheet_finalizar', {
        p_token: token, p_error: error, p_repetir: intento < 2,
      })
      if (cierre.error) throw cierre.error
      if (!resultado) return fallo(error!)
      if (!cierre.data) return resultado
    }
  } catch {
    return fallo('No se pudo confirmar la sincronización. Verificá la configuración de Sheets y Supabase.')
  }
  return fallo('Quedaron cambios pendientes.')
}

export async function sincronizarCambio() {
  if (automatizacion()) await sincronizar('cambio')
}
