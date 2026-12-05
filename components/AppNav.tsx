'use client'

import Link from 'next/link'

import { useEffect, useState } from 'react'

import CerrarSesion from '../app/CerrarSesion'

type Actual =

  | 'VENTAS'

  | 'MIS_VENTAS'

  | 'MIS_CONSULTAS'

  | 'COTIZADOR'

  | 'GESTION_VENTAS'


  | 'VENTAS_GRUPO'
  | 'SUPER'

  | 'REPORTES'
  | 'LOGISTICA'
  | 'ENTREGAS'

  | 'ADMIN'

  | 'PORTAL'

type Props = {

  rol: string

  actual?: Actual

  variante?: 'rojo' | 'claro'

  puedeGestionarVentas?: boolean

  modo?: 'desktop' | 'mobile-trigger'
  adminEnAvatar?: boolean

}

let perfilGrupoPromise: Promise<any> | null = null

function cargarPerfilGrupoCompartido() {
  if (!perfilGrupoPromise) {
    perfilGrupoPromise = fetch('/api/ventas-grupo/perfil', {
      method: 'GET',
      cache: 'no-store',
    })
      .then(async (respuesta) => {
        if (!respuesta.ok) {
          throw new Error('No se pudo cargar el perfil de grupo')
        }

        return respuesta.json()
      })
      .catch((error) => {
        perfilGrupoPromise = null
        throw error
      })
  }

  return perfilGrupoPromise
}

const items = [

  { key: 'VENTAS', label: 'Ventas', href: '/ventas', roles: ['VENDEDOR', 'SUPERVISOR', 'ADMIN', 'BBOO', 'TERRENO'] },

  { key: 'MIS_VENTAS', label: 'Mis Ventas', href: '/mis-ventas', roles: ['VENDEDOR', 'SUPERVISOR', 'ADMIN', 'BBOO', 'TERRENO'] },

  { key: 'MIS_CONSULTAS', label: 'Mis Consultas', href: '/mis-consultas', roles: ['VENDEDOR', 'SUPERVISOR', 'ADMIN', 'TERRENO'] },

  { key: 'COTIZADOR', label: 'Cotizador', href: '/cotizador', roles: ['VENDEDOR', 'SUPERVISOR', 'ADMIN', 'BBOO', 'TERRENO'] },

  { key: 'PORTAL', label: 'Portal', href: '/portal', roles: ['VENDEDOR', 'SUPERVISOR', 'ADMIN', 'BBOO', 'TERRENO'] },

  { key: 'GESTION_VENTAS', label: 'Gestión de Ventas', href: '/gestion-ventas', roles: ['VENDEDOR', 'SUPERVISOR', 'ADMIN', 'BBOO'] },

  { key: 'VENTAS_GRUPO', label: 'Ventas del Grupo', href: '/ventas-grupo', roles: ['VENDEDOR', 'TERRENO'] },


  { key: 'REPORTES', label: 'Reportes', href: '/reportes', roles: ['VENDEDOR', 'TERRENO', 'SUPERVISOR', 'ADMIN', 'BBOO', 'CADETERIA'] },
  { key: 'LOGISTICA', label: 'Logística', href: '/logistica', roles: ['SUPERVISOR', 'ADMIN', 'BBOO'] },
  { key: 'ENTREGAS', label: 'Mis Entregas', href: '/cadeteria', roles: ['CADETERIA', 'TERRENO'] },

  { key: 'ADMIN', label: 'ADMIN', href: '/admin', roles: ['ADMIN'] },

] as const

