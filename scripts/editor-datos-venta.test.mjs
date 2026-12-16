// Prueba local aislada. Requiere Playwright y Chromium disponibles en el entorno.
// No levanta PGL ni utiliza credenciales. Monta los componentes React reales.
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

function montaje(acciones = false) {
  const modulos = {
    'react':'react/cjs/react.production.js',
    'react/jsx-runtime':'react/cjs/react-jsx-runtime.production.js',
    'scheduler':'scheduler/cjs/scheduler.production.js',
    'react-dom':'react-dom/cjs/react-dom.production.js',
    'react-dom/client':'react-dom/cjs/react-dom-client.production.js',
  }
  const codigo = Object.entries(modulos).map(([nombre,ruta]) =>
    `modulos['${nombre}']={}; (function(exports){${fuente('node_modules/'+ruta)}\n})(modulos['${nombre}']);`)
  for (const ruta of ['components/MovimientoBboo','components/TransferirGestionProducto','components/GestionBloqueoControls','lib/camposMovil','lib/correccionVenta','components/EditorDatosVenta','components/GestionProductoForm']) {
    const js = componente(ruta+(ruta.startsWith('lib')?'.ts':'.tsx'))
    codigo.push(`modulos['@/${ruta}']={}; (function(exports){${js}})(modulos['@/${ruta}']);`)
  }
  return `
    const modulos={'next/navigation':{useRouter:()=>({refresh:()=>window.refrescos++,replace:url=>window.navegar(url)})}}
    const require = nombre=>modulos[nombre]
    ${codigo.join('\n')}
    window.refrescos=0
    window.envios=0
    const h=require('react').createElement
    const editor=require('@/components/EditorDatosVenta').default
    const gestion=require('@/components/GestionProductoForm').default
    const root=require('react-dom/client').createRoot(document.body)
    const controles=require('@/components/GestionBloqueoControls')
    window.navegar=url=>{
      history.replaceState(null,'',url)
      const token=new URL(location.href).searchParams.get('lock')
      const props={idOperacion:'HIST-MOVIL-009566',recursoClave:'venta',tipoRecurso:'VENTA',
        sesionToken:token,editando:!!token,controlarSalida:true,autoAsignarGestion:true}
      root.render(h(controles.SesionGestionVenta,{...props,token},
        h(controles.VolverGestionVentas,props),h(controles.default,props),
        token && h(editor,{operacionId:props.idOperacion,sesionToken:token}),
        token && h(gestion,{formKey:'1',action:async()=>{window.envios++;return {error:null}}},
          h('button',{type:'submit'},'Validar venta'))))
    }
    if (${acciones}) {
      const transferir=require('@/components/TransferirGestionProducto').default
      root.render(h('form',{onSubmit:e=>{e.preventDefault();window.modo=new FormData(e.target).get('solo_pin')}},
        h('div',{className:'text-right text-xs text-gray-500 dark:text-slate-400'},
          h(transferir,{gestores:[{id:'otro'}]}),
          h('div',{className:'mt-1'},h(transferir,{circuito:'BBOO',gestores:[{id:'otro'}]}))),
        h(require('@/components/MovimientoBboo').default),
        h('input',{name:'plan_cargado',defaultValue:'sugerido'}),
        h('input',{name:'pin_lnva_nro'}),h('button',{type:'submit'},'Guardar')))
    } else window.navegar('/gestion-ventas/HIST-MOVIL-009566')
  `
}

async function pagina(t) {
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
  return page
}

test('Reasignaciones en ambos temas y formulario BBOO con plan sugerido', async t=>{
  const page=await pagina(t)
  const {css}=await require('postcss')([require('@tailwindcss/postcss')()])
    .process(fuente('app/globals.css'),{from:'app/globals.css'})
  await page.addStyleTag({content:css})
  await page.addScriptTag({content:montaje(true)})
  for(const tema of ['light','dark']) {
    await page.evaluate(tema=>document.documentElement.dataset.theme=tema,tema)
    for(const name of ['Reasignar BBOO','Reasignar Responsable']) {
      const boton=page.getByRole('button',{name})
      for(const tono of [600,700]) {
        if(tono===700) await boton.hover()
        else await page.mouse.move(0,0)
        const colores=await boton.evaluate((b,tono)=>{
          const referencia=document.createElement('span')
          referencia.style.color='var(--color-blue-'+tono+')'
          document.body.append(referencia)
          const azul=getComputedStyle(referencia).color
          referencia.remove()
          const s=getComputedStyle(b)
          return [s.color,s.backgroundColor,azul]
        },tono)
        assert.equal(colores[0],'rgb(255, 255, 255)',name+' '+tema)
        assert.equal(colores[1],colores[2],name+' '+tema+' azul '+tono)
      }
    }
  }
  const enviar=()=>page.getByRole('button',{name:'Guardar'}).click()
  await enviar()
  assert.equal(await page.evaluate(()=>window.modo),'si')
  await page.fill('[name=pin_lnva_nro]','123')
  await enviar()
  assert.equal(await page.evaluate(()=>window.modo),'si')
  await page.fill('[name=plan_cargado]','otro')
  await enviar()
  assert.equal(await page.evaluate(()=>window.modo),'no')
})

