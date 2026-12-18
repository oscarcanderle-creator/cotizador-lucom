import { perfGestion } from '@/lib/perfGestion'
import { catalogoCorreccion } from '@/lib/validarEdicionMovil'
import { esPlanFwa, opcionesPlanVenta, opcionesPorta, tiposDocumento, tiposSim } from '@/lib/camposMovil'
import { enviarCorreccion } from '@/lib/rpcCorreccionVenta'
import { NextRequest, NextResponse } from "next/server"
import { createClient } from "../../../utils/supabase/server"
import { createAdminClient } from "../../../utils/supabase/admin"

function normalizar(v: unknown) {
  return String(v ?? "").trim().toUpperCase()
}

async function contexto(detalle: boolean, operacionId: string, fetchMedido?: typeof fetch) {
  const supabase = await createClient(fetchMedido)
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { error: NextResponse.json({ error: "Sesión no válida." }, { status: 401 }) }

  const { data: profile } = await supabase
    .from("profiles")
    .select("nombre, vendedor, rol, activo, puede_gestionar_ventas")
    .eq("id", user.id)
    .single()

  if (!profile?.activo) return { error: NextResponse.json({ error: "Usuario no habilitado." }, { status: 403 }) }

  const admin = createAdminClient(fetchMedido)
  const operaciones = admin.from("operaciones")
  const consulta = detalle
    ? operaciones.select(`
        id_operacion, usuario_id, origen_dato,
        cliente:clientes (
          tipo_documento, dni, nombre, apellido, fecha_nacimiento,
          email, telefono, telefono_alternativo
        ),
        domicilio:domicilios (
          calle_nro, piso, dpto, entre_calles, barrio, localidad,
          coordenadas, datos_extras
        )
      `)
    : operaciones.select("id_operacion, usuario_id")
  const { data: operacion, error: errorOperacion } = await consulta
    .eq("id_operacion", operacionId)
    .maybeSingle()

  if (detalle && errorOperacion) throw errorOperacion
  if (!operacion) return { error: NextResponse.json({ error: "Venta no encontrada." }, { status: 404 }) }

  const esGestor =
    profile.rol === "ADMIN" ||
    profile.rol === "SUPERVISOR" ||
    profile.rol === "BBOO" ||
    (profile.rol === "VENDEDOR" && profile.puede_gestionar_ventas === true)

  const esPropia = operacion.usuario_id === user.id
  if (!esGestor && !esPropia) return { error: NextResponse.json({ error: "No tenés acceso a esta venta." }, { status: 403 }) }

  return { user, profile, admin, operacion, esGestor, esPropia }
}

async function tieneEstadoFinal(admin: any, operacionId: string) {
  const { data: productos, error } = await admin
    .from("operacion_productos")
    .select("id, tipo_producto")
    .eq("operacion_id", operacionId)
    .eq("activo", true)

  if (error) throw error

  return estadoFinalProductos(admin, productos ?? [])
}

async function estadoFinalProductos(admin: any, productos: any[]) {
  const ids = (productos).map((p: any) => Number(p.id)).filter(Boolean)
  if (!ids.length) return false

  const [gb, gm, eb, ep] = await Promise.all([
    admin.from("gestion_producto_baf").select("producto_operacion_id, estado_baf_id").in("producto_operacion_id", ids),
    admin.from("gestion_producto_movil").select("producto_operacion_id, estado_porta_id").in("producto_operacion_id", ids),
    admin.from("estados_baf").select("id, codigo, nombre"),
    admin.from("estados_porta").select("id, codigo, nombre"),
  ])

  if (gb.error) throw gb.error
  if (gm.error) throw gm.error
  if (eb.error) throw eb.error
  if (ep.error) throw ep.error

  const mapaBaf = new Map((eb.data ?? []).map((e: any) => [Number(e.id), normalizar(e.codigo || e.nombre)]))
  const mapaPorta = new Map((ep.data ?? []).map((e: any) => [Number(e.id), normalizar(e.codigo || e.nombre)]))
  const gestionBaf = new Map((gb.data ?? []).map((g: any) => [Number(g.producto_operacion_id), g]))
  const gestionMovil = new Map((gm.data ?? []).map((g: any) => [Number(g.producto_operacion_id), g]))

  for (const p of productos ?? []) {
    const id = Number(p.id)
    const tipo = normalizar(p.tipo_producto)

    if (tipo === "BAF") {
      const estado = mapaBaf.get(Number((gestionBaf.get(id) as any)?.estado_baf_id))
      if (estado === "CARGADO") return true
    }

    if (tipo === "PORTA") {
      const estado = mapaPorta.get(Number((gestionMovil.get(id) as any)?.estado_porta_id))
      if (estado === "VALIDADO" || estado === "ACTIVA NRO PORTADO") return true
    }

    if (tipo === "LINEA_NUEVA") {
      const estado = mapaPorta.get(Number((gestionMovil.get(id) as any)?.estado_porta_id))
      if (estado === "LINEA NUEVA ACTIVA") return true
    }
  }

  return false
}

