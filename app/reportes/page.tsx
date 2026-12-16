
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '../../utils/supabase/server'
import AppHeader from '../../components/AppHeader'

const ROLES_MANTENIMIENTO = ['ADMIN', 'SUPERVISOR', 'BBOO']

export default async function ReportesPage() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('nombre, rol, activo, puede_gestionar_ventas')
    .eq('id', user.id)
    .single()

  if (!profile?.activo) redirect('/ventas')

  const puedeMantenimiento = ROLES_MANTENIMIENTO.includes(profile.rol)
  const puedeDashboard = ['ADMIN', 'SUPERVISOR', 'BBOO', 'VENDEDOR', 'TERRENO'].includes(profile.rol)
  const nombreUsuario = profile.nombre?.trim() || user.email || 'Usuario'

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <AppHeader
        rol={profile.rol}
        usuario={nombreUsuario}
        actual="REPORTES"
        puedeGestionarVentas={profile.puede_gestionar_ventas === true}
      />

      <div className="pgl-contenedor mx-auto max-w-6xl px-4 py-6 sm:p-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            Reportes
          </h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Información, consultas y análisis de la operación.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {puedeMantenimiento && (
            <Link
              href="/reportes/mantenimiento"
              className="rounded-xl border border-gray-200 bg-gray-100 p-5 transition hover:border-gray-300 hover:bg-gray-200 hover:shadow-sm dark:border-gray-700 dark:bg-gray-800 dark:hover:border-gray-500 dark:hover:bg-gray-700"
            >
              <div className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                Mantenimiento
              </div>
              <div className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                Importación de reportes externos y exportación operativa.
              </div>
            </Link>
          )}

          <Link
            href="/reportes/informes"
            className="rounded-xl border border-gray-200 bg-white p-5 transition hover:border-red-300 hover:bg-red-50 hover:shadow-sm dark:border-gray-700 dark:bg-gray-800 dark:hover:border-red-500 dark:hover:bg-gray-700"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              ReportMaker
            </div>
            <div className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Diseñá informes personalizados con columnas, períodos y filtros.
            </div>
          </Link>

          {['ADMIN', 'SUPERVISOR', 'BBOO'].includes(profile.rol) && (
            <Link
              href="/reportes/gestion-cancelaciones"
              className="rounded-xl border border-gray-200 bg-white p-5 transition hover:border-red-300 hover:bg-red-50 hover:shadow-sm dark:border-gray-700 dark:bg-gray-800 dark:hover:border-red-500 dark:hover:bg-gray-700"
            >
              <div className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                Gestión Cancelaciones
              </div>
              <div className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                Auditoría de órdenes BAF canceladas informadas por WFM.
              </div>
            </Link>
          )}

          {puedeDashboard && (
          <Link
            href="/reportes/dashboard"
            className="rounded-xl border border-gray-200 bg-white p-5 transition hover:border-red-300 hover:bg-red-50 hover:shadow-sm dark:border-gray-700 dark:bg-gray-800 dark:hover:border-red-500 dark:hover:bg-gray-700"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              Dashboard Comercial
            </div>
            <div className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Indicadores, evolución y análisis de resultados comerciales.
            </div>
          </Link>
          )}
        </div>
      </div>
    </main>
  )
}
