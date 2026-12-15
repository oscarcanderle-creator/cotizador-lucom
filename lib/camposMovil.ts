export const opcionesPorta = {
  compania_actual: ['PERSONAL', 'MOVISTAR', 'TUENTI'],
  modalidad_actual: ['POS', 'PRE'],
}

export const lineaNueva = { compania_actual: 'CLARO', modalidad_actual: 'POS' } as const
type Campo = keyof typeof opcionesPorta

export function esCampoMovil(campo: string): campo is Campo {
  return campo === 'compania_actual' || campo === 'modalidad_actual'
}

export function origenCompatible(compania: unknown, origen: unknown) {
  const normalizar = (valor: unknown) => String(valor ?? '').trim().toUpperCase()
  return !!normalizar(origen) && normalizar(compania) === normalizar(origen)
}

// Comparar con la fila persistida antes de recortar o convertir valores históricos.
export function validarCamposMovil(
  tipo: string, anterior: Partial<Record<Campo, unknown>>, cambios: Partial<Record<Campo, unknown>>,
  origen: unknown, cambiaProducto = false
): string | null {
  for (const campo of Object.keys(opcionesPorta) as Campo[]) {
    if (!Object.prototype.hasOwnProperty.call(cambios, campo)) continue
    const valor = cambios[campo]
    if (tipo === 'LINEA_NUEVA') {
      if (valor !== lineaNueva[campo]) return 'Línea Nueva tiene compañía CLARO y PRE / POS fijo en POS.'
    } else if (tipo !== 'PORTA' || (valor !== anterior[campo] &&
      (typeof valor !== 'string' || !opcionesPorta[campo].includes(valor)))) {
      return campo === 'compania_actual' ? 'Compañía actual inválida.' : 'PRE / POS inválido.'
    }
  }
  const compania = 'compania_actual' in cambios ? cambios.compania_actual : anterior.compania_actual
  if (tipo === 'PORTA' && (cambiaProducto || compania !== anterior.compania_actual) &&
      !origenCompatible(compania, origen)) {
    return 'La compañía no coincide con el origen del producto. Elegí un plan compatible o conservá la compañía anterior.'
  }
  return null
}

export function esPlanFwa(producto: unknown, plan: unknown) {
  const texto = `${producto ?? ''} ${plan ?? ''}`.toUpperCase()
  return texto.includes('FWA') && texto.includes('5G') && texto.includes('400')
}
