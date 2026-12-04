import { redirect } from 'next/navigation'

import { createClient } from '../../utils/supabase/server'

import AppHeader from '../../components/AppHeader'

export default async function AdminPage() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('nombre, rol, activo')
    .eq('id', user.id)
    .single()

  if (
    !profile ||
    !profile.activo ||
    profile.rol !== 'ADMIN'
  ) {
    redirect('/ventas')
  }

  const nombreUsuario =
    profile.nombre?.trim() ||
    user.email ||
    'Administrador'

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-slate-900">
      <AppHeader
        rol={profile.rol}
        usuario={nombreUsuario}
        actual="ADMIN"
      />

      <div className="pgl-contenedor max-w-6xl mx-auto px-4 py-6 sm:p-8">
        {/* TARJETAS */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">

          {/* REGLAS COMERCIALES */}
          <a
            href="/admin/reglas"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Reglas Comerciales
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Descuentos, convergencia, ClaroPay y límites comerciales.
            </div>
          </a>

          {/* PROMOCIONES FLASH */}
          <a
            href="/admin/flash"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Promociones Flash
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Porcentaje, vigencia, fecha y hora de promociones temporales.
            </div>
          </a>

          {/* NOVEDADES */}
          <a
            href="/admin/novedades"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Novedades / Beneficios
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá novedades de la Propuesta y novedades internas del Cotizador.
            </div>
          </a>

          {/* LISTA DE PRECIOS */}
          <a
            href="/admin/precios"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Lista de Precios
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá precios, planes, packs y descuentos por compañía.
            </div>
          </a>

            {/* PUNTOS DE VENTA */}
            <a
              href="/admin/puntos-venta"
              className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
            >
              <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
                Puntos de Venta
              </div>
              <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
                Administrá establecimientos, asesores y equivalencias de los reportes Claro.
              </div>
            </a>

          {/* ENTIDADES CLARO */}
          <a
            href="/admin/entidades-claro"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Entidades Claro
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Maestro de entidades, vendedores, códigos comerciales y vinculaciones con PGL.
            </div>
          </a>

          {/* GRUPOS COMERCIALES */}
          <a
            href="/admin/grupos-comerciales"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Grupos Comerciales
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Nombres de grupos, siglas y cantidad de vendedores asociados automáticamente.
            </div>
          </a>

          {/* ABM ORIGEN DEL DATO */}
          <a
            href="/admin/origenes"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              ABM Origen del Dato
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Alta, baja lógica, edición, orden y activación de los orígenes disponibles en Ventas.
            </div>
          </a>

          {/* ABM MODEM FWA 5G */}
          <a
            href="/admin/modems-fwa"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              ABM Módem FWA 5G
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá equipos FWA, precio y máximo de cuotas contra factura.
            </div>
          </a>

          {/* ZONAS BAF */}
          <a
            href="/admin/zonas"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Zonas BAF
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Alta, baja, edición, orden y activación de zonas del formulario BAF.
            </div>
          </a>

          {/* ESTADOS BAF */}
          <a
            href="/admin/estados-baf"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Estados BAF
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá los estados disponibles para la gestión de ventas BAF.
            </div>
          </a>

          {/* MOTIVOS CANCELACION BAF */}
          <a
            href="/admin/motivos-cancelacion-baf"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">Motivos de Cancelación BAF</div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">Clasificación Claro / Lucom, categorías y mantenimiento de motivos de cancelación.</div>
          </a>

          {/* ESTADOS PORTA */}
          <a
            href="/admin/estados-porta"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Estados PORTA
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá los estados de gestión de Portabilidad y Línea Nueva.
            </div>
          </a>

          {/* ESTADOS BBOO */}
          <a
            href="/admin/estados-bboo"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Estados BBOO
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá los estados operativos de BBOO para Portabilidad y Línea Nueva.
            </div>
          </a>

          {/* PLANES PORTA / LÍNEA NUEVA */}
          <a
            href="/admin/planes-porta"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Planes PORTA / Línea Nueva
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá los planes disponibles para Portabilidad y Línea Nueva.
            </div>
          </a>

          {/* ADMINISTRADOR DE VISTAS */}
          <a
            href="/admin/vistas"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Administrador de Vistas
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Configurá columnas, orden, ancho y etiquetas de Gestión de Ventas por rol.
            </div>
          </a>

{/* IMPRESIÓN DE DESPACHO */}
<a
  href="/admin/impresion-despacho"
  className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
>
  <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
    Impresión de despacho
  </div>
  <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
    Configurá el diseño A4, los campos visibles, las instrucciones y la publicación de hojas de despacho.
  </div>
</a>
          {/* MEDIOS DESPACHO CHIP */}
          <a
            href="/admin/medios-despacho-chip"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Medios despacho CHIP
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá los medios utilizados para el despacho de chips.
            </div>
          </a>

          {/* TIPOS DE CONSULTA */}
          <a
            href="/admin/tipos-consulta"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Tipos de Consulta
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá los tipos disponibles para nuevas consultas.
            </div>
          </a>

          {/* ESTADOS DE CONSULTA */}
          <a
            href="/admin/estados-consulta"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Estados de Consulta
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá estados de Deuda y Cobertura y su clasificación.
            </div>
          </a>

          {/* TIPOS DE PEDIDO */}
          <a
            href="/admin/tipos-pedido"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Tipos de Pedido
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá Acometida, Proyecto, Ampliación, Rellamado y futuros tipos.
            </div>
          </a>

          {/* ESTADOS DE PEDIDO */}
          <a
            href="/admin/estados-pedido"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Estados de Pedido
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá los estados utilizados en la gestión de pedidos.
            </div>
          </a>

          {/* USUARIOS */}
          <a
            href="/admin/usuarios"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Usuarios
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Administrá vendedores, roles y accesos.
            </div>
          </a>

          {/* VOLVER AL COTIZADOR */}
          <a
            href="/cotizador"
            className="bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 hover:bg-gray-200 dark:hover:bg-slate-700 hover:border-gray-300 dark:hover:border-slate-500 hover:shadow-sm transition active:bg-red-600 dark:active:bg-red-600 active:border-red-600 dark:active:border-red-600 active:[&>div]:text-white"
          >
            <div className="text-lg font-semibold text-gray-900 dark:text-slate-100">
              Volver al Cotizador
            </div>
            <div className="text-sm text-gray-500 dark:text-slate-400 mt-2">
              Regresar a la pantalla comercial.
            </div>
          </a>

        </div>
      </div>
    </main>
  )
}
