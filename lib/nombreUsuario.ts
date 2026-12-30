export function nombreUsuario(valor: string | null | undefined) {
  return (valor ?? '').normalize('NFC').trim().replace(/\s+/gu, ' ')
    .toLocaleLowerCase('es-AR')
    .replace(/(^|[ .’'-])\p{L}/gu, inicio => inicio.toLocaleUpperCase('es-AR'))
}

export function cambiosDeNombre(usuarios: {id: string; nombre: string | null}[]) {
  return usuarios.flatMap(({id, nombre}) => {
    const nuevo = nombreUsuario(nombre)
    return nombre && nuevo && nombre !== nuevo ? [{id, anterior: nombre, nuevo}] : []
  })
}
