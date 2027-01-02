export const normalizar = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase()

export function documento(valor) {
  const [,tipo,numero] = normalizar(valor).match(/^(?:(DNI|CUIT|LC|LE)\s*[:.]?\s*)?([0-9. -]+)$/) || []
  const n = numero?.replace(/[. -]/g,'')
  if (!n || /^0+$/.test(n)) return null
  const t = tipo || (n === '529479' ? 'LC' : [10,11].includes(n.length) ? 'CUIT' : 'DNI')
  const patron = {DNI:/^\d{7,8}$/,CUIT:/^\d{10,11}$/,LC:/^\d{6,8}$/,LE:/^\d{6,8}$/}
  return patron[t].test(n) ? {tipo:t, numero:n} : null
}

export function instalacion(valor, marca) {
  const fecha = valor instanceof Date ? valor.toISOString().slice(0,10).split('-').reverse().join('/') : normalizar(valor)
  const m = fecha.match(/(?:^|\s)(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?=\s|$)/)
  if (!m) return null
  const d = Number(m[1]), mes = Number(m[2]), anio = Number(m[3] || marca?.getUTCFullYear())
  let year = anio
  if (!m[3] && marca?.getUTCMonth() === 11 && mes === 1) {
    year++
    const dia = ['DOM','LUN','MAR','MIE','JUE','VIE','SAB'][new Date(Date.UTC(year,0,d)).getUTCDay()]
    if (!fecha.startsWith(dia)) return null
  }
  const f = new Date(Date.UTC(year,mes-1,d))
  if (f.getUTCDate() !== d || f.getUTCMonth()+1 !== mes) return null
  if (!m[3] && Math.abs(f-marca)>183*86400000) return null
  return [m[1].padStart(2,'0'),m[2].padStart(2,'0'),year].join('/')
}

export function compania(valor) {
  const s = normalizar(valor).replace(/^PESONAL/,'PERSONAL').replace(/^TUENTY/,'TUENTI')
  const m = s.match(/^(PERSONAL|MOVISTAR|TUENTI)(?: (C\/FACTURA|PREPAGO|PP))?$/)
  if (!m) return [valor,null]
  return [m[1],m[2] === 'C/FACTURA' ? 'POS' : m[2] ? 'PRE' : null]
}

export function clasificar(movil, estado) {
  const s = normalizar(estado)
  if ((movil ? ['ACTIVA NRO PORTADO','LINEA NUEVA ACTIVA','LINEA NUEVA ACTIVA S/LEGAJO','LINEA NUEVA ACTIVA SIN LEGAJO','LINEA NUEVA ACTIVA S LEGAJO'] :
    ['CARGADO','FWA CARGADO','MASTV CARGADO']).includes(s)) return 'FINAL'
  if (['CANCELADO','RECHAZADO','VUELVE VT','VUELVE PROSPECTOR'].includes(s)) return 'EXCLUSION_CONDICIONAL'
  return 'OTRO_ESTADO'
}

export function equivalenciaAprobada(perfiles, valor, campo) {
  const clave = normalizar(valor)
  if (campo === 'bboo' && clave === 'CAROLINA')
    return { perfil: null, metodo: 'HISTORICO_AUTORIZADO' }
  let destino
  if (campo === 'responsable' && clave === 'MARCOS') destino = 'MARCOS LUCERO'
  if (campo === 'responsable' && ['BAFLUCOM','CALLPORTA'].includes(clave)) destino = 'CALL LUCOM'
  if (campo === 'bboo' && clave === 'ROLANDO') destino = 'ROLANDO RIVERO'
  if (!destino) return null
  const candidatos = perfiles.filter(p => normalizar(p.nombre) === destino)
  const perfil = candidatos.length === 1 ? candidatos[0] : null
  return { perfil, metodo: perfil ? 'PERSONA_IDENTIFICADA' : 'SIN_RESOLVER' }
}

export function destinoFila(movil, valor) {
  const estado = clasificar(movil, valor(movil ? 29 : 30))
  if (estado !== 'FINAL') return estado
  if (normalizar(valor(movil ? 19 : 24)) === 'NO IMPORTAR') return 'EXCLUIDA_SDS'
  if (/^0+$/.test(normalizar(valor(5)))) return 'EXCLUIDA_NOMBRE'
  if (/^(?:(DNI|CUIT|LC|LE)[:.]?)?0+$/.test(normalizar(valor(movil ? 6 : 4)).replace(/[ .-]/g,''))) return 'EXCLUIDA_DOCUMENTO'
  return estado
}

const marca = /\b(?:TT|X\s*2)\b/gi
export function homologar(clientes) {
  const grupos = new Map()
  for (const [doc, original] of clientes) {
    if (!doc || !original) continue
    const nombre = original.replace(marca,' ').replace(/\s+/g,' ').replace(/^[ ,.-]+|[ ,.-]+$/g,'')
    if (!nombre) continue
    const clave = normalizar(nombre).replace(/[^A-Z ]/g,' ').split(/ +/).filter(Boolean).sort().join(' ')
    if (!clave) continue
    if (!grupos.has(doc)) grupos.set(doc, [])
    grupos.get(doc).push({nombre, clave, marcado: original.search(marca) >= 0})
  }
  const elegidos = new Map()
  for (const [doc, lista] of grupos) {
    const opciones = lista.some(x=>!x.marcado) ? lista.filter(x=>!x.marcado) : lista
    const frecuencia = new Map()
    for (const x of opciones) frecuencia.set(x.clave,(frecuencia.get(x.clave)||0)+1)
    opciones.sort((a,b)=>frecuencia.get(b.clave)-frecuencia.get(a.clave) ||
      b.clave.length-a.clave.length || Number(b.nombre!==b.nombre.toUpperCase())-Number(a.nombre!==a.nombre.toUpperCase()))
    elegidos.set(doc, opciones[0].nombre)
  }
  return elegidos
}

export function ajustarVendedor(p) {
  const original = normalizar(p.vendedor_original)
  if (original.startsWith('PSR_')) {
    p.vendedor = p.vendedor.replace(/^(PSR_)+/i,'')
    p.origen_dato = 'PSR'
  }
  if (original.includes('GRUPOC@LUCOM.COM.AR')) p.vendedor = 'Tomas Avila C1 Grupo C <grupoc@lucom.com.ar>'
  if (original.includes('EMMANUELCASTAGNA.REDES@GMAIL.COM')) p.vendedor = 'LT Emmanuel <emmanuelcastagna.baf@gmail.com>'
}
