/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8155);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  const gem = [];
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    gem.push(route.request().postData() || '');
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},
      body:'data: '+JSON.stringify({candidates:[{content:{parts:[{text:'Ok.'}]}}]})+'\n\n'});
  });
  await ctx.route('https://api.github.com/**', async route => {
    const r=route.request(), u=new URL(r.url());
    if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    const j=(o,s=200)=>route.fulfill({status:s,headers:{...cors,'content-type':'application/json'},body:JSON.stringify(o)});
    if (u.pathname==='/user') return j({login:'mario'});
    if (u.pathname==='/repos/mario/app') return j({full_name:'mario/app',default_branch:'main'});
    return j({message:'Not Found'},404);
  });
  const T = Date.now();
  await page.addInitScript((T) => {
    localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:true,githubToken:'tok',githubRepo:'mario/app',githubUseBranch:false,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'x',temperature:0.7,
      errorLog:[{tool:'github_read_file',error:'File non trovato: NON-ESISTE.md',count:2,last:T}]}));
    localStorage.setItem('miaai_v1_conversations', JSON.stringify([{id:'a',title:'Prova',created:T,updated:T,repo:'mario/app',messages:[{role:'user',content:'ciao'},{role:'assistant',content:'Ciao!'}]}]));
    localStorage.setItem('miaai_v1_current', JSON.stringify('a'));
  }, T);
  await page.goto('http://localhost:8155/'); await page.waitForSelector('#input');

  // prima dell'approvazione: nessuna regola nel prompt (mai automatico)
  await page.fill('#input','prima domanda'); await page.click('#sendBtn');
  await page.waitForTimeout(1200);
  console.log('prima dell approvazione, regole nel prompt =', gem.some(g => g.includes('REGOLE APPROVATE')));

  // approva la lezione dal registro errori
  await page.click('#menuBtn'); await page.click('#drawer [data-open-settings]');
  await page.evaluate(()=>document.querySelectorAll('details.set-sec,details.set-sub').forEach(d=>d.open=true));
  await page.waitForSelector('#settings:not([hidden])');
  console.log('lezioni vuote all inizio =', (await page.locator('#lessonsList').textContent()).includes('Nessuna lezione approvata'));
  await page.click('[data-lesson-approve="0"]'); await page.waitForTimeout(300);
  console.log('lezione salvata per il repository =', await page.evaluate(()=>{
    const s=JSON.parse(localStorage.getItem('miaai_v1_settings'));
    return !!(s.lessons && s.lessons['mario/app'] && s.lessons['mario/app'].length===1 && s.lessons['mario/app'][0].text.includes('github_read_file'));
  }));
  console.log('lezione mostrata nelle impostazioni =', (await page.locator('#lessonsList').textContent()).includes('mario/app'));
  console.log('pulsante segnato approvato =', await page.evaluate(()=>{ const b=document.querySelector('[data-lesson-approve="0"]'); return !!b && b.disabled && b.textContent.includes('approvata'); }));
  await page.click('#closeSettings'); await page.waitForTimeout(300);

  // dopo l'approvazione: la regola entra nel prompt agente di quel repository
  gem.length = 0;
  await page.fill('#input','seconda domanda'); await page.click('#sendBtn');
  await page.waitForTimeout(1200);
  console.log('dopo l approvazione, regole nel prompt =', gem.some(g => g.includes('REGOLE APPROVATE') && g.includes('github_read_file')));

  // cancellazione dalle impostazioni
  await page.click('#menuBtn'); await page.click('#drawer [data-open-settings]');
  await page.evaluate(()=>document.querySelectorAll('details.set-sec,details.set-sub').forEach(d=>d.open=true));
  await page.click('[data-lesson-del="0"]'); await page.waitForTimeout(300);
  console.log('lezione cancellata =', await page.evaluate(()=>{
    const s=JSON.parse(localStorage.getItem('miaai_v1_settings'));
    return !(s.lessons && s.lessons['mario/app'] && s.lessons['mario/app'].length);
  }), '| elenco vuoto =', (await page.locator('#lessonsList').textContent()).includes('Nessuna lezione approvata'));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
