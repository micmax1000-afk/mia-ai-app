/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8160);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}, acceptDownloads:true});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  let script = []; const bodies = [];
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    bodies.push(route.request().postData() || '');
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse(script.shift() || [{text:'Ok.'}])});
  });
  await page.addInitScript(() => { if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:true,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'Sei Mia.',temperature:0.7})); });
  await page.goto('http://localhost:8160/'); await page.waitForSelector('#input');
  const saved = () => page.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_settings')).personalMemory);
  const openSettings = async () => { await page.evaluate(()=>document.querySelector('[data-open-settings]').click()); await page.evaluate(()=>document.querySelectorAll('details.set-sec,details.set-sub').forEach(d=>d.open=true)); await page.waitForSelector('#pmText',{state:'visible'}); };

  // aggiungi e modifica una voce dalle Impostazioni
  await openSettings();
  await page.selectOption('#pmBlock','progetti'); await page.fill('#pmText','App di prova personale'); await page.click('#pmAdd'); await page.waitForTimeout(200);
  console.log('voce aggiunta nel blocco progetti =', JSON.stringify(await saved()));
  const row = page.locator('#pmList .pm-row input').first();
  await row.fill('App di prova personale v2'); await row.dispatchEvent('change'); await page.waitForTimeout(200);
  console.log('voce modificata =', (await saved()).progetti[0]);
  await page.click('#closeSettings'); await page.waitForTimeout(200);

  // compare nel prompt simulato (chat e agente passano da chatConfig)
  script = [[{text:'Ok.'}]];
  await page.fill('#input','ciao'); await page.click('#sendBtn');
  await page.waitForSelector('.msg.assistant .bubble:has-text("Ok.")',{timeout:10000});
  console.log('blocco nel prompt =', bodies[bodies.length-1].includes('Memoria personale a blocchi') && bodies[bodies.length-1].includes('Progetti:') && bodies[bodies.length-1].includes('App di prova personale v2'));

  // proposta di Mia: prima del consenso non salva nulla, rifiuto = non salvata
  script = [
    [{functionCall:{name:'memory',args:{action:'add',block:'preferenze',text:'Preferisco risposte brevi'}}, thoughtSignature:'SIG'}],
    [{text:'Va bene, non salvo.'}]
  ];
  await page.fill('#input','ricorda che preferisco risposte brevi, per favore'); await page.click('#sendBtn');
  await page.waitForSelector('#confirm:not([hidden])',{timeout:10000});
  console.log('titolo conferma proposta =', await page.locator('#confirmTitle').textContent());
  console.log('prima del consenso non salvata =', !(await saved()).preferenze.length);
  await page.click('#confirmNo');
  await page.waitForSelector('.bubble:has-text("non salvo")',{timeout:10000});
  console.log('dopo il rifiuto non salvata =', !(await saved()).preferenze.length);

  // proposta approvata: salvata nel blocco giusto
  script = [
    [{functionCall:{name:'memory',args:{action:'add',block:'preferenze',text:'Preferisco risposte brevi'}}, thoughtSignature:'SIG'}],
    [{text:'Salvato.'}]
  ];
  await page.fill('#input','ora salvala pure, grazie mille davvero'); await page.click('#sendBtn');
  await page.waitForSelector('#confirm:not([hidden])',{timeout:10000});
  await page.click('#confirmYes');
  await page.waitForSelector('.bubble:has-text("Salvato.")',{timeout:10000});
  console.log('dopo approvazione salvata =', JSON.stringify((await saved()).preferenze));

  // esportazione chat: la memoria a blocchi è nel file (il backup cifrato contiene le impostazioni intere)
  await openSettings();
  const dlPromise = page.waitForEvent('download',{timeout:10000});
  await page.click('#exportBtn');
  const dl = await dlPromise; const dlPath = await dl.path();
  const exported = JSON.parse(fs.readFileSync(dlPath,'utf8'));
  console.log('memoria nell esportazione =', !!(exported.personalMemory && exported.personalMemory.preferenze.includes('Preferisco risposte brevi')));

  // cancellazione dalla UI
  const delBtn = page.locator('#pmList button[aria-label="Cancella dalla memoria: App di prova personale v2"]');
  await delBtn.click(); await page.waitForTimeout(200);
  console.log('dopo cancellazione progetti vuoti =', (await saved()).progetti.length===0, '| preferenze restano =', (await saved()).preferenze.length===1);
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
