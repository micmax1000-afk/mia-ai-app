/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8146);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}}); const page = await ctx.newPage(); const errs=[];
  page.on('pageerror', e => errs.push(e.message));
  let script = [];
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    const next = script.shift();
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse(next)});
  });
  await ctx.route('https://api.github.com/**', async route => {
    const r=route.request(), u=new URL(r.url());
    if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    const j=(o,s=200)=>route.fulfill({status:s,headers:{...cors,'content-type':'application/json'},body:JSON.stringify(o)});
    if (u.pathname==='/user') return j({login:'mario'});
    if (u.pathname==='/repos/mario/app') return j({full_name:'mario/app',default_branch:'main'});
    if (u.pathname.endsWith('/contents/NOTE.md') && r.method()==='GET') return j({message:'Not Found'},404);
    if (u.pathname.endsWith('/contents/NOTE.md') && r.method()==='PUT') return j({commit:{sha:'abcdef123456'},content:{html_url:'https://github.com/mario/app/blob/main/NOTE.md'}},201);
    return j({message:'Not Found'},404);
  });
  await page.addInitScript(() => {
    if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:true,githubToken:'tok',githubNewChatRepo:true,githubRepo:'mario/app',githubUseBranch:false,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'x',temperature:0.7,notifications:true}));
    window.__notifiche = [];
    window.Capacitor = { isNativePlatform: () => true, Plugins: { LocalNotifications: {
      requestPermissions: async () => ({ display: 'granted' }),
      schedule: async (o) => { window.__notifiche.push(o.notifications[0].title + ' — ' + o.notifications[0].body); }
    } } };
    Object.defineProperty(document, 'hidden', { get: () => true }); // app in background
  });
  await page.goto('http://localhost:8146/');
  script = [
    [{functionCall:{name:'github_write_file',args:{owner:'mario',repo:'app',path:'NOTE.md',content:'ciao',message:'nota'}}, thoughtSignature:'SIG'}],
    [{text:'Fatto.'}]
  ];
  await page.fill('#input','scrivi la nota'); await page.click('#sendBtn');
  await page.waitForSelector('#confirm:not([hidden])',{timeout:10000});
  await page.waitForFunction(()=>window.__notifiche.length>=1,{timeout:5000});
  console.log('notifica conferma:', await page.evaluate(()=>window.__notifiche[0]));
  await page.click('#confirmYes');
  await page.waitForSelector('.bubble:has-text("Fatto.")',{timeout:10000});
  await page.waitForFunction(()=>window.__notifiche.length>=2,{timeout:5000});
  console.log('notifica fine lavoro:', await page.evaluate(()=>window.__notifiche[1]));
  // con le notifiche spente nelle impostazioni non parte nulla
  await page.evaluate(()=>{ const s=JSON.parse(localStorage.getItem('miaai_v1_settings')); s.notifications=false; localStorage.setItem('miaai_v1_settings',JSON.stringify(s)); });
  await page.reload();
  script = [[{text:'Risposta breve.'}]];
  await page.fill('#input','ciao'); await page.click('#sendBtn');
  await page.waitForSelector('.bubble:has-text("Risposta breve")',{timeout:10000});
  await page.waitForTimeout(500);
  console.log('notifiche spente, nessuna nuova:', await page.evaluate(()=>window.__notifiche.length));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
