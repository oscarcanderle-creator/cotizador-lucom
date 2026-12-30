import type { createAdminClient } from '../../utils/supabase/admin'
import { leerCsvClaro } from './leerCsvClaro'

const str = (v: unknown) => String(v ?? '').trim()
const norm = (v: unknown) => str(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
const emailValido = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
export const headersItec = [
  'Tipo','Id solicitud','Fecha y hora de creación','Fecha y hora de modificación',
  'Estado','Motivo de Cancelación','ID visita','Número de agente','Agente',
  'Usuario','Vendedor','Supervisor del agente','SDS','OT','Servicios',
  'Plan de internet','Cantidad decodificadores','Packs','Método de pago',
  'Titular - Apellido','Titular - Nombre','Titular - Sexo',
  'Titular - Tipo de identificación','Titular - Número de identificación',
  'Titular - Fecha de nacimiento','Titular - Tipo de teléfono',
  'Titular - Empresa celular','Titular - Número','Titular - Email',
  'Calle','Altura','Torre','Piso','Departamento','Entre calles',
  'Provincia','Localidad','Partido','Barrio','Territorio',
  'Supervisor','Gerente Regional','Gerente Nacional','Backoffice',
]
// Interpreta la fecha de ITEC como hora local argentina (UTC-03:00).
// Acepta d/m/aa, d/m/aaaa y horas de uno o dos dígitos.
function fechaCreacionItec(valor: unknown): string | null {
  const m = str(valor).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
  if (!m) return null
  const dia = Number(m[1]), mes = Number(m[2])
  const anio = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
  const hora = Number(m[4]), minuto = Number(m[5]), segundo = Number(m[6] ?? '0')
  if (anio < 2000 || mes < 1 || mes > 12 || dia < 1 || dia > 31 || hora > 23 || minuto > 59 || segundo > 59) return null
  const fecha = new Date(Date.UTC(anio, mes - 1, dia))
  if (fecha.getUTCFullYear() !== anio || fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) return null
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${anio}-${pad(mes)}-${pad(dia)}T${pad(hora)}:${pad(minuto)}:${pad(segundo)}-03:00`
}

function fechaNacimiento(v: string) {
  const t = str(v)
  if (!t || norm(t) === 'NULO') return ''
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : ''
}
function interpretar(sds: string, plan: string) {
  if (!/^[0-9]{8}(FAE|TAE)$/.test(sds)) return null
  const n = norm(plan).replace(/\s+/g,' ').trim()
  const anadir = sds.endsWith('TAE') && (!n || n === 'NULO' || n === 'NULL')
  if (anadir) return {anadir:true, tv:true, plan:'AÑADIR TV'}
  const m = n.match(/^(?:INTERNET SIMETRICO )?(200|500|800)\s*MB$/)
  if (!m) return null
  return {anadir:false,tv:sds.endsWith('TAE'),plan:`${m[1]} MB`}
}

type Admin = ReturnType<typeof createAdminClient>

// Cargar de nuevo al confirmar. El índice único de cada campo protege la escritura concurrente.
async function clavesBaf(admin: Admin) {
  const porSds = new Map<string, string>()
  const porOt = new Map<string, string>()
  let ultimoId: number | undefined
  for (;;) {
    const consulta = admin.from('gestion_producto_baf')
      .select('id,sds,orden_trabajo').order('id').limit(1000)
    if (ultimoId !== undefined) consulta.gt('id', ultimoId)
    const { data, error } = await consulta
    if (error || !data) throw new Error('No se pudieron verificar los SDS y OT existentes en PGL.')
    if (!data.length) break
    for (const gestion of data) {
      const sds = str(gestion.sds).toUpperCase()
      const ot = str(gestion.orden_trabajo)
      if (sds) porSds.set(sds, ot)
      if (ot) porOt.set(ot, sds)
    }
    ultimoId = data[data.length - 1].id
  }
  return { porSds, porOt }
}

export async function prepararItecFija(admin: Admin, archivo: File, actorId: string) {
  const hoja = await leerCsvClaro(await archivo.arrayBuffer())
  const [cabecera, ...filas] = hoja.filas
  if (!cabecera || cabecera.length !== headersItec.length ||
      !headersItec.every((h,i) => str(cabecera[i]) === h)) return null

  const registros = filas.filter(f => f.some(v => str(v)) && !str(f[0]).startsWith('Filtros aplicados:'))
  const pendientes: {fila:number;sds:string;ot:string;motivos:string[]}[] = []
  const ventas = []
  let existentes = 0, duplicadas = 0, preventasOmitidas = 0
  const sdsArchivo = new Map<string, string>()
  const otArchivo = new Map<string, string>()
  let claves: Awaited<ReturnType<typeof clavesBaf>> | undefined
  const mapa = new Map<string, string>()
  for (const [i,f] of registros.entries()) {
    const fila = i + 2
    const tipo = str(f[0]).toUpperCase()
    if (tipo === 'PV') {
      preventasOmitidas++
      continue
    }
    const sds = str(f[12]).toUpperCase(), ot = str(f[13]), vendedorDni = str(f[9])
    const observar = (motivo: string) => pendientes.push({fila,sds,ot,motivos:[motivo]})
    if (tipo !== 'V') {
      observar('Tipo de registro no reconocido. Solo se importan ventas V.')
      continue
    }
    if (norm(ot) === 'NO ASIGNADA') {
      observar('Descartada: OT No Asignada (venta cancelada por mala carga)')
      continue
    }
    if (!claves) {
      claves = await clavesBaf(admin)
      const {data, error} = await admin.from('profiles').select('id,dni_vendedor,activo').not('dni_vendedor','is',null)
      if (error) throw new Error('No se pudieron consultar los vendedores.')
      for (const vendedor of data ?? []) {
        if (vendedor.activo) mapa.set(str(vendedor.dni_vendedor), vendedor.id)
      }
    }
    if (claves.porOt.has(ot) && claves.porOt.get(ot) !== sds) {
      observar('OT ya registrada en PGL con otro SDS o sin SDS.')
      continue
    }
    if (claves.porSds.has(sds)) {
      if (ot && claves.porSds.get(sds) && claves.porSds.get(sds) !== ot) {
        observar('SDS ya registrado en PGL con otra OT.')
      } else existentes++
      continue
    }
    if (sdsArchivo.get(sds) === ot) {
      duplicadas++
      continue
    }
    if (otArchivo.has(ot) || sdsArchivo.has(sds)) {
      observar(otArchivo.has(ot) ? 'OT repetida en el CSV con otro SDS.' : 'SDS repetido en el CSV con otra OT.')
      continue
    }
    const prod = interpretar(sds,str(f[15]))
    const telefono = str(f[27]).replace(/\s+/g,'')
    const tv = prod?.tv ?? false
    const q = str(f[16]); const decos = tv ? (q ? Number(q)-1 : 0) : 0
    const motivos:string[]=[]
    if (!prod) motivos.push('SDS o plan sin equivalencia')
    const fechaItec = fechaCreacionItec(f[2])
    if (!fechaItec) motivos.push('Fecha de creación ITEC inválida')
    if (!/^[0-9]{8}$/.test(ot)) motivos.push('OT inválida')
    if (!mapa.has(vendedorDni)) motivos.push('Vendedor inexistente o inactivo')
    if (!['DNI','CUIT','LC','LE'].includes(norm(f[22]))) motivos.push('Documento no admitido')
    if (!str(f[23]).replace(/\D/g,'')) motivos.push('Documento vacío')
    if (!str(f[19]) || !str(f[20])) motivos.push('Nombre o apellido vacío')
    if (!/^[1-46-9]\d{9}$/.test(telefono)) motivos.push('Teléfono inválido')
    if (!emailValido(str(f[28]))) motivos.push('Email inválido')
    if (!str(f[29]) || !str(f[30]) || !str(f[36])) motivos.push('Domicilio incompleto')
    if (tv && q && (!/^\d+$/.test(q) || !Number.isInteger(decos) || decos<0 || decos>2))
      motivos.push('Decodificadores inválidos')
    if (!prod || motivos.length) {pendientes.push({fila,sds,ot,motivos});continue}
    const payload = {
      sds,ot,tipo_itec:'V',fecha_creacion_itec:fechaItec,dni_vendedor:vendedorDni,vendedor_id:mapa.get(vendedorDni),actor_id:actorId,
      tipo_documento:norm(f[22]),dni:str(f[23]).replace(/\D/g,''),
      apellido:str(f[19]),nombre:str(f[20]),fecha_nacimiento:fechaNacimiento(str(f[24])),
      telefono,email:str(f[28]),domicilio:`${str(f[29])} ${str(f[30])}`.trim(),
      piso:str(f[32]),dpto:str(f[33]),entre_calles:str(f[34]),barrio:str(f[38]),
      localidad:str(f[36]),cia_celular:norm(f[26]),
      plan:prod.plan,anadir_tv:prod.anadir,tv:prod.tv,decos,
    }
    sdsArchivo.set(sds, ot)
    otArchivo.set(ot, sds)
    ventas.push({ fila, payload })
  }
  return { hoja, encontrados: registros.length, pendientes, existentes, duplicadas, preventasOmitidas, ventas }
}