function Icono({ tipo }: { tipo: Actual }) {

  const base = 'h-[18px] w-[18px] shrink-0'

  if (tipo === 'VENTAS') return <svg className={base} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-7h6v7"/></svg>

  if (tipo === 'MIS_VENTAS') return <svg className={base} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h8M8 15h5"/></svg>

  if (tipo === 'MIS_CONSULTAS') return <svg className={base} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 5h16v12H9l-5 4V5Z"/><path d="M8 9h8M8 13h5"/></svg>

  if (tipo === 'COTIZADOR') return <svg className={base} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 10h2M12 10h2M16 10h1M8 14h2M12 14h2M16 14h1M8 18h2M12 18h5"/></svg>

  if (tipo === 'GESTION_VENTAS' || tipo === 'VENTAS_GRUPO') return <svg className={base} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>

  if (tipo === 'SUPER') return <svg className={base} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/><path d="m4 7 5-4 5 5 6-6"/></svg>

  if (tipo === 'REPORTES') return <svg className={base} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 19V5a2 2 0 0 1 2-2h9l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><path d="M14 3v6h6M8 17v-4M12 17V9M16 17v-6"/></svg>

  if (tipo === 'ENTREGAS') return <svg className={base} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="15" rx="2"/><path d="M7 10h10M7 14h5"/><path d="m14 16 2 2 4-4"/></svg>

  if (tipo === 'LOGISTICA') return <svg className={base} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h11v11H3z"/><path d="M14 9h4l3 3v5h-7z"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="19" r="2"/><path d="M14 19H9M3 19h2"/></svg>

  return <svg className={base} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21h-4v-.09A1.7 1.7 0 0 0 8.6 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3v-4h.09A1.7 1.7 0 0 0 4.6 8.6a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3h4v.09A1.7 1.7 0 0 0 15.4 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9c.13.37.34.7.6 1 .3.28.68.42 1.1.4H21v4h-.09A1.7 1.7 0 0 0 19.4 15Z"/></svg>

}

function abrirVentanaAuxiliar(key: Actual, href: string) {

  const nombre =

    key === 'COTIZADOR'

      ? 'lucom-cotizador'

      : 'lucom-portal'

  const margen = 60

  const anchoDisponible = window.screen.availWidth || 1440

  const altoDisponible = window.screen.availHeight || 900

  const ancho = Math.min(1500, Math.max(900, anchoDisponible - margen * 2))

  const alto = Math.min(1000, Math.max(700, altoDisponible - margen * 2))

  const izquierda = Math.max(0, Math.round((anchoDisponible - ancho) / 2))

  const arriba = Math.max(0, Math.round((altoDisponible - alto) / 2))

  const ventana = window.open(

    href,

    nombre,

    [

      `width=${ancho}`,

      `height=${alto}`,

      `left=${izquierda}`,

      `top=${arriba}`,

      'resizable=yes',

      'scrollbars=yes',

      'toolbar=no',

      'location=no',

      'menubar=no',

      'status=no',

    ].join(',')

  )

  if (ventana) {

    ventana.focus()

    return

  }

  // Respaldo si el navegador bloquea la ventana emergente.

  window.location.href = href

}

function esVentanaAuxiliar(key: Actual) {

  return key === 'COTIZADOR' || key === 'PORTAL'

}

