import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const leer = p => readFileSync(join(process.cwd(), p), 'utf8')
const ruta = 'app/reportes/gestion-cancelaciones/'
const sql = leer('supabase/migrations/20261216170000_gestion_cancelaciones_baf.sql')
const acciones = leer(ruta + 'actions.ts')
const page = leer(ruta + 'page.tsx')
const formulario = leer(ruta + 'GestionCancelacionesClient.tsx')
const acceso = leer(ruta + 'acceso.ts')
const maestro = leer('app/admin/estados-auditoria/page.tsx')
const nav = leer('components/admin/MaestroEstados.tsx')
const reportes = leer('app/reportes/page.tsx')

test('la entrada de Reportes y el control del servidor admiten los tres roles', () => {
  assert.match(reportes, /\['ADMIN', 'SUPERVISOR', 'BBOO'\]\.includes\(profile\.rol\)[\s\S]*?href="\/reportes\/gestion-cancelaciones"/)
  assert.match(acceso, /!\['ADMIN', 'SUPERVISOR', 'BBOO'\]\.includes/)
  assert.match(acceso, /profile\?\.activo/)
  assert.match(acciones, /await obtenerAccesoCancelaciones\(\)/)
  assert.match(maestro, /profile\.rol !== 'ADMIN'/)
  assert.doesNotMatch([acceso, acciones, maestro, page].join('\n'), /createAdminClient|SUPABASE_SERVICE_ROLE/)
})

test('las llamadas RPC de las pantallas coinciden con la migración', () => {
  const funciones = new Map([...sql.matchAll(/CREATE FUNCTION public\.(\w+)\(([\s\S]*?)\)\s*RETURNS/g)]
    .map(m => [m[1], [...new Set(m[2].match(/\bp_\w+\b/g) ?? [])].sort()]))
  for (const texto of [acciones, page, maestro]) {
    for (const m of texto.matchAll(/\.rpc\('([^']+)'\s*(?:,\s*\{([\s\S]*?)\})?\)/g)) {
      assert.ok(funciones.has(m[1]), 'RPC no definida: ' + m[1])
      const argumentos = [...new Set([...((m[2] ?? '').matchAll(/\b(p_\w+)\s*:/g))].map(a => a[1]))].sort()
      assert.deepEqual(argumentos, funciones.get(m[1]), m[1])
    }
  }
})

test('el Auditor no se envía desde el cliente y el estado fijo no se ofrece en un selector', () => {
  assert.doesNotMatch(acciones, /p_auditor|p_actor/)
  assert.match(acciones, /p_updated_at_esperado: esperado \|\| null/)
  assert.match(formulario, /registro\.estado_auditoria_id !== null/)
  assert.match(formulario, /\{fijo \? <div[\s\S]*? : <select name="estado_auditoria_id"/)
  assert.match(formulario, /quedarán establecidos definitivamente/)
  assert.match(sql, /NEW\.estado_auditoria_id IS DISTINCT FROM OLD\.estado_auditoria_id/)
  assert.match(sql, /NEW\.auditor_id IS DISTINCT FROM OLD\.auditor_id/)
})

test('el maestro compartido es accesible desde las cuatro pestañas', () => {
  assert.match(nav, /\['BBOO', 'PORTA', 'BAF', 'AUDITORIA'\]/)
  assert.match(maestro, /tipo="AUDITORIA"/)
  assert.match(sql, /'APROBADA', 'Aprobada'/)
  assert.match(sql, /'DOMICILIO_NO_VALIDADO', 'Domicilio no Validado'/)
  assert.match(sql, /'RECHAZADA', 'Rechazada'/)
})
