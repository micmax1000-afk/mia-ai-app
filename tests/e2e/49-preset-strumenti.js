/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8149);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}}); const page = await ctx.newPage(); const errs=[];
  page.on('pageerror', e => errs.push(e.message));
  let script = []; const bodies = [];
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    bodies.push(route.request().postData() || '');
    const next = script.shift();
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse(next)});
  });
  await page.addInitScript(() => { localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:true,toolPreset:'lettura',autoFallback:false,favorites:[],theme:'dark',systemPrompt:'x',temperature:0.7})); });
  await page.goto('http://localhost:8149/');
  script = [
    [{functionCall:{name:'github_write_file',args:{owner:'mario',repo:'app',path:'A.md',content:'x',message:'A'}}, thoughtSignature:'SIG'}],
    [{text:'Non posso scrivere con questo preset.'}]
  ];
  await page.fill('#input','scrivi il file A.md nel repository del progetto'); await page.click('#sendBtn');
  await page.waitForSelector('.bubble:has-text("Non posso scrivere")',{timeout:10000});
  const decl = JSON.parse(bodies[0]).tools[0].functionDeclarations.map(d=>d.name);
  console.log('preset lettura: scritture non offerte =', !decl.includes('github_write_file') && !decl.includes('create_file'),
    '| letture offerte =', decl.includes('github_read_file'));
  const body = await page.evaluate(()=>document.body.innerText);
  console.log('scrittura rifiutata dall app:', bodies.join(' ').includes('non disponibile con il preset'));
  console.log('nessuna conferma mostrata:', await page.evaluate(()=>document.querySelector('#confirm').hidden));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