export default function AppNav({ rol, actual, variante = 'rojo', puedeGestionarVentas = false, modo = 'desktop', adminEnAvatar = false }: Props) {

  const [abierto, setAbierto] = useState(false)

  const [montado, setMontado] = useState(false)

  const [siglaVendedor, setSiglaVendedor] = useState<string | null>(null)

  const [perfilGrupoCargado, setPerfilGrupoCargado] = useState(false)

  useEffect(() => {

    setMontado(true)

  }, [])

  useEffect(() => {

    let activo = true

    async function cargarPerfilGrupo() {

      if (!['VENDEDOR', 'TERRENO'].includes(rol)) {

        if (activo) {

          setSiglaVendedor(null)

          setPerfilGrupoCargado(true)

        }

        return

      }

      try {

        const datos = await cargarPerfilGrupoCompartido()

        if (activo) {

          setSiglaVendedor(

            typeof datos?.sigla === 'string'

              ? datos.sigla.toUpperCase()

              : null

          )

          setPerfilGrupoCargado(true)

        }

      } catch {

        if (activo) {

          setSiglaVendedor(null)

          setPerfilGrupoCargado(true)

        }

      }

    }

    cargarPerfilGrupo()

    return () => {

      activo = false

    }

  }, [rol])

  const visibles = items.filter((item) => {
    if (adminEnAvatar && item.key === 'ADMIN') return false

    const rolPermitido = item.roles.some((permitido) => permitido === rol)

    if (!rolPermitido) return false

    if (item.key === 'GESTION_VENTAS') {

      if (rol === 'BBOO' || rol === 'SUPERVISOR' || rol === 'ADMIN') return true

      if (rol === 'VENDEDOR') {

        if (!perfilGrupoCargado) {

          return puedeGestionarVentas

        }

        return siglaVendedor === 'L1'

      }

      return false

    }

    if (item.key === 'VENTAS_GRUPO') {

      if (!['VENDEDOR', 'TERRENO'].includes(rol)) return false

      if (!perfilGrupoCargado) return false

      if (!siglaVendedor) return false

      return siglaVendedor !== 'L1'

    }

    return true

  })

  useEffect(() => {

    if (!abierto) return

    const cerrar = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false) }

    window.addEventListener('keydown', cerrar)

    document.body.style.overflow = 'hidden'

    return () => {

      window.removeEventListener('keydown', cerrar)

      document.body.style.overflow = ''

    }

  }, [abierto])

  if (!montado) {

    if (modo === 'mobile-trigger') {

      return <div aria-hidden="true" className="h-10 w-10 shrink-0 min-[1400px]:hidden" />

    }

    return <div aria-hidden="true" className="h-10 w-full" />

  }

  if (modo === 'mobile-trigger') {

    return (

      <>

        <button type="button" onClick={() => setAbierto(true)} aria-label="Abrir menú" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white hover:bg-white/15 min-[1400px]:hidden">

          <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M4 7h16M4 12h16M4 17h16"/></svg>

        </button>

        {abierto && (

          <div className="fixed inset-0 z-[100] min-[1400px]:hidden">

            <button type="button" aria-label="Cerrar menú" onClick={() => setAbierto(false)} className="absolute inset-0 bg-black/45 backdrop-blur-[1px]" />

            <aside className="absolute inset-y-0 left-0 flex w-[min(84vw,340px)] flex-col bg-[#161b22] text-white shadow-2xl">

              <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">

                <div>

                  <div className="text-sm font-black">Plataforma de Gestión Lucom</div>

                  <div className="mt-1 text-[11px] text-white/55">Navegación</div>

                </div>

                <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar" className="rounded-lg p-2 text-white/80 hover:bg-white/10 hover:text-white">

                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 6 12 12M18 6 6 18"/></svg>

                </button>

              </div>

              <nav aria-label="Navegación principal móvil" className="flex-1 space-y-1 overflow-y-auto p-3">

                {visibles.map((item) => {

                  const activo = actual === item.key

                  const clases = activo

                    ? 'flex w-full items-center gap-3 rounded-lg bg-white/10 px-3 py-3 text-left text-sm font-bold text-white'

                    : 'flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-semibold text-white/75 hover:bg-white/8 hover:text-white'

                  if (esVentanaAuxiliar(item.key)) {

                    return (

                      <button

                        key={item.key}

                        type="button"

                        onClick={() => {

                          setAbierto(false)

                          abrirVentanaAuxiliar(item.key, item.href)

                        }}

                        className={clases}

                      >

                        <Icono tipo={item.key} />

                        {item.label}

                      </button>

                    )

                  }

                  return (

                    <Link

                      key={item.key}

                      href={item.href}

                      onClick={() => setAbierto(false)}

                      className={clases}

                    >

                      <Icono tipo={item.key} />

                      {item.label}

                    </Link>

                  )

                })}

              </nav>

              <div className="border-t border-white/10 p-4 [&_button]:w-full [&_button]:border-white/20 [&_button]:text-white [&_button]:hover:bg-white/10">

                <CerrarSesion />

              </div>

            </aside>

          </div>

        )}

      </>

    )

  }

  return (

    <nav aria-label="Navegación principal" className="flex items-center justify-center gap-0">

      {visibles.map((item) => {

        const activo = actual === item.key

        const clases = variante === 'rojo'

          ? activo

            ? 'relative flex shrink-0 flex-col items-center gap-1 rounded-lg bg-white/10 px-2 py-2 text-center text-[10px] font-bold leading-tight text-white after:absolute after:inset-x-2.5 after:-bottom-[7px] after:h-[3px] after:rounded-full after:bg-white xl:text-[11px] 2xl:text-[11px]'

            : 'flex shrink-0 flex-col items-center gap-1 rounded-lg px-2 py-2 text-center text-[10px] font-semibold leading-tight text-red-50 transition-colors hover:bg-white/10 hover:text-white xl:text-[11px] 2xl:text-[11px]'

          : activo

            ? 'flex shrink-0 items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700'

            : 'flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 hover:text-gray-900'

        if (esVentanaAuxiliar(item.key)) {

          return (

            <button

              key={item.key}

              type="button"

              onClick={() => abrirVentanaAuxiliar(item.key, item.href)}

              className={clases}

              title={`Abrir ${item.label} en ventana auxiliar`}

            >

              {variante === 'rojo' && <Icono tipo={item.key} />}

              {item.label}

            </button>

          )

        }

        return (

          <Link key={item.key} href={item.href} className={clases}>

            {variante === 'rojo' && <Icono tipo={item.key} />}

            {item.label}

          </Link>

        )

      })}

    </nav>

  )

}
