import { NextResponse } from 'next/server'
import { createClient } from '../../../../../../utils/supabase/server'
import { createAdminClient } from '../../../../../../utils/supabase/admin'
import { prepararItecFija } from '../../../../../../lib/reportes/itecFija'

export async function POST(request: Request) {
  try {
    const sb = await createClient()
    const {data:{user}} = await sb.auth.getUser()
    if (!user) return NextResponse.json({error:'No autenticado.'},{status:401})
    const {data:profile} = await sb.from('profiles').select('rol,activo').eq('id',user.id).single()
    if (!profile?.activo || !['ADMIN','SUPERVISOR','BBOO'].includes(String(profile.rol ?? '').trim().toUpperCase()))
      return NextResponse.json({error:'Sin permisos para validar.'},{status:403})

    const fd = await request.formData()
    const archivo = fd.get('archivo')
    if (!(archivo instanceof File) || !archivo.name.toLowerCase().endsWith('.csv'))
      return NextResponse.json({error:'Seleccioná un CSV de ITEC FIJA.'},{status:400})
    if (archivo.size > 10 * 1024 * 1024)
      return NextResponse.json({error:'El CSV supera 10 MB.'},{status:400})

    const admin = createAdminClient()
    const resultado = await prepararItecFija(admin, archivo, user.id)
    if (!resultado) return NextResponse.json({error:'Los 44 encabezados no corresponden a ITEC FIJA.'},{status:400})
    const {hoja, encontrados, pendientes, existentes, duplicadas, preventasOmitidas, ventas} = resultado
    const nuevos = ventas.length
    return NextResponse.json({
      ok:true,tipo:'ITEC_FIJA',reporte:'ITEC FIJA (solo validación)',
      archivo:archivo.name,filas_archivo:hoja.cantidadFilas,columnas:hoja.cantidadColumnas,
      registros_encontrados:encontrados,registros_validos:nuevos,
      registros_descartados:encontrados - nuevos,
      nuevas:nuevos,existentes,duplicados_archivo:duplicadas,
      preventas_omitidas:preventasOmitidas,
      pendientes, cantidad_pendientes:pendientes.length,
      mensaje:'Validación finalizada. No se creó ni modificó ninguna venta.',
    })
  } catch (error: unknown) {
    console.error('Validación ITEC FIJA',error)
    return NextResponse.json({error:error instanceof Error ? error.message : 'Error de validación'},{status:500})
  }
}
