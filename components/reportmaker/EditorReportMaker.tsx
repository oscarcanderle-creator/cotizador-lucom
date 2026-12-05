'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { CAMPOS_VENTAS } from '../../lib/reportmaker/catalogo'
import { CAMPOS_FILTRABLES } from '../../lib/reportmaker/filtros'

type Negocio = 'INTERNET' | 'PORTABILIDAD' | 'LINEA_NUEVA'
type Union = 'AND' | 'OR'

type RegistroPreview = Record<string, string | number | boolean | null>
type RespuestaPreview = {
  registros?: RegistroPreview[]
  cantidad?: number
  examinadas?: number
  busquedaParcial?: boolean
  error?: string
}

const CAMPOS_DISPONIBLES = new Set(CAMPOS_VENTAS.map(c => c.id))

type Filtro = {
  id: number
  campo: string
  operador: 'igual' | 'distinto' | 'contiene' | 'no_contiene' | 'comienza_con' | 'no_comienza_con' | 'termina_con' | 'vacio' | 'no_vacio' | 'uno_de' | 'no_uno_de'
  valor: string
  union: Union
}

type ConfiguracionBandeja = {
  negocios: Negocio[]
  columnas: string[]
  todosCampos: boolean
  desde: string
  hasta: string
  filtros: Filtro[]
}
type BandejaReportMaker = { id: string; nombre: string; configuracion: ConfiguracionBandeja }

const NEGOCIOS: { id: Negocio; nombre: string; descripcion: string }[] = [
  { id: 'INTERNET', nombre: 'Internet', descripcion: 'BAF y sus variantes' },
  { id: 'PORTABILIDAD', nombre: 'Portabilidad', descripcion: 'Portabilidades y sus variantes' },
  { id: 'LINEA_NUEVA', nombre: 'Línea Nueva', descripcion: 'Altas de líneas nuevas y sus variantes' },
]

const CAMPOS = CAMPOS_VENTAS

const CATEGORIAS = [
  { nombre: 'Operación', ids: ['id_operacion', 'fecha_ingreso', 'tipo', 'negocios', 'vendedor', 'origen_dato', 'grupo_comercial', 'imputacion_comercial'] },
  { nombre: 'Cliente', ids: ['cliente', 'dni', 'telefono'] },
  { nombre: 'Domicilio', ids: ['domicilio', 'localidad', 'barrio', 'entre_calles', 'observaciones'] },
  { nombre: 'Gestión comercial', ids: ['responsable', 'bboo', 'estado_venta', 'estado_vendedor', 'estado_bboo', 'plan', 'sds', 'legajo_enviado'] },
  { nombre: 'Telefonía móvil', ids: ['numero_linea', 'compania_actual', 'tipo_sim', 'plan_acordado', 'plan_cargado', 'pin', 'medio_despacho_chip', 'numero_seguimiento', 'sim', 'fecha_porta', 'fecha_carga_stl'] },
  { nombre: 'Internet BAF', ids: ['estado_baf', 'estado_claro', 'motivo_cierre', 'fecha_cierre', 'fecha_instalacion', 'orden_trabajo'] },
]

const INICIALES = [
  'fecha_ingreso',
  'tipo',
  'vendedor',
  'cliente',
  'estado_venta',
  'plan',
]

