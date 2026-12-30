import assert from 'node:assert/strict'
import test from 'node:test'
import { nombreUsuario, cambiosDeNombre } from '../lib/nombreUsuario.ts'

test('normaliza mayúsculas, minúsculas y espacios', () => {
  for (const entrada of ['OSCAR CANDERLE','oscar canderle','  osCAR   CanDERLE  ','Oscar Canderle']) {
    assert.equal(nombreUsuario(entrada), 'Oscar Canderle')
  }
})
test('conserva acentos, eñes, apóstrofes y guiones', () => {
  const nombre = "María-José Núñez D'Ángelo"
  assert.equal(nombreUsuario(nombre.toUpperCase()), nombre)
  assert.equal(nombreUsuario(nombre), nombre)
})
test('propone solo cambios de nombre sin alterar el vendedor ni la entrada', () => {
  const perfil = Object.freeze({id:'1', nombre:'ANA PÉREZ', vendedor:'LT ANA'})
  assert.deepEqual(cambiosDeNombre([perfil,{id:'2',nombre:null},{id:'3',nombre:' '},{id:'4',nombre:'Ana Pérez'}]),
    [{id:'1',anterior:'ANA PÉREZ',nuevo:'Ana Pérez'}])
  assert.equal(perfil.vendedor,'LT ANA')
})
