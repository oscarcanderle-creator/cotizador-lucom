import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, realpath } from 'node:fs/promises'
import { sep } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { exclusionesConfirmadas, normalizarTelefono, validarVocalcom } from '../lib/reportes/vocalcom.ts'

const encabezado = 'Fecha;CustomerID;EntidadNombre;Campaña;Teléfono;ClickToWhatsapp;VentaChatbot;VentaVendedores'
const registro = '29/02/2024 23:59:59;001;"Nombre; prueba";A;+54 9 11-1234-5678;Sí;;No'
const leer = (s, tipo) => validarVocalcom(new TextEncoder().encode(s).buffer, tipo)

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

test('Chatbot mantiene el formato estricto y rechaza fechas y horas imposibles', () => {
  for (const fecha of ['29/02/2023 12:00:00', '01/01/2024 24:00:00', '01/01/2024 1:00:00',
    '2024-01-01 12:00', '01/01/2024 12:00', '01/01/2024']) {
    assert.equal(leer(encabezado + '\n' + registro.replace('29/02/2024 23:59:59', fecha)).resumen.rechazados, 1)
  }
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

async function baseLocal(t) {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;')
  for (const nombre of ['20261214180000_vocalcom_estructura', '20261214190000_importar_vocalcom_chatbot',
    '20261214200000_diagnostico_vocalcom_chatbot', '20261215100000_importar_vocalcom_ventas_prospectos']) {
    await db.exec(await readFile('supabase/migrations/' + nombre + '.sql', 'utf8'))
  }
  await db.exec('set role service_role')
  return db
}

test('Chatbot: lotes, incremental, historial y reversión con auditoría', async t => {
  const db = await baseLocal(t)
  const importar = async filas => (await db.query(
    "select importar_vocalcom_chatbot('00000000-0000-0000-0000-000000000001','test.csv',$1,1,2) as resultado",
    [JSON.stringify(filas)])).rows[0].resultado
  const [base] = leer(encabezado + '\n' + registro).filas
  const lote = Array.from({length: 501}, (_, i) => ({ ...base, customerid: String(i) }))
  const inicial = await importar(lote)
  assert.equal(inicial.nuevos, 501)
  assert.equal(inicial.leidos, 504)
  assert.equal((await importar(lote)).sin_cambios, 501)
  const cambio = {...lote[0], ventachatbot: 'Sí'}
  const segunda = await importar([cambio, lote[1], base])
  assert.deepEqual([segunda.nuevos, segunda.actualizados, segunda.sin_cambios], [1,1,1])
  assert.equal((await importar([cambio])).sin_cambios, 1)
  const fallo = await importar([...lote, {...base, campania: ''}])
  assert.equal(fallo.estado, 'error')
  assert.equal(fallo.actualizados, 0)
  assert.equal('diagnostico' in fallo, false)
  assert.equal('diagnostico' in inicial, false)
  const { rows: [auditoria] } = await db.query(
    'select estado, diagnostico, finalizado_en from vocalcom_importaciones where id = $1', [fallo.id])
  assert.equal(auditoria.estado, 'error')
  assert.ok(auditoria.finalizado_en)
  assert.deepEqual(auditoria.diagnostico, {
    sqlstate: '23514', etapa: 'insertar', lote: 2, restriccion: 'vocalcom_chatbot_campania_check',
  })
  assert.equal((await db.query('select count(*)::int as n from vocalcom_chatbot')).rows[0].n, 502)
  const filas = (await db.query("select importacion_id, ventachatbot from vocalcom_chatbot where customerid in ('0','1') order by customerid")).rows
  assert.deepEqual(filas.map(f => Number(f.importacion_id)), [segunda.id, inicial.id])
  assert.equal(filas[0].ventachatbot, 'Sí')
  await db.exec('set role authenticated')
  await assert.rejects(importar([base]), /permission denied/)
})

test('la confirmación debe coincidir con el total de rechazos recalculado', () => {
  assert.equal(exclusionesConfirmadas(0, null), true)
  assert.equal(exclusionesConfirmadas(3, null), false)
  assert.equal(exclusionesConfirmadas(3, '2'), false)
  assert.equal(exclusionesConfirmadas(3, 'true'), false)
  assert.equal(exclusionesConfirmadas(3, '3'), true)
})

for (const [tipo, clave, fecha, telefono, secundario] of [
  ['ventas', 'idventa1', 'fechaventa', 'nim', 'telporta'],
  ['prospectos', 'indice', 'fecha_ingreso', 'telefono', 'telefonokiosco'],
]) {
  test(tipo + ': CSV, importación incremental y auditoría en PostgreSQL aislado', async t => {
    const db = await baseLocal(t)
    const tabla = 'vocalcom_' + tipo
    // Construir el CSV de prueba desde el esquema para detectar desvíos en la lista permitida.
    const { rows } = await db.query(
      "select column_name from information_schema.columns where table_schema='public' and table_name=$1 order by ordinal_position",
      [tabla])
    const campos = rows.map(r => r.column_name).filter(c =>
      !['id', 'creado_en', 'actualizado_en', 'importacion_id'].includes(c))
    const origen = campos.filter(c => !c.endsWith('_normalizado')).reverse()
    const cabecera = [...origen, 'Extra', 'importacion_id', telefono + '_normalizado'].join(';').toUpperCase()
    const linea = cambios => {
      const fila = {
        [clave]: '0001', [fecha]: '29/02/2024 23:59:59', [telefono]: '+54 9 11-1234-5678',
        [secundario]: '011 1234 5678', ...cambios,
      }
      return [...origen.map(c => fila[c] ?? ''), 'ignorar', '999', 'ignorar'].join(';')
    }
    assert.throws(() => leer(cabecera.replace(clave.toUpperCase(), 'otra'), tipo), /encabezados/)
    assert.throws(() => leer(cabecera + ';' + clave, tipo), /encabezados/)
    const convertir = datos => leer([cabecera, linea(datos)].join('\n'), tipo).filas[0]
    assert.equal(convertir({[fecha]: '29/02/2024 23:59'})[fecha], '2024-03-01T02:59:00.000Z')
    const reales = tipo === 'ventas' ? {
      fechaventa: '2024-02-29 23:59', fechanac: '29/02/2000',
      fecha_stealth: '2024-02-29', fecha_inicio_stealth: '2024-03-01',
    } : {
      fecha_ingreso: '29/02/2024 9:01:02', ult_actualizacion: '29/02/2024 09:01:02',
      fecha_llamada: '29/02/2024 23:59:59',
    }
    const convertida = convertir(reales)
    if (tipo === 'ventas') {
      assert.equal(convertida.fechaventa, '2024-03-01T02:59:00.000Z')
      assert.equal(convertida.fechanac, '2000-02-29')
      assert.equal(convertida.fecha_stealth, '2024-02-29')
      assert.equal(convertida.fecha_inicio_stealth, '2024-03-01')
      for (const campo of ['fechanac', 'fecha_stealth', 'fecha_inicio_stealth']) {
        assert.equal(convertir({[campo]: '29/02/2024'})[campo], '2024-02-29')
        assert.equal(convertir({[campo]: '2024-02-29'})[campo], '2024-02-29')
        assert.equal(convertir({[campo]: ''})[campo], null)
        for (const valor of ['2023-02-29', '31/04/2024', '2024-02-29 12:00', '0000-01-01']) {
          assert.equal(convertir({[campo]: valor}), undefined)
        }
      }
      for (const valor of ['2024-02-30 12:00', '2024-02-29 24:00', '2024-02-29', '2024-02-29 9:00']) {
        assert.equal(convertir({fechaventa: valor}), undefined)
      }
    } else {
      for (const campo of Object.keys(reales)) {
        for (const hora of ['9', '09']) {
          assert.equal(convertir({[campo]: '29/02/2024 ' + hora + ':01:02'})[campo], '2024-02-29T12:01:02.000Z')
        }
        for (const valor of ['29/02/2023 9:01:02', '01/03/2024 24:00:00', '2024-02-29 12:00']) {
          assert.equal(convertir({[campo]: valor}), undefined)
        }
      }
    }
    const { filas, resumen } = leer([cabecera, linea({obs: 'anterior'}), linea({}),
      linea({[clave]: ''}), linea({[fecha]: '31/02/2024'}), 'corta',
      linea({[clave]: '0002', [fecha]: ''}), linea({[clave]: '0003', [fecha]: '01/03/2024'}),
    ].join('\n'), tipo)
    assert.deepEqual(resumen, {leidos: 7, validos: 3, duplicados: 1, rechazados: 3, errores: [4,5,6]})
    const [base, segunda] = filas
    assert.deepEqual(Object.keys(base).sort(), campos.sort())
    assert.equal(base[clave], '0001')
    assert.equal(base.obs, null)
    assert.equal(base[fecha], '2024-03-01T02:59:59.000Z')
    assert.equal(segunda[fecha], null)
    assert.equal(filas[2][fecha], '2024-03-01T03:00:00.000Z')
    assert.equal(base[telefono], '+54 9 11-1234-5678')
    assert.equal(base[secundario], '011 1234 5678')
    assert.equal(base[telefono + '_normalizado'], '1112345678')
    assert.equal(base[secundario + '_normalizado'], '1112345678')

    const importar = async (datos, duplicados = 0, rechazados = 0) => (await db.query(
      "select importar_vocalcom_comercial($1,'00000000-0000-0000-0000-000000000001','test.csv',$2,$3,$4) as resultado",
      [tipo, JSON.stringify(datos), duplicados, rechazados])).rows[0].resultado
    // Reprocesar el CSV con los formatos de producción en una clave independiente.
    const formatoReal = () => convertir({...reales, [clave]: 'formato'})
    assert.equal((await importar([formatoReal()])).nuevos, 1)
    const repetida = await importar([formatoReal()])
    assert.deepEqual([repetida.nuevos, repetida.actualizados, repetida.sin_cambios], [0, 0, 1])
    const inicial = await importar(filas, resumen.duplicados, resumen.rechazados)
    assert.equal(inicial.estado, 'completado')
    assert.deepEqual([inicial.tipo, inicial.nuevos, inicial.leidos, inicial.duplicados, inicial.rechazados],
      [tipo, 3, 7, 1, 3])
    assert.equal((await importar(filas)).sin_cambios, 3)
    const cambio = {...base, obs: 'actualizada'}
    const incremental = await importar([cambio, segunda, {...base, [clave]: '0004'}])
    assert.deepEqual([incremental.nuevos, incremental.actualizados, incremental.sin_cambios], [1,1,1])
    const lote = Array.from({length: 499}, (_, i) => ({...base, [clave]: 'nuevo' + i}))
    const fallo = await importar([base, ...lote, {...base, [clave]: ''}])
    assert.equal(fallo.estado, 'error')
    assert.equal('diagnostico' in fallo, false)
    const auditoria = (await db.query('select * from vocalcom_importaciones where id=$1', [fallo.id])).rows[0]
    assert.deepEqual([auditoria.nuevos, auditoria.actualizados, auditoria.diagnostico.lote,
      auditoria.diagnostico.sqlstate, auditoria.diagnostico.etapa], [0,0,2,'23514','insertar'])
    const guardados = (await db.query('select * from ' + tabla + ' where ' + clave + ' <> $1 order by ' + clave, ['formato'])).rows
    assert.deepEqual(guardados.map(r => Number(r.importacion_id)), [incremental.id, inicial.id, inicial.id, incremental.id])
    assert.equal(guardados[0].obs, 'actualizada')
    assert.equal(guardados[0][telefono + '_normalizado'], '1112345678')
    for (const rol of ['anon', 'authenticated']) {
      await db.exec('set role ' + rol)
      await assert.rejects(importar(filas), /permission denied/)
    }
  })
}

// Solo validación. Usar rutas externas al repositorio, sin imprimir filas ni rutas.
for (const tipo of ['chatbot', 'ventas', 'prospectos']) {
  const variable = 'VOCALCOM_CSV_' + tipo.toUpperCase()
  const ruta = process.env[variable] || (tipo === 'chatbot' && process.env.VOCALCOM_CSV)
  test(tipo + ': CSV local opcional', { skip: ruta ? false : 'Sin ' + variable }, async () => {
    const archivo = await realpath(ruta).catch(() => null)
    assert.ok(archivo && !archivo.startsWith(await realpath('.') + sep),
      'Configurá la variable con un archivo existente fuera del repositorio.')
    const bytes = await readFile(archivo).catch(() => null)
    assert.ok(bytes && bytes.length <= 4 * 1024 * 1024, 'Se requiere un CSV legible de hasta 4 MB.')
    const { resumen } = validarVocalcom(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), tipo)
    const esperados = { chatbot: 195, ventas: 655, prospectos: 315 }[tipo]
    assert.deepEqual(resumen, {
      leidos: esperados, validos: esperados, duplicados: 0, rechazados: 0, errores: [],
    })
  })
}
