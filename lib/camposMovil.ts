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

export const tiposDocumento = ['DNI','CUIT','LC','LE']

// Solo para la carga de ventas. Los documentos históricos tienen otras reglas.
export function validarDocumentoVenta(tipo: unknown, numero: unknown) {
  if (typeof tipo !== 'string' || !tiposDocumento.includes(tipo)) {
    return { ok: false, mensaje: 'Seleccioná un tipo de documento válido.' } as const
  }
  if (typeof numero !== 'string' || !numero) {
    return { ok: false, mensaje: 'Ingresá el número de documento.' } as const
  }
  if (/[^0-9]/.test(numero)) {
    return { ok: false, mensaje: 'Ingresá solo números, sin letras, puntos, guiones ni espacios.' } as const
  }
  if (/^0+$/.test(numero)) {
    return { ok: false, mensaje: 'El documento no puede ser cero ni contener solo ceros.' } as const
  }
  const minimo = tipo === 'CUIT' ? 11 : tipo === 'DNI' ? 7 : 6
  const maximo = tipo === 'CUIT' ? 11 : 8
  if (numero.length < minimo || numero.length > maximo) {
    const longitud = tipo === 'CUIT' ? '11' : tipo === 'DNI' ? '7 u 8' : 'de 6 a 8'
    return { ok: false, mensaje: `Para ${tipo} ingresá ${longitud} dígitos.` } as const
  }
  return { ok: true, tipo, numero } as const
}

export const tiposSim = ['ESIM','SIMCARD']
type PlanSeleccionable = {id:number; producto:string; plan:string; origen:string|null}

export function etiquetaPlanMovil(p:PlanSeleccionable){
 const todo=`${p.producto ?? ''} ${p.plan ?? ''}`.toUpperCase().replace(/\s+/g,' ').trim()
 if(todo.includes('FWA') && todo.includes('5G') && /400\s*G/.test(todo)) return 'FWA 5G 400G'

 const plan=String(p.plan ?? '').toUpperCase().trim()
 const m=plan.match(/(?:^|\D)(2|4|7|10|30|50)\s*(?:GB|GIGAS?|G)\b/)
 return m ? `${m[1]}Gb` : null
}

export function opcionesPlanesMoviles(lista:PlanSeleccionable[]){
 const vistos=new Set<string>()
 const opciones:{value:string;label:string}[]=[]
 for(const p of lista){
  const label=etiquetaPlanMovil(p)
  if(!label || vistos.has(label)) continue
  vistos.add(label)
  opciones.push({value:String(p.id),label})
 }
 const orden=new Map([['2Gb',1],['4Gb',2],['7Gb',3],['10Gb',4],['30Gb',5],['50Gb',6],['FWA 5G 400G',7]])
 return opciones.sort((a,b)=>(orden.get(a.label)??99)-(orden.get(b.label)??99))
}

export function planesBaf<T extends PlanSeleccionable>(lista: T[]) {
  const vistos = new Set<string>()
  return lista.filter(p => {
    if (!p.producto.toUpperCase().includes('INTERNET') && p.origen?.toUpperCase() !== 'BAF') return false
    const clave = [p.plan, p.origen].map(x => String(x ?? '').trim().toUpperCase()).join('|')
    if (vistos.has(clave)) return false
    vistos.add(clave)
    return true
  })
}

export function opcionesPlanVenta(lista: PlanSeleccionable[], tipo: string, compania?: string) {
  if (tipo !== 'BAF') {
    return opcionesPlanesMoviles(lista.filter(p => tipo !== 'PORTA' || origenCompatible(compania,p.origen)))
  }
  // El alta puede añadir TV. Una corrección sólo sustituye planes de Internet.
  return planesBaf(lista.filter(p => p.producto.trim().toUpperCase() !== 'CLARO TV' && p.plan.trim()))
    .map(p => ({value:String(p.id), label:[p.plan,p.origen].filter(Boolean).join(' · ')}))
}
