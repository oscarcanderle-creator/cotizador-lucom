import test from 'node:test'
import assert from 'node:assert/strict'
import { simDespacho } from '../lib/simDespacho.ts'
import { validarSimGestion } from '../lib/validarSim.ts'

const iccid = '1234567890123456789'
test('Andreani deja la SIM vacía sin consultar unicidad', async () => {
  for (const valor of [null, '', '999999999999', iccid, '123']) {
    const sim = simDespacho(valor, ' Andreani ')
    assert.equal(sim, null)
    assert.deepEqual(await validarSimGestion({}, sim, 1), {ok:true,sim:null})
  }
})

test('otros medios mantienen el ICCID y validan su longitud', async () => {
  for (const medio of ['CADETERIA','LUCOM TERRENO',null]) {
    assert.equal(simDespacho(iccid, medio), iccid)
    assert.equal((await validarSimGestion({}, simDespacho('123', medio), 1)).ok,false)
  }
})

test('la eSIM conserva su valor operativo', () => {
  assert.equal(simDespacho('ESIM','ANDREANI'),'ESIM')
})
