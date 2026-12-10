import { redirect } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '../../../utils/supabase/server'
import AppHeader from '../../../components/AppHeader'
import DashboardClient from './DashboardClient'

const ROLES_DASHBOARD = ['ADMIN', 'SUPERVISOR', 'BBOO', 'VENDEDOR', 'TERRENO']

export default async function DashboardPage() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('nombre, rol, activo, vendedor, puede_gestionar_ventas')
    .eq('id', user.id)
    .single()

  if (!profile?.activo) redirect('/ventas')

  if (!ROLES_DASHBOARD.includes(profile.rol)) {
    redirect('/reportes')
  }

  const nombreUsuario = profile.nombre?.trim() || user.email || 'Usuario'
  const sigla = String(profile.vendedor ?? '').trim().split(/\s+/)[0]?.toUpperCase() ?? ''
  const esEquipo = ['VENDEDOR', 'TERRENO'].includes(profile.rol) &&
    /^[A-Z0-9]{2}$/.test(sigla) && sigla !== 'L1'
  if (profile.rol === 'TERRENO' && !esEquipo) redirect('/reportes')

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-slate-900">
      <AppHeader
        rol={profile.rol}
        usuario={nombreUsuario}
        actual="REPORTES"
        puedeGestionarVentas={profile.puede_gestionar_ventas === true}
      />

      <div className="pgl-contenedor mx-auto max-w-7xl px-4 py-6 sm:p-8">
        <Link
          href="/reportes"
          className="text-sm font-medium text-gray-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400"
        >
          ← Volver a Reportes
        </Link>

        <div className="mt-6">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-slate-100">
            {esEquipo ? 'Dashboard de Equipo' : 'Dashboard'}
          </h1>
          <p className="mt-2 text-gray-600 dark:text-slate-300">
            {esEquipo
              ? 'Panel comercial y de gestión de los vendedores de tu grupo.'
              : 'Panel de indicadores y análisis de resultados comerciales de Grupo Lucom.'}
          </p>
        </div>

        <div className="mt-8">
          {esEquipo ? (
            <DashboardClient puedeVerTodos={false} puedeVerGestion={false} esEquipo />
          ) : (
            <DashboardClient
              esAdmin={profile.rol === 'ADMIN'}
              puedeVerTodos={['ADMIN', 'SUPERVISOR', 'BBOO'].includes(profile.rol)}
              puedeVerGestion={['ADMIN', 'SUPERVISOR'].includes(profile.rol)}
            />
          )}
        </div>
      </div>
    </main>
  )
}
