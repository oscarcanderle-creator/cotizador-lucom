import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient } from '../../../utils/supabase/server'
import AppHeader from '../../../components/AppHeader'
import MarcaCompania, { MarcasCompartidas } from '../../../components/admin/MarcaCompania'

function unidadRegla(
  codigo: string,
  tipo: string
) {
  if (tipo === 'PORCENTAJE') {
    return '%'
  }

  if (tipo === 'IMPORTE') {
    return '$'
  }

  if (codigo.startsWith('MESES_')) {
    return 'meses'
  }

  if (codigo.endsWith('_GB') || codigo.endsWith('_PLAN_MIN')) {
    return 'GB'
  }

  if (codigo.endsWith('_MESES')) {
    return 'meses'
  }

  if (codigo.endsWith('_GB') || codigo.endsWith('_PLAN_MIN')) {
    return 'GB'
  }

  if (codigo.endsWith('_MESES')) {
    return 'meses'
  }

  if (
    tipo === 'CANTIDAD' ||
    codigo === 'DECO_MAXIMO'
  ) {
    return 'unidades'
  }

  return ''
}

export default async function AdminReglasPage({
  searchParams,
}: {
  searchParams: Promise<{ negocio?: string }>
}) {
  const supabase = await createClient()

  const params = await searchParams
  const negocio = params.negocio?.toUpperCase() === 'PYME'
    ? 'PYME'
    : 'MASIVO'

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
    redirect('/cotizador')
  }

  const {
    data: reglas,
    error,
  } = await supabase
    .from('reglas_comerciales')
    .select(
      'id, codigo, nombre, tipo, valor, activo'
    )
    .eq('negocio', negocio)
    .order('id')

  if (error) {
    throw new Error(error.message)
  }

  const ordenReglas = [...(reglas ?? [])]

  const posicionMovistar = ordenReglas.findLastIndex(
    (regla) => regla.codigo.startsWith('BENEFICIO_PORTA_MOVISTAR_')
  )

  if (posicionMovistar !== -1) {
    const reglasTuenti = ordenReglas.filter(
      (regla) => regla.codigo.startsWith('BENEFICIO_PORTA_TUENTI_')
    )

    const ordenParametros = ['GB', 'MESES', 'PLAN_MIN']

    reglasTuenti.sort(
      (a, b) =>
        ordenParametros.indexOf(a.codigo.replace('BENEFICIO_PORTA_TUENTI_', '')) -
        ordenParametros.indexOf(b.codigo.replace('BENEFICIO_PORTA_TUENTI_', ''))
    )

    const restantes = ordenReglas.filter(
      (regla) => !regla.codigo.startsWith('BENEFICIO_PORTA_TUENTI_')
    )

    const insertarDespues = restantes.findLastIndex(
      (regla) => regla.codigo.startsWith('BENEFICIO_PORTA_MOVISTAR_')
    )

    restantes.splice(insertarDespues + 1, 0, ...reglasTuenti)
    ordenReglas.splice(0, ordenReglas.length, ...restantes)
  }

  const codigosBeneficioConvergencia = [
    'BENEFICIO_CONVERGENCIA_GB',
    'BENEFICIO_CONVERGENCIA_MESES',
  ]

  const reglasBeneficioConvergencia = ordenReglas
    .filter((regla) =>
      codigosBeneficioConvergencia.includes(regla.codigo)
    )
    .sort(
      (a, b) =>
        codigosBeneficioConvergencia.indexOf(a.codigo) -
        codigosBeneficioConvergencia.indexOf(b.codigo)
    )

  const restantesConvergencia = ordenReglas.filter(
    (regla) =>
      !codigosBeneficioConvergencia.includes(regla.codigo)
  )

  const posicionConvergencia = restantesConvergencia.findLastIndex(
    (regla) =>
      regla.codigo === 'CONVERGENCIA_2' ||
      regla.codigo === 'CONVERGENCIA_3'
  )

  restantesConvergencia.splice(
    posicionConvergencia === -1
      ? restantesConvergencia.length
      : posicionConvergencia + 1,
    0,
    ...reglasBeneficioConvergencia
  )

  ordenReglas.splice(
    0,
    ordenReglas.length,
    ...restantesConvergencia
  )

  async function actualizarRegla(
    formData: FormData
  ) {
    'use server'

    const supabase =
      await createClient()

    const id = Number(
      formData.get('id')
    )

    const valor = Number(
      formData.get('valor')
    )

    const activo =
      formData.get('activo') === 'on'

    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      redirect('/login')
    }

    const { data: profile } =
      await supabase
        .from('profiles')
        .select('rol, activo')
        .eq('id', user.id)
        .single()

    if (
      !profile ||
      !profile.activo ||
      profile.rol !== 'ADMIN'
    ) {
      redirect('/cotizador')
    }

    const { error } =
      await supabase
        .from('reglas_comerciales')
        .update({
          valor,
          activo,
          updated_at:
            new Date().toISOString(),
        })
        .eq('id', id)

    if (error) {
      throw new Error(
        error.message
      )
    }

    revalidatePath(
      '/admin/reglas'
    )

    revalidatePath(
      '/cotizador'
    )
  }

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-slate-950">
      <AppHeader
        rol={profile.rol}
        usuario={profile.nombre?.trim() || user.email || 'Administrador'}
        actual="ADMIN"
      />

      <div className="pgl-contenedor max-w-5xl mx-auto px-4 py-6 sm:p-8">

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">

          <div>

            <h2 className="text-2xl font-semibold text-gray-900 dark:text-slate-100">
              Reglas Comerciales
            </h2>

            <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">
              Modificá los valores comerciales sin tocar el código.
            </p>

          </div>

          <a
            href="/admin"
            className="text-sm text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:text-slate-100"
          >
            Volver al administrador
          </a>

        </div>

        <div className="mb-5 flex flex-wrap items-center gap-2">
          <a
            href="/admin/reglas?negocio=MASIVO"
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${
              negocio === 'MASIVO'
                ? 'bg-red-600 text-white'
                : 'border border-gray-300 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:bg-slate-950'
            }`}
          >
            MASIVO
          </a>

          <a
            href="/admin/reglas?negocio=PYME"
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${
              negocio === 'PYME'
                ? 'bg-red-600 text-white'
                : 'border border-gray-300 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:bg-slate-950'
            }`}
          >
            PYME
          </a>

          <span className="ml-2 text-sm text-gray-500 dark:text-slate-400">
            Negocio actual: <strong className="text-gray-800 dark:text-slate-200">{negocio}</strong>
          </span>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-4 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 dark:border-slate-700 dark:bg-slate-800">
          <span className="text-xs font-medium text-gray-500 dark:text-slate-300">Compañías vinculadas</span>
          <MarcasCompartidas />
          <MarcaCompania compania="PERSONAL" />
          <MarcaCompania compania="CLARO" />
        </div>

        <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl overflow-hidden">

          {ordenReglas.map(
            (regla, index) => {

              const unidad =
                unidadRegla(
                  regla.codigo,
                  regla.tipo
                )

              return (

                <form
                  key={regla.id}
                  action={actualizarRegla}
                  className={
                    index === 0
                      ? 'p-4'
                      : 'p-4 border-t border-gray-100 dark:border-slate-700'
                  }
                >

                  <input
                    type="hidden"
                    name="id"
                    value={regla.id}
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_190px_auto_auto] gap-3 sm:items-center">

                    <div>

                      <div className="font-semibold text-gray-900 dark:text-slate-100">
                        {regla.nombre}
                      </div>

                    </div>

                    <div>

                      <label className="block text-xs text-gray-500 dark:text-slate-400 mb-1">
                        Valor
                      </label>

                      <div className="flex items-center gap-2">

                        {unidad === '$' && (
                          <span className="text-gray-500 dark:text-slate-400 font-medium">
                            $
                          </span>
                        )}

                        <input
                          type="number"
                          step="0.01"
                          name="valor"
                          defaultValue={
                            regla.valor
                          }
                          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                        />

                        {unidad &&
                          unidad !== '$' && (
                          <span className="text-sm text-gray-500 dark:text-slate-400 whitespace-nowrap">
                            {unidad}
                          </span>
                        )}

                      </div>

                    </div>

                    <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-slate-200">

                      <input
                        type="checkbox"
                        name="activo"
                        defaultChecked={
                          regla.activo
                        }
                      />

                      Activo

                    </label>

                    <button
                      type="submit"
                      className="bg-red-600 hover:bg-red-700 text-white font-semibold px-4 py-2 rounded-lg"
                    >
                      Guardar
                    </button>

                  </div>

                </form>

              )
            }
          )}

        </div>

      </div>

    </main>
  )
}
