import { NextResponse } from 'next/server'
import { createClient } from '../../../../../../utils/supabase/server'
import { createAdminClient } from '../../../../../../utils/supabase/admin'
import { prepararItecFija } from '../../../../../../lib/reportes/itecFija'

export async function POST(request: Request) {
  try {
    const sb = await createClient()
    const {data:{user}} = await sb.auth.getUser()
    if (!user) return NextResponse.json({error:'Sesión expirada'},{status:401})
    const {data:perfil} = await sb.from('profiles').select('rol,activo').eq('id',user.id).single()
    if (!perfil?.activo || !['ADMIN','SUPERVISOR','BBOO'].includes(String(perfil.rol ?? '').trim().toUpperCase()))
      return NextResponse.json({error:'Sin permisos para importar'},{status:403})
    const fd = await request.formData()
    const archivo = fd.get('archivo')
    if (!(archivo instanceof File) || !archivo.name.toLowerCase().endsWith('.csv') || archivo.size > 10*1024*1024)
      return NextResponse.json({error:'CSV inválido o mayor a 10 MB'},{status:400})
    const admin = createAdminClient()
    const resultado = await prepararItecFija(admin, archivo, user.id)
    if (!resultado) return NextResponse.json({error:'Los 44 encabezados no corresponden a ITEC FIJA.'},{status:400})
    const {encontrados, pendientes, duplicadas, preventasOmitidas, ventas} = resultado
    let existentes = resultado.existentes
    let creadas = 0
    for (const {fila, payload} of ventas) {
      const {sds, ot} = payload
      const {data,error} = await admin.rpc('importar_venta_itec_fija',{p:payload})
      if (error) {pendientes.push({fila,sds,ot,motivos:[error.code === '23505' ? 'Conflicto de unicidad al guardar. Volvé a verificar SDS y OT.' : error.message]});continue}
      if (data?.estado==='CREADA') creadas++
      else if (data?.estado==='EXISTENTE') existentes++
      else pendientes.push({fila,sds,ot,motivos:['Respuesta desconocida de la base de datos']})
    }
    return NextResponse.json({
      ok:true,importacion_id:0,encontrados:encontrados,validos:creadas,
      descartados:encontrados - creadas,insertados:creadas,
      actualizados:0,sin_cambios:existentes,reporte:'ITEC FIJA - Ventas BAF',archivo:archivo.name,
      nuevas:creadas,existentes,duplicados_archivo:duplicadas,
      preventas_omitidas:preventasOmitidas,
      cantidad_pendientes:pendientes.length,pendientes,
      mensaje:`Importación finalizada: ${creadas} creadas, ${existentes} existentes, ${duplicadas} duplicadas en CSV, ${preventasOmitidas} PV omitidas, ${pendientes.length} pendientes.`,
    })
  } catch (e:unknown) {
    console.error('Importación ITEC FIJA',e)
    return NextResponse.json({error:e instanceof Error?e.message:'Error de importación'},{status:500})
  }
}
