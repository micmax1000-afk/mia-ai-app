/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8150);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}}); const page = await ctx.newPage(); const errs=[];
  page.on('pageerror', e => errs.push(e.message));
  let script = []; let reviewBody = '';
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    const next = script.shift();
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse(next)});
  });
  await ctx.route('https://api.groq.com/**', async route => {
    const r=route.request(); if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    reviewBody = r.postData() || '';
    return route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},
      body:'data: '+JSON.stringify({choices:[{delta:{content:'ATTENZIONE: elimini un file intero, controlla che non serva più.'}}]})+'\n\ndata: [DONE]\n\n'});
  });
  await ctx.route('https://api.github.com/**', async route => {
    const r=route.request(), u=new URL(r.url());
    if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    const j=(o,s=200)=>route.fulfill({status:s,headers:{...cors,'content-type':'application/json'},body:JSON.stringify(o)});
    if (u.pathname==='/user') return j({login:'mario'});
    if (u.pathname==='/repos/mario/app') return j({full_name:'mario/app',default_branch:'main'});
    if (u.pathname.includes('/contents/') && r.method()==='GET')
      return j({name:'VECCHIO.md',path:'VECCHIO.md',sha:'sha-v',content:Buffer.from('vecchio contenuto').toString('base64'),encoding:'base64'});
    if (u.pathname.includes('/contents/') && r.method()==='DELETE') return j({commit:{sha:'abcdef123456'}});
    return j({message:'Not Found'},404);
  });
  await page.addInitScript(() => { localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'},groq:{apiKey:'gsk-TEST',model:'llama-3.3-70b-versatile'}},fallbacks:[{provider:'groq',model:'llama-3.3-70b-versatile'}],agentEnabled:true,autoReview:true,githubToken:'tok',githubNewChatRepo:true,githubRepo:'mario/app',githubUseBranch:false,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'x',temperature:0.7})); });
  await page.goto('http://localhost:8150/');
  script = [
    [{functionCall:{name:'github_delete_file',args:{owner:'mario',repo:'app',path:'VECCHIO.md',message:'via'}}, thoughtSignature:'SIG'}],
    [{text:'Non elimino: prima controllo se serve ancora.'}]
  ];
  await page.fill('#input','elimina il file VECCHIO.md dal repository del progetto'); await page.click('#sendBtn');
  await page.waitForSelector('#confirm:not([hidden])',{timeout:10000});
  await page.waitForFunction(()=>document.querySelector('#confirmOpinion').textContent.includes('ATTENZIONE'),{timeout:10000});
  console.log('revisione automatica mostrata:', await page.evaluate(()=>document.querySelector('#confirmOpinion').textContent.replace(/\n/g,' | ')));
  console.log('al revisore è arrivata la modifica:', reviewBody.includes('VECCHIO.md'));
  await page.click('#confirmNo');
  await page.waitForSelector('.bubble:has-text("Non elimino")',{timeout:10000});
  console.log('rifiuto con parere passato al modello: true');
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
