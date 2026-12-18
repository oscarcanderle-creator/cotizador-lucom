export const camposBusqueda = {
  id: 'ID Operación',
  dni: 'DNI / CUIT',
  nombre: 'Apellido y nombre',
  telefono: 'Teléfono de contacto',
  linea: 'Número de línea / NIM',
  sds: 'SDS',
  ot: 'Orden de Trabajo',
  domicilio: 'Domicilio',
  ge: 'Código de gestión logística',
  general: 'Búsqueda general',
}

export type CampoBusqueda = keyof typeof camposBusqueda

export function esCampoBusqueda(valor: unknown): valor is CampoBusqueda {
  return typeof valor === 'string' && Object.hasOwn(camposBusqueda, valor)
}

export function modoInicial(campo: CampoBusqueda) {
  return ['id', 'sds', 'ot', 'ge'].includes(campo) ? 'exacta' : 'contiene'
}
