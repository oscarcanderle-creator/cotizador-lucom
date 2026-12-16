type Estado = { nombre?: string | null; codigo?: string | null }
const normalizar = (valor: unknown) => String(valor ?? '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').trim().toUpperCase().replace(/[_\s]+/g, ' ')

export function ventaValidada(estado?: Estado | null) {
  return [estado?.codigo, estado?.nombre].some(v =>
    ['VENTA VALIDADA', 'VALIDACION', 'VALIDADO'].includes(normalizar(v)))
}

export function pinCerrado(...estados: (Estado | null | undefined)[]) {
  return estados.some(e => [e?.codigo, e?.nombre].some(v =>
    ['ACTIVA NRO PORTADO', 'LINEA NUEVA ACTIVA', 'CANCELADA', 'CANCELADO',
      'RECHAZADA', 'RECHAZADO', 'RECHAZADO PORTA'].includes(normalizar(v))))
}

type Datos = Record<string, unknown>
const valor = (v: unknown) => String(v ?? '').trim()

// Comparar únicamente entradas de gestión, nunca metadatos de asignación o fechas derivadas.
export function movimientoBboo(datos: Datos, anterior: Datos | null) {
  const campos = ['sim', 'plan_cargado', 'sds', 'documentacion_dni', 'estado_bboo_id',
    'medio_despacho_chip_id', 'numero_seguimiento', 'observaciones_gestion', 'legajo_enviado']
  if (campos.some(c => c in datos && (c === 'legajo_enviado'
    ? datos[c] === true && anterior?.[c] !== true
    : valor(datos[c]) !== valor(anterior?.[c])))) return 'gestion'
  return 'pin_lnva_nro' in datos && valor(datos.pin_lnva_nro) !== valor(anterior?.pin_lnva_nro)
    ? 'pin' : 'ninguno'
}
