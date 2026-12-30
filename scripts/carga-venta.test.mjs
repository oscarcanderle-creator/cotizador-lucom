import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as campos from '../lib/camposMovil.ts'

// Ejecutar las dos acciones de servidor sin conectarse a Supabase.
function acciones(origenes = []) {
  const consultas = []
  const db = {
    auth: { getUser: () => ({ data: { user: { id: 'prueba' } } }) },
    from: () => db, select: () => db, order: () => db,
    eq(campo, valor) {
      if (campo === 'dni') consultas.push(valor)
      return db
    },
    single: () => ({ data: { activo: true, rol: 'VENDEDOR' } }),
    maybeSingle: () => ({ data: null }),
  }
  const modulos = {
    '@/lib/camposMovil': campos,
    '../../utils/supabase/server': { createClient: () => db },
    '../../utils/supabase/admin': { createAdminClient: () => db },
    './origenesAutorizados': { origenesAutorizados: () => origenes },
    'react/jsx-runtime': { jsx: (_, props) => props },
  }
  function cargar(archivo) {
    const codigo = readFileSync(new URL('../app/ventas/' + archivo, import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(codigo, { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
    } })
    const api = {}
    new Function('exports', 'require', outputText)(api, id => modulos[id] ?? {})
    return api
  }
  modulos['./buscarCliente'] = cargar('buscarCliente.ts')
  return { pagina: cargar('page.tsx').default(), consultas }
}

for (const [tipo, min, max] of [['DNI',7,8], ['LC',6,8], ['LE',6,8], ['CUIT',11,11]]) {
  test(tipo + ' aplica los mismos límites y formato al buscar y guardar', async () => {
    const { pagina, consultas } = acciones()
    const { buscarClientePorDocumento, guardarVenta } = await pagina
    const casos = new Map()
    for (let longitud = 1; longitud <= 12; longitud++) {
      casos.set('1'.padStart(longitud, '0'), longitud >= min && longitud <= max)
      casos.set('0'.repeat(longitud), false)
    }
    const valido = '1'.repeat(min)
    for (const extra of ['A', '.', '-', ' ', '\t', '/', ',']) {
      casos.set('1' + extra + valido.slice(1), false)
    }
    for (const numero of ['', ' ' + valido, valido + ' ', valido + '\n']) casos.set(numero, false)
    for (const [numero, valido] of casos) {
      const fd = new FormData()
      fd.set('tipo_documento', tipo)
      fd.set('dni', numero)
      const busqueda = await buscarClientePorDocumento(tipo, numero)
      const guardado = await guardarVenta(fd)
      assert.equal(busqueda.ok, valido, numero)
      assert.equal(guardado.ok, false)
      if (valido) {
        // El documento pasa y la siguiente validación detiene la venta incompleta.
        assert.match(guardado.mensaje, /nombre, apellido/)
        assert.equal(consultas.pop(), numero)
      } else {
        assert.equal(guardado.mensaje, busqueda.mensaje)
      }
      assert.equal(consultas.length, 0)
    }
  })
}

test('rechaza tipo desconocido o documento ausente', () => {
  assert.equal(campos.validarDocumentoVenta('OTRO', '12345678').ok, false)
  assert.equal(campos.validarDocumentoVenta('DNI', null).ok, false)
})

test('BAF y Añadir TV permiten omitir observaciones y mantienen los demás requisitos', async () => {
  const { guardarVenta } = await acciones(['Prueba', 'PSR']).pagina
  const fd = new FormData()
  for (const [campo, valor] of Object.entries({
    tipo_documento: 'DNI', dni: '12345678', nombre: 'Cliente', apellido: 'Prueba',
    domicilio: 'Calle 1', telefono: '3511234567', email: 'cliente@example.org',
    origen_dato: 'Prueba', servicios_nuevos_count: '1', nuevo_tipo_0: 'BAF',
    nuevo_producto_0: '1', nuevo_modalidad_0: 'Masivo', nuevo_tipo_domicilio_0: 'Casa',
    // Detener el guardado en la validación siguiente, antes de cualquier escritura.
    nuevo_decos_0: '3',
  })) fd.set(campo, valor)

  for (const agregarTv of [false, true]) {
    if (agregarTv) {
      fd.delete('nuevo_tipo_domicilio_0')
      fd.set('servicios_existentes_count', '1')
      fd.set('existente_tipo_0', 'BAF')
      fd.set('existente_modalidad_0', '2PLAY')
    }
    fd.delete('nuevo_observaciones_0')
    for (const valor of [null, '', '   ', 'Llamar por la tarde']) {
      if (valor !== null) fd.set('nuevo_observaciones_0', valor)
      assert.match((await guardarVenta(fd)).mensaje, /cantidad de decos/)
    }
  }
  fd.delete('nuevo_modalidad_0')
  assert.match((await guardarVenta(fd)).mensaje, /campos obligatorios/)
  fd.set('origen_dato', 'PSR')
  assert.match((await guardarVenta(fd)).mensaje, /ID del prospecto/)
})
