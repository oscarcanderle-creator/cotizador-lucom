import AppHeader from '../../../components/AppHeader'
import { createAdminClient } from '../../../utils/supabase/admin'
import { validarAdmin, crearMotivo, actualizarMotivo } from './actions'

const campo = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900'
const boton = 'rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700'

function Clasificacion({ valor = 'SIN_CLASIFICAR' }: { valor?: string }) {
  return <select name="clasificacion" aria-label="Clasificación" defaultValue={valor} className={campo}>
    <option value="SIN_CLASIFICAR">Sin clasificar</option>
    <option value="CLARO">Claro</option>
    <option value="LUCOM">Lucom</option>
  </select>
}

export default async function MotivosCancelacionPage() {
  const { user, profile } = await validarAdmin()
  const { data, error } = await createAdminClient().from('motivos_cancelacion_baf')
    .select('id, motivo, clasificacion, categoria, observaciones, activo').order('motivo')
  if (error) throw new Error('No se pudieron cargar los motivos: ' + error.message)
  const motivos = data ?? []
  return <main className="min-h-screen bg-gray-50">
    <AppHeader rol={profile.rol} usuario={profile.nombre?.trim() || user.email || 'Administrador'} actual="ADMIN" />
    <div className="mx-auto max-w-6xl px-4 py-6 sm:p-8">
      <a href="/admin" className="text-sm font-semibold text-red-600">← Volver a ADMIN</a>
      <h1 className="mt-3 text-2xl font-bold text-gray-900">Motivos de Cancelación BAF</h1>
      <p className="mt-1 text-sm text-gray-600">Administrá la clasificación de los motivos originales de Claro. Los cambios de clasificación se aplican también al histórico.</p>
      <div className="my-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {['TOTAL', 'CLARO', 'LUCOM', 'SIN_CLASIFICAR'].map(tipo => <div key={tipo} className="rounded-xl border bg-white p-4">
          <div className="text-xs font-semibold text-gray-600">{tipo.replaceAll('_', ' ')}</div>
          <div className="text-2xl font-bold text-gray-900">{tipo === 'TOTAL' ? motivos.length : motivos.filter(m => m.clasificacion === tipo).length}</div>
        </div>)}
      </div>
      <section className="mb-6 rounded-xl border bg-white p-5">
        <h2 className="mb-3 font-semibold text-gray-900">Nuevo motivo</h2>
        <form action={crearMotivo} className="grid gap-3 sm:grid-cols-2">
          <input name="motivo" required placeholder="Motivo original" aria-label="Motivo original" className={campo} />
          <Clasificacion />
          <input name="categoria" placeholder="Categoría (opcional)" aria-label="Categoría" className={campo} />
          <input name="observaciones" placeholder="Observaciones (opcional)" aria-label="Observaciones" className={campo} />
          <button className={boton}>Agregar motivo</button>
        </form>
      </section>
      <section className="rounded-xl border bg-white">
        <h2 className="border-b p-5 font-semibold text-gray-900">Motivos registrados</h2>
        <div className="divide-y">
          {motivos.map(m => <form key={m.id} action={actualizarMotivo} className="grid items-center gap-3 p-4 lg:grid-cols-[2fr_1fr_1fr_2fr_auto_auto]">
            <input type="hidden" name="id" value={m.id} />
            <span className="text-sm font-medium text-gray-900">{m.motivo}</span>
            <Clasificacion valor={m.clasificacion} />
            <input name="categoria" defaultValue={m.categoria ?? ''} placeholder="Categoría" aria-label="Categoría" className={campo} />
            <input name="observaciones" defaultValue={m.observaciones ?? ''} placeholder="Observaciones" aria-label="Observaciones" className={campo} />
            <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" name="activo" defaultChecked={m.activo} /> Activo</label>
            <button className="rounded-lg border px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50">Guardar</button>
          </form>)}
        </div>
      </section>
    </div>
  </main>
}
