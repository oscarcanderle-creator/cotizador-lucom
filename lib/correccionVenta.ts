type Fila = Record<string, any>
const texto = (valor: unknown) => String(valor ?? '').trim()

function diferencias(original: Fila, editado: Fila) {
  return Object.fromEntries(Object.entries(editado ?? {}).filter(([campo, valor]) =>
    !original || texto(original[campo]) !== texto(valor)))
}

function detalle(datos: Fila, producto: Fila) {
  const lista = producto.tipo_producto === 'BAF' ? datos.baf : datos.movil
  return lista.find((d: Fila) => Number(d.producto_operacion_id) === Number(producto.id)) ?? {}
}

function valoresPrevios(base: Fila, cambios: Fila) {
  return Object.fromEntries(Object.keys(cambios).map(campo => [campo, base[campo] ?? null]))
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
    const plan = producto_id ? base.catalogo.find((x: Fila) => Number(x.id) === Number(producto_id)) : undefined
    const oferta = plan && {id:plan.id, producto:plan.producto, origen:plan.origen, plan:plan.plan,
      negocio:plan.negocio, catalogo_plan_id:plan.catalogo_plan_id}
    return [{ id: p.id, producto_id, oferta, contratado: previo.producto_id ?? null,
      detalle: cambios, esperados: valoresPrevios(detalle(base,p), cambios) }]
  })
  return productos.length || Object.keys(cliente).length || Object.keys(domicilio).length
    ? { cliente, domicilio, productos, esperados: {
        cliente: { id: base.cliente?.id, ...valoresPrevios(base.cliente,cliente) },
        domicilio: { id: base.domicilio?.id, ...valoresPrevios(base.domicilio,domicilio) },
      } } : null
}

export function verificarGuardado(cambios: NonNullable<ReturnType<typeof cambiosVenta>>, ficha: Fila) {
  const coincide = (fila: Fila, valores: Fila) => !Object.keys(diferencias(fila, valores)).length
  return coincide(ficha.cliente, cambios.cliente) && coincide(ficha.domicilio, cambios.domicilio) &&
    cambios.productos.every((x: Fila) => {
      const producto = ficha.productos.find((p: Fila) => p.id === x.id)
      return producto && (!x.producto_id || (
        Number(producto.producto_id) === Number(x.producto_id) && x.oferta &&
        producto.plan_snapshot === x.oferta.plan && producto.producto_snapshot === x.oferta.producto &&
        (producto.origen_snapshot ?? null) === (x.oferta.origen ?? null)
      )) &&
        coincide(detalle(ficha, producto), x.detalle)
    })
}

// Reutilizar la clave tras una respuesta perdida, nunca para otra edición.
export function claveCorreccion(ref: {current: {datos:string; clave:string} | null}, contenido: unknown) {
  const datos = JSON.stringify(contenido)
  if (ref.current?.datos !== datos) ref.current = {datos, clave: crypto.randomUUID()}
  return ref.current.clave
}
