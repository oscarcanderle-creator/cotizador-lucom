// Prueba local aislada. Requiere Playwright y Chromium disponibles en el entorno.
// No levanta PGL ni utiliza credenciales. Monta los dos componentes React reales.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const fuente = ruta => readFileSync(new URL('../'+ruta, import.meta.url), 'utf8')
const componente = ruta => ts.transpileModule(fuente(ruta), {
  compilerOptions: { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.ReactJSX }
}).outputText

function montaje() {
  const modulos = {
    'react':'react/cjs/react.production.js',
    'react/jsx-runtime':'react/cjs/react-jsx-runtime.production.js',
    'scheduler':'scheduler/cjs/scheduler.production.js',
    'react-dom':'react-dom/cjs/react-dom.production.js',
    'react-dom/client':'react-dom/cjs/react-dom-client.production.js',
  }
  const codigo = Object.entries(modulos).map(([nombre,ruta]) =>
    `modulos['${nombre}']={}; (function(exports){${fuente('node_modules/'+ruta)}\n})(modulos['${nombre}']);`)
  for (const ruta of ['lib/camposMovil','lib/correccionVenta','components/EditorDatosVenta','components/GestionProductoForm']) {
    const js = componente(ruta+(ruta.startsWith('lib')?'.ts':'.tsx'))
    codigo.push(`modulos['@/${ruta}']={}; (function(exports){${js}})(modulos['@/${ruta}']);`)
  }
  return `
    const modulos={'next/navigation':{useRouter:()=>({refresh:()=>window.refrescos++})}}
    const require = nombre=>modulos[nombre]
    ${codigo.join('\n')}
    window.refrescos=0
    window.envios=0
    const h=require('react').createElement
    const editor=require('@/components/EditorDatosVenta').default
    const gestion=require('@/components/GestionProductoForm').default
    require('react-dom/client').createRoot(document.body).render(h('main',null,
      h(editor,{operacionId:'HIST-MOVIL-009566',sesionToken:'prueba'}),
      h(gestion,{formKey:'1',action:async()=>{window.envios++;return {error:null}}},
        h('button',{type:'submit'},'Validar venta'))))
  `
}

test('El editor bloquea la gestión pendiente o rechazada y permite volver, guardar o descartar', async t => {
  const { chromium } = require('playwright')
  const rutas = process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Chromium.app/Contents/MacOS/Chromium']
    : ['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome']
  const executablePath = process.env.CHROMIUM_PATH ||
    (existsSync(chromium.executablePath()) ? chromium.executablePath() : rutas.find(ruta => existsSync(ruta)))
  const browser = await chromium.launch({ executablePath })
  t.after(()=>browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(4000)
  page.on('pageerror',error=>t.diagnostic(error.message))
  const producto = { id:1, producto_id:2, tipo_producto:'PORTA', plan_snapshot:'4GB' }
  const movil = { producto_operacion_id:1, compania_actual:'PERSONAL', modalidad_actual:'PRE' }
  const plan = { producto:'PORTABILIDAD', origen:'MOVISTAR', plan:'7GB' }
  const ficha = { cliente:{},domicilio:{},productos:[producto],movil:[movil],baf:[],
    catalogo:[{...plan,id:8,negocio:'PYME'},{...plan,id:3,negocio:'MASIVO'}],
    opciones:{1:{segmento:'MASIVO',origen:'PERSONAL',ids:[3]}} }
  let intento = 0
  await page.route('**/*',async route=>{
    const req = route.request()
    if (req.url()==='http://localhost/') return route.fulfill({contentType:'text/html',body:'<body></body>'})
    if (!req.url().startsWith('http://localhost/api/gestion/datos-venta')) return route.abort()
    if (req.method()==='GET') return route.fulfill({json:ficha})
    if (++intento===1) return route.fulfill({status:400,json:{error:'Plan rechazado'}})
    if (intento>2) {
      const x = req.postDataJSON().productos[0]
      Object.assign(movil,x.detalle)
      producto.producto_id=x.producto_id
      producto.plan_snapshot=x.oferta.plan
      producto.producto_snapshot=x.oferta.producto
      producto.origen_snapshot=x.oferta.origen
      ficha.opciones[1].origen='MOVISTAR'
    }
    return route.fulfill({json:{ok:true}})
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({content:montaje()})
  const clic = nombre=>page.getByRole('button',{name:nombre}).click()
  const validar = ()=>clic('Validar venta')
  const guardar = ()=>clic('Guardar corrección de datos')
  const abrir = ()=>page.getByRole('checkbox').check()
  await abrir()
  await page.getByRole("combobox",{name:"Tipo de documento"}).waitFor()
  const opciones=label=>page.getByRole("combobox",{name:label}).locator('option').evaluateAll(
    opciones=>opciones.filter(o=>o.value).map(o=>o.value))
  assert.deepEqual(await opciones('Tipo de documento'),['DNI','CUIT','LC','LE'])
  assert.deepEqual(await opciones('Tipo SIM'),['ESIM','SIMCARD'])
  assert.deepEqual(await opciones('Compañía actual'),['PERSONAL','MOVISTAR','TUENTI'])
  assert.deepEqual(await opciones('PRE / POS'),['POS','PRE'])
  await page.getByLabel('Compañía actual').selectOption('MOVISTAR')
  await page.getByLabel('PRE / POS').selectOption('POS')
  const selector = page.getByLabel('Plan contratado')
  await selector.selectOption({label:'7Gb'})
  assert.equal(await selector.inputValue(),'3')
  await validar()
  await clic('Volver a la corrección')
  await guardar()
  await page.getByText(/Plan rechazado/).waitFor()
  await validar()
  await clic('Volver a la corrección')
  assert.equal(await selector.inputValue(),'3')
  await guardar()
  await page.getByText(/no coinciden/).waitFor()
  assert.deepEqual(await page.evaluate(()=>[envios,refrescos]),[0,0])
  await guardar()
  await page.getByText(/guardada y verificada/).waitFor()
  assert.equal(await page.evaluate(()=>refrescos),1)
  await page.getByRole('checkbox').uncheck()
  await abrir()
  assert.equal(await page.getByLabel('Compañía actual').inputValue(),'MOVISTAR')
  assert.equal(await page.getByLabel('PRE / POS').inputValue(),'POS')
  assert.equal(await selector.inputValue(),'3')
  await validar()
  await page.waitForFunction(()=>window.envios===1)
  await page.getByLabel('PRE / POS').selectOption('PRE')
  await validar()
  await clic('Descartar cambios y continuar')
  await page.waitForFunction(()=>window.envios===2)
  assert.equal(intento,3)
  assert.equal(movil.modalidad_actual,'POS')
})
