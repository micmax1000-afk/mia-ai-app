/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8165);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
const fc = (name,args) => [{functionCall:{name,args}, thoughtSignature:'SIG'}];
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
  await page.goto('http://localhost:8165/'); await page.waitForSelector('#input');
  const savedDocs = () => page.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_settings')).documents || []);
  const openSettings = async () => { await page.evaluate(()=>document.querySelector('[data-open-settings]').click()); await page.evaluate(()=>document.querySelectorAll('details.set-sec,details.set-sub').forEach(d=>d.open=true)); await page.waitForSelector('#docText',{state:'visible'}); };

  // aggiungi un documento incollando il testo (due paragrafi lontani: pezzi distinti)
  await openSettings();
  const filler = 'Paragrafo di riempimento sul giardinaggio e sulle stagioni. '.repeat(30);
  await page.fill('#docTitle','Manuale caldaia');
  await page.fill('#docText', filler + '\n\nLa pressione della caldaia deve stare tra 1 e 1,5 bar a freddo.\n\n' + filler);
  await page.click('#docAdd'); await page.waitForTimeout(300);
  const docs = await savedDocs();
  console.log('documento aggiunto =', docs.length, docs[0] && docs[0].title, '| pezzi =', await page.evaluate(()=>window.MiaPersonal.chunkDocument(JSON.parse(localStorage.getItem('miaai_v1_settings')).documents[0]).length));
  console.log('uso libreria dichiarato =', await page.locator('#docUsage').textContent());

  // aggiungi anche un file di testo
  await page.setInputFiles('#docFile', {name:'note-spese.txt', mimeType:'text/plain', buffer:Buffer.from('Il rimborso chilometrico è di 0,42 euro a chilometro.')});
  await page.waitForTimeout(400);
  console.log('documento da file aggiunto =', (await savedDocs()).map(d=>d.title).join(' | '));
  await page.click('#closeSettings'); await page.waitForTimeout(200);

  // domanda simulata: il modello interroga la libreria e cita la fonte
  script = [fc('search_documents',{query:'pressione caldaia bar'}),
    [{text:'La pressione deve stare tra 1 e 1,5 bar a freddo. [Fonte: Manuale caldaia — pezzo 2]'}]];
  await page.fill('#input','che pressione deve avere la caldaia secondo il manuale?'); await page.click('#sendBtn');
  await page.waitForSelector('.bubble:has-text("1,5 bar")',{timeout:15000});
  const toolBody = bodies[bodies.length-1];
  console.log('pezzo pertinente recuperato =', toolBody.includes('pressione della caldaia deve stare tra 1 e 1,5 bar'));
  console.log('fonte imposta al modello =', toolBody.includes('[Fonte: Manuale caldaia') && toolBody.includes('Cita la fonte'));
  console.log('libreria dichiarata nel prompt =', bodies.some(x=>x.includes('DOCUMENTI DELL') && x.includes('Manuale caldaia')));
  console.log('risposta cita la fonte =', await page.locator('.bubble:has-text("[Fonte: Manuale caldaia")').count() > 0);
  console.log('preset lettura consente documenti =', await page.evaluate(()=>window.MiaTools.presetAllows('search_documents','lettura')),
    '| preset github no =', await page.evaluate(()=>!window.MiaTools.presetAllows('search_documents','github')));

  // esportazione chat: i documenti sono nel file (il backup cifrato contiene le impostazioni intere)
  await openSettings();
  const dlPromise = page.waitForEvent('download',{timeout:10000});
  await page.click('#exportBtn');
  const dl = await dlPromise; const exported = JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
  console.log('documenti nell esportazione =', Array.isArray(exported.documents) && exported.documents.length===2 && exported.documents[0].title==='Manuale caldaia');

  // cancellazione dalla UI
  await page.locator('button[aria-label="Cancella il documento Manuale caldaia"]').click(); await page.waitForTimeout(300);
  console.log('dopo cancellazione resta =', (await savedDocs()).map(d=>d.title).join(' | '));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
