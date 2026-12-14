import { parse } from 'csv-parse/sync'
import { DateTime } from 'luxon'

const columnas = ['fecha', 'customerid', 'entidadnombre', 'campania', 'telefono',
  'clicktowhatsapp', 'ventachatbot', 'ventavendedores']

export function normalizarTelefono(original: string) {
  const digitos = original.replace(/\D/g, '')
  return digitos.replace(/^(?:00)?549?(?=\d{10}$)|^0(?=\d{10}$)/, '')
}

function leerFila(fila: string[]) {
  const [texto, customerid, entidad, campania, , click, bot, vendedores] = fila.map(v => v.trim())
  const telefono = fila[4]
  const telefono_normalizado = normalizarTelefono(telefono)
  if (!customerid || !campania || !telefono_normalizado || fila.some(v => v.includes('\0'))) return null

  const formato = 'dd/MM/yyyy HH:mm:ss'
  const fecha = DateTime.fromFormat(texto, formato, { zone: 'America/Argentina/Buenos_Aires', locale: 'en' })
  if (!fecha.isValid || fecha.toFormat(formato) !== texto) return null
  return {
    fecha: fecha.toJSDate().toISOString(), customerid, campania, telefono, telefono_normalizado,
    entidadnombre: entidad || null, clicktowhatsapp: click || null,
    ventachatbot: bot || null, ventavendedores: vendedores || null,
  }
}

export function validarVocalcom(bytes: ArrayBuffer) {
  let registros: string[][]
  try {
    const texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    registros = parse(texto, { delimiter: ';', skip_empty_lines: true, relax_column_count: true })
  } catch {
    throw new Error('CSV inválido. Revisá la codificación UTF-8 y las comillas.')
  }
  const nombres = registros.shift()?.map(v => v.trim().toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f _]/g, '').replace('campana', 'campania')) ?? []
  const orden = columnas.map(c => nombres.indexOf(c))
  if (nombres.length !== columnas.length || orden.includes(-1)) {
    throw new Error('Se esperan estos ocho encabezados separados por punto y coma: ' + columnas.join(';'))
  }
  if (!registros.length) throw new Error('El archivo no contiene datos.')

  const unicos = new Map<string, NonNullable<ReturnType<typeof leerFila>>>()
  const errores: number[] = []
  let duplicados = 0
  registros.forEach((registro, i) => {
    const fila = registro.length === columnas.length && leerFila(orden.map(j => registro[j]))
    if (!fila) return errores.push(i + 2)
    const clave = JSON.stringify([fila.customerid, fila.campania, fila.telefono, fila.fecha])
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
