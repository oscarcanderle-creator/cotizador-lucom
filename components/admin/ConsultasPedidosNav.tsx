type Seccion = 'tipos-pedido' | 'estados-pedido' | 'tipos-consulta' | 'estados-consulta'
const bloques = [
  { nombre: 'Pedidos', items: [
    { id: 'tipos-pedido', nombre: 'Tipos', href: '/admin/tipos-pedido' },
    { id: 'estados-pedido', nombre: 'Estados', href: '/admin/estados-pedido' },
  ] },
  { nombre: 'Consultas', items: [
    { id: 'tipos-consulta', nombre: 'Tipos', href: '/admin/tipos-consulta' },
    { id: 'estados-consulta', nombre: 'Estados', href: '/admin/estados-consulta' },
  ] },
]
export default function ConsultasPedidosNav({ actual }: { actual?: Seccion }) {
  return (
    <div className="mb-5 rounded-xl border border-gray-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <a href="/admin/consultas-pedidos" className="text-xl font-bold text-red-600 dark:text-red-400 hover:underline">Consultas y Pedidos</a>
          <p className="text-xs text-gray-500 dark:text-slate-400">Configuración de tipos y estados de gestión</p>
        </div>
        <a href="/admin" className="text-sm text-gray-600 hover:text-red-600 dark:text-slate-300 dark:hover:text-red-400">Volver al administrador</a>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {bloques.map((bloque) => (
          <div key={bloque.nombre} className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 p-2 dark:border-slate-700 dark:bg-slate-900">
            <span className="min-w-20 pl-2 text-sm font-semibold text-gray-700 dark:text-slate-200">{bloque.nombre}</span>
            {bloque.items.map((item) => (
              <a key={item.id} href={item.href} aria-current={actual === item.id ? 'page' : undefined}
                className={actual === item.id ? 'rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white' : 'rounded-md px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-200 dark:text-slate-300 dark:hover:bg-slate-700'}>
                {item.nombre}
              </a>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