async function leerProductos(admin: any, operacionId: string) {
    const { data: productosDetalle, error: productosDetalleError } = await admin
      .from("operacion_productos")
      .select(`
        id, tipo_producto, orden, producto_id, producto_snapshot, origen_snapshot, plan_snapshot,
        baf:operacion_producto_baf (
          modalidad_plan, tv, cantidad_decos, horario_contacto
        ),
        movil:operacion_producto_movil (
          producto_operacion_id, es_fwa, numero_linea, nim, compania_actual, modalidad_actual, tipo_sim
        )
      `)
      .eq("operacion_id", operacionId)
      .eq("activo", true)
      .order("orden", { ascending: true })

    if (productosDetalleError) throw productosDetalleError

    return productosDetalle ?? []
}

async function planesSolicitud(admin: any, productos: any[], consultar = true) {
    const planes = new Map<string,{actual:string; valores:string[]}>()
    if (!consultar) return {productosDetalle:productos, planes}
    const movil = productos.flatMap((p:any) => p.movil ?? [])
    const {catalogo, opciones} = await catalogoCorreccion(admin, productos, movil)
    for (const p of productos) {
      const tipo = normalizar(p.tipo_producto)
      if (!['BAF','PORTA','LINEA_NUEVA','FWA'].includes(tipo)) continue
      const detalle = movil.find((m:any)=>m.producto_operacion_id===p.id)
      if (tipo==='BAF' ? !(Array.isArray(p.baf) ? p.baf.length : p.baf) : !detalle) continue
      const lista = tipo==='BAF' ? catalogo : catalogo.filter((c:any)=>opciones[p.id]?.ids.includes(Number(c.id)))
      const origenes = tipo==='PORTA' ? opcionesPorta.compania_actual : ['']
      const valores = origenes.flatMap(origen=>opcionesPlanVenta(lista,tipo,origen))
        .filter(o=>o.value!==String(p.producto_id))
        .map(o=>{
          const c=lista.find((x:any)=>String(x.id)===o.value)
          return [o.value,c.plan,c.origen].filter(Boolean).join(' · ')
        })
      planes.set(`producto.${p.id}.plan_snapshot`,{
        actual:[p.producto_id,p.plan_snapshot,tipo==='PORTA' ? detalle.compania_actual : null].filter(Boolean).join(' · '),
        valores
      })
    }
    return {productosDetalle:productos, planes}
}

export async function GET(req: NextRequest) {
  const perf = perfGestion('correcciones')
  try {
    return await consultar(req, perf.fetch)
  } finally {
    perf.finalizar()
  }
}

