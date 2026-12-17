import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const leer = ruta => readFileSync(new URL('../'+ruta, import.meta.url),'utf8')
const migracion = leer('supabase/migrations/20261218100000_gestion_ventas_opciones_work_mem.sql')
const diagnostico = leer('docs/sql/diagnostico_opciones_gestion.sql')
const firma = 'public.gestion_ventas_opciones_v1(boolean)'

test('Opciones sintéticas: alcance, resultados, ACL, reversión y rechazo de configuraciones incompatibles', async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    SET work_mem='2184kB';
    CREATE FUNCTION public.gestion_ventas_opciones_v1(p_incluir_consultas boolean DEFAULT false)
    RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN
      IF current_setting('work_mem') <> current_setting('prueba.esperada') THEN
        RAISE EXCEPTION 'Memoria interna inesperada';
      END IF;
      RETURN jsonb_build_object('estados', CASE WHEN p_incluir_consultas THEN '["Venta","Consulta"]'::jsonb
        ELSE '["Venta"]'::jsonb END,'vendedores',array['A','A'],'responsables',array['B'],
        'companias',array['C'],'bboo_asignados',array['D']);
    END; $$;
    REVOKE EXECUTE ON FUNCTION ${firma} FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION ${firma} TO service_role;
  `)
  const revisar=async memoria=>{
    await db.exec("SET prueba.esperada='"+memoria+"'")
    const resultados=await db.exec(diagnostico.split('-- 4.')[0])
    const [meta,listas]=resultados.filter(r=>r.rows.length).map(r=>r.rows)
    assert.equal(listas.length,10)
    assert.deepEqual(listas.filter(r=>r.clave==='estados').map(r=>r.cantidad),[1,2])
    const [{proconfig,definicion,...estable}]=meta
    assert.equal(estable.memoria_sesion,'2184kB')
    assert.equal(estable.anon,false)
    assert.equal(estable.authenticated,false)
    assert.equal(estable.servicio,true)
    const valores=(await db.query('select gestion_ventas_opciones_v1(false) a, gestion_ventas_opciones_v1(true) b')).rows
    return {proconfig,estable,listas,valores}
  }
  const antes=await revisar('2184kB')
  await db.exec(migracion)
  const despues=await revisar('8MB')
  assert.deepEqual(despues,{...antes,proconfig:[...antes.proconfig,'work_mem=8MB']})
  await db.exec('ALTER FUNCTION '+firma+' RESET work_mem')
  assert.deepEqual(await revisar('2184kB'),antes)
  await db.exec("ALTER FUNCTION "+firma+" SET work_mem='4MB'")
  await assert.rejects(db.exec(migracion),/work_mem propio/)
  await db.exec('ROLLBACK')
  assert.deepEqual((await revisar('4MB')).proconfig,[...antes.proconfig,'work_mem=4MB'])
  await db.exec('ALTER FUNCTION '+firma+' RESET work_mem; CREATE FUNCTION gestion_ventas_opciones_v1(integer) RETURNS integer LANGUAGE sql AS $$SELECT 1$$')
  await assert.rejects(db.exec(migracion),/sobrecargas/)
  await db.exec('ROLLBACK')
  assert.deepEqual(await revisar('2184kB'),antes)
})
