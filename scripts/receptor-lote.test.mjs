import test from 'node:test'
import assert from 'node:assert/strict'
import { puedeRecibirLote } from '../lib/receptorLote.ts'

const terreno = {activo:true, rol:'TERRENO', vendedor:'LT Prueba'}
const medio = 'LUCOM TERRENO'

test('Terreno admite la sigla LT exacta incluso con espacios y minúsculas', () => {
  assert.equal(puedeRecibirLote(terreno, medio), true)
  assert.equal(puedeRecibirLote({...terreno, vendedor:' lt  Prueba '}, medio), true)
})

test('excluye otros grupos y coincidencias parciales', () => {
  for (const vendedor of ['L1 Prueba','LT2 Prueba','Prueba LT','',null]) {
    assert.equal(puedeRecibirLote({...terreno, vendedor}, medio), false)
  }
})

test('el grupo LT no sustituye los permisos de recepción', () => {
  assert.equal(puedeRecibirLote({...terreno, activo:false}, medio), false)
  assert.equal(puedeRecibirLote({...terreno, rol:'VENDEDOR'}, medio), false)
  assert.equal(puedeRecibirLote(null, medio), false)
  assert.equal(puedeRecibirLote(terreno, 'OTROS'), false)
})

test('Cadetería conserva sus receptores activos sin exigir LT', () => {
  const cadete = {activo:true, rol:'CADETERIA', vendedor:null}
  assert.equal(puedeRecibirLote(cadete, 'CADETERIA'), true)
  assert.equal(puedeRecibirLote(cadete, medio), false)
  assert.equal(puedeRecibirLote(terreno, 'CADETERIA'), false)
})
