import AppHeader from '../../../components/AppHeader'
import { createAdminClient } from '../../../utils/supabase/admin'
import { validarAdmin, crearMotivo } from './actions'

import MotivoFila from './MotivoFila'

const campo = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100'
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
  const { data: detectados, error: errorDeteccion } = await createAdminClient().rpc('detectar_motivos_cancelacion_baf')
  const nuevos = (detectados ?? []) as { motivo: string; cantidad: number }[]
  return <main className="min-h-screen bg-gray-50 dark:bg-slate-950">
    <AppHeader rol={profile.rol} usuario={profile.nombre?.trim() || user.email || 'Administrador'} actual="ADMIN" />
    <div className="pgl-contenedor mx-auto max-w-6xl px-4 py-6 sm:p-8">
      <a href="/admin" className="text-sm font-semibold text-red-600 dark:text-red-400">← Volver a ADMIN</a>
      <h1 className="mt-3 text-2xl font-bold text-gray-900 dark:text-slate-100">Motivos de Cancelación BAF</h1>
      <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">Administrá la clasificación de los motivos originales de Claro. Los cambios de clasificación se aplican también al histórico.</p>
      <div className="my-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {['TOTAL', 'CLARO', 'LUCOM', 'SIN_CLASIFICAR'].map(tipo => <div key={tipo} className="rounded-xl border bg-white p-4 dark:bg-slate-800 dark:border-slate-700">
          <div className="text-xs font-semibold text-gray-600 dark:text-slate-300">{tipo.replaceAll('_', ' ')}</div>
          <div className="text-2xl font-bold text-gray-900 dark:text-slate-100">{tipo === 'TOTAL' ? motivos.length : motivos.filter(m => m.clasificacion === tipo).length}</div>
        </div>)}
      </div>
      <section className="mb-6 rounded-xl border bg-white p-5 dark:bg-slate-800 dark:border-slate-700">
        <h2 className="mb-3 font-semibold text-gray-900 dark:text-slate-100">Control de nuevos motivos</h2>
        {errorDeteccion ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">No se pudo verificar la existencia de nuevos motivos.</p> : nuevos.length === 0 ? <p className="text-sm font-medium text-green-700 dark:text-green-400">✓ Todos los motivos informados están registrados.</p> : <>
          <p className="mb-3 text-sm text-amber-800 dark:text-amber-300">{nuevos.length} motivos pendientes de incorporación.</p>
          <div className="divide-y dark:divide-slate-700">
            {nuevos.map(n => <form key={n.motivo} action={crearMotivo} className="grid items-center gap-3 py-3 sm:grid-cols-[2fr_1fr_auto]">
              <input type="hidden" name="motivo" value={n.motivo} />
              <div><div className="font-medium text-gray-900 dark:text-slate-100">{n.motivo}</div><div className="text-xs text-gray-600 dark:text-slate-300">{n.cantidad} cancelaciones asociadas</div></div>
              <Clasificacion />
              <button type="submit" className={boton}>Incorporar</button>
            </form>)}
          </div>
        </>}
      </section>
      <section className="mb-6 rounded-xl border bg-white p-5 dark:bg-slate-800 dark:border-slate-700">
        <h2 className="mb-3 font-semibold text-gray-900 dark:text-slate-100">Nuevo motivo</h2>
        <form action={crearMotivo} className="grid gap-3 sm:grid-cols-2">
          <input name="motivo" required placeholder="Motivo original" aria-label="Motivo original" className={campo} />
          <Clasificacion />
          <input name="categoria" placeholder="Categoría (opcional)" aria-label="Categoría" className={campo} />
          <input name="observaciones" placeholder="Observaciones (opcional)" aria-label="Observaciones" className={campo} />
          <button className={boton}>Agregar motivo</button>
        </form>
      </section>
      <section className="rounded-xl border bg-white dark:bg-slate-800 dark:border-slate-700">
        <h2 className="border-b p-5 font-semibold text-gray-900 dark:text-slate-100 dark:border-slate-700">Motivos registrados</h2>
        <div className="divide-y dark:divide-slate-700">
          {motivos.map(m => <MotivoFila key={m.id} motivo={m} />)}
        </div>
      </section>
    </div>
  </main>
}
