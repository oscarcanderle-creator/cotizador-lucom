import Link from 'next/link'
import { redirect } from 'next/navigation'
import AppHeader from '../../../components/AppHeader'
import { obtenerAccesoCancelaciones } from './acceso'
import GestionCancelacionesClient from './GestionCancelacionesClient'
import type { EstadoAuditoria, ListadoCancelaciones } from './tipos'

const ruta = '/reportes/gestion-cancelaciones'
const campo = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100'
const panel = 'rounded-xl border border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-800'
const limite = 50

function validoFecha(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T12:00:00Z')
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0, 10) === s
}

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const acceso = await obtenerAccesoCancelaciones()
  if (!acceso.autorizado) redirect(acceso.motivo === 'NO_AUTENTICADO' ? '/login' : '/ventas')
  const { supabase, user, profile } = acceso
  const query = await searchParams
  const get = (key: string) => typeof query[key] === 'string' ? query[key] as string : ''
  const desde = get('desde')
  const hasta = get('hasta')
  const buscar = get('buscar').trim().slice(0, 200)
  const motivo = get('motivo').trim().slice(0, 200)
  const estadoRaw = get('estado')
  const estadoNum = estadoRaw === '' ? null : Number(estadoRaw)
  const estado = estadoNum !== null && /^\d+$/.test(estadoRaw) && Number.isSafeInteger(estadoNum) ? estadoNum : null
  const paginaNum = Number(get('pagina') || '1')
  const pagina = Number.isSafeInteger(paginaNum) && paginaNum >= 1 && paginaNum <= 100000 ? paginaNum : 1
  const errorFiltros = (desde !== '' && !validoFecha(desde)) || (hasta !== '' && !validoFecha(hasta))
    || (desde !== '' && hasta !== '' && desde > hasta)

  const { data: estadosData, error: errorEstados } = await supabase.rpc('listar_estados_auditoria')
  const estados: EstadoAuditoria[] = Array.isArray(estadosData) ? estadosData : []
  let data: ListadoCancelaciones | null = null
  let errorListado = false
  if (!errorFiltros && !errorEstados) {
    const { data: resultado, error } = await supabase.rpc('listar_gestion_cancelaciones_baf', {
      p_desde: desde || null,
      p_hasta: hasta || null,
      p_buscar: buscar || null,
      p_estado_id: estado,
      p_motivo_cierre: motivo || null,
      p_pagina: pagina,
      p_limite: limite,
    })
    if (error || !resultado || !Array.isArray(resultado.registros)) {
      console.error('Listado gestión cancelaciones BAF', error)
      errorListado = true
    } else {
      data = resultado as ListadoCancelaciones
    }
  }

  function hrefPagina(n: number) {
    const p = new URLSearchParams()
    if (desde) p.set('desde', desde)
    if (hasta) p.set('hasta', hasta)
    if (buscar) p.set('buscar', buscar)
    if (motivo) p.set('motivo', motivo)
    if (estado !== null) p.set('estado', String(estado))
    if (n > 1) p.set('pagina', String(n))
    return ruta + (p.size ? '?' + p.toString() : '')
  }

  const totalPaginas = data ? Math.max(1, Math.ceil(data.total / limite)) : 1
  const estadisticas = data ? [
    { titulo: 'Cancelaciones', valor: data.total, estilo: 'text-gray-900 dark:text-slate-100' },
    { titulo: 'Pendientes de auditoría', valor: data.pendientes, estilo: 'text-amber-700 dark:text-amber-400' },
    { titulo: 'Auditadas', valor: data.auditadas, estilo: 'text-emerald-700 dark:text-emerald-400' },
  ] : []

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900 dark:bg-slate-950 dark:text-slate-100">
      <AppHeader rol={profile.rol} usuario={profile.nombre?.trim() || user.email || 'Usuario'} actual="REPORTES"
        puedeGestionarVentas={profile.puede_gestionar_ventas === true} />
      <div className="pgl-contenedor mx-auto max-w-7xl px-4 py-6 sm:p-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">Gestión Cancelaciones BAF</h1>
            <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">Órdenes canceladas informadas por WFM.</p>
          </div>
          <Link href="/reportes" className="text-sm font-semibold text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300">Volver a Reportes</Link>
        </div>
        <form action={ruta} method="get" className={panel + ' mb-5 p-4'}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="text-xs font-medium text-gray-600 dark:text-slate-300">Fecha cierre desde
              <input name="desde" type="date" defaultValue={validoFecha(desde) ? desde : ''} className={campo + ' mt-1'} />
            </label>
            <label className="text-xs font-medium text-gray-600 dark:text-slate-300">Fecha cierre hasta
              <input name="hasta" type="date" defaultValue={validoFecha(hasta) ? hasta : ''} className={campo + ' mt-1'} />
            </label>
            <label className="text-xs font-medium text-gray-600 dark:text-slate-300">Estado auditoría
              <select name="estado" defaultValue={estado === null ? '' : String(estado)} className={campo + ' mt-1'}>
                <option value="">Todos</option>
                <option value="0">Pendiente de auditoría</option>
                {estados.map(e => <option key={e.id} value={e.id}>{e.nombre}{!e.activo ? ' (Inactivo)' : ''}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-gray-600 dark:text-slate-300">Motivo de cierre exacto
              <input name="motivo" maxLength={200} defaultValue={motivo} className={campo + ' mt-1'} placeholder="Todos los motivos" />
            </label>
            <label className="text-xs font-medium text-gray-600 dark:text-slate-300">Buscar
              <input name="buscar" maxLength={200} defaultValue={buscar} className={campo + ' mt-1'} placeholder="OT, SDS, cliente, vendedor…" />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="submit" className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">Filtrar</button>
            <Link href={ruta} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">Limpiar</Link>
          </div>
        </form>

        {(errorFiltros || errorEstados || errorListado) && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {errorFiltros ? 'Revisá el período seleccionado.' : 'No se pudieron consultar las cancelaciones. Verificá la instalación de la migración y los permisos.'}
        </div>}

        {data && <>
          <div className="mb-5 grid grid-cols-3 gap-2 sm:gap-4">
            {estadisticas.map(item => <div key={item.titulo} className={panel + ' p-3 sm:p-4'}>
              <p className="text-xs text-gray-500 dark:text-slate-400">{item.titulo}</p>
              <p className={'mt-1 text-2xl font-bold tabular-nums ' + item.estilo}>{item.valor.toLocaleString('es-AR')}</p>
            </div>)}
          </div>
          <GestionCancelacionesClient registros={data.registros} estados={estados} />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-500 dark:text-slate-400">
            <span>{data.total.toLocaleString('es-AR')} registros · Página {pagina} de {totalPaginas}</span>
            <div className="flex gap-2">
              {pagina > 1 && <Link className="rounded-lg border border-gray-300 px-4 py-2 dark:border-slate-600" href={hrefPagina(pagina - 1)}>Anterior</Link>}
              {pagina < totalPaginas && <Link className="rounded-lg border border-gray-300 px-4 py-2 dark:border-slate-600" href={hrefPagina(pagina + 1)}>Siguiente</Link>}
            </div>
          </div>
        </>}
      </div>
    </main>
  )
}
