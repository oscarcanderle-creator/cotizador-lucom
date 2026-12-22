import { timingSafeEqual } from 'node:crypto'
import { automatizacion, sincronizar } from '../../../../lib/preciosSheet'

export async function POST(request: Request) {
  const clave = automatizacion()
  const recibido = Buffer.from(request.headers.get('authorization') ?? '')
  const esperado = Buffer.from('Bearer ' + clave)
  if (!clave || recibido.length !== esperado.length || !timingSafeEqual(recibido, esperado)) {
    return new Response(null, { status: 401 })
  }
  const { ok } = await sincronizar('horaria')
  return Response.json({ ok }, { status: ok ? 200 : 503 })
}
