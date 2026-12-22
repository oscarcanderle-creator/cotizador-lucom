import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const leer = nombre => readFileSync(new URL('../supabase/migrations/' + nombre, import.meta.url),'utf8')
const original = leer('20261220100000_sincronizacion_precios_sheet.sql')
const correctiva = leer('20261222150000_sincronizacion_precios_sheet_where.sql')
const actualizaciones = sql => [...sql.matchAll(/^\s*update\s+public\.pgl_sheet_estado\s+set\b[^;]*;/gim)].map(m => m[0])
const comprobarWhere = sql => {
  const updates = actualizaciones(sql)
  assert.equal(updates.length,3)
  for (const update of updates) assert.match(update,/\bwhere\s+id\s*=\s*true\b/i)
  assert.match(updates[1],/where\s+id\s*=\s*true\s+and\s*\(vence\s+is\s+null\s+or\s+vence\s*<=\s*now\(\)\s*\)/i)
  assert.match(updates[2],/where\s+id\s*=\s*true\s+and\s+propietario\s*=\s*p_token\s+and\s+vence\s*>\s*now\(\)/i)
}

test('todos los UPDATE identifican la fila de control, incluso al renovar o liberar el bloqueo', () => {
  comprobarWhere(correctiva)
})

test('el control de regresión detecta la migración original y un vencimiento sin agrupar', () => {
  assert.throws(() => comprobarWhere(original), assert.AssertionError)
  assert.throws(() => comprobarWhere(correctiva.replace('(vence is null or vence <= now())','vence is null or vence <= now()')), assert.AssertionError)
  assert.throws(() => comprobarWhere(correctiva.replace('and propietario = p_token and vence > now();',';')), assert.AssertionError)
})

test('la migración solo reemplaza las dos RPC y conserva SECURITY DEFINER y search_path', () => {
  const funciones = [...correctiva.matchAll(/^create or replace function public\.(pgl_sheet_\w+)\(/gm)].map(m => m[1])
  assert.deepEqual(funciones,['pgl_sheet_iniciar','pgl_sheet_finalizar'])
  assert.equal([...correctiva.matchAll(/returns boolean language plpgsql security definer set search_path = ''/gi)].length,2)
  assert.doesNotMatch(correctiva,/\b(?:grant|revoke|alter table|drop|truncate|insert into|delete from)\b/i)
  assert.doesNotMatch(correctiva,/\bset\s+(?:local\s+)?(?:safeupdate|session_replication_role)\b/i)
})
