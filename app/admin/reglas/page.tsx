import { sincronizarCambio } from '../../../lib/preciosSheet'
import EstadoSheet from '../../../components/EstadoSheet'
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

  // La referencia comercial es compartida, pero mantenemos los registros
  // históricos de cada marca para conservar compatibilidad.
  const reglasPorCodigo = new Map(ordenReglas.map(regla => [regla.codigo, regla]))
  const reglasVisibles = ordenReglas.filter(regla => {
    if (!regla.codigo.includes('PORTA_TUENTI')) return true
    return !reglasPorCodigo.has(regla.codigo.replace('PORTA_TUENTI', 'PORTA_MOVISTAR'))
  })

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

    if (!Number.isInteger(id) || id <= 0 || !Number.isFinite(valor)) {
      throw new Error('Datos de regla comercial inválidos.')
    }

    const { data: reglaActual, error: errorLectura } = await supabase
      .from('reglas_comerciales')
      .select('id, codigo')
      .eq('id', id)
      .eq('negocio', negocio)
      .single()

    if (errorLectura || !reglaActual) {
      throw new Error('No se encontró la regla comercial del negocio seleccionado.')
    }

    const ids = [reglaActual.id]
    const codigoActual = String(reglaActual.codigo)
    const codigoPareja = codigoActual.includes('PORTA_MOVISTAR')
      ? codigoActual.replace('PORTA_MOVISTAR', 'PORTA_TUENTI')
      : codigoActual.includes('PORTA_TUENTI')
        ? codigoActual.replace('PORTA_TUENTI', 'PORTA_MOVISTAR')
        : null

    if (codigoPareja) {
      const { data: reglaPareja, error: errorPareja } = await supabase
        .from('reglas_comerciales')
        .select('id')
        .eq('codigo', codigoPareja)
        .eq('negocio', negocio)
        .maybeSingle()

      if (errorPareja) throw new Error(errorPareja.message)
      if (reglaPareja) ids.push(reglaPareja.id)
    }

    // Una sola sentencia actualiza ambas marcas de forma conjunta.
    const { data: actualizadas, error } = await supabase
      .from('reglas_comerciales')
      .update({ valor, activo, updated_at: new Date().toISOString() })
      .eq('negocio', negocio)
      .in('id', ids)
      .select('id')

    if (error) throw new Error(error.message)
    if (actualizadas?.length !== ids.length) {
      throw new Error('No se pudieron actualizar todas las reglas vinculadas.')
    }

    if (negocio === 'MASIVO' && ['CONVERGENCIA_2', 'CONVERGENCIA_3'].includes(codigoActual)) await sincronizarCambio()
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

      <div className="pgl-contenedor max-w-7xl mx-auto px-4 py-4 sm:px-6">

        <nav aria-label="Administración comercial" className="mb-4 flex flex-wrap gap-2 border-b border-gray-200 pb-3 dark:border-slate-700">
          <a href={'/admin/precios?negocio=' + negocio} className="rounded-md border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 dark:border-slate-700 dark:text-slate-200">Lista de Precios</a>
          <a href={'/admin/reglas?negocio=' + negocio} aria-current="page" className="rounded-md bg-red-600 px-3 py-2 text-sm font-semibold text-white">Reglas Comerciales</a>
          <a href={'/admin/flash'} className="rounded-md border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 dark:border-slate-700 dark:text-slate-200">Promociones Flash</a>
        </nav>
        {negocio === 'MASIVO' && <EstadoSheet soloError />}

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
            className="text-sm text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:hover:text-slate-100"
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
                : 'border border-gray-300 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-700 dark:border-slate-600'
            }`}
          >
            MASIVO
          </a>

          <a
            href="/admin/reglas?negocio=PYME"
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${
              negocio === 'PYME'
                ? 'bg-red-600 text-white'
                : 'border border-gray-300 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-700 dark:border-slate-600'
            }`}
          >
            PYME
          </a>

          <span className="ml-2 text-sm text-gray-500 dark:text-slate-400">
            Negocio actual: <strong className="text-gray-800 dark:text-slate-200">{negocio}</strong>
          </span>
        </div>

        {[
          { titulo: 'Portabilidad · Movistar / Tuenti', marca: <MarcasCompartidas />, filtro: (c: string) => /PORTA_(MOVISTAR|TUENTI)/.test(c) },
          { titulo: 'Portabilidad · Personal', marca: <MarcaCompania compania="PERSONAL" />, filtro: (c: string) => /PORTA_PERSONAL/.test(c) },
          { titulo: 'Línea Nueva', marca: <MarcaCompania compania="CLARO" />, filtro: (c: string) => /LINEA_NUEVA|(^|_)LN(_|$)/.test(c) },
          { titulo: 'Convergencia', marca: <MarcaCompania compania="CLARO" />, filtro: (c: string) => c.includes('CONVERGENCIA') },
          { titulo: 'Otros parámetros comerciales', marca: null, filtro: (c: string) => !/PORTA_(MOVISTAR|TUENTI|PERSONAL)|LINEA_NUEVA|(^|_)LN(_|$)|CONVERGENCIA/.test(c) },
        ].map(grupo => {
          const items = reglasVisibles.filter(regla => grupo.filtro(regla.codigo))
          if (!items.length) return null
          return (
            <section key={grupo.titulo} className="mb-4 overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-800">
              <header className="flex flex-wrap items-center gap-3 border-b border-gray-200 px-4 py-3 dark:border-slate-700">
                {grupo.marca}
                <h3 className="font-semibold text-gray-900 dark:text-white">{grupo.titulo}</h3>
              </header>
              <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map(regla => {
                  const unidad = unidadRegla(regla.codigo, regla.tipo)
                  const reglaVinculada = regla.codigo.includes('PORTA_MOVISTAR')
                    ? reglasPorCodigo.get(regla.codigo.replace('PORTA_MOVISTAR', 'PORTA_TUENTI'))
                    : undefined
                  const valoresDistintos = reglaVinculada && (
                    Number(reglaVinculada.valor) !== Number(regla.valor) ||
                    reglaVinculada.activo !== regla.activo
                  )
                  const tituloRegla = reglaVinculada
                    ? regla.nombre.replace(/Movistar/i, 'Movistar / Tuenti')
                    : regla.nombre
                  return (
                    <form key={regla.id} action={actualizarRegla} className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-slate-700 dark:bg-slate-900">
                      <input type="hidden" name="id" value={regla.id} />
                      <label htmlFor={'regla-' + regla.id} className="min-h-10 text-sm font-semibold text-gray-800 dark:text-slate-100">{tituloRegla}</label>
                      {valoresDistintos && <p className="text-xs font-medium text-amber-700 dark:text-amber-300">Los valores de ambas marcas difieren. Al guardar se igualarán.</p>}
                      <div className="flex items-center gap-2">
                        <input id={'regla-' + regla.id} type="number" step="0.01" name="valor" defaultValue={regla.valor} className="min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-2 py-1.5 text-xl font-bold tabular-nums text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white" />
                        <span className="text-xs text-gray-600 dark:text-slate-300">{unidad}</span>
                      </div>
                      <div className="mt-auto flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-slate-200"><input type="checkbox" name="activo" defaultChecked={regla.activo} /> Activo</label>
                        <button type="submit" className="rounded-md bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700">Guardar</button>
                      </div>
                    </form>
                  )
                })}
              </div>
            </section>
          )
        })}

      </div>

    </main>
  )
}