export default function EditorReportMaker() {
  const [negocios, setNegocios] = useState<Negocio[]>([
    'INTERNET',
    'PORTABILIDAD',
    'LINEA_NUEVA',
  ])
  const [todosCampos, setTodosCampos] = useState(false)
  const [columnas, setColumnas] = useState<string[]>(INICIALES)
  const [busqueda, setBusqueda] = useState('')
  const [soloResultados, setSoloResultados] = useState(false)
  const [plantillasAbiertas, setPlantillasAbiertas] = useState(false)
  const [categoriasAbiertas, setCategoriasAbiertas] = useState<string[]>([])
  const tablaRef = useRef<HTMLDivElement>(null)
  const barraRef = useRef<HTMLDivElement>(null)
  const [anchoTabla, setAnchoTabla] = useState(0)
  useEffect(() => {
    const tabla = tablaRef.current
    if (!tabla) return
    const medir = () => setAnchoTabla(tabla.scrollWidth)
    const observer = new ResizeObserver(medir)
    observer.observe(tabla)
    const contenido = tabla.querySelector('table')
    if (contenido) observer.observe(contenido)
    medir()
    return () => observer.disconnect()
  }, [])
  function rangoRapido(periodo: string): [string, string] {
    const partes = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Argentina/Buenos_Aires', year:'numeric', month:'2-digit', day:'2-digit'}).formatToParts(new Date())
    const y = Number(partes.find(p => p.type === 'year')?.value)
    const m = Number(partes.find(p => p.type === 'month')?.value)
    const d = Number(partes.find(p => p.type === 'day')?.value)
    const fecha = (a:number,b:number,d:number) => new Date(Date.UTC(a,b-1,d)).toISOString().slice(0,10)
    const hoy = fecha(y,m,d)
    if (periodo === 'Hoy') return [hoy,hoy]
    if (periodo === 'Este mes') return [fecha(y,m,1),hoy]
    if (periodo === 'Mes anterior') return [fecha(y,m-1,1),fecha(y,m,0)]
    return [fecha(y,1,1),hoy]
  }
  function periodoRapido(periodo: string) {
    const [inicio,fin] = rangoRapido(periodo)
    setDesde(inicio); setHasta(fin)
  }
  const [constructorAbierto, setConstructorAbierto] = useState(true)
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(true)
  const [arrastrada, setArrastrada] = useState<string | null>(null)
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [filtros, setFiltros] = useState<Filtro[]>([])
  const [registros, setRegistros] = useState<RegistroPreview[]>([])
  const [consultando, setConsultando] = useState(false)
  const [errorConsulta, setErrorConsulta] = useState('')
  const [consultaRealizada, setConsultaRealizada] = useState(false)
  const [busquedaParcial, setBusquedaParcial] = useState(false)
  const [examinadas, setExaminadas] = useState(0)
  const [opciones, setOpciones] = useState<Record<string, string[]>>({})
  const [cargandoOpciones, setCargandoOpciones] = useState(false)
  const [errorOpciones, setErrorOpciones] = useState('')
  const [opcionesParciales, setOpcionesParciales] = useState(false)
  const [busquedasMultiples, setBusquedasMultiples] = useState<Record<number, string>>({})
  const [bandejas, setBandejas] = useState<BandejaReportMaker[]>([])
  const [bandejaSeleccionada, setBandejaSeleccionada] = useState('')
  const [nombreBandeja, setNombreBandeja] = useState('')
  const [procesandoBandeja, setProcesandoBandeja] = useState(false)
  const [mensajeBandeja, setMensajeBandeja] = useState('')

  async function cargarBandejas() {
    try {
      const respuesta = await fetch('/api/reportmaker/bandejas', { cache: 'no-store' })
      const datos = await respuesta.json()
      if (!respuesta.ok) throw new Error(datos.error || 'No se pudieron cargar las bandejas.')
      setBandejas(Array.isArray(datos.bandejas) ? datos.bandejas : [])
    } catch (error) {
      setMensajeBandeja(error instanceof Error ? error.message : 'Error al cargar bandejas.')
    }
  }

  useEffect(() => { void cargarBandejas() }, [])

  function aplicarBandeja(id: string) {
    setBandejaSeleccionada(id)
    const bandeja = bandejas.find(b => b.id === id)
    if (!bandeja) return
    const c = bandeja.configuracion
    setNegocios(c.negocios)
    setColumnas(c.columnas)
    setTodosCampos(c.todosCampos)
    setDesde(c.desde)
    setHasta(c.hasta)
    setFiltros(c.filtros.map((f, indice) => ({ ...f, id: indice + 1 })))
    setRegistros([])
    setConsultaRealizada(false)
    setErrorConsulta('')
    setBusquedaParcial(false)
    setExaminadas(0)
    setBusquedasMultiples({})
    setNombreBandeja(bandeja.nombre)
    setMensajeBandeja(`Bandeja «${bandeja.nombre}» recuperada. Generá la vista previa para consultar.`)
  }

  async function guardarBandeja() {
    const nombre = nombreBandeja.trim()
    if (!nombre || procesandoBandeja) return
    setProcesandoBandeja(true)
    setMensajeBandeja('')
    try {
      const respuesta = await fetch('/api/reportmaker/bandejas', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre, configuracion: { negocios, columnas, todosCampos, desde, hasta, filtros } }),
      })
      const datos = await respuesta.json()
      if (!respuesta.ok) throw new Error(datos.error || 'No se pudo guardar la bandeja.')
      await cargarBandejas()
      setBandejaSeleccionada(datos.bandeja.id)
      setMensajeBandeja('Bandeja guardada correctamente.')
    } catch (error) {
      setMensajeBandeja(error instanceof Error ? error.message : 'Error al guardar bandeja.')
    } finally { setProcesandoBandeja(false) }
  }

  async function eliminarBandeja() {
    if (!bandejaSeleccionada || procesandoBandeja) return
    const bandeja = bandejas.find(b => b.id === bandejaSeleccionada)
    if (!window.confirm(`¿Eliminar la bandeja «${bandeja?.nombre ?? ''}»?`)) return
    setProcesandoBandeja(true)
    setMensajeBandeja('')
    try {
      const respuesta = await fetch('/api/reportmaker/bandejas', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: bandejaSeleccionada }),
      })
      const datos = await respuesta.json()
      if (!respuesta.ok) throw new Error(datos.error || 'No se pudo eliminar la bandeja.')
      setBandejaSeleccionada('')
      setNombreBandeja('')
      await cargarBandejas()
      setMensajeBandeja('Bandeja eliminada.')
    } catch (error) {
      setMensajeBandeja(error instanceof Error ? error.message : 'Error al eliminar bandeja.')
    } finally { setProcesandoBandeja(false) }
  }

  const claveCamposOpciones = [...new Set(filtros.filter(f => ['igual', 'uno_de', 'no_uno_de'].includes(f.operador)).map(f => f.campo))].sort().join(',')
  useEffect(() => {
    setErrorOpciones('')
    setOpcionesParciales(false)
    if (!desde || !hasta || desde > hasta || !negocios.length || !claveCamposOpciones) {
      setCargandoOpciones(false)
      setOpciones({})
      return
    }
    const controlador = new AbortController()
    setCargandoOpciones(true)
    setOpciones({})
    const espera = setTimeout(() => { controlador.abort(); setCargandoOpciones(false); setErrorOpciones('La consulta de opciones demoró demasiado. Podés escribir el valor o reducir el período.') }, 30000)
    fetch('/api/reportmaker/opciones', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ negocios, desde, hasta, campos: claveCamposOpciones.split(',') }), signal: controlador.signal,
    }).then(async respuesta => {
      const datos = await respuesta.json()
      if (!respuesta.ok) throw new Error(datos.error || 'Error al cargar opciones')
      setOpciones(datos.opciones ?? {})
      setOpcionesParciales(Boolean(datos.busquedaParcial))
    }).catch(error => { if (!controlador.signal.aborted) { setOpciones({}); setErrorOpciones(error.message || 'No se pudieron cargar las opciones.') } })
      .finally(() => { clearTimeout(espera); if (!controlador.signal.aborted) setCargandoOpciones(false) })
    return () => { clearTimeout(espera); controlador.abort() }
  }, [negocios, desde, hasta, claveCamposOpciones])

  const columnasEfectivas = useMemo(
    () => todosCampos ? CAMPOS.map(c => c.id) : columnas,
    [todosCampos, columnas]
  )

  const camposSeleccionados = columnasEfectivas
    .map(id => CAMPOS.find(c => c.id === id))
    .filter((campo): campo is (typeof CAMPOS)[number] => Boolean(campo))

  function alternarNegocio(id: Negocio) {
    setNegocios(actual =>
      actual.includes(id)
        ? actual.filter(n => n !== id)
        : [...actual, id]
    )
  }

  function alternarColumna(id: string) {
    setColumnas(actual => {
      if (actual.includes(id)) return actual.filter(c => c !== id)
      
      return [...actual, id]
    })
  }

  function moverColumna(indice: number, direccion: number) {
    setColumnas(actual => {
      const destino = indice + direccion
      if (destino < 0 || destino >= actual.length) return actual
      const copia = [...actual]
      ;[copia[indice], copia[destino]] = [copia[destino], copia[indice]]
      return copia
    })
  }

  function agregarFiltro() {
    setFiltros(actual => actual.length >= 4 ? actual : [
      ...actual,
      {
        id: Math.max(0, ...actual.map(f => f.id)) + 1,
        campo: 'tipo',
        operador: 'igual',
        valor: '',
        union: 'AND',
      },
    ])
  }

  function actualizarFiltro(id: number, cambios: Partial<Filtro>) {
    setFiltros(actual =>
      actual.map(f => f.id === id ? { ...f, ...cambios } : f)
    )
  }

  async function consultarVistaPrevia() {
    if (consultando) return
    setErrorConsulta('')
    setConsultaRealizada(false)
    setRegistros([])
    setConsultando(true)
    try {
      const respuesta = await fetch('/api/reportmaker/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ negocios, desde, hasta, filtros }),
      })
      const datos: RespuestaPreview = await respuesta.json()
      if (!respuesta.ok) {
        throw new Error(datos.error || 'No se pudo consultar la vista previa.')
      }
      setRegistros(Array.isArray(datos.registros) ? datos.registros : [])
      setExaminadas(datos.examinadas ?? 0)
      setBusquedaParcial(Boolean(datos.busquedaParcial))
      setConsultaRealizada(true)
    } catch (error) {
      setErrorConsulta(error instanceof Error ? error.message : 'Error inesperado.')
    } finally {
      setConsultando(false)
    }
  }

  const [exportando, setExportando] = useState<'xlsx' | 'csv' | null>(null)
  const [errorExportacion, setErrorExportacion] = useState('')

  async function exportar(formato: 'xlsx' | 'csv') {
    if (exportando || !puedeExportar) return
    setErrorExportacion('')
    setExportando(formato)
    try {
      const respuesta = await fetch('/api/reportmaker/export', {
        method: 'POST',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify({negocios,desde,hasta,columnas:columnasEfectivas,filtros,formato}),
      })
      if (!respuesta.ok) {
        const datos = await respuesta.json().catch(() => ({}))
        throw new Error(datos.error || 'No se pudo exportar.')
      }
      const blob = await respuesta.blob()
      const url = URL.createObjectURL(blob)
      const enlace = document.createElement('a')
      enlace.href = url
      enlace.download = `ReportMaker_${desde}_${hasta}.${formato}`
      document.body.appendChild(enlace)
      enlace.click()
      enlace.remove()
      URL.revokeObjectURL(url)
    } catch (error) {
      setErrorExportacion(error instanceof Error ? error.message : 'Error inesperado.')
    } finally {
      setExportando(null)
    }
  }

  const puedeConsultar = negocios.length > 0 &&
    columnasEfectivas.length > 0 &&
    Boolean(desde && hasta && desde <= hasta) &&
    filtros.length <= 4 && filtros.every(f =>
      ['vacio', 'no_vacio'].includes(f.operador) || f.valor.trim().length > 0
    )

  const puedeExportar = puedeConsultar &&
    columnasEfectivas.every(c => CAMPOS_DISPONIBLES.has(c)) &&
    !consultando && !exportando

  function nuevoReporte() {
    if (consultando || exportando || procesandoBandeja) return
    setSoloResultados(false)
    setNegocios(NEGOCIOS.map(n => n.id))
    setColumnas([...INICIALES]); setTodosCampos(false)
    setDesde(''); setHasta(''); setFiltros([])
    setRegistros([]); setConsultaRealizada(false); setExaminadas(0); setBusquedaParcial(false)
    setErrorConsulta(''); setErrorExportacion(''); setBusquedasMultiples({})
    setBusqueda(''); setCategoriasAbiertas([]); setConstructorAbierto(true); setFiltrosAbiertos(true)
    setBandejaSeleccionada(''); setNombreBandeja(''); setMensajeBandeja(''); setPlantillasAbiertas(false)
  }
  const periodoActivo = ["Hoy","Este mes","Mes anterior","Este año"].find(p => {
    const [inicio,fin] = rangoRapido(p)
    return desde === inicio && hasta === fin
  })
  return (
    <div className="space-y-3">
      <div className="flex justify-end gap-2">
        <button type="button" disabled={consultando || !!exportando || procesandoBandeja} onClick={nuevoReporte} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-600">Nuevo reporte</button>
        <button type="button" aria-pressed={soloResultados} onClick={() => { setSoloResultados(v => !v); window.scrollTo({top:0,behavior:'auto'}) }} className="rounded-lg border border-blue-500 px-3 py-2 text-sm text-blue-700 dark:text-blue-300">{soloResultados ? 'Editar reporte' : 'Ampliar resultados'}</button>
      </div>
      <div hidden={soloResultados} className={soloResultados ? 'hidden' : 'space-y-3'}>
      {/* REPORTMAKER_R2 */}
      <section className="rounded-xl border bg-white p-3 sm:p-4 dark:border-slate-700 dark:bg-slate-800">
        <button type="button" aria-expanded={plantillasAbiertas} onClick={() => setPlantillasAbiertas(v => !v)} className="flex w-full items-center justify-between font-semibold">Mis plantillas {bandejaSeleccionada && <span className="text-xs font-normal">{bandejas.find(b => b.id === bandejaSeleccionada)?.nombre}</span>}<span>{plantillasAbiertas ? "−" : "+"}</span></button><div hidden={!plantillasAbiertas}>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <select aria-label="Bandeja guardada" value={bandejaSeleccionada} onChange={e => aplicarBandeja(e.target.value)}
            className="w-full rounded-lg border p-2 text-gray-900 dark:border-slate-700 dark:text-slate-100 dark:bg-slate-800">
            <option value="">Seleccionar plantilla guardada</option>
            {bandejas.map(b => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </select>
          <input aria-label="Nombre de la bandeja" value={nombreBandeja} maxLength={60}
            onChange={e => setNombreBandeja(e.target.value)} placeholder="Nombre de la nueva plantilla"
            className="w-full rounded-lg border p-2 text-gray-900 dark:border-slate-700 dark:text-slate-100 dark:bg-slate-800" />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={guardarBandeja} disabled={procesandoBandeja || !nombreBandeja.trim()}
            className="rounded-lg bg-red-700 px-4 py-2 text-sm text-white disabled:opacity-50">Guardar plantilla</button>
          <button type="button" onClick={eliminarBandeja} disabled={procesandoBandeja || !bandejaSeleccionada}
            className="rounded-lg border border-red-700 px-4 py-2 text-sm text-red-700 disabled:opacity-50 dark:text-red-300">Eliminar plantilla</button>
        </div>
        {mensajeBandeja && <p role="status" className="mt-3 text-sm text-gray-700 dark:text-slate-300">{mensajeBandeja}</p>}
        </div><div className="mt-3 grid gap-3 border-t pt-3 lg:grid-cols-2 dark:border-slate-700"><div><p className="mb-2 text-sm font-medium">Período del informe</p><div className="mb-2 flex flex-wrap gap-1">{["Hoy","Este mes","Mes anterior","Este año"].map(p => <button key={p} type="button" onClick={() => periodoRapido(p)} aria-pressed={periodoActivo === p} className={`rounded-md border px-2 py-1 text-xs ${periodoActivo === p ? "border-blue-600 bg-blue-700 text-white" : "hover:bg-gray-100 dark:border-slate-600 dark:hover:bg-slate-700"}`}>{p}</button>)}</div>        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm text-gray-800 dark:text-slate-200">
            Desde
            <input
              type="date"
              value={desde}
              onChange={e => setDesde(e.target.value)}
              className="mt-1 block w-full rounded border p-2 text-gray-900 dark:border-slate-700 dark:text-slate-100 dark:bg-slate-800"
            />
          </label>

          <label className="text-sm text-gray-800 dark:text-slate-200">
            Hasta
            <input
              type="date"
              value={hasta}
              onChange={e => setHasta(e.target.value)}
              className="mt-1 block w-full rounded border p-2 text-gray-900 dark:border-slate-700 dark:text-slate-100 dark:bg-slate-800"
            />
          </label>
        </div>

        {desde && hasta && desde > hasta && (
          <p className="mt-2 text-sm text-red-700 dark:text-red-300">
            El período seleccionado no es válido.
          </p>
        )}

</div><div><p className="mb-1 text-sm font-medium">Negocios</p>        <div className="flex flex-wrap gap-2">
          {NEGOCIOS.map(negocio => (
            <label
              key={negocio.id}
              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 ${negocios.includes(negocio.id) ? negocio.id === "INTERNET" ? "border-blue-500 bg-blue-50 dark:bg-blue-950" : negocio.id === "PORTABILIDAD" ? "border-rose-500 bg-rose-50 dark:bg-rose-950" : "border-violet-500 bg-violet-50 dark:bg-violet-950" : "dark:border-slate-700"}`}
            >
              <input
                type="checkbox"
                checked={negocios.includes(negocio.id)}
                onChange={() => alternarNegocio(negocio.id)}
              />
              <span>
                <span className="block font-medium text-gray-900 dark:text-slate-100">
                  {negocio.nombre}
                </span>
              </span>
            </label>
          ))}
        </div>
</div></div>
      </section>
      <section className="rounded-xl border bg-white p-3 sm:p-4 dark:border-slate-700 dark:bg-slate-800">
        <button type="button" aria-expanded={constructorAbierto} onClick={() => setConstructorAbierto(v => !v)} className="flex w-full items-center justify-between text-left font-semibold">Columnas del reporte · {camposSeleccionados.length}<span>{constructorAbierto ? "−" : "+"}</span></button>
        <div hidden={!constructorAbierto}>

        <div className="mt-2 flex flex-wrap gap-4 text-sm text-gray-800 dark:text-slate-200">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={!todosCampos}
              onChange={() => setTodosCampos(false)}
            />
            Seleccionar columnas
          </label>

          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={todosCampos}
              onChange={() => setTodosCampos(true)}
            />
            Todos los Campos
          </label>
        </div>

        {!todosCampos ? (
          <>
            <div className="grid gap-4 lg:grid-cols-2"><div className="min-w-0">
            <p className="mt-4 text-sm text-gray-500 dark:text-slate-400">
              Columnas seleccionadas: {columnas.length} de {CAMPOS.length}
            </p>

            <div className="relative"><input
              aria-label="Buscar campo"
              value={busqueda}
              onChange={e => setBusqueda(e.target.value)}
              placeholder="Buscar campo..."
              className="mt-3 w-full rounded-lg border p-2 pr-9 text-gray-900 dark:border-slate-700 dark:text-slate-100 dark:bg-slate-800"
            />

            {busqueda && <button type="button" aria-label="Limpiar búsqueda" onClick={() => setBusqueda("")} className="absolute right-2 top-4 rounded px-2 py-1 text-gray-500 dark:text-slate-300">×</button>}</div>
            <div className="mt-3 space-y-1.5">
              {CATEGORIAS.map(categoria => {
                const disponibles = categoria.ids
                  .map(id => CAMPOS.find(c => c.id === id))
                  .filter((c): c is (typeof CAMPOS)[number] => Boolean(c))
                  .filter(c =>
                    c.etiqueta.toLowerCase().includes(busqueda.toLowerCase())
                  )

                if (disponibles.length === 0) return null

                return (
                  <details key={categoria.nombre} open={!!busqueda || categoriasAbiertas.includes(categoria.nombre)} onToggle={e => { if (busqueda) return; const abierto = e.currentTarget.open; setCategoriasAbiertas(actual => abierto ? actual.includes(categoria.nombre) ? actual : [...actual, categoria.nombre] : actual.filter(n => n !== categoria.nombre)) }} className="rounded-lg border p-2 dark:border-slate-700">
                    <summary className="cursor-pointer font-semibold text-gray-900 dark:text-slate-100">
                      {categoria.nombre} · {disponibles.length}
                    </summary>

                    <div className="mt-2 grid gap-x-3 gap-y-1 sm:grid-cols-2">
                      {disponibles.map(campo => (
                        <label
                          key={campo.id}
                          className="flex items-center gap-2 text-sm text-gray-800 dark:text-slate-200"
                        >
                          <input
                            type="checkbox"
                            checked={columnas.includes(campo.id)}
                            onChange={() => alternarColumna(campo.id)}
                          />
                          {campo.etiqueta}
                        </label>
                      ))}
                    </div>
                  </details>
                )
              })}
            </div>

            </div><div className="min-w-0">
            <h3 className="mt-4 font-semibold text-gray-900 dark:text-slate-100">
              Orden de columnas
            </h3>

            <div className="mt-2 space-y-1">
              {camposSeleccionados.map((campo, indice) => (
                <div
                  key={campo.id}
                  draggable
                  onDragStart={e => { setArrastrada(campo.id); e.dataTransfer.setData("text/plain", campo.id) }}
                  onDragEnd={() => setArrastrada(null)}
                  onDragOver={e => e.preventDefault()}
                  onDrop={e => { e.preventDefault(); if (arrastrada && arrastrada !== campo.id) setColumnas(actual => { const siguiente = actual.filter(id => id !== arrastrada); siguiente.splice(indice, 0, arrastrada); return siguiente }); setArrastrada(null) }}
                  className="flex cursor-grab items-center justify-between gap-2 rounded-lg border px-2 py-1 dark:border-slate-700"
                >
                  <span className="text-sm text-gray-800 dark:text-slate-200">
                    <span aria-hidden="true" className="mr-2 text-gray-400">⠿</span>{indice + 1}. {campo.etiqueta}
                  </span>

                  <div className="flex gap-2">
                    <button type="button" aria-label={`Quitar ${campo.etiqueta}`} onClick={() => alternarColumna(campo.id)} className="rounded border px-2 text-red-600 dark:border-slate-700 dark:text-red-300">×</button>
                    <button
                      type="button"
                      disabled={indice === 0}
                      onClick={() => moverColumna(indice, -1)}
                      className="rounded border px-2 py-0.5 text-gray-900 disabled:opacity-30 dark:border-slate-700 dark:text-slate-100"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={indice === columnas.length - 1}
                      onClick={() => moverColumna(indice, 1)}
                      className="rounded border px-2 py-0.5 text-gray-900 disabled:opacity-30 dark:border-slate-700 dark:text-slate-100"
                    >
                      ↓
                    </button>
                  </div>
                </div>
              ))}
            </div><button type="button" onClick={() => setColumnas([])} className="mt-2 text-xs text-red-700 dark:text-red-300">Limpiar selección</button></div></div>
          </>
        ) : (
          <p className="mt-4 rounded-lg bg-gray-100 p-3 text-sm text-gray-700 dark:bg-slate-900 dark:text-slate-300">
            Se incluirán todos los campos disponibles del catálogo,
            sin límite de columnas.
          </p>
        )}
        </div>
      </section>

      <section className="rounded-xl border bg-white p-3 sm:p-4 dark:border-slate-700 dark:bg-slate-800">        <div className="flex items-center justify-between gap-2"><button type="button" aria-expanded={filtrosAbiertos} onClick={() => setFiltrosAbiertos(v => !v)} className="font-semibold">Filtros avanzados · {filtros.length || "Sin filtros"} {filtrosAbiertos ? "−" : "+"}</button>
        <button
          type="button"
          onClick={() => { setFiltrosAbiertos(true); agregarFiltro() }}
          disabled={filtros.length >= 4}
          className="rounded-lg bg-red-700 px-3 py-2 text-sm text-white"
        >
          + Agregar filtro ({filtros.length}/4)
        </button></div>
        {!filtrosAbiertos && filtros.length > 0 && <p className="mt-2 text-xs text-gray-600 dark:text-slate-300">{filtros.map((f,i) => `${i ? f.union === "AND" ? "Y " : "O " : ""}${CAMPOS.find(c => c.id === f.campo)?.etiqueta ?? f.campo} · ${f.operador.replaceAll("_"," ")} ${f.valor.replaceAll("\n",", ")}`).join("  |  ")}</p>}
        <div hidden={!filtrosAbiertos}>
        {errorOpciones && <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-300">{errorOpciones}</p>}
        {opcionesParciales && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">La lista de valores disponibles puede ser parcial.</p>}
        <div className="mt-2 space-y-2">
          {filtros.map((filtro, indice) => (
            <div
              key={filtro.id}
              className="grid gap-2 rounded-lg border p-2 sm:grid-cols-4 dark:border-slate-700"
            >
              <select
                value={filtro.campo}
                onChange={e =>
                  actualizarFiltro(filtro.id, { campo: e.target.value })
                }
                className="rounded border p-2 text-sm text-gray-900 dark:border-slate-700 dark:text-slate-100 dark:bg-slate-800"
              >
                {CAMPOS.filter(c => CAMPOS_FILTRABLES.some(id => id === c.id)).map(c => (
                  <option key={c.id} value={c.id}>
                    {c.etiqueta}
                  </option>
                ))}
              </select>

              <select
                value={filtro.operador}
                onChange={e =>
                  actualizarFiltro(filtro.id, {
                    operador: e.target.value as Filtro['operador'],
                  })
                }
                className="rounded border p-2 text-sm text-gray-900 dark:border-slate-700 dark:text-slate-100 dark:bg-slate-800"
              >
                <option value="igual">Es igual a</option>
                <option value="contiene">Contiene</option>
                <option value="comienza_con">Comienza con</option>
                <option value="distinto">No es igual a</option>
                <option value="no_contiene">No contiene</option>
                <option value="no_comienza_con">No comienza con</option>
                <option value="termina_con">Termina con</option>
                <option value="vacio">Está vacío</option>
                <option value="no_vacio">No está vacío</option>
                <option value="uno_de">Es uno de</option>
                <option value="no_uno_de">No es uno de</option>
              </select>

              {['uno_de', 'no_uno_de'].includes(filtro.operador) ? (
                <div className="rounded-lg border p-2 text-sm text-gray-900 dark:border-slate-700 dark:text-slate-100 dark:bg-slate-800">
                  <input
                    value={busquedasMultiples[filtro.id] ?? ''}
                    onChange={evento => setBusquedasMultiples(actual => ({
                      ...actual, [filtro.id]: evento.target.value
                    }))}
                    placeholder="Buscar valores..."
                    className="mb-2 w-full rounded border p-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                  {(() => {
                    const seleccionados = filtro.valor ? filtro.valor.split('\n') : []
                    const buscar = (busquedasMultiples[filtro.id] ?? '')
                      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
                    const visibles = (opciones[filtro.campo] ?? []).filter(valor =>
                      valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                        .toLowerCase().includes(buscar)
                    )
                    const alternar = (valor: string, marcado: boolean) => {
                      const siguientes = marcado
                        ? [...new Set([...seleccionados, valor])]
                        : seleccionados.filter(v => v !== valor)
                      actualizarFiltro(filtro.id, { valor: siguientes.join('\n') })
                    }
                    return (
                      <>
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <span>{seleccionados.length} seleccionados</span>
                          <button type="button"
                            className="rounded border px-2 py-1 dark:border-slate-700"
                            onClick={() => actualizarFiltro(filtro.id, {
                              valor: [...new Set([...seleccionados, ...visibles])].join('\n')
                            })}
                          >
                            Seleccionar visibles
                          </button>
                        </div>
                        <div className="max-h-44 space-y-1 overflow-y-auto">
                          {visibles.map(valor => (
                            <label key={valor} className="flex items-center gap-2">
                              <input type="checkbox"
                                checked={seleccionados.includes(valor)}
                                onChange={evento => alternar(valor, evento.target.checked)}
                              />
                              <span>{valor}</span>
                            </label>
                          ))}
                        </div>
                        {opcionesParciales && (
                          <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                            Lista parcial: seleccionar visibles no incluye valores no encontrados.
                          </p>
                        )}
                        {visibles.length === 0 && (
                          <p className="text-xs text-gray-500 dark:text-slate-400">Sin coincidencias.</p>
                        )}
                      </>
                    )
                  })()}
                </div>
              ) : ['vacio', 'no_vacio'].includes(filtro.operador) ? (
                <span className="rounded border bg-gray-50 p-2 text-sm text-gray-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
                  No requiere valor
                </span>
              ) : filtro.operador === 'igual' && opciones[filtro.campo]?.length ? (
                <select
                  value={filtro.valor}
                  onChange={e => actualizarFiltro(filtro.id, { valor: e.target.value })}
                  className="rounded border p-2 text-sm text-gray-900 dark:border-slate-700 dark:text-slate-100 dark:bg-slate-800"
                >
                  <option value="">Seleccionar valor</option>
                  {filtro.valor && !opciones[filtro.campo].includes(filtro.valor) &&
                    <option value={filtro.valor}>{filtro.valor}</option>}
                  {opciones[filtro.campo].map(valor =>
                    <option key={valor} value={valor}>{valor}</option>)}
                </select>
              ) : (
                <input
                  value={filtro.valor}
                  onChange={e => actualizarFiltro(filtro.id, { valor: e.target.value })}
                  placeholder={
                    filtro.operador === 'comienza_con'
                      ? 'Ejemplo: T1'
                      : filtro.operador === 'contiene'
                        ? 'Escribir texto a buscar'
                        : cargandoOpciones
                          ? 'Cargando opciones...'
                          : 'Valor'
                  }
                  className="rounded border p-2 text-sm text-gray-900 dark:border-slate-700 dark:text-slate-100 dark:bg-slate-800"
                />
              )}

              <div className="flex gap-2">
                {indice > 0 && (
                  <select
                    value={filtro.union}
                    onChange={e =>
                      actualizarFiltro(filtro.id, {
                        union: e.target.value as Union,
                      })
                    }
                    className="min-w-0 flex-1 rounded border p-2 text-sm text-gray-900 dark:border-slate-700 dark:text-slate-100 dark:bg-slate-800"
                  >
                    <option value="AND">Y</option>
                    <option value="OR">O</option>
                  </select>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setFiltros(actual =>
                      actual.filter(f => f.id !== filtro.id)
                    )
                  }
                  className="rounded border px-2 py-1 text-sm text-red-700 dark:border-slate-700 dark:text-red-300"
                >
                  Quitar
                </button>
              </div>
            </div>
          ))}
        </div>
        </div>
      </section>

      </div>
      <section className="rounded-xl border bg-white p-3 sm:p-4 dark:border-slate-700 dark:bg-slate-800">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-slate-100">
          Vista previa de operaciones
        </h2>
        <p className="mt-2 text-sm text-gray-600 dark:text-slate-300">
          Negocios: {negocios.length ? NEGOCIOS.filter(n => negocios.includes(n.id)).map(n => n.nombre).join(', ') : 'Ninguno'}
          {' · '}Columnas: {camposSeleccionados.length}
        </p>
        <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">
          Vista previa de hasta 100 coincidencias. XLSX y CSV aplican los mismos filtros y exportan hasta 10.000 registros.
        </p>
        <div className="sticky top-0 z-10 mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-white py-2 dark:bg-slate-800">
        <button
          type="button"
          onClick={consultarVistaPrevia}
          disabled={!puedeConsultar || consultando}
          className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {consultando ? 'Consultando Supabase...' : 'Generar vista previa'}
        </button>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => exportar('xlsx')}
            disabled={!puedeExportar}
            className="rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50">
            {exportando === 'xlsx' ? 'Generando XLSX...' : 'Exportar XLSX'}
          </button>
          <button type="button" onClick={() => exportar('csv')}
            disabled={!puedeExportar}
            className="rounded-lg bg-gray-800 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50">
            {exportando === 'csv' ? 'Generando CSV...' : 'Exportar CSV'}
          </button>
        </div>
        </div>
        {errorExportacion && <p className="mt-2 text-sm text-red-700 dark:text-red-300" role="alert">{errorExportacion}</p>}
        {columnasEfectivas.some(c => !CAMPOS_DISPONIBLES.has(c)) &&
          <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">Para exportar, quitá los campos todavía no disponibles.</p>}

        {!desde || !hasta ? (
          <p className="mt-2 text-sm text-gray-600 dark:text-slate-300">Seleccioná las fechas Desde y Hasta para consultar.</p>
        ) : null}
        {errorConsulta && <p className="mt-3 text-sm text-red-700 dark:text-red-300" role="alert">{errorConsulta}</p>}
        {consultaRealizada && (
          <p className="mt-3 text-sm text-gray-700 dark:text-slate-300" role="status">
            {registros.length} operaciones en la vista previa (máximo 100).
            {' '}Se examinaron {examinadas} operaciones.
            {busquedaParcial && ' Se alcanzó el límite de exploración; puede haber más resultados.'}
          </p>
        )}
        <div ref={barraRef} aria-label="Desplazamiento horizontal de resultados" tabIndex={0} onScroll={e => { if (tablaRef.current) tablaRef.current.scrollLeft = e.currentTarget.scrollLeft }} className="mt-3 overflow-x-auto"><div style={{width: anchoTabla, height: 1}} /></div>
        <div ref={tablaRef} onScroll={e => { if (barraRef.current) barraRef.current.scrollLeft = e.currentTarget.scrollLeft }} className={`${soloResultados ? "max-h-[78vh]" : "max-h-[65vh]"} overflow-auto rounded-lg border dark:border-slate-700`}>
          <table className="min-w-full text-left text-sm">
            <thead className="sticky top-0 z-10">
              <tr>
                {camposSeleccionados.map(campo => (
                  <th key={campo.id} className="whitespace-nowrap border bg-gray-100 px-2 py-2 text-gray-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                    {campo.etiqueta}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {registros.map((registro, indice) => (
                <tr key={String(registro.id_operacion ?? indice)} className="even:bg-gray-50 dark:even:bg-slate-900/30 hover:bg-blue-50 dark:hover:bg-slate-700/60">
                  {camposSeleccionados.map(campo => (
                    <td key={campo.id} className="whitespace-nowrap border px-2 py-1.5 text-gray-800 dark:border-slate-700 dark:text-slate-200">
                      {CAMPOS_DISPONIBLES.has(campo.id)
                        ? String(registro[campo.id] ?? '')
                        : <span className="italic text-amber-700 dark:text-amber-300">Pendiente</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {consultaRealizada && registros.length === 0 && (
          <p className="mt-3 text-sm text-gray-600 dark:text-slate-300">No se encontraron operaciones para los criterios seleccionados.</p>
        )}
      </section>
    </div>
  )
}
