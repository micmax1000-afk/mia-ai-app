/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8093);
(async () => {
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ viewport:{width:390,height:844} });
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
  // plugin SecureStorage simulato: archivio in memoria, sopravvive al ricaricamento
  await page.addInitScript(() => {
    const store = JSON.parse(localStorage.getItem('__secure_test') || '{}');
    window.__secure = store;
    const persist = () => localStorage.setItem('__secure_test', JSON.stringify(store));
    window.Capacitor = {
      isNativePlatform: () => true,
      Plugins: {
        SecureStorage: {
          internalGetItem: async ({ prefixedKey }) => ({ data: store[prefixedKey] ?? null }),
          internalSetItem: async ({ prefixedKey, data }) => { store[prefixedKey] = data; persist(); },
          internalRemoveItem: async ({ prefixedKey }) => { delete store[prefixedKey]; return { success: true }; }
        }
      }
    };
    if (!localStorage.getItem('miaai_v1_settings')) {
      localStorage.setItem('miaai_v1_settings', JSON.stringify({
        provider:'gemini', profiles:{gemini:{apiKey:'CHIAVE-SICURA',model:'m1'}},
        githubToken:'ghp_SICURO', searchKey:'CERCA-SICURA', theme:'dark', favorites:[],
        mcpServers:[{id:'mcp1',name:'x',url:'https://example.com',token:'MCP-SICURO',enabled:true}]
      }));
    }
  });
  await page.goto('http://localhost:8093/'); await page.waitForSelector('#input');
  await page.waitForTimeout(800);
  const local1 = await page.evaluate(()=>localStorage.getItem('miaai_v1_settings'));
  const secure1 = await page.evaluate(()=>JSON.stringify(window.__secure));
  console.log('migrazione: segreti rimossi da locale =', !/CHIAVE-SICURA|ghp_SICURO|CERCA-SICURA|MCP-SICURO/.test(local1),
    '| segreti nell archivio sicuro =', /CHIAVE-SICURA/.test(secure1) && /ghp_SICURO/.test(secure1) && /MCP-SICURO/.test(secure1));
  // ricarica: in locale non ci sono più, devono tornare dall'archivio sicuro
  await page.reload(); await page.waitForSelector('#input'); await page.waitForTimeout(800);
  await page.click('#menuBtn'); await page.click('#drawer [data-open-settings]').then(()=>page.evaluate(()=>document.querySelectorAll('details.set-sec,details.set-sub').forEach(d=>d.open=true)));
  await page.waitForSelector('#settings:not([hidden])');
  const keyField = await page.evaluate(()=>document.querySelector('#apiKey') ? document.querySelector('#apiKey').value : '(campo assente)');
  const tokenField = await page.evaluate(()=>document.querySelector('#githubToken') ? document.querySelector('#githubToken').value : '(campo assente)');
  console.log('dopo ricarica: chiave nelle impostazioni =', keyField === 'CHIAVE-SICURA', '| token nelle impostazioni =', tokenField === 'ghp_SICURO');
  const local2 = await page.evaluate(()=>localStorage.getItem('miaai_v1_settings'));
  console.log('locale resta senza segreti =', !/CHIAVE-SICURA|ghp_SICURO/.test(local2));
  console.log('ERRORS', errs);
  await b.close(); web.close();
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
