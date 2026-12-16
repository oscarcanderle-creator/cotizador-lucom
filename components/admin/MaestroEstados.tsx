type Estado = { id: number; codigo: string; nombre: string; orden: number | null; activo: boolean; notificar_bboo?: boolean }
type Maestro = 'BBOO' | 'PORTA' | 'BAF' | 'AUDITORIA'
const campo = 'w-full min-w-0 rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100'
const boton = 'rounded-md bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700'
export default function MaestroEstados({ tipo, descripcion, estados, crearEstado, actualizarEstado }: {
  tipo: Maestro
  descripcion: string
  estados: Estado[]
  crearEstado: (data: FormData) => Promise<void>
  actualizarEstado: (data: FormData) => Promise<void>
}) {
  const activos = estados.filter(e => e.activo).length
  const etiqueta = (t: Maestro) => t === 'AUDITORIA' ? 'de Auditoría' : t
  return (
    <div className="pgl-contenedor max-w-7xl mx-auto px-4 py-4 sm:px-6">
      <nav aria-label="Maestros de estados" className="mb-4 flex flex-wrap gap-2 border-b border-gray-200 pb-3 dark:border-slate-700">
        {(['BBOO', 'PORTA', 'BAF', 'AUDITORIA'] as const).map(t => (
          <a key={t} href={'/admin/estados-' + t.toLowerCase()} aria-current={t === tipo ? 'page' : undefined} className={t === tipo ? 'rounded-md bg-red-600 px-3 py-2 text-sm font-semibold text-white' : 'rounded-md border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 dark:border-slate-700 dark:text-slate-200'}>Estados {etiqueta(t)}</a>
        ))}
      </nav>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-semibold text-gray-900 dark:text-slate-100">Estados {etiqueta(tipo)}</h1><p className="mt-1 text-sm text-gray-500 dark:text-slate-400">{descripcion}</p></div>
        <a href="/admin" className="text-sm text-gray-600 hover:underline dark:text-slate-300">Volver al administrador</a>
      </div>
      <div className="mb-4 grid grid-cols-3 gap-2">
        {[{ titulo: 'Total de estados', valor: estados.length, color: 'text-gray-900 dark:text-white' }, { titulo: 'Habilitados', valor: activos, color: 'text-emerald-700 dark:text-emerald-300' }, { titulo: 'Deshabilitados', valor: estados.length - activos, color: 'text-gray-500 dark:text-slate-400' }].map(item => (
          <div key={item.titulo} className="rounded-xl border border-gray-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-800"><p className="text-xs text-gray-500 dark:text-slate-400">{item.titulo}</p><p className={'text-2xl font-bold tabular-nums ' + item.color}>{item.valor}</p></div>
        ))}
      </div>
      <form action={crearEstado} className="mb-4 rounded-xl border border-gray-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
        <h2 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">Nuevo estado {etiqueta(tipo)}</h2>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_90px_auto] sm:items-end">
          <label className="text-xs text-gray-600 dark:text-slate-300">Código<input className={campo + ' mt-1'} name="codigo" required placeholder="CODIGO_ESTADO" /></label>
          <label className="text-xs text-gray-600 dark:text-slate-300">Nombre visible<input className={campo + ' mt-1'} name="nombre" required /></label>
          <label className="text-xs text-gray-600 dark:text-slate-300">Orden<input className={campo + ' mt-1'} name="orden" type="number" defaultValue={0} /></label>
          <button type="submit" className={boton}>Agregar estado</button>
          {tipo === 'BBOO' && <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-slate-200 sm:col-span-4"><input type="checkbox" name="notificar_bboo" /> Notificación BBOO</label>}
        </div>
      </form>
      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-800">
        <header className="border-b border-gray-200 px-4 py-3 dark:border-slate-700"><h2 className="font-semibold text-gray-900 dark:text-white">Estados registrados</h2><p className="text-xs text-gray-500 dark:text-slate-400">Editá y guardá cada fila. El código interno no se modifica.</p></header>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] table-fixed text-left text-sm">
            <thead className="bg-gray-100 text-xs text-gray-600 dark:bg-slate-900 dark:text-slate-300"><tr><th className="w-[28%] px-4 py-3">Código interno</th><th className="px-3 py-3">Nombre visible</th><th className="w-24 px-3 py-3">Orden</th><th className="w-36 px-3 py-3">Habilitación</th>{tipo === 'BBOO' && <th className="w-36 px-3 py-3">Notificación BBOO</th>}<th className="w-28 px-3 py-3">Acción</th></tr></thead>
            <tbody className="divide-y divide-gray-200 dark:divide-slate-700">
              {estados.map(e => {
                const formId = 'estado-' + tipo + '-' + e.id
                return <tr key={e.id} className="hover:bg-gray-50 dark:hover:bg-slate-700/40">
                  <td className="break-all px-4 py-2 font-mono text-xs text-gray-500 dark:text-slate-400">{e.codigo}</td>
                  <td className="px-3 py-2"><input form={formId} aria-label={'Nombre de ' + e.codigo} name="nombre" required defaultValue={e.nombre} className={campo + ' font-medium'} /></td>
                  <td className="px-3 py-2"><input form={formId} aria-label={'Orden de ' + e.codigo} name="orden" type="number" defaultValue={e.orden ?? 0} className={campo + ' text-center tabular-nums'} /></td>
                  <td className="px-3 py-2"><label className="flex items-center gap-2 text-xs text-gray-700 dark:text-slate-200"><input form={formId} type="checkbox" name="activo" defaultChecked={e.activo} className="accent-emerald-600" /><span>Activo</span></label><span className={'mt-1 block text-xs ' + (e.activo ? 'text-emerald-700 dark:text-emerald-300' : 'text-gray-500 dark:text-slate-400')}>{e.activo ? 'Habilitado' : 'Deshabilitado'}</span></td>
                  {tipo === 'BBOO' && <td className="px-3 py-2 text-center"><input form={formId} type="checkbox" name="notificar_bboo" aria-label={'Notificación BBOO para ' + e.codigo} defaultChecked={e.notificar_bboo === true} className="accent-red-600" /></td>}
                  <td className="px-3 py-2"><form id={formId} action={actualizarEstado}><input type="hidden" name="id" value={e.id} /><button type="submit" className={boton}>Guardar</button></form></td>
                </tr>
              })}
              {!estados.length && <tr><td colSpan={tipo === 'BBOO' ? 6 : 5} className="p-8 text-center text-gray-500 dark:text-slate-400">No hay registros cargados.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
