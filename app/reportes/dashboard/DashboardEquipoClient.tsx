'use client'

import { useEffect, useMemo, useState } from 'react'

type Indicadores = {
  baf_ingresadas: number
  baf_cargadas: number
  baf_finalizadas: number
  baf_canceladas: number
  baf_asignadas: number
  baf_backlog: number
  porta_ingresadas: number
  porta_activadas: number
  ln_ingresadas: number
  ln_activadas: number
  movil_ingresadas: number
  movil_activadas: number
  fwa_ingresadas: number
  fwa_cargadas: number
}
type Clave = keyof Indicadores
type Respuesta = {
  grupo: string
  nombreGrupo: string
  vendedorActual: string
  desde: string
  hasta: string
  totales: Indicadores
  porVendedor: Record<string, Indicadores>
  diarios: Record<string, Indicadores>
  diariosPorVendedor: Record<string, Record<string, Indicadores>>
  composicion: {
    baf: Record<string, Indicadores>
    movil: Record<string, Indicadores>
  }
}
type Periodo = 'mes' | 'anterior' | 'semana' | 'hoy' | 'personalizado'
type Vista = 'equipo' | 'individual'
type Ranking = 'baf_cargadas' | 'baf_finalizadas' | 'porta_activadas' | 'ln_activadas' | 'baf_canceladas' | 'cancelacion'

