type Fila = Record<string, any>
const texto = (valor: unknown) => String(valor ?? '').trim()

function diferencias(original: Fila, editado: Fila) {
  return Object.fromEntries(Object.entries(editado).filter(([campo, valor]) =>
    texto(original[campo]) !== texto(valor)))
}

function detalle(datos: Fila, producto: Fila) {
  const lista = producto.tipo_producto === 'BAF' ? datos.baf : datos.movil
  return lista.find((d: Fila) => Number(d.producto_operacion_id) === Number(producto.id)) ?? {}
}

// Enviar exclusivamente lo editado para evitar normalizar valores históricos ajenos.
export function cambiosVenta(base: Fila, datos: Fila) {
  const cliente = diferencias(base.cliente, datos.cliente)
  const domicilio = diferencias(base.domicilio, datos.domicilio)
  const productos = datos.productos.flatMap((p: Fila) => {
    const previo = base.productos.find((x: Fila) => x.id === p.id)
    const producto_id = Number(previo.producto_id) === Number(p.producto_id) ? undefined : p.producto_id
    const cambios = diferencias(detalle(base, p), detalle(datos, p))
    if (!producto_id && !Object.keys(cambios).length) return []
    return [{ id: p.id, producto_id, detalle: cambios }]
  })
  return productos.length || Object.keys(cliente).length || Object.keys(domicilio).length
    ? { cliente, domicilio, productos } : null
}

export function verificarGuardado(cambios: NonNullable<ReturnType<typeof cambiosVenta>>, ficha: Fila) {
  const coincide = (fila: Fila, valores: Fila) => !Object.keys(diferencias(fila, valores)).length
  return coincide(ficha.cliente, cambios.cliente) && coincide(ficha.domicilio, cambios.domicilio) &&
    cambios.productos.every((x: Fila) => {
      const producto = ficha.productos.find((p: Fila) => p.id === x.id)
      return producto && (!x.producto_id || Number(producto.producto_id) === Number(x.producto_id)) &&
        coincide(detalle(ficha, producto), x.detalle)
    })
}
