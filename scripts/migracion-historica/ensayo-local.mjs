import { DatabaseSync } from 'node:sqlite'
import { normalizar } from './reglas.mjs'

// Sin claves ni conexiones externas. No sustituye la validación de catálogos y RPC.
import { readFileSync } from 'node:fs'
export async function ejecutar(fuentes, clasificar, base, equivalencias, validar) {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE ensayo(origen TEXT, fila INTEGER, estado TEXT, clase TEXT, datos TEXT, problemas TEXT, PRIMARY KEY(origen,fila))')
  const insert = db.prepare('INSERT INTO ensayo VALUES(?,?,?,?,?,?)')
  const catalogos = base ? JSON.parse(readFileSync(base+"/base.json")).catalogos : Object.fromEntries(['productos','estados_baf','estados_porta','estados_bboo','profiles','catalogo_origenes','catalogo_zonas','catalogo_tipos_domicilio','medios_despacho_chip'].map(k=>[k,[]]))
  for (const [origen,hoja,construir,contenido] of fuentes) {
    const movil = origen === 'MOVIL'
    const incidencias = {}
    const registrar = (codigo,i) => (incidencias[codigo] ??= []).push(i)
    db.exec('BEGIN')
    hoja.eachRow((r,i)=>{
      if (i===1) return
      const valor = k => String(r.getCell(k).text).trim()
      const estado = normalizar(valor(movil?29:30))
      const clase = clasificar(movil,r)
      const problemas = []
      let p = null
      try {
        if (!estado && !contenido(r)) return
        if (clase === 'FINAL') {
          if (!movil && i>8597) registrar('fueraCorteAnterior',i)
          p = construir(catalogos,r,i,equivalencias)
          if (base) {
            problemas.push(...validar(p))
            if (!p.producto_id) problemas.push('producto')
            if (!p.responsable_id) problemas.push('sinResponsable')
            if (movil && !p.bboo_id && p._diagnostico?.bbooMetodo !== 'HISTORICO_AUTORIZADO') problemas.push('sinBboo')
            if (p.advertencias.includes('VENDEDOR_SIN_PERFIL')) problemas.push('sinVendedor')
            if (!(p.estado_baf_id || p.estado_bboo_id)) problemas.push('estado')
          }
          if (!p.dni) problemas.push('documento')
          if (!valor(5)) problemas.push('cliente')
          if (!p.telefono || !/^\+?\d+$/.test(p.telefono)) problemas.push('telefono')
          if (!p.sds) problemas.push('SDS')
          if (!movil && p.tipo_producto==='BAF' && !p.orden_trabajo) problemas.push('OT')
          if (!movil && valor(27) && !p.fecha_instalacion && p.tipo_producto==='BAF') problemas.push('instalacion')
          if (!p.fecha_hora || !(p.fecha_gestion || p.fecha_carga_stl)) problemas.push('fecha')
          if (!valor(movil?4:3)) problemas.push('vendedor')
          if (!valor(1)) problemas.push('responsable')
          if (movil && !valor(24)) problemas.push('BBOO')
          if (!movil && !valor(9) && p.telefono) registrar('recuperaTel2',i)
          if (!valor(16)) registrar('usaMarca',i)
        }
      } catch (e) {
        problemas.push(e.message.startsWith('Formato de celda')?'errorExcel':'constructor')
      }
      for (const k of problemas) registrar(k,i)
      insert.run(origen,i,estado,clase,JSON.stringify(p),problemas.join(','))
    })
    db.exec('COMMIT')
    console.log(origen, Object.fromEntries(Object.entries(incidencias).map(([k,v])=>[k,[v.length,v.slice(0,12)]])))
  }
  const ver = sql=>console.table(db.prepare(sql).all())
  ver("SELECT origen,clase,count(*) filas,sum(problemas!='') observar FROM ensayo GROUP BY origen,clase")
  ver("SELECT origen,estado,count(*) filas,sum(problemas!='') observar FROM ensayo WHERE clase='FINAL' GROUP BY origen,estado")
  for(const campo of ['sds','orden_trabajo']) ver(`SELECT origen,'${campo}' campo, count(*) repetidos,sum(n) filas FROM (SELECT origen,upper(trim(datos->>'${campo}')) clave,count(*) n FROM ensayo WHERE clase='FINAL' AND clave<>'' GROUP BY origen,clave HAVING count(*)>1) GROUP BY origen`)
  ver(`SELECT origen,count(*) documentos_varios_telefonos FROM (SELECT origen,datos->>'dni' doc FROM ensayo WHERE clase='FINAL' AND doc IS NOT NULL GROUP BY origen,doc HAVING count(DISTINCT datos->>'telefono')>1) GROUP BY origen`)
  ver(`WITH grupos AS (
    SELECT upper(trim(datos->>'sds')) sds, count(*) n, count(DISTINCT datos->>'telefono') lineas,
      count(DISTINCT datos->>'dni') documentos FROM ensayo
    WHERE origen='MOVIL' AND clase='FINAL' AND sds<>'' GROUP BY 1 HAVING count(*)>1)
    SELECT count(*) repetidas,sum(n=lineas) lineas_distintas,sum(documentos>1) varios_documentos FROM grupos`)
  ver(`SELECT origen, count(*) finales, sum(datos IS NOT NULL AND datos!='null') construidas,
    sum(datos->>'tipo_documento'='LC') lc, sum(datos->>'estado_vendedor_test'='VENTA VALIDADA') venta_validada
    FROM ensayo WHERE clase='FINAL' GROUP BY origen`)
  ver(`select origen,datos->>'$._diagnostico.responsableMetodo' metodo,count(*) filas from ensayo where clase='FINAL' group by 1,2`)
  for(const [problema,campo] of [['sinResponsable','responsable_original'],['sinVendedor','vendedor_original'],['sinBboo','bboo_original']]) {
    ver(`select origen,'${problema}' problema,count(*) filas,count(distinct upper(trim(datos->>'${campo}'))) etiquetas from ensayo where problemas like '%${problema}%' group by 1`)
  }
  ver(`select origen,sum(problemas='') completas,sum(replace(replace(replace(replace(problemas,'sinVendedor',''),'sinResponsable',''),'sinBboo',''),',','')='') tecnicas from ensayo where clase='FINAL' group by 1`)
  if (base) {
    const { probar } = await import('./prueba-pg.mjs')
    await probar(db, catalogos)
  }
  db.close()
}