test('El editor bloquea la gestión pendiente o rechazada y permite volver, guardar o descartar', async t => {
  const page=await pagina(t)
  const producto = { id:1, producto_id:2, tipo_producto:'PORTA', plan_snapshot:'4GB' }
  const movil = { producto_operacion_id:1, compania_actual:'PERSONAL', modalidad_actual:'PRE' }
  const plan = { producto:'PORTABILIDAD', origen:'MOVISTAR', plan:'7GB' }
  const ficha = { cliente:{},domicilio:{},productos:[producto],movil:[movil],baf:[],
    catalogo:[{...plan,id:8,negocio:'PYME'},{...plan,id:3,negocio:'MASIVO'}],
    opciones:{1:{segmento:'MASIVO',origen:'PERSONAL',ids:[3]}} }
  let intento = 0
  let titular = null
  let fallo = true
  const avisos = []
  page.on('dialog', async d=>{ avisos.push(d.message()); await d.accept() })
  await page.route('**/*',async route=>{
    const req = route.request()
    if (req.url()==='http://localhost/') return route.fulfill({contentType:'text/html',body:'<body></body>'})
    if (req.url().endsWith('/api/gestion/bloqueo')) {
      const {accion,sesion_token} = req.postDataJSON()
      if (accion==='ADQUIRIR') {
        assert.equal(titular,null)
        titular=sesion_token
        return route.fulfill({json:{adquirido:true}})
      }
      if (fallo) {
        fallo=false
        return route.fulfill({status:503,json:{error:'Fallo de liberación'}})
      }
      if (sesion_token===titular) titular=null
      return route.fulfill({json:{liberado:true}})
    }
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
  await clic('Gestionar')
  await clic('Volver a Gestión de Ventas')
  assert.equal(avisos[0],'Antes de volver a Gestión de Ventas, debés guardar o cancelar la edición actual')
  const inicial=titular
  assert.ok(inicial)
  assert.equal(await page.evaluate(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true}))),false)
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
  assert.equal(titular,inicial)
  await abrir()
  await page.getByLabel('PRE / POS').selectOption('PRE')
  await page.getByRole('checkbox').uncheck()
  await abrir()
  assert.equal(await page.getByLabel('PRE / POS').inputValue(),'POS')
  assert.equal(titular,inicial)
  await clic('Cancelar gestión')
  await page.getByText('Fallo de liberación').waitFor()
  assert.equal(titular,inicial)
  await clic('Cancelar gestión')
  await page.getByRole('link',{name:'Volver a Gestión de Ventas'}).waitFor()
  assert.equal(titular,null)
  await clic('Gestionar')
  await page.getByRole('button',{name:'Cancelar gestión'}).waitFor()
  assert.notEqual(titular,inicial)
  for (const evento of ['popstate','pagehide']) {
    const salida=page.waitForResponse(r=>r.url().endsWith('/api/gestion/bloqueo'))
    await page.evaluate(evento=>{
      if(evento==='popstate') history.replaceState({},'', '/gestion-ventas')
      window.dispatchEvent(new Event(evento))
    },evento)
    await salida
    assert.equal(titular,null)
    if(evento==='popstate') {
      await page.evaluate(()=>window.navegar('/gestion-ventas/HIST-MOVIL-009566'))
      await clic('Gestionar')
      await page.getByRole('button',{name:'Cancelar gestión'}).waitFor()
    }
  }
  assert.equal(intento,3)
  assert.equal(movil.modalidad_actual,'POS')
})

const api = {}
new Function('exports',componente('lib/liberarBloqueoVenta.ts'))(api)

for (const motivo of ['GUARDADO','CANCELADO']) {
  test(motivo + ' libera sólo la sesión original y admite reapertura inmediata', async () => {
    let titular = 'original'
    let llamadas = 0
    const cliente = {rpc:async (nombre,p)=>{
      assert.equal(p.p_tipo_recurso,'VENTA')
      assert.equal(p.p_recurso_clave,'venta')
      if (nombre==='validar_bloqueo_gestion') return {data:titular===p.p_sesion_token}
      llamadas++
      assert.equal(nombre,'liberar_bloqueo_gestion')
      assert.equal(p.p_motivo,motivo)
      assert.equal(p.p_sesion_token,titular)
      titular=null
      throw Error('Respuesta perdida')
    }}
    const liberar = ()=>api.liberarBloqueoVenta(cliente,'venta','original',motivo)
    assert.equal(await liberar(),true)
    assert.equal(titular,null)
    titular='nueva'
    await liberar()
    assert.equal(titular,'nueva')
    titular='otro usuario'
    await liberar()
    assert.equal(titular,'otro usuario')
    assert.equal(llamadas,1)
  })
}

test('Un rechazo persistente se comunica sin forzar el desbloqueo',async()=>{
  const cliente={rpc:async nombre=>({data:nombre==='validar_bloqueo_gestion'?true:{liberado:false}})}
  assert.equal(await api.liberarBloqueoVenta(cliente,'venta','original','GUARDADO'),false)
})
