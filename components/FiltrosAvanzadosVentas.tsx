'use client'

import { useState } from 'react'

type Filtro = {
  campo: string
  condicion: string
  valor: string
  valor2: string
  conector: 'AND' | 'OR'
}

type Props = {
  estados: string[]
  estadosBaf?: string[]
  estadosVendedor?: string[]
  estadosBboo?: string[]
  estadosConsulta?: string[]
  vendedores: string[]
  responsables: string[]
  bbooAsignados?: string[]
  nombresPresentacion?: Record<string,string>
  mediosDespacho: string[]
  companias: string[]
  tiposConsulta?: string[]
  iniciales?: Filtro[]
  habilitarSds?: boolean
}

const CAMPOS = [
  ['registro', 'Registro'],
  ['estado_baf', 'Estado BAF'],
  ['estado_vendedor', 'Estado Vendedor'],
  ['estado_bboo', 'Estado BBOO'],
  ['sds', 'SDS'],
  ['estado_consulta', 'Estado Consulta'],
  ['tipo', 'Tipo'],
  ['vendedor', 'Vendedor'],
  ['responsable', 'Responsable'],
  ['dni', 'DNI'],
  ['telefono', 'Teléfono'],
  ['bboo', 'BBOO asignado'],
  ['domicilio', 'Domicilio'],
  ['localidad', 'Localidad'],
  ['operacion_vinculada', 'Operación vinculada'],
  ['observaciones', 'Observaciones'],
  ['medio_despacho', 'Medio de despacho'],
  ['tipo_sim', 'Tipo SIM'],
  ['compania_actual', 'Compañía actual'],
  ['fecha_carga_stl', 'Fecha Carga STL'],
  ['fecha_porta', 'Fecha Porta'],
  ['pin', 'PIN'],
  ['sim_operativo', 'SIM operativo'],
  ['numero_seguimiento', 'Número de seguimiento'],
  ['documentacion_dni', 'Documentación DNI'],
  ['legajo_enviado', 'Legajo Enviado'],
  ['fecha_legajo_enviado', 'Fecha Legajo Enviado'],
  ['estado_logistico', 'Estado logístico'],
  ['codigo_gestion_entrega', 'Código gestión de entrega'],
  ['fecha_lista_entrega', 'Fecha lista para entrega'],
  ['fecha_primera_distribucion', 'Fecha primera distribución'],
  ['fecha_reingreso', 'Fecha reingreso'],
  ['fecha_entrega', 'Fecha de Entrega'],
] as const

const vacio: Filtro = {
  campo: '',
  condicion: '',
  valor: '',
  valor2: '',
  conector: 'AND',
}

function condiciones(campo: string) {
  if (campo === 'sds') {
    return [
      ['es', 'es'],
      ['no_es', 'no es'],
      ['contiene', 'contiene'],
      ['no_contiene', 'no contiene'],
      ['comienza_con', 'comienza con'],
      ['termina_con', 'termina con'],
      ['vacio', 'está vacío'],
      ['no_vacio', 'no está vacío'],
    ]
  }

  if (campo === 'legajo_enviado') return [['es', 'es'], ['no_es', 'no es']]

  if (campo === 'documentacion_dni') {
    return [
      ['es', 'es'],
      ['no_es', 'no es'],
    ]
  }

  if (['fecha_carga_stl', 'fecha_porta', 'fecha_legajo_enviado', 'fecha_lista_entrega', 'fecha_primera_distribucion', 'fecha_reingreso', 'fecha_entrega'].includes(campo)) {
    return [
      ['es', 'es'],
      ['antes', 'antes de'],
      ['despues', 'después de'],
      ['entre', 'entre'],
      ['vacio', 'está vacío'],
      ['no_vacio', 'no está vacío'],
    ]
  }

  if (['pin', 'sim_operativo'].includes(campo)) {
    return [
      ['no_vacio', 'con dato'],
      ['vacio', 'sin dato'],
    ]
  }

  if (
    [
      'dni',
      'telefono',
      'numero_seguimiento',
      'codigo_gestion_entrega',
      'domicilio',
      'localidad',
      'operacion_vinculada',
      'observaciones',
    ].includes(campo)
  ) {
    return [
      ['contiene', 'contiene'],
      ['es', 'es'],
      ['no_es', 'no es'],
      ['vacio', 'está vacío'],
      ['no_vacio', 'no está vacío'],
    ]
  }

  if (campo === 'responsable') {
    return [
      ['es', 'es'],
      ['no_es', 'no es'],
      ['vacio', 'sin responsable'],
      ['no_vacio', 'con responsable'],
    ]
  }

  return [
    ['es', 'es'],
    ['no_es', 'no es'],
    ['vacio', 'está vacío'],
    ['no_vacio', 'no está vacío'],
  ]
}

