import { catalogoCorreccion } from '@/lib/validarEdicionMovil'
import { enviarCorreccion } from '@/lib/rpcCorreccionVenta'
import { NextResponse } from 'next/server'
import { createAdminClient } from '../../../../utils/supabase/admin'
import { createClient } from '../../../../utils/supabase/server'

export const runtime = 'nodejs'

const txt = (v: unknown) => String(v ?? '').trim()
const norm = (v: unknown) => txt(v).toUpperCase()
async function contexto(body: any) {
  const supabase = await createClient()
  const admin = createAdminClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: NextResponse.json({ error: 'Sesión no válida.' }, { status: 401 }) }

  const operacionId = txt(body?.operacion_id)
  const token = txt(body?.sesion_token)
  if (!operacionId || !token)
    return { error: NextResponse.json({ error: 'Falta la sesión de Gestión.' }, { status: 400 }) }

  const [{ data: profile }, { data: operacion, error: opError }, bloqueo] = await Promise.all([
    admin.from('profiles').select('rol,activo,puede_gestionar_ventas,nombre,vendedor').eq('id', user.id).maybeSingle(),
    admin.from('operaciones').select('id_operacion,cliente_id,domicilio_id').eq('id_operacion', operacionId).maybeSingle(),
    supabase.rpc('validar_bloqueo_gestion', {
      p_tipo_recurso: 'VENTA',
      p_recurso_clave: operacionId,
      p_sesion_token: token,
    }),
  ])

  const esSupervisorOAdmin = ['ADMIN', 'SUPERVISOR'].includes(String(profile?.rol ?? ''))
  const esVendedorGestor = profile?.rol === 'VENDEDOR' && profile.puede_gestionar_ventas === true
  if (!profile?.activo || (!esSupervisorOAdmin && !esVendedorGestor))
    return { error: NextResponse.json({ error: 'No tenés permiso para editar los datos originales.' }, { status: 403 }) }
  if (opError || !operacion)
    return { error: NextResponse.json({ error: opError?.message || 'Venta no encontrada.' }, { status: 404 }) }
  if (bloqueo.error || bloqueo.data !== true)
    return { error: NextResponse.json({ error: 'Ya no poseés el bloqueo de Gestión de esta venta.' }, { status: 409 }) }

  const { data: productos, error: pe } = await admin
    .from('operacion_productos')
    .select('id,tipo_producto,producto_id,origen_snapshot,producto_snapshot,plan_snapshot')
    .eq('operacion_id', operacionId)
    .eq('activo', true)
  if (pe) throw pe

  const ids = (productos ?? []).map((p: any) => Number(p.id)).filter(Boolean)
  if (ids.length && !esSupervisorOAdmin) {
    const [{ data: gm, error: ge }, { data: estados, error: ee }] = await Promise.all([
      admin.from('gestion_producto_movil').select('producto_operacion_id,estado_porta_id').in('producto_operacion_id', ids),
      admin.from('estados_porta').select('id,nombre,codigo'),
    ])
    if (ge) throw ge
    if (ee) throw ee
    const mapa = new Map((estados ?? []).map((e: any) => [Number(e.id), norm(e.nombre || e.codigo)]))
    if ((gm ?? []).some((g: any) => mapa.get(Number(g.estado_porta_id)) === 'VENTA VALIDADA'))
      return { error: NextResponse.json({ error: 'La venta ya alcanzó Estado Vendedor = Venta Validada. La carga original está bloqueada.' }, { status: 409 }) }
  }

  return { supabase, admin, user, profile, operacion, productos: productos ?? [] }
}

export async function GET(request: Request) {
  try {
    const u = new URL(request.url)
    const body = {
      operacion_id: u.searchParams.get('operacion_id'),
      sesion_token: u.searchParams.get('sesion_token'),
    }
    const c: any = await contexto(body)
    if (c.error) return c.error
    const ids = c.productos.map((p: any) => Number(p.id))

    const [cliente, domicilio, productos, baf, movil] = await Promise.all([
      c.operacion.cliente_id == null ? {data:null} : c.admin.from('clientes').select('*').eq('id', c.operacion.cliente_id).maybeSingle(),
      c.operacion.domicilio_id == null ? {data:null} : c.admin.from('domicilios').select('*').eq('id', c.operacion.domicilio_id).maybeSingle(),
      c.admin.from('operacion_productos').select('*').eq('operacion_id', body.operacion_id).eq('activo', true).order('orden'),
      ids.length ? c.admin.from('operacion_producto_baf').select('*').in('producto_operacion_id', ids) : Promise.resolve({ data: [], error: null }),
      ids.length ? c.admin.from('operacion_producto_movil').select('*').in('producto_operacion_id', ids) : Promise.resolve({ data: [], error: null }),
    ])
    for (const r of [cliente, domicilio, productos, baf, movil])
      if ((r as any).error) throw (r as any).error

    const {catalogo, opciones} = await catalogoCorreccion(c.admin, productos.data ?? [], movil.data ?? [])
    return NextResponse.json({
      opciones,
      cliente: cliente.data,
      domicilio: domicilio.data,
      productos: productos.data ?? [],
      baf: baf.data ?? [],
      movil: movil.data ?? [],
      catalogo,
    })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'No se pudieron cargar los datos originales.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { operacion_id, sesion_token, clave, ...datos } = body
    return await enviarCorreccion(await createClient(), 'corregir_datos_venta', {
      p_operacion_id: txt(operacion_id), p_sesion_token: sesion_token, p_clave: clave, p_datos: datos,
    })
  } catch {
    return NextResponse.json({ error: 'No se pudo confirmar la corrección.' }, { status: 500 })
  }
}
