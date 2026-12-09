import { redirect } from 'next/navigation'
import { createClient } from '../../../utils/supabase/server'
import { createAdminClient } from '../../../utils/supabase/admin'
import AppHeader from '../../../components/AppHeader'
import ConsultasPedidosNav from '../../../components/admin/ConsultasPedidosNav'

export default async function Page() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: profile } = await supabase.from('profiles').select('nombre, rol, activo').eq('id', user.id).single()
  if (!profile?.activo || profile.rol !== 'ADMIN') redirect('/ventas')
  const admin = createAdminClient()
  const [tiposPedido, estadosPedido, tiposConsulta, estadosConsulta] = await Promise.all([
    admin.from('tipos_pedido').select('id, nombre, activo').order('nombre'),
    admin.from('estados_pedido').select('id, tipo_pedido_id, activo'),
    admin.from('tipos_consulta').select('id, nombre, activo').order('nombre'),
    admin.from('estados_consulta').select('id, ambito, activo'),
  ])
  for (const result of [tiposPedido, estadosPedido, tiposConsulta, estadosConsulta]) {
    if (result.error) throw new Error(result.error.message)
  }
  const tiposP = tiposPedido.data ?? []
  const estadosP = estadosPedido.data ?? []
  const tiposC = tiposConsulta.data ?? []
  const estadosC = estadosConsulta.data ?? []
  const sinEstados = tiposP.filter(t => t.activo && !estadosP.some(e => e.activo && Number(e.tipo_pedido_id) === Number(t.id)))
  const tarjeta = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800'
  return (
    <main className="min-h-screen bg-gray-50 text-gray-900 dark:bg-slate-900 dark:text-slate-100">
      <AppHeader rol={profile.rol} usuario={profile.nombre?.trim() || user.email || 'Administrador'} actual="ADMIN" />
      <div className="pgl-contenedor mx-auto max-w-6xl px-4 py-6 sm:p-8">
        <ConsultasPedidosNav />
        <div className="grid gap-3 sm:grid-cols-2">
          <section className={tarjeta}>
            <h2 className="mb-3 text-base font-bold">Pedidos</h2>
            <p className="mb-4 text-sm text-gray-500 dark:text-slate-400">{tiposP.filter(t=>t.activo).length} tipos activos · {estadosP.filter(e=>e.activo).length} estados activos</p>
            <div className="flex gap-2 text-sm"><a className="rounded-lg bg-red-600 px-3 py-2 font-semibold text-white hover:bg-red-700" href="/admin/tipos-pedido">Tipos de pedido</a><a className="rounded-lg border border-gray-300 px-3 py-2 dark:border-slate-600" href="/admin/estados-pedido">Estados</a></div>
          </section>
          <section className={tarjeta}>
            <h2 className="mb-3 text-base font-bold">Consultas</h2>
            <p className="mb-4 text-sm text-gray-500 dark:text-slate-400">{tiposC.filter(t=>t.activo).length} tipos activos · {estadosC.filter(e=>e.activo).length} estados activos</p>
            <div className="flex gap-2 text-sm"><a className="rounded-lg bg-red-600 px-3 py-2 font-semibold text-white hover:bg-red-700" href="/admin/tipos-consulta">Tipos de consulta</a><a className="rounded-lg border border-gray-300 px-3 py-2 dark:border-slate-600" href="/admin/estados-consulta">Estados</a></div>
          </section>
        </div>
        {sinEstados.length > 0 && (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
            <strong>Tipos de pedido sin estados activos:</strong> {sinEstados.map(t=>t.nombre).join(', ')}.
            <a href="/admin/estados-pedido" className="ml-2 font-semibold underline">Configurar estados</a>
          </div>
        )}
        <p className="mt-4 text-xs text-gray-500 dark:text-slate-400">Esta primera versión organiza los maestros existentes. Las asociaciones múltiples y el campo Ticket Claro requieren una etapa funcional y migración separada.</p>
      </div>
    </main>
  )
}