async function consultar(req: NextRequest, fetchMedido?: typeof fetch) {
  try {
    const operacionId = String(req.nextUrl.searchParams.get("operacion_id") ?? "").trim()
    if (!operacionId) return NextResponse.json({ error: "Falta la operación." }, { status: 400 })

    const ctx: any = await contexto(true, operacionId, fetchMedido)
    if (ctx.error) return ctx.error

    // Solo después de comprobar acceso a la operación.
    const [solicitudesResult, historialResult, productos] = await Promise.all([
      ctx.admin.from("solicitudes_correccion_venta").select("*")
        .eq("operacion_id", operacionId).order("created_at", { ascending: false }),
      ctx.admin.from("historial_correcciones_venta").select("*")
        .eq("operacion_id", operacionId).order("created_at", { ascending: false }),
      leerProductos(ctx.admin, operacionId),
    ])
    const { data: solicitudes, error } = solicitudesResult
    const { data: historial, error: historialError } = historialResult
    if (error) throw error

    const pendiente = (solicitudes ?? []).some((s: any) => s.estado === "PENDIENTE")
    let puedeSolicitar = false
    let motivoBloqueo: string | null = null

    if (!ctx.esGestor) {
      const final = await estadoFinalProductos(ctx.admin, productos)
      if (final) motivoBloqueo = "Esta venta ya alcanzó un estado final y ya no admite nuevas solicitudes de corrección."
      else if (pendiente) motivoBloqueo = "Ya existe una solicitud de corrección pendiente."
      else puedeSolicitar = true
    }

    const opDetalle = ctx.operacion
    const necesitaPlanes = puedeSolicitar || solicitudes?.some((s:any) =>
      s.estado === "PENDIENTE" && s.campo_referido?.endsWith(".plan_snapshot"))
    const { productosDetalle, planes } = await planesSolicitud(ctx.admin, productos, Boolean(necesitaPlanes))
    const campos: Array<{ clave: string; etiqueta: string; valor_actual: string; opciones?: string[] }> = []
    const agregar = (clave: string, etiqueta: string, valor: unknown, opciones?: string[]) => {
      if ((clave.startsWith("cliente.") && !cliente) || (clave.startsWith("domicilio.") && !domicilio)) return
      campos.push({ clave, etiqueta, opciones, valor_actual: valor == null ? "" : String(valor) })
    }

    const od: any = opDetalle
    const cliente: any = Array.isArray(od?.cliente) ? od.cliente[0] : od?.cliente
    const domicilio: any = Array.isArray(od?.domicilio) ? od.domicilio[0] : od?.domicilio

    agregar("cliente.tipo_documento", "Cliente — Tipo de documento", cliente?.tipo_documento, tiposDocumento)
    agregar("cliente.dni", "Cliente — DNI", cliente?.dni)
    agregar("cliente.nombre", "Cliente — Nombre", cliente?.nombre)
    agregar("cliente.apellido", "Cliente — Apellido", cliente?.apellido)
    agregar("cliente.fecha_nacimiento", "Cliente — Fecha de nacimiento", cliente?.fecha_nacimiento)
    agregar("cliente.email", "Cliente — Correo electrónico", cliente?.email)
    agregar("cliente.telefono", "Cliente — Teléfono", cliente?.telefono)
    agregar("cliente.telefono_alternativo", "Cliente — Teléfono alternativo", cliente?.telefono_alternativo)
    agregar("domicilio.calle_nro", "Domicilio — Calle / número", domicilio?.calle_nro)
    agregar("domicilio.piso", "Domicilio — Piso", domicilio?.piso)
    agregar("domicilio.dpto", "Domicilio — Departamento", domicilio?.dpto)
    agregar("domicilio.entre_calles", "Domicilio — Entre calles", domicilio?.entre_calles)
    agregar("domicilio.barrio", "Domicilio — Barrio", domicilio?.barrio)
    agregar("domicilio.localidad", "Domicilio — Localidad", domicilio?.localidad)
    agregar("domicilio.coordenadas", "Domicilio — Coordenadas", domicilio?.coordenadas)
    agregar("domicilio.datos_extras", "Domicilio — Datos adicionales", domicilio?.datos_extras)
    agregar("operacion.origen_dato", "Operación — Origen del dato", od?.origen_dato)

    for (const prod of productosDetalle ?? []) {
      const x: any = prod
      const tipo = normalizar(x.tipo_producto)
      const nro = Number(x.orden) || 1
      const prefijo =
        tipo === "BAF" ? `Internet #${nro}` :
        tipo === "PORTA" ? `Portabilidad #${nro}` : `Línea Nueva #${nro}`

      const clavePlan = `producto.${x.id}.plan_snapshot`
      const plan = planes.get(clavePlan)
      if (plan?.valores.length || (plan && pendiente))
        agregar(clavePlan, `${prefijo} — Plan contratado${tipo==="PORTA" ? " y compañía" : ""}`, plan.actual, plan.valores)

      if (tipo === "BAF") {
        const b: any = Array.isArray(x.baf) ? x.baf[0] : x.baf
        if (!b) continue
        agregar(`baf.${x.id}.modalidad_plan`, `${prefijo} — Modalidad`, b?.modalidad_plan)
        agregar(`baf.${x.id}.tv`, `${prefijo} — TV`, b?.tv)
        agregar(`baf.${x.id}.cantidad_decos`, `${prefijo} — Cantidad de decos`, b?.cantidad_decos)
        agregar(`baf.${x.id}.horario_contacto`, `${prefijo} — Horario de contacto`, b?.horario_contacto)
      }

      if (tipo === "PORTA" || tipo === "LINEA_NUEVA" || tipo === "FWA") {
        const m: any = Array.isArray(x.movil) ? x.movil[0] : x.movil
        if (!m) continue
        agregar(`movil.${x.id}.numero_linea`, `${prefijo} — Número de línea`, m?.numero_linea)
        agregar(`movil.${x.id}.nim`, `${prefijo} — NIM`, m?.nim)
        if (tipo === "PORTA") {
          agregar(`movil.${x.id}.compania_actual`, `${prefijo} — Compañía actual`, m?.compania_actual, opcionesPorta.compania_actual)
          agregar(`movil.${x.id}.modalidad_actual`, `${prefijo} — PRE / POS`, m?.modalidad_actual, opcionesPorta.modalidad_actual)
        }
        agregar(`movil.${x.id}.tipo_sim`, `${prefijo} — Tipo SIM`, m?.tipo_sim, m?.es_fwa || tipo==="FWA" || esPlanFwa(x.producto_snapshot,x.plan_snapshot) ? ["SIMCARD"] : tiposSim)
      }
    }

    if (historialError) throw historialError

    return NextResponse.json({
      solicitudes: solicitudes ?? [],
      puede_solicitar: puedeSolicitar,
      es_gestor: ctx.esGestor,
      motivo_bloqueo: motivoBloqueo,
      campos,
      historial: historial ?? [],
    })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "No se pudieron consultar las correcciones." }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json()
    const operacionId = String(body?.operacion_id ?? "").trim()
    const solicitudId = Number(body?.solicitud_id)
    const accion = String(body?.accion ?? "").trim().toUpperCase()
    const motivo = String(body?.motivo ?? "").trim()
    if (!operacionId || !solicitudId || !["RESOLVER", "RECHAZAR"].includes(accion))
      return NextResponse.json({ error: "Solicitud o acción inválida." }, { status: 400 })

    return await enviarCorreccion(await createClient(), 'resolver_correccion_venta', {
      p_operacion_id: operacionId, p_clave: body.clave, p_solicitud_id: solicitudId,
      p_datos: { accion, motivo, valor_nuevo: body.valor_nuevo ?? null },
    })
  } catch {
    return NextResponse.json({ error: "No se pudo confirmar la resolución." }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const operacionId = String(body?.operacion_id ?? "").trim()
    const campo = String(body?.campo_referido ?? "").trim()
    const valorActual = String(body?.valor_actual ?? "").trim()
    const valorSugerido = String(body?.valor_sugerido ?? "").trim()
    const observacion = String(body?.observacion ?? "").trim()

    if (!operacionId || !campo || !valorSugerido) {
      return NextResponse.json({ error: "Completá el campo a corregir y el valor correcto." }, { status: 400 })
    }

    const ctx: any = await contexto(false, operacionId)
    if (ctx.error) return ctx.error

    if (ctx.esGestor) {
      return NextResponse.json({ error: "Los usuarios con edición habilitada deben corregir la venta directamente." }, { status: 403 })
    }

    if (!ctx.esPropia) return NextResponse.json({ error: "Solo podés solicitar correcciones de tus ventas." }, { status: 403 })

    if (await tieneEstadoFinal(ctx.admin, operacionId)) {
      return NextResponse.json({ error: "La venta ya alcanzó un estado final y no admite nuevas solicitudes." }, { status: 409 })
    }

    const { data: yaPendiente, error: errorPendiente } = await ctx.admin
      .from("solicitudes_correccion_venta")
      .select("id")
      .eq("operacion_id", operacionId)
      .eq("estado", "PENDIENTE")
      .limit(1)

    if (errorPendiente) throw errorPendiente
    if ((yaPendiente ?? []).length) {
      return NextResponse.json({ error: "Ya existe una solicitud pendiente para esta venta." }, { status: 409 })
    }

    if (campo.startsWith("producto.")) {
      const {planes} = await planesSolicitud(ctx.admin, await leerProductos(ctx.admin, operacionId))
      const plan = planes.get(campo)
      if (!plan || plan.actual !== valorActual || !plan.valores.includes(valorSugerido))
        return NextResponse.json({error:"El plan cambió o no es compatible. Actualizá la ficha."},{status:409})
    }

    const nombre = String(ctx.profile?.vendedor ?? "").trim() || String(ctx.profile?.nombre ?? "").trim() || ctx.user.email || "Vendedor"

    const { error } = await ctx.admin.from("solicitudes_correccion_venta").insert({
      operacion_id: operacionId,
      solicitado_por: ctx.user.id,
      solicitado_por_nombre: nombre,
      estado: "PENDIENTE",
      campo_referido: campo,
      valor_actual: valorActual || null,
      valor_sugerido: valorSugerido,
      observacion: observacion || null,
    })

    if (error) throw error
    return NextResponse.json({ ok: true })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "No se pudo crear la solicitud." }, { status: 500 })
  }
}
