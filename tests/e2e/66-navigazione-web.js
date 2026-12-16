/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8166);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
const fc = (name,args) => [{functionCall:{name,args}, thoughtSignature:'SIG'}];
const pageHtml = (title, body, links) => '<!doctype html><html><head><title>' + title + '</title></head><body><h1>' + title + '</h1><p>' + body + '</p>' +
  links.map(([href,text]) => '<p><a href="' + href + '">' + text + '</a></p>').join('') + '</body></html>';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  let script = []; const bodies = []; const fetched = [];
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    bodies.push(route.request().postData() || '');
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse(script.shift() || [{text:'Ok.'}])});
  });
  const site = {
    '/guida': pageHtml('Guida caldaia', 'Guida generale alla manutenzione della caldaia domestica e ai controlli stagionali consigliati.',
      [['/guida/pressione','Pressione caldaia: valori corretti'], ['/guida/valvola','Valvola di sicurezza caldaia'],
       ['/login','Accedi: pressione caldaia riservata'], ['/ricette','Ricette di cucina facili'],
       ['/guida/extra1','Pressione caldaia extra 1'], ['/guida/extra2','Pressione caldaia extra 2'],
       ['/guida/extra3','Pressione caldaia extra 3'], ['/guida/extra4','Pressione caldaia extra 4']]),
    '/guida/pressione': pageHtml('Pressione caldaia', 'La pressione della caldaia a freddo deve stare tra 1 e 1,5 bar; sopra i 2,5 bar interviene la valvola di sicurezza.',
      [['/guida/valvola','Valvola di sicurezza'], ['/guida','Guida caldaia']]),
    '/guida/valvola': pageHtml('Valvola di sicurezza', 'La valvola di sicurezza della caldaia si apre a 3 bar e va provata una volta all anno da un tecnico.',
      [['/guida/extra5','Pressione caldaia extra 5']])
  };
  for (let i = 1; i <= 6; i++) site['/guida/extra' + i] = pageHtml('Extra ' + i, 'Pagina extra numero ' + i + ' sulla pressione della caldaia e sui controlli di sicurezza periodici.', [['/guida/extra' + (i + 1), 'Pressione caldaia extra ' + (i + 1)]]);
  await ctx.route('https://esempio.test/**', async route => {
    const u = new URL(route.request().url());
    fetched.push(u.pathname);
    const html = site[u.pathname];
    await route.fulfill(html ? {status:200,headers:{...cors,'content-type':'text/html'},body:html} : {status:404,headers:cors,body:'non trovato'});
  });
  await page.addInitScript(() => { if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:true,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'Sei Mia.',temperature:0.7})); });
  await page.goto('http://localhost:8166/'); await page.waitForSelector('#input');

  // il modello chiede 99 pagine: il limite dichiarato è 5
  script = [fc('browse_web',{goal:'pressione caldaia valvola sicurezza', url:'https://esempio.test/guida', maxPages:99}),
    [{text:'A freddo la pressione deve stare tra 1 e 1,5 bar (https://esempio.test/guida/pressione); la valvola si apre a 3 bar (https://esempio.test/guida/valvola).'}]];
  await page.fill('#input','cerca nella guida caldaia pressione e valvola di sicurezza, seguendo i collegamenti'); await page.click('#sendBtn');
  await page.waitForSelector('.bubble:has-text("1,5 bar")',{timeout:15000});
  const toolBody = bodies[bodies.length-1];
  console.log('pagine lette (limite 5) =', fetched.length, fetched.join(' '));
  console.log('login mai seguito =', !fetched.includes('/login'), '| pagina non pertinente mai seguita =', !fetched.includes('/ricette'));
  console.log('limite dichiarato al modello =', toolBody.includes('lette 5 pagine su massimo 5'));
  console.log('estratti con URL =', toolBody.includes('[Fonte 3: Pressione caldaia — https://esempio.test/guida/pressione]') && toolBody.includes('tra 1 e 1,5 bar'));
  console.log('collegamenti oltre il limite dichiarati =', /non seguiti per il limite di 5 pagine/.test(toolBody));
  console.log('risposta cita gli URL =', await page.locator('.bubble:has-text("https://esempio.test/guida/pressione")').count() > 0);
  console.log('sola lettura senza conferma =', await page.evaluate(()=>!window.MiaTools.needsConfirm('browse_web',{})),
    '| preset lettura sì =', await page.evaluate(()=>window.MiaTools.presetAllows('browse_web','lettura')),
    '| preset github no =', await page.evaluate(()=>!window.MiaTools.presetAllows('browse_web','github')));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
