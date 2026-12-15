import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lineaNueva, validarCamposMovil } from '../lib/camposMovil.ts'

const anterior = { compania_actual: 'PERSONAL', modalidad_actual: 'PRE' }

test('Portabilidad admite únicamente las compañías y modalidades vigentes al cambiar', () => {
  for (const compania_actual of ['PERSONAL', 'MOVISTAR', 'TUENTI']) {
    for (const modalidad_actual of ['POS', 'PRE']) {
      assert.equal(validarCamposMovil('PORTA', {}, { compania_actual, modalidad_actual }, compania_actual), null)
    }
  }
  for (const valor of ['CLARO', 'OTRA', '', null, ['PERSONAL'], 123]) {
    assert.ok(validarCamposMovil('PORTA', anterior, { compania_actual: valor }, valor))
    assert.ok(validarCamposMovil('PORTA', anterior, { modalidad_actual: valor }, 'PERSONAL'))
  }
})

test('Los valores históricos pueden conservarse sin habilitarlos para otras ventas', () => {
  const historico = { compania_actual: ' Otro ', modalidad_actual: 'Abono' }
  assert.equal(validarCamposMovil('PORTA', historico, historico, null), null)
  assert.equal(validarCamposMovil('PORTA', historico, { modalidad_actual: 'POS' }, null), null)
  assert.ok(validarCamposMovil('PORTA', anterior, historico, 'Otro'))
})

test('Cambiar compañía o plan exige un origen compatible', () => {
  const cambio = { compania_actual: 'TUENTI' }
  assert.ok(validarCamposMovil('PORTA', anterior, cambio, 'PERSONAL'))
  assert.ok(validarCamposMovil('PORTA', anterior, {}, 'TUENTI', true))
  assert.equal(validarCamposMovil('PORTA', anterior, cambio, ' tuenti ', true), null)
})

test('Línea Nueva y FWA tienen valores fijos, incluso con datos históricos vacíos', () => {
  assert.deepEqual(lineaNueva, { compania_actual: 'CLARO', modalidad_actual: 'POS' })
  for (const es_fwa of [false, true]) {
    const historico = { es_fwa, compania_actual: null, modalidad_actual: null }
    assert.equal(validarCamposMovil('LINEA_NUEVA', historico, {}, null), null)
    assert.equal(validarCamposMovil('LINEA_NUEVA', historico, lineaNueva, null), null)
    for (const cambio of [{ compania_actual: 'PERSONAL' }, { modalidad_actual: 'PRE' }, { modalidad_actual: null }]) {
      assert.ok(validarCamposMovil('LINEA_NUEVA', historico, cambio, null))
    }
  }
})
