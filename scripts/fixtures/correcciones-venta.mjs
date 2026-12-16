import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

const leer = ruta => readFileSync(new URL(ruta,import.meta.url),'utf8')
export const esquema = leer('./correcciones-venta.sql')
export const migracion = leer('../../supabase/migrations/20261215110000_correcciones_venta_atomicas.sql')
export const token = '00000000-0000-4000-8000-000000000002'
export const venta = {
  cliente:{nombre:'Bea'}, domicilio:{piso:'2'},
  esperados:{cliente:{id:6,nombre:'Ana'},domicilio:{id:7,piso:'1'}},
  productos:[{id:1,contratado:2,producto_id:3,
    oferta:{id:3,producto:'PORTABILIDAD',origen:'MOVISTAR',plan:'7GB',negocio:'MASIVO',catalogo_plan_id:4,precio_cliente:400},
    detalle:{compania_actual:'MOVISTAR',modalidad_actual:'POS'},
    esperados:{compania_actual:'PERSONAL',modalidad_actual:'PRE'}}]
}

export async function iniciar() {
  const db = new PGlite()
  await db.exec(esquema)
  await db.exec(migracion)
  return db
}

export async function ejecutar(db, nombre, args) {
  const directa = nombre === 'corregir_datos_venta'
  const sql = directa ? 'select public.corregir_datos_venta($1,$2,$3,$4) as recibo'
    : 'select public.resolver_correccion_venta($1,$2,$3,$4) as recibo'
  return (await db.query(sql,[args.p_operacion_id,args.p_clave,
    directa ? args.p_sesion_token : args.p_solicitud_id,args.p_datos])).rows[0].recibo
}
