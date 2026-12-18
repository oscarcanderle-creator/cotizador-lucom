// Solo etiquetas conocidas. Nunca registrar URL, filtros, cabeceras ni respuestas.
const recursos = new Set(`
  operaciones_esim_entregadas lote_despacho_gestiones evidencias_entrega clientes domicilios operaciones_baf operaciones_porta
  user profiles operaciones consultas gestion_ventas_busqueda_v8 gestion_ventas_busqueda_v9 gestion_ventas_opciones_v1
  vistas_gestion_ventas bandejas_gestion_ventas gestion_ventas_relaciones_v1 gestion_ventas_ultima_gestion_v1 tipos_consulta estados_consulta
  operacion_productos operacion_producto_baf operacion_producto_movil operacion_contexto_comercial
  gestion_producto_baf gestion_producto_movil obtener_bloqueo_gestion
  evaluar_habilitacion_producto_movil evaluar_habilitaciones_productos_moviles
  estados_baf estados_porta estados_bboo catalogo_planes_porta medios_despacho_chip entidades_claro
  gestiones_entrega estados_entrega historial_producto solicitudes_correccion_venta
  historial_correcciones_venta documentos_producto_movil productos
  transferencias_gestion_producto transferencias_bboo_producto
`.trim().split(/\s+/))

// Sin métricas, conservar el transporte y las promesas originales.
const sinMedicion = {
  fetch: undefined,
  tramo<T>(_nombre: string, tarea: PromiseLike<T>): Promise<T> { return Promise.resolve(tarea) },
  hito(_nombre: string) {},
  finalizar() {},
}

export function perfGestion(origen: 'listado' | 'ficha' | 'correcciones' | 'dni') {
  if (process.env.PGL_PERF_GESTION !== '1') return sinMedicion
  const inicio = performance.now()
  const llamadas: { recurso: string; inicio_ms: number; hasta_cabeceras_ms: number }[] = []
  const duraciones_ms: Record<string, number> = {}
  const hitos_ms: Record<string, number> = {}
  const transcurrido = () => Math.round(performance.now() - inicio)

  const medir: typeof fetch = async (input, init) => {
    const desde = performance.now()
    try {
      return await fetch(input, init)
    } finally {
      const ruta = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const nombre = ruta.split(/[?#]/, 1)[0].split('/').pop() ?? ''
      llamadas.push({
        recurso: recursos.has(nombre) ? nombre : 'otra',
        inicio_ms: Math.round(desde - inicio),
        hasta_cabeceras_ms: Math.round(performance.now() - desde),
      })
    }
  }

  return {
    fetch: medir,
    async tramo<T>(nombre: string, tarea: PromiseLike<T>): Promise<T> {
      const desde = performance.now()
      try {
        return await tarea
      } finally {
        duraciones_ms[nombre] = Math.round(performance.now() - desde)
      }
    },
    hito(nombre: string) {
      hitos_ms[nombre] = transcurrido()
    },
    finalizar() {
      console.info('[PGL PERF GestionVentas]', JSON.stringify({
        origen, total_ms: transcurrido(), hitos_ms, duraciones_ms, solicitudes_supabase: llamadas.length, llamadas,
      }))
    },
  }
}
