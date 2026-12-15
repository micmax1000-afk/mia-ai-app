/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8151);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}, permissions:['clipboard-read','clipboard-write']}); const page = await ctx.newPage(); const errs=[];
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
    return j({message:'Not Found'},404);
  });
  await page.addInitScript(() => { localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:true,githubToken:'tok',githubNewChatRepo:true,githubRepo:'mario/app',githubUseBranch:false,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'x',temperature:0.7})); });
  await page.goto('http://localhost:8151/');
  const read = [{functionCall:{name:'github_read_file',args:{owner:'mario',repo:'app',path:'NON-ESISTE.md'}}, thoughtSignature:'SIG'}];
  script = [read, read, [{text:'Il file non esiste.'}]];
  await page.fill('#input','leggi il file NON-ESISTE.md del repository del progetto'); await page.click('#sendBtn');
  await page.waitForSelector('.bubble:has-text("Il file non esiste")',{timeout:15000});
  console.log('errore registrato due volte:', await page.evaluate(()=>{ const s=JSON.parse(localStorage.getItem('miaai_v1_settings')); return s.errorLog.length===1 && s.errorLog[0].tool==='github_read_file' && s.errorLog[0].count===2; }));
  await page.click('#menuBtn').catch(()=>{});
  await page.click('#drawer [data-open-settings]');
  await page.evaluate(()=>document.querySelectorAll('details.set-sec,details.set-sub').forEach(d=>d.open=true));
  await page.waitForSelector('#settings:not([hidden])');
  console.log('registro nelle impostazioni:', await page.evaluate(()=>document.querySelector('#errorLog').textContent.includes('2× github_read_file')));
  await page.click('#errorLesson');
  await page.waitForTimeout(500);
  const clip = await page.evaluate(()=>navigator.clipboard.readText()).catch(()=>'');
  console.log('lezione proposta copiata:', clip.includes('Lezioni dagli errori di Mia') && clip.includes('github_read_file'));
  await page.click('#errorClear');
  console.log('registro svuotato:', await page.evaluate(()=>document.querySelector('#errorLog').textContent.includes('Nessun errore registrato')));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