export default function FiltrosAvanzadosVentas({
  estados,
  estadosBaf,
  estadosVendedor,
  estadosBboo,
  estadosConsulta,
  vendedores,
  responsables,
  bbooAsignados = [],
  nombresPresentacion = {},
  mediosDespacho,
  companias,
  tiposConsulta = [],
  iniciales = [],
  habilitarSds = false,
}: Props) {
  const catalogosEspecificos: Record<string, string[] | undefined> = {
    estado_baf: estadosBaf,
    estado_vendedor: estadosVendedor,
    estado_bboo: estadosBboo,
    estado_consulta: estadosConsulta,
  }
  const usaEstadosEspecificos = Object.values(catalogosEspecificos).some((v) => v !== undefined)
  const camposDisponibles = CAMPOS.filter(([campo]) =>
    (campo !== 'sds' || habilitarSds) &&
    (!(campo in catalogosEspecificos) || catalogosEspecificos[campo] !== undefined)
  ).sort((a, b) => a[1].localeCompare(b[1], 'es', { sensitivity: 'base' }))

  const [filtros, setFiltros] = useState<Filtro[]>(
    iniciales.length ? iniciales.slice(0, 4) : [{ ...vacio }]
  )

  const cambiar = (indice: number, cambio: Partial<Filtro>) => {
    setFiltros((actuales) =>
      actuales.map((filtro, i) =>
        i === indice ? { ...filtro, ...cambio } : filtro
      )
    )
  }

  const opcionesValor = (campo: string) => {
    if (campo === 'registro') return ['VENTA', 'CONSULTA']
    if (campo === 'estado') return estados
    if (campo === 'estado_baf') return estadosBaf ?? []
    if (campo === 'estado_vendedor') return estadosVendedor ?? []
    if (campo === 'estado_bboo') return estadosBboo ?? []
    if (campo === 'estado_consulta') return estadosConsulta ?? []
    if (campo === 'tipo') return ['BAF', 'PORTA', 'LN', ...tiposConsulta]
    if (campo === 'vendedor') return vendedores
    if (campo === 'responsable') return responsables.filter((v) => v !== 'Sin responsable')
    if (campo === 'bboo') return bbooAsignados.filter((v) => v !== 'Sin BBOO asignado' && v !== '-')
    if (campo === 'medio_despacho') return mediosDespacho
    if (campo === 'tipo_sim') return ['eSIM', 'SIMCARD']
    if (campo === 'compania_actual') return companias
    if (campo === 'documentacion_dni') return ['DNI OK', 'DNI INCOMPLETO']
    if (campo === 'legajo_enviado') return ['Sí', 'Parcial', 'No']
    if (campo === 'estado_logistico') return ['EN_PREPARACION', 'LISTA_PARA_ENTREGA', 'EN_DISTRIBUCION', 'REINGRESO_PENDIENTE', 'REINGRESADO', 'ENTREGADO', 'NO_ENTREGADO']
    return []
  }

  return (
    <div className="md:col-span-2 xl:col-span-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-gray-800 dark:text-slate-200">Filtros avanzados</div>
          <div className="text-xs text-gray-500 dark:text-slate-400">
            Combiná condiciones para armar una bandeja de trabajo.
          </div>
        </div>
      </div>

      <div className="space-y-2">
        {filtros.map((filtro, indice) => {
          const requiereValor = !['vacio', 'no_vacio'].includes(filtro.condicion)
          const esFecha = ['fecha_carga_stl', 'fecha_porta', 'fecha_legajo_enviado', 'fecha_lista_entrega', 'fecha_primera_distribucion', 'fecha_reingreso', 'fecha_entrega'].includes(filtro.campo)
          const opciones = opcionesValor(filtro.campo)

          return (
            <div
              key={indice}
              className="grid grid-cols-1 gap-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-900 p-3 md:grid-cols-[90px_1.4fr_1fr_1.5fr_auto]"
            >
              <div>
                {indice === 0 ? (
                  <div className="flex h-10 items-center text-xs font-semibold uppercase text-gray-400 dark:text-slate-400">
                    Filtro 1
                  </div>
                ) : (
                  <select
                    name={`f${indice + 1}_join`}
                    value={filtro.conector}
                    onChange={(e) =>
                      cambiar(indice, { conector: e.target.value as 'AND' | 'OR' })
                    }
                    className="h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 text-sm font-bold text-gray-700 dark:text-slate-300"
                  >
                    <option value="AND">AND</option>
                    <option value="OR">OR</option>
                  </select>
                )}
              </div>

              <select
                name={`f${indice + 1}_field`}
                value={filtro.campo}
                onChange={(e) =>
                  cambiar(indice, {
                    campo: e.target.value,
                    condicion: '',
                    valor: '',
                    valor2: '',
                  })
                }
                className="h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-sm text-gray-900 dark:text-slate-100"
              >
                <option value="">Campo...</option>
                {(!usaEstadosEspecificos || filtro.campo === 'estado') && <option value="estado">{usaEstadosEspecificos ? 'Estado (filtro anterior)' : 'Estado'}</option>}
                {camposDisponibles.map(([valor, etiqueta]) => (
                  <option key={valor} value={valor}>{etiqueta}</option>
                ))}
              </select>

              <select
                name={`f${indice + 1}_op`}
                value={filtro.condicion}
                disabled={!filtro.campo}
                onChange={(e) =>
                  cambiar(indice, { condicion: e.target.value, valor: '', valor2: '' })
                }
                className="h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-sm text-gray-900 dark:text-slate-100 disabled:bg-gray-100 dark:disabled:bg-slate-900"
              >
                <option value="">Condición...</option>
                {condiciones(filtro.campo).map(([valor, etiqueta]) => (
                  <option key={valor} value={valor}>{etiqueta}</option>
                ))}
              </select>

              <div className="flex gap-2">
                {requiereValor && filtro.condicion ? (
                  esFecha ? (
                    <>
                      <input
                        type="date"
                        name={`f${indice + 1}_value`}
                        value={filtro.valor}
                        onChange={(e) => cambiar(indice, { valor: e.target.value })}
                        className="h-10 min-w-0 flex-1 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 text-sm text-gray-900 dark:text-slate-100"
                      />
                      {filtro.condicion === 'entre' && (
                        <input
                          type="date"
                          name={`f${indice + 1}_value2`}
                          value={filtro.valor2}
                          onChange={(e) => cambiar(indice, { valor2: e.target.value })}
                          className="h-10 min-w-0 flex-1 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 text-sm text-gray-900 dark:text-slate-100"
                        />
                      )}
                    </>
                  ) : [
                    'sds',
                    'dni',
                    'telefono',
                    'numero_seguimiento',
                    'codigo_gestion_entrega',
                    'domicilio',
                    'localidad',
                    'operacion_vinculada',
                    'observaciones',
                  ].includes(filtro.campo) ? (
                    <input
                      type="text"
                      name={`f${indice + 1}_value`}
                      value={filtro.valor}
                      onChange={(e) => cambiar(indice, { valor: e.target.value })}
                      placeholder={
                        filtro.campo === 'sds'
                          ? 'SDS...'
                          : filtro.campo === 'dni'
                          ? 'DNI...'
                          : filtro.campo === 'telefono'
                            ? 'Teléfono...'
                            : filtro.campo === 'numero_seguimiento'
                          ? 'Número de seguimiento...'
                          : filtro.campo === 'domicilio'
                            ? 'Domicilio...'
                            : filtro.campo === 'localidad'
                              ? 'Localidad...'
                              : filtro.campo === 'operacion_vinculada'
                                ? 'Operación vinculada...'
                                : 'Observaciones...'
                      }
                      className="h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-sm text-gray-900 dark:text-slate-100"
                    />
                  ) : (
                    <select
                      name={`f${indice + 1}_value`}
                      value={filtro.valor}
                      onChange={(e) => cambiar(indice, { valor: e.target.value })}
                      className="h-10 w-full rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-sm text-gray-900 dark:text-slate-100"
                    >
                      <option value="">Valor...</option>
                      {opciones.map((opcion) => (
                        <option key={opcion} value={opcion}>{['vendedor','responsable','bboo'].includes(filtro.campo) ? nombresPresentacion[opcion] || opcion : opcion}</option>
                      ))}
                    </select>
                  )
                ) : (
                  <div className="flex h-10 w-full items-center rounded-lg border border-dashed border-gray-200 dark:border-slate-700 px-3 text-xs text-gray-400 dark:text-slate-400">
                    No requiere valor
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (filtros.length === 1) {
                    setFiltros([{ ...vacio }])
                  } else {
                    setFiltros((actuales) => actuales.filter((_, i) => i !== indice))
                  }
                }}
                className="h-10 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 text-sm text-gray-500 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-700"
                title="Quitar filtro"
              >
                ×
              </button>
            </div>
          )
        })}
      </div>

      <div className="mt-2">
        <button
          type="button"
          disabled={filtros.length >= 4}
          onClick={() => setFiltros((actuales) => [...actuales, { ...vacio }])}
          className="rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-medium text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          + Agregar filtro
        </button>
        <span className="ml-2 text-xs text-gray-400 dark:text-slate-400">Hasta 4 condiciones combinadas.</span>
      </div>
    </div>
  )
}
