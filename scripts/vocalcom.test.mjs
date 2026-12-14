import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { normalizarTelefono, validarVocalcom } from '../lib/reportes/vocalcom.ts'

const encabezado = 'Fecha;CustomerID;EntidadNombre;Campaña;Teléfono;ClickToWhatsapp;VentaChatbot;VentaVendedores'
const registro = '29/02/2024 23:59:59;001;"Nombre; prueba";A;+54 9 11-1234-5678;Sí;;No'
const leer = s => validarVocalcom(new TextEncoder().encode(s).buffer)

test('BOM opcional, comillas, fecha argentina y teléfono original', () => {
  for (const bom of ['', '\uFEFF']) {
    const { filas: [fila] } = leer(bom + encabezado + '\r\n' + registro)
    assert.equal(fila.fecha, '2024-03-01T02:59:59.000Z')
    assert.equal(fila.telefono, '+54 9 11-1234-5678')
    assert.equal(fila.telefono_normalizado, '1112345678')
    assert.equal(fila.entidadnombre, 'Nombre; prueba')
    assert.equal(fila.customerid, '001')
  }
  assert.equal(normalizarTelefono('011 1234 5678'), '1112345678')
  assert.equal(normalizarTelefono('5412345678'), '5412345678')
})

test('rechaza codificación, encabezados, separador y comillas inválidos', () => {
  assert.throws(() => validarVocalcom(Uint8Array.of(255).buffer), /UTF-8/)
  for (const h of [encabezado + ';extra', encabezado.replace('Fecha', 'CustomerID'), encabezado.replaceAll(';', ',')]) {
    assert.throws(() => leer(h + '\n' + registro), /encabezados/)
  }
  assert.throws(() => leer(encabezado + '\n"'), /CSV/)
})

test('descarta fechas imposibles, claves vacías y filas cortas. Última válida por clave', () => {
  const { resumen, filas } = leer([encabezado, registro, registro.replace('2024', '2023'),
    registro.replace('001', ''), 'x', registro.replace('Sí', 'No'),
    registro.replace('+54 9 ', '')].join('\n'))
  assert.deepEqual(resumen, { leidos: 6, validos: 2, duplicados: 1, rechazados: 3, errores: [3,4,5] })
  assert.equal(filas[0].clicktowhatsapp, 'No')
})

test('PostgreSQL aislado: lotes, incremental, historial y reversión con auditoría', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;')
  for (const nombre of ['20261214180000_vocalcom_estructura', '20261214190000_importar_vocalcom_chatbot']) {
    await db.exec(await readFile('supabase/migrations/' + nombre + '.sql', 'utf8'))
  }
  await db.exec('set role service_role')
  const importar = async filas => (await db.query(
    "select importar_vocalcom_chatbot('00000000-0000-0000-0000-000000000001','test.csv',$1,1,2) as resultado",
    [JSON.stringify(filas)])).rows[0].resultado
  const [base] = leer(encabezado + '\n' + registro).filas
  const lote = Array.from({length: 501}, (_, i) => ({ ...base, customerid: String(i) }))
  const inicial = await importar(lote)
  assert.equal(inicial.nuevos, 501)
  assert.equal(inicial.leidos, 504)
  const cambio = {...lote[0], ventachatbot: 'Sí'}
  const segunda = await importar([cambio, lote[1], base])
  assert.deepEqual([segunda.nuevos, segunda.actualizados, segunda.sin_cambios], [1,1,1])
  assert.equal((await importar([cambio])).sin_cambios, 1)
  const fallo = await importar([...lote, {...base, campania: ''}])
  assert.equal(fallo.estado, 'error')
  assert.equal(fallo.actualizados, 0)
  assert.equal((await db.query('select count(*)::int as n from vocalcom_chatbot')).rows[0].n, 502)
  const filas = (await db.query("select importacion_id, ventachatbot from vocalcom_chatbot where customerid in ('0','1') order by customerid")).rows
  assert.deepEqual(filas.map(f => Number(f.importacion_id)), [segunda.id, inicial.id])
  assert.equal(filas[0].ventachatbot, 'Sí')
  await db.exec('set role authenticated')
  await assert.rejects(importar([base]), /permission denied/)
})
