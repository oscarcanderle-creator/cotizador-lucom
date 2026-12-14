import { parse } from 'csv-parse/sync'
import { DateTime } from 'luxon'

export type TipoVocalcom = 'chatbot' | 'ventas' | 'prospectos'

const columnas = {
  chatbot: ['fecha', 'customerid', 'entidadnombre', 'campania', 'telefono',
    'clicktowhatsapp', 'ventachatbot', 'ventavendedores'],
  ventas: [
    'idventa1', 'fechaventa', 'indice', 'tiponegocio', 'id_estado', 'tipo_estado',
    'tipificacion', 'detalle_estado', 'subdetalle_estado', 'nombre1', 'apellido1',
    'tipodoc', 'documento', 'email', 'fechanac', 'cp', 'provincia1', 'localidad1',
    'domicilio', 'numero', 'piso', 'departamento', 'empresaactual', 'nim', 'telporta',
    'idvendedor', 'nombrevendedor', 'codigopromocion', 'codigoplan', 'descripcionplan',
    'provinciaentrega', 'localidadentrega', 'entregadomicilio', 'campania1', 'obs',
    'fecha_stealth', 'fecha_inicio_stealth', 'agrupamiento_stealth', 'estado_stealth',
  ],
  prospectos: [
    'fecha_ingreso', 'indice', 'telefonokiosco', 'razon_social', 'telefono', 'nombre',
    'apellido', 'mail', 'dni_prospecto_customer', 'obs', 'ult_estado', 'ult_actualizacion',
    'venta_realizada', 'vendedor', 'ult_estado_stealth', 'negocio_text', 'fecha_llamada',
    'campania', 'tiempo_de_conversacion', 'agente', 'calificacion',
  ],
}

type ReglaFecha = { tipo: 'date' | 'timestamptz', formatos: string[] }

const formatosAnteriores = ['dd/MM/yyyy HH:mm:ss', 'dd/MM/yyyy HH:mm', 'dd/MM/yyyy']
const fechaProspecto: ReglaFecha = {
  tipo: 'timestamptz', formatos: [...formatosAnteriores, 'dd/MM/yyyy H:mm:ss'],
}
const fechaStealth: ReglaFecha = { tipo: 'date', formatos: ['yyyy-MM-dd', 'dd/MM/yyyy'] }
const fechas: Record<TipoVocalcom, Record<string, ReglaFecha>> = {
  chatbot: {
    fecha: { tipo: 'timestamptz', formatos: ['dd/MM/yyyy HH:mm:ss'] },
  },
  ventas: {
    fechaventa: { tipo: 'timestamptz', formatos: ['yyyy-MM-dd HH:mm', ...formatosAnteriores] },
    fechanac: { tipo: 'date', formatos: ['dd/MM/yyyy', 'yyyy-MM-dd'] },
    fecha_stealth: fechaStealth,
    fecha_inicio_stealth: fechaStealth,
  },
  prospectos: {
    fecha_ingreso: fechaProspecto,
    ult_actualizacion: fechaProspecto,
    fecha_llamada: fechaProspecto,
  },
}

const telefonos = new Set(['telefono', 'telefonokiosco', 'nim', 'telporta'])
type Fila = Record<string, string | null>

function encabezado(valor: string) {
  return valor.trim().toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f _.-]/g, '').replace(/^campana/, 'campania')
}

export function normalizarTelefono(original: string) {
  const digitos = original.replace(/\D/g, '')
  return digitos.replace(/^(?:00)?549?(?=\d{10}$)|^0(?=\d{10}$)/, '')
}

function convertirFecha(texto: string, regla: ReglaFecha) {
  // Una fecha civil se valida sin aplicar el huso horario ni convertirla en un instante.
  const zone = regla.tipo === 'date' ? 'UTC' : 'America/Argentina/Buenos_Aires'
  for (const formato of regla.formatos) {
    const fecha = DateTime.fromFormat(texto, formato, { zone, locale: 'en' })
    // La comparación exacta descarta ajustes automáticos, por ejemplo 24:00 del día anterior.
    if (!fecha.isValid || fecha.year < 1 || fecha.toFormat(formato) !== texto) continue
    return regla.tipo === 'date' ? fecha.toISODate() : fecha.toJSDate().toISOString()
  }
  return null
}

function leerFila(tipo: TipoVocalcom, registro: string[], orden: number[]) {
  const fila: Fila = {}
  for (const [i, campo] of columnas[tipo].entries()) {
    const original = registro[orden[i]]
    if (original.includes('\0')) return null
    const valor = original.trim()
    fila[campo] = valor || null
    if (telefonos.has(campo)) {
      fila[campo] = valor ? original : null
      fila[campo + '_normalizado'] = normalizarTelefono(original) || null
    } else if (valor && fechas[tipo][campo]) {
      fila[campo] = convertirFecha(valor, fechas[tipo][campo])
      if (!fila[campo]) return null
    }
  }
  if (tipo === 'chatbot' && (!fila.customerid || !fila.campania || !fila.telefono_normalizado || !fila.fecha)) return null
  const clave = tipo === 'ventas' ? fila.idventa1 : tipo === 'prospectos' ? fila.indice
    : JSON.stringify([fila.customerid, fila.campania, fila.telefono, fila.fecha])
  return clave ? { clave, fila } : null
}

export function validarVocalcom(bytes: ArrayBuffer, tipo: TipoVocalcom = 'chatbot') {
  let registros: string[][]
  try {
    const texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    registros = parse(texto, { delimiter: ';', skip_empty_lines: true, relax_column_count: true })
  } catch {
    throw new Error('CSV inválido. Revisá la codificación UTF-8 y las comillas.')
  }
  const nombres = registros.shift()?.map(encabezado) ?? []
  const campos = columnas[tipo]
  const orden = campos.map(c => nombres.indexOf(encabezado(c)))
  const invalidos = campos.filter((c, i) => orden[i] < 0 || nombres.lastIndexOf(encabezado(c)) !== orden[i])
  if (invalidos.length || (tipo === 'chatbot' && nombres.length !== campos.length)) {
    throw new Error('Revisá los encabezados requeridos (sin repetir): ' + (invalidos.length ? invalidos : campos).join(';'))
  }
  if (!registros.length) throw new Error('El archivo no contiene datos.')

  const unicos = new Map<string, Fila>()
  const errores: number[] = []
  let duplicados = 0
  registros.forEach((registro, i) => {
    const datos = registro.length === nombres.length && leerFila(tipo, registro, orden)
    if (!datos) return errores.push(i + 2)
    const { clave, fila } = datos
    if (unicos.has(clave)) duplicados++
    unicos.set(clave, fila)
  })
  return {
    filas: [...unicos.values()],
    resumen: { leidos: registros.length, validos: unicos.size, duplicados,
      rechazados: errores.length, errores: errores.slice(0, 10) },
  }
}

export function exclusionesConfirmadas(rechazados: number, aceptados: FormDataEntryValue | null) {
  return rechazados === 0 || aceptados === String(rechazados)
}
