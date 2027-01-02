import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'

const sql = archivo=>readFileSync(new URL('./migracion-historica/'+archivo+'.sql',import.meta.url),'utf8')
test('Ensayo reversible, respaldo exigido, conteos desactualizados y preservación',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  const ensayo=sql('ensayo-limpieza'), corte=sql('limpieza-definitiva')
  const tablas=corte.match(/tablas text\[\] := ARRAY\[([^\]]+)\]/)[1].match(/[a-z_]+/g)
  assert.equal(tablas.length,43)
  await db.exec(`
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id int);
    CREATE TABLE reporte_fija(id int);
    INSERT INTO reporte_fija VALUES (7);
    INSERT INTO auth.users VALUES (2);
    ${tablas.map(tabla=>'CREATE TABLE '+tabla+'(id_operacion int primary key); INSERT INTO '+tabla+' VALUES(1);').join('\n')}
    CREATE TABLE notificaciones(operacion_id int references operaciones);
    INSERT INTO notificaciones VALUES(1),(NULL);
  `)
  // Comprobar una restauración física independiente antes del ensayo destructivo.
  const copia=await db.dumpDataDir()
  const restaurada=await PGlite.create({loadDataDir:copia})
  try {
    const verificacion=await restaurada.exec(ensayo)
    assert.equal(Object.keys(verificacion.at(-2).rows[0].conteos_para_revision).length,43)
    assert.equal((await restaurada.query('SELECT count(*) n FROM operaciones')).rows[0].n,1)
  } finally {
    await restaurada.close()
  }
  const resultados=await db.exec(ensayo)
  const inventario=resultados.at(-2).rows[0].conteos_para_revision
  const cantidad=async tabla=>(await db.query('SELECT count(*) n FROM '+tabla)).rows[0].n
  assert.equal(await cantidad('operaciones'),1)
  await assert.rejects(db.exec(corte),/restauración/)
  await db.exec("ROLLBACK; SET pgl.restauracion_verificada='prueba-local'")
  await db.query("SELECT set_config('pgl.conteos_aprobados',$1,false)",[JSON.stringify(inventario)])
  await db.exec('INSERT INTO operaciones VALUES(2)')
  await assert.rejects(db.exec(corte),/conteos iniciales/)
  await db.exec('ROLLBACK; DELETE FROM operaciones WHERE id_operacion=2')
  await db.exec(corte)
  for (const tabla of tablas) assert.equal(await cantidad(tabla),0)
  for (const tabla of ['notificaciones','reporte_fija','auth.users']) assert.equal(await cantidad(tabla),1)
})