const formato = new Intl.NumberFormat('es-AR')
const camposBaf: { clave: Clave; titulo: string; nota: string }[] = [
  { clave: 'baf_ingresadas', titulo: 'Ingresadas', nota: 'Fecha de ingreso' },
  { clave: 'baf_cargadas', titulo: 'Cargadas', nota: 'CARGADO + SDS · Fecha gestión' },
  { clave: 'baf_finalizadas', titulo: 'Finalizadas', nota: 'Estado Claro · Fecha cierre' },
  { clave: 'baf_asignadas', titulo: 'Asignadas del período', nota: 'Actualmente ASIGNADA · Fecha gestión' },
  { clave: 'baf_canceladas', titulo: 'Canceladas', nota: 'Estado Claro · Fecha cierre' },
  { clave: 'baf_backlog', titulo: 'Asignadas pendientes', nota: 'Pendiente histórico actual · Sin corte de fecha' },
]
const camposMovil: { clave: Clave; titulo: string; nota: string }[] = [
  { clave: 'porta_ingresadas', titulo: 'PORTA ingresadas', nota: 'Fecha de ingreso' },
  { clave: 'porta_activadas', titulo: 'Números portados', nota: 'ACTIVA NRO PORTADO · Fecha porta' },
  { clave: 'ln_ingresadas', titulo: 'Líneas nuevas ingresadas', nota: 'Fecha de ingreso' },
  { clave: 'ln_activadas', titulo: 'Líneas nuevas activas', nota: 'Incluye sin legajo · Fecha carga STL' },
  { clave: 'movil_ingresadas', titulo: 'Móvil ingresadas', nota: 'PORTA + Línea Nueva' },
  { clave: 'movil_activadas', titulo: 'Móvil activadas', nota: 'PORTA + Línea Nueva' },
  { clave: 'fwa_ingresadas', titulo: 'FWA ingresadas', nota: 'Circuito separado' },
  { clave: 'fwa_cargadas', titulo: 'FWA cargadas', nota: 'Estado FWA/CARGADO STL' },
]
const colores: Record<Clave, string> = {
  baf_ingresadas: '#64748b',
  baf_cargadas: '#2563eb',
  baf_finalizadas: '#059669',
  baf_canceladas: '#dc2626',
  baf_asignadas: '#7c3aed',
  baf_backlog: '#d97706',
  porta_ingresadas: '#64748b',
  porta_activadas: '#0d9488',
  ln_ingresadas: '#64748b',
  ln_activadas: '#2563eb',
  movil_ingresadas: '#64748b',
  movil_activadas: '#059669',
  fwa_ingresadas: '#64748b',
  fwa_cargadas: '#d97706',
}
function fechaArgentina(): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  const valor = (tipo: string) => partes.find(p => p.type === tipo)?.value ?? ''
  return `${valor('year')}-${valor('month')}-${valor('day')}`
}
function rangoPeriodo(periodo: Periodo) {
  const hoy = fechaArgentina()
  const [anio, mes, dia] = hoy.split('-').map(Number)
  const inicioMes = `${anio}-${String(mes).padStart(2, '0')}-01`
  if (periodo === 'hoy') return { desde: hoy, hasta: hoy }
  if (periodo === 'mes') return { desde: inicioMes, hasta: hoy }
  if (periodo === 'anterior') {
    const comienzo = new Date(Date.UTC(anio, mes - 2, 1))
    const fin = new Date(Date.UTC(anio, mes - 1, 0))
    return { desde: comienzo.toISOString().slice(0, 10), hasta: fin.toISOString().slice(0, 10) }
  }
  const comienzo = new Date(Date.UTC(anio, mes - 1, dia))
  const diaSemana = (comienzo.getUTCDay() + 6) % 7
  comienzo.setUTCDate(comienzo.getUTCDate() - diaSemana)
  return { desde: comienzo.toISOString().slice(0, 10), hasta: hoy }
}
function diasEntre(desde: string, hasta: string): string[] {
  const inicio = new Date(`${desde}T12:00:00Z`).getTime()
  const fin = new Date(`${hasta}T12:00:00Z`).getTime()
  if (!Number.isFinite(inicio) || !Number.isFinite(fin) || fin < inicio) return []
  const dias = []
  for (let ms = inicio; ms <= fin && dias.length < 366; ms += 86400000) {
    dias.push(new Date(ms).toISOString().slice(0, 10))
  }
  return dias
}
function textoFecha(valor: string) {
  const [anio, mes, dia] = valor.split('-')
  return `${dia}/${mes}/${anio}`
}
function Tarjeta({ titulo, valor, nota, color, resaltado }: {
  titulo: string
  valor: number
  nota: string
  color: string
  resaltado?: boolean
}) {
  return (
    <div className={`rounded-xl border bg-white p-4 shadow-sm ${resaltado ? 'border-amber-300' : 'border-gray-200'}`}>
      <div className="mb-2 flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
        <h3 className="text-sm font-semibold text-slate-700">{titulo}</h3>
      </div>
      <div className="text-3xl font-bold tabular-nums text-slate-900">{formato.format(valor)}</div>
      <p className="mt-2 text-xs text-slate-500">{nota}</p>
    </div>
  )
}
function GraficoDiario({ diarios, desde, hasta, claves }: {
  diarios: Record<string, Indicadores>
  desde: string
  hasta: string
  claves: { clave: Clave; titulo: string }[]
}) {
  const [visibles, setVisibles] = useState<Clave[]>(claves.map(c => c.clave))
  const dias = diasEntre(desde, hasta)
  const maximo = Math.max(1, ...dias.flatMap(dia => claves.filter(c => visibles.includes(c.clave))
    .map(c => diarios[dia]?.[c.clave] ?? 0)))
  const w = 760
  const h = 236
  const l = 42
  const r = 15
  const t = 15
  const b = 32
  const ancho = w - l - r
  const alto = h - t - b
  const x = (i: number) => l + (dias.length < 2 ? ancho / 2 : ancho * i / (dias.length - 1))
  const y = (valor: number) => t + alto * (1 - valor / maximo)
  const saltos = Math.max(1, Math.ceil(dias.length / 9))
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="Evolución diaria por indicador">
        {[0, 1, 2, 3, 4].map(i => {
          const valor = Math.round(maximo * i / 4)
          return <g key={i}>
            <line x1={l} x2={w-r} y1={y(valor)} y2={y(valor)} stroke="#e2e8f0" />
            <text x={l-8} y={y(valor)+4} textAnchor="end" fontSize="11" fill="#64748b">{valor}</text>
          </g>
        })}
        {dias.map((dia, i) => (i % saltos === 0 || i === dias.length - 1) &&
          <text key={dia} x={x(i)} y={h-8} textAnchor="middle" fontSize="11" fill="#64748b">{dia.slice(8)}</text>)}
        {claves.filter(c => visibles.includes(c.clave)).map(c => (
          <g key={c.clave}>
            {dias.length > 1 && <polyline
              points={dias.map((d, i) => `${x(i)},${y(diarios[d]?.[c.clave] ?? 0)}`).join(' ')}
              fill="none" stroke={colores[c.clave]} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"
            />}
            {dias.length === 1 && <circle cx={x(0)} cy={y(diarios[dias[0]]?.[c.clave] ?? 0)}
              r="4" fill={colores[c.clave]} />}
          </g>
        ))}
        {dias.map((dia, i) => <rect key={dia} x={x(i) - ancho / Math.max(dias.length, 2) / 2}
          y={t} width={ancho / Math.max(dias.length, 2)} height={alto} fill="transparent">
          <title>{textoFecha(dia) + ': ' + claves.filter(c => visibles.includes(c.clave))
            .map(c => `${c.titulo} ${diarios[dia]?.[c.clave] ?? 0}`).join(' · ')}</title>
        </rect>)}
      </svg>
      <div className="mt-2 flex flex-wrap gap-2">
        {claves.map(c => <button key={c.clave} type="button"
          onClick={() => setVisibles(actual => actual.includes(c.clave)
            ? actual.filter(v => v !== c.clave) : [...actual, c.clave])}
          aria-pressed={visibles.includes(c.clave)}
          className={`rounded-md border px-2 py-1 text-xs ${visibles.includes(c.clave)
            ? 'border-gray-300 bg-white text-gray-800' : 'border-gray-200 bg-gray-100 text-gray-400'}`}>
          <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: colores[c.clave] }} />
          {c.titulo}
        </button>)}
      </div>
    </div>
  )
}
function Composicion({ datos, indicador, titulo }: {
  datos: Record<string, Indicadores>
  indicador: Clave
  titulo: string
}) {
  const entradas = Object.entries(datos).map(([nombre, valor]) => ({
    nombre, valor: valor[indicador],
  })).filter(item => item.valor > 0).sort((a,b) => b.valor - a.valor)
  const total = entradas.reduce((s, item) => s + item.valor, 0)
  if (!total) return (
    <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h3 className="font-semibold text-slate-800">{titulo}</h3>
      <p className="mt-3 text-sm text-slate-500">Sin registros para representar en este período.</p>
    </div>
  )
  const paleta = ['#2563eb','#0d9488','#9333ea','#d97706','#dc2626','#64748b','#0891b2']
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h3 className="font-semibold text-slate-800">{titulo}</h3>
      <div className="mt-4 flex h-4 overflow-hidden rounded-full bg-slate-100">
        {entradas.map((item, i) => <div key={item.nombre}
          title={`${item.nombre}: ${item.valor}`}
          style={{ width: `${item.valor / total * 100}%`, backgroundColor: paleta[i % paleta.length] }} />)}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {entradas.map((item, i) => <div key={item.nombre} className="flex items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-2 text-slate-600">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: paleta[i % paleta.length] }} />
            {item.nombre}
          </span>
          <strong className="tabular-nums text-slate-800">{formato.format(item.valor)}</strong>
        </div>)}
      </div>
    </div>
  )
}
function rankingValor(datos: Indicadores, indicador: Ranking) {
  if (indicador === 'cancelacion') {
    return datos.baf_cargadas > 0 ? datos.baf_canceladas / datos.baf_cargadas * 100 : null
  }
  return datos[indicador]
}
function tituloRanking(indicador: Ranking) {
  return ({
    baf_cargadas: 'BAF cargadas',
    baf_finalizadas: 'BAF finalizadas',
    porta_activadas: 'PORTA activadas',
    ln_activadas: 'LN activadas',
    baf_canceladas: 'BAF canceladas',
    cancelacion: '% canceladas / cargadas',
  } as Record<Ranking,string>)[indicador]
}
function RankingVendedores({ registros, vendedorActual }: {
  registros: Record<string, Indicadores>
  vendedorActual: string
}) {
  const [indicador, setIndicador] = useState<Ranking>('baf_cargadas')
  const ordenados = useMemo(() => Object.entries(registros).map(([vendedor, datos]) => ({
    vendedor, datos, valor: rankingValor(datos, indicador),
  })).sort((a,b) => {
    if (a.valor === null) return 1
    if (b.valor === null) return -1
    return indicador === 'cancelacion' || indicador === 'baf_canceladas'
      ? a.valor - b.valor || a.vendedor.localeCompare(b.vendedor, 'es')
      : b.valor - a.valor || a.vendedor.localeCompare(b.vendedor, 'es')
  }), [registros, indicador])
  const posicionActual = ordenados.findIndex(item => item.vendedor === vendedorActual) + 1
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-800">Ranking de vendedores</h2>
          <p className="mt-1 text-xs text-slate-500">Todos los integrantes del grupo, incluidos quienes no registraron ventas.</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          Indicador
          <select value={indicador} onChange={e => setIndicador(e.target.value as Ranking)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2">
            {(['baf_cargadas','baf_finalizadas','porta_activadas','ln_activadas','baf_canceladas','cancelacion'] as Ranking[])
              .map(opcion => <option key={opcion} value={opcion}>{tituloRanking(opcion)}</option>)}
          </select>
        </label>
      </div>
      {posicionActual > 0 && (
        <p className="mt-3 text-sm text-slate-700">
          Tu posición: <strong>{posicionActual} de {ordenados.length}</strong>
        </p>
      )}
      {(indicador === 'cancelacion' || indicador === 'baf_canceladas') && (
        <p className="mt-2 text-xs text-amber-700">
          {indicador === 'cancelacion'
            ? 'Porcentaje de cancelaciones del período / cargadas del mismo período. No es una tasa por cohorte: los cierres pueden corresponder a ventas de meses anteriores. Sin cargadas, el porcentaje no se calcula.'
            : 'Se ordena de menor a mayor cantidad de cancelaciones; no ajusta por volumen de ventas.'}
        </p>
      )}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[540px] text-left text-sm">
          <thead className="border-b bg-slate-50 text-xs uppercase text-slate-600">
            <tr>
              <th className="px-3 py-3">Pos.</th>
              <th className="px-3 py-3">Vendedor</th>
              <th className="px-3 py-3 text-right">{tituloRanking(indicador)}</th>
              <th className="px-3 py-3 text-right">BAF cargadas</th>
              <th className="px-3 py-3 text-right">BAF canceladas</th>
            </tr>
          </thead>
          <tbody>
            {ordenados.map((item, i) => <tr key={item.vendedor}
              className={`border-b border-gray-100 ${item.vendedor === vendedorActual ? 'bg-blue-50 font-semibold' : ''}`}>
              <td className="px-3 py-3 tabular-nums">{i + 1}</td>
              <td className="px-3 py-3">{item.vendedor}{item.vendedor === vendedorActual && ' · Vos'}</td>
              <td className="px-3 py-3 text-right tabular-nums">
                {item.valor === null ? '—' : indicador === 'cancelacion'
                  ? item.valor.toFixed(1) + '%' : formato.format(item.valor)}
              </td>
              <td className="px-3 py-3 text-right tabular-nums">{formato.format(item.datos.baf_cargadas)}</td>
              <td className="px-3 py-3 text-right tabular-nums">{formato.format(item.datos.baf_canceladas)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export default function DashboardEquipoClient() {
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const [desde, setDesde] = useState(() => fechaArgentina().slice(0, 7) + '-01')
  const [hasta, setHasta] = useState(fechaArgentina)
  const [datos, setDatos] = useState<Respuesta | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [vista, setVista] = useState<Vista>('equipo')
  const [vendedorSeleccionado, setVendedorSeleccionado] = useState('')
  const [grafico, setGrafico] = useState<'baf' | 'movil'>('baf')

  useEffect(() => {
    if (periodo === 'personalizado') return
    const rango = rangoPeriodo(periodo)
    setDesde(rango.desde)
    setHasta(rango.hasta)
  }, [periodo])

  useEffect(() => {
    if (!desde || !hasta || desde > hasta) {
      setDatos(null)
      setError('Elegí un rango de fechas válido.')
      setCargando(false)
      return
    }
    const controlador = new AbortController()
    setCargando(true)
    setError('')
    fetch(`/api/dashboard/equipo?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`, {
      signal: controlador.signal,
      cache: 'no-store',
    })
      .then(async respuesta => {
        const json = await respuesta.json()
        if (!respuesta.ok) throw new Error(json.error || 'No se pudo consultar el Dashboard.')
        return json as Respuesta
      })
      .then(resultado => {
        setDatos(resultado)
        setVendedorSeleccionado(actual => actual && resultado.porVendedor[actual]
          ? actual : resultado.vendedorActual)
      })
      .catch(errorFetch => {
        if (controlador.signal.aborted) return
        setDatos(null)
        setError(errorFetch instanceof Error ? errorFetch.message : 'Error al cargar indicadores.')
      })
      .finally(() => {
        if (!controlador.signal.aborted) setCargando(false)
      })
    return () => controlador.abort()
  }, [desde, hasta])

  const indicadores = datos
    ? vista === 'equipo' ? datos.totales : datos.porVendedor[vendedorSeleccionado] ?? null
    : null
  const diarios = datos
    ? vista === 'equipo' ? datos.diarios : datos.diariosPorVendedor[vendedorSeleccionado] ?? {}
    : {}
  const vendedores = datos ? Object.keys(datos.porVendedor).sort((a,b) => a.localeCompare(b,'es')) : []

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-slate-900 p-5 text-white shadow-sm md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-sky-300">
              Dashboard Comercial y de Gestión · Equipo
            </p>
            <h2 className="mt-2 text-3xl font-bold">
              {datos?.nombreGrupo || 'Mi grupo comercial'}
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              {datos ? `Grupo ${datos.grupo} · Indicadores de todos sus vendedores`
                : 'Resultados comerciales de tu equipo'}
            </p>
          </div>
          {datos && <span className="rounded-full border border-slate-600 px-3 py-1 text-xs text-slate-200">
            {vendedores.length} vendedores
          </span>}
        </div>
      </div>

      <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Período
            <select value={periodo} onChange={e => setPeriodo(e.target.value as Periodo)}
              className="rounded-lg border border-gray-300 bg-white px-3 py-2">
              <option value="mes">Mes actual</option>
              <option value="anterior">Mes anterior</option>
              <option value="semana">Semana actual</option>
              <option value="hoy">Hoy</option>
              <option value="personalizado">Personalizado</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Desde
            <input type="date" value={desde} max={hasta} onChange={e => {
              setPeriodo('personalizado')
              setDesde(e.target.value)
            }} className="rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Hasta
            <input type="date" value={hasta} min={desde} onChange={e => {
              setPeriodo('personalizado')
              setHasta(e.target.value)
            }} className="rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <div className="ml-auto flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              Vista
              <select value={vista} onChange={e => setVista(e.target.value as Vista)}
                className="rounded-lg border border-gray-300 bg-white px-3 py-2">
                <option value="equipo">Todo el grupo</option>
                <option value="individual">Vendedor</option>
              </select>
            </label>
            {vista === 'individual' && <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              Vendedor
              <select value={vendedorSeleccionado} onChange={e => setVendedorSeleccionado(e.target.value)}
                className="max-w-[260px] rounded-lg border border-gray-300 bg-white px-3 py-2">
                {vendedores.map(v => <option value={v} key={v}>{v}</option>)}
              </select>
            </label>}
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Los indicadores se contabilizan por la fecha correspondiente a cada etapa; las ventas
          ingresadas y los cierres del período pueden pertenecer a operaciones diferentes.
        </p>
      </section>

      {cargando && <div role="status" className="rounded-xl border border-gray-200 bg-white p-6 text-sm text-slate-600">
        Consultando indicadores del grupo…
      </div>}
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
        {error}
      </div>}
      {datos && !cargando && indicadores && <>
        <section>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-800">Internet · BAF</h2>
            <p className="text-xs text-slate-500">Corte: {textoFecha(desde)} al {textoFecha(hasta)}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
            {camposBaf.map(c => <Tarjeta key={c.clave} titulo={c.titulo} valor={indicadores[c.clave]}
              nota={c.nota} color={colores[c.clave]} resaltado={c.clave === 'baf_backlog'} />)}
          </div>
        </section>
        <section>
          <h2 className="mb-3 text-lg font-bold text-slate-800">Telefonía móvil · PORTA y Línea Nueva</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {camposMovil.map(c => <Tarjeta key={c.clave} titulo={c.titulo} valor={indicadores[c.clave]}
              nota={c.nota} color={colores[c.clave]} />)}
          </div>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-800">Evolución diaria</h2>
              <p className="mt-1 text-xs text-slate-500">
                {vista === 'equipo' ? 'Todos los vendedores' : vendedorSeleccionado} · clic en la leyenda para ocultar o mostrar series.
              </p>
            </div>
            <select value={grafico} onChange={e => setGrafico(e.target.value as 'baf' | 'movil')}
              className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm">
              <option value="baf">BAF</option>
              <option value="movil">PORTA y Línea Nueva</option>
            </select>
          </div>
          <div className="mt-5">
            <GraficoDiario key={grafico + vista + vendedorSeleccionado}
              diarios={diarios} desde={desde} hasta={hasta}
              claves={grafico === 'baf'
                ? [
                  {clave:'baf_ingresadas', titulo:'Ingresadas'},
                  {clave:'baf_cargadas', titulo:'Cargadas'},
                  {clave:'baf_finalizadas', titulo:'Finalizadas'},
                  {clave:'baf_canceladas', titulo:'Canceladas'},
                ]
                : [
                  {clave:'porta_ingresadas', titulo:'PORTA ingresadas'},
                  {clave:'porta_activadas', titulo:'PORTA activadas'},
                  {clave:'ln_ingresadas', titulo:'LN ingresadas'},
                  {clave:'ln_activadas', titulo:'LN activadas'},
                ]} />
          </div>
        </section>

        {vista === 'equipo' && <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Composicion datos={datos.composicion.baf} indicador="baf_cargadas"
              titulo="Composición BAF cargadas · 2PLAY, 3PLAY y TV" />
            <Composicion datos={datos.composicion.movil} indicador="movil_activadas"
              titulo="Planes móviles activados · PORTA + LN" />
          </div>
          <RankingVendedores registros={datos.porVendedor} vendedorActual={datos.vendedorActual} />
        </>}
        {vista === 'individual' && <div className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-slate-600">
          Vista individual de <strong>{vendedorSeleccionado}</strong>.
          Podés volver a «Todo el grupo» para consultar la composición y comparar el ranking.
        </div>}
      </>}
    </div>
  )
}
