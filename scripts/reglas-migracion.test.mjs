import test from 'node:test'
import assert from 'node:assert/strict'
import {documento,instalacion,compania,clasificar} from './migracion-historica/reglas.mjs'

test('documentos históricos sin inventar cifras',()=>{
  for(const d of ['1234567','12345678']) assert.equal(documento(d).tipo,'DNI')
  for(const d of ['123456789','0000000','CUIT 123456789','F1234567','123456']) assert.equal(documento(d),null)
  assert.equal(documento('529479').tipo,'LC')
  assert.equal(documento('LE 123456').tipo,'LE')
  assert.equal(documento('20-12345678-9').tipo,'CUIT')
})
test('instalación sin corregir días imposibles',()=>{
  const marca=new Date('2026-05-18')
  assert.equal(instalacion('Vie 22/05 – Turno Mañana',marca),'22/05/2026')
  assert.equal(instalacion('31/02',marca),null)
  assert.equal(instalacion('01/01',new Date('2026-12-31')),null)
})
test('estados de venta finales y exclusiones condicionales',()=>{
  for(const s of ['Cargado','MASTV Cargado','FWA Cargado']) assert.equal(clasificar(false,s),'FINAL')
  for(const s of ['Activa Nro Portado','Línea Nueva Activa','Línea Nueva Activa s/legajo']) assert.equal(clasificar(true,s),'FINAL')
  assert.equal(clasificar(false,'Vuelve VT'),'EXCLUSION_CONDICIONAL')
  assert.equal(clasificar(false,'MASTV'),'OTRO_ESTADO')
})
test('separa compañía y modalidad',()=>{
  assert.deepEqual(compania('Pesonal c/factura'),['PERSONAL','POS'])
  assert.deepEqual(compania('Movistar Prepago'),['MOVISTAR','PRE'])
})

import {equivalenciaAprobada} from './migracion-historica/reglas.mjs'
test('Responsable de ambos canales y ambigüedad', () => {
  const call = {nombre:'Call Lucom'}
  for (const alias of [' baflucom ', 'CALLPORTA']) {
    assert.equal(equivalenciaAprobada([call],alias,'responsable').perfil,call)
    assert.equal(equivalenciaAprobada([call,call],alias,'responsable').perfil,null)
    assert.equal(equivalenciaAprobada([],alias,'responsable').perfil,null)
    assert.equal(equivalenciaAprobada([call],alias,'bboo'),null)
  }
})
test('BBOO identificado e histórico sin cuenta', () => {
  const rolando = {nombre:'Rolando Rivero'}
  assert.equal(equivalenciaAprobada([rolando],' rolando ','bboo').perfil,rolando)
  assert.deepEqual(equivalenciaAprobada([rolando],'Carolina','bboo'),
    {perfil:null,metodo:'HISTORICO_AUTORIZADO'})
})

test('Cambio de año con día de semana explícito y consistente',()=>{
  const marca=new Date('2026-12-29')
  assert.equal(instalacion('Sáb 02/01 - Turno Mañana',marca),'02/01/2027')
  assert.equal(instalacion('Lun 04/01 - Turno Tarde',marca),'04/01/2027')
  assert.equal(instalacion('Mar 04/01 - Turno Tarde',marca),null)
})

import {destinoFila, homologar, ajustarVendedor} from './migracion-historica/reglas.mjs'
test('Exclusiones explícitas prevalecen y el número de fila no interviene',()=>{
  for (const movil of [false,true]) {
    const row = {[movil?29:30]:movil?'Activa Nro Portado':'Cargado',5:'Titular',[movil?6:4]:'12345678'}
    const check = cambios=>destinoFila(movil,i=>({...row,...cambios})[i])
    assert.equal(check({}),'FINAL')
    assert.equal(check({[movil?19:24]:' No importar '}),'EXCLUIDA_SDS')
    assert.equal(check({5:'0'}),'EXCLUIDA_NOMBRE')
    assert.equal(check({[movil?6:4]:'DNI 0000000'}),'EXCLUIDA_DOCUMENTO')
  }
  assert.equal(documento('1234567890').tipo,'CUIT')
})
test('Priorizar nombre sin marcadores, separar documentos y conservar PSR',()=>{
  const names=homologar([['1','Ana X2'],['1','Ana Pérez'],['2','Luis TT']])
  assert.deepEqual([...names],[['1','Ana Pérez'],['2','Luis']])
  const venta={vendedor_original:'PSR_L1 Uno',vendedor:'PSR_L1 Uno'}
  ajustarVendedor(venta)
  assert.equal(venta.vendedor,'L1 Uno')
  assert.equal(venta.origen_dato,'PSR')
})
