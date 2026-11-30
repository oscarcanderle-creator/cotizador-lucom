import { NextResponse } from 'next/server'
import { createClient } from '../../../../utils/supabase/server'
import { createAdminClient } from '../../../../utils/supabase/admin'

const LOTE = 500
type Fila = {
  reporte_fija_id: number
  id_operacion: string | null
  fecha_instalacion: string
  fecha_carga: string | null
  sds: string | null
  ot: string | null
  entidad_ventas: string | null
  vendedor_id: string
  nombre_oficial: string
  vendedor_pgl: string | null
  grupo_sigla: string
  grupo_nombre: string
  canal: string
  motivo: string
  clasificacion: string
  categoria: string | null
  resolucion_identidad: string
}
function fechaValida(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(v + 'T12:00:00Z')
  return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === v
}
function totales() {
  return { total: 0, claro: 0, lucom: 0, sin_clasificar: 0 }
}
type Resumen = ReturnType<typeof totales>
function sumar(t: Resumen, f: Fila) {
  t.total++
  if (f.clasificacion === 'CLARO') t.claro++
  else if (f.clasificacion === 'LUCOM') t.lucom++
  else t.sin_clasificar++
}
type Item = Resumen & { id: string; nombre: string }
function acumular(m: Map<string, Item>, id: string, nombre: string, f: Fila) {
  let item = m.get(id)
  if (!item) {
    item = { id, nombre, ...totales() }
    m.set(id, item)
  }
  sumar(item, f)
}
function ranking(m: Map<string, Item>) {
  return [...m.values()].sort((a,b) => b.total - a.total || a.nombre.localeCompare(b.nombre, 'es') || a.id.localeCompare(b.id))
}
export async function GET(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: errorAuth } = await supabase.auth.getUser()
    if (errorAuth || !user) return NextResponse.json({ error: 'No autenticado.' }, { status: 401 })
    const { data: perfil, error: errorPerfil } = await supabase.from('profiles')
      .select('rol,activo').eq('id', user.id).maybeSingle()
    if (errorPerfil || !perfil?.activo || String(perfil.rol).toUpperCase() !== 'ADMIN') {
      return NextResponse.json({ error: 'Sin permisos.' }, { status: 403 })
    }
    const q = new URL(request.url).searchParams
    const desde = q.get('desde') ?? ''
    const hasta = q.get('hasta') ?? ''
    const canal = q.get('canal') ?? ''
    const grupo = q.get('grupo') ?? ''
    const vendedor = q.get('vendedor') ?? ''
    const clasificacion = q.get('clasificacion') ?? ''
    const motivo = q.get('motivo') ?? ''
    const perspectiva = q.get('perspectiva') ?? 'claro'
    const pagina = Number(q.get('pagina') ?? '1')
    const limite = Number(q.get('limite') ?? '50')
    if (!fechaValida(desde) || !fechaValida(hasta) || desde > hasta ||
        !['claro','pgl'].includes(perspectiva) ||
        !['','CLARO','LUCOM','SIN_CLASIFICAR'].includes(clasificacion) ||
        !Number.isSafeInteger(pagina) || pagina < 1 ||
        !Number.isSafeInteger(limite) || limite < 1 || limite > 200 ||
        !Number.isSafeInteger(pagina * limite)) {
      return NextResponse.json({ error: 'Parámetros inválidos.' }, { status: 400 })
    }
    const admin = createAdminClient()
    const resumen = totales()
    const vendedores = new Map<string, Item>()
    const canales = new Map<string, Item>()
    const opcionesCanales = new Map<string,string>()
    const grupos = new Map<string, Item>()
    const motivos = new Map<string, Item>()
    const diarios = new Map<string, Item>()
    const opcionesVendedores = new Map<string,string>()
    const opcionesGrupos = new Map<string,string>()
    const opcionesMotivos = new Set<string>()
    const detalle: Fila[] = []
    const inicio = (pagina - 1) * limite
    for (let offset = 0; ; offset += LOTE) {
      const { data, error } = await admin.rpc('dashboard_baf_enriquecido_v2', {
        p_desde: desde, p_hasta: hasta, p_indicador: 'CANCELADAS',
      }).order('fecha_instalacion', { ascending: false })
        .order('reporte_fija_id')
        .range(offset, offset + LOTE - 1)
      if (error) throw error
      const filas = (data ?? []) as Fila[]
      for (const f of filas) {
        const vid = perspectiva === 'claro' ? f.vendedor_id : (f.vendedor_pgl?.trim() || 'SIN_IDENTIFICAR')
        const nombre = perspectiva === 'claro' ? f.nombre_oficial : vid
        const gid = f.grupo_sigla
        opcionesCanales.set(f.canal, f.canal)
        opcionesVendedores.set(vid, nombre)
        opcionesGrupos.set(gid, f.grupo_nombre)
        opcionesMotivos.add(f.motivo)
        if ((canal && f.canal !== canal) || (grupo && gid !== grupo) || (vendedor && vid !== vendedor) ||
            (clasificacion && f.clasificacion !== clasificacion) || (motivo && f.motivo !== motivo)) continue
        const posicion = resumen.total
        sumar(resumen, f)
        acumular(canales, f.canal, f.canal, f)
        acumular(vendedores, vid, nombre, f)
        acumular(grupos, gid, f.grupo_nombre, f)
        acumular(motivos, f.motivo, f.motivo, f)
        acumular(diarios, f.fecha_instalacion, f.fecha_instalacion, f)
        if (posicion >= inicio && detalle.length < limite) detalle.push(f)
      }
      if (filas.length < LOTE) break
    }
    const opciones = (m: Map<string,string>) => [...m].map(([id,nombre]) => ({id,nombre}))
      .sort((a,b) => a.nombre.localeCompare(b.nombre,'es'))
    return NextResponse.json({
      desde, hasta, perspectiva, resumen,
      canales: ranking(canales), vendedores: ranking(vendedores), grupos: ranking(grupos), motivos: ranking(motivos),
      diarios: [...diarios.values()].sort((a,b) => a.id.localeCompare(b.id)),
      opciones: { canales: opciones(opcionesCanales), vendedores: opciones(opcionesVendedores), grupos: opciones(opcionesGrupos), motivos: [...opcionesMotivos].sort((a,b) => a.localeCompare(b,'es')) },
      detalle, pagina, limite, totalPaginas: Math.ceil(resumen.total / limite),
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('Dashboard cancelaciones BAF', error)
    return NextResponse.json({ error: 'No se pudieron consultar las cancelaciones BAF.' }, { status: 500 })
  }
}
