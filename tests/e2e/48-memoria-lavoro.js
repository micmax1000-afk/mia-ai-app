/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8148);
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
  await page.addInitScript(() => { if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:true,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'x',temperature:0.7})); });
  await page.goto('http://localhost:8148/');
  script = [
    [{functionCall:{name:'update_plan',args:{steps:[{text:'passo uno',status:'done'}],memory:{goal:'Sistemare il mazzo tedesco',facts:['Il file è flashcards/data.js','Il mazzo de ha 4013 carte'],decisions:['Usare github_edit_structure'],next:['Controllare i conteggi']}}}, thoughtSignature:'SIG'}],
    [{text:'Piano e memoria salvati.'}]
  ];
  await page.fill('#input','sistema il mazzo tedesco nel file dei dati delle flashcards'); await page.click('#sendBtn');
  await page.waitForSelector('.bubble:has-text("Piano e memoria salvati")',{timeout:10000});
  console.log('memoria salvata nella chat:', await page.evaluate(()=>{ const c=JSON.parse(localStorage.getItem('miaai_v1_conversations'))[0]; return !!(c.workMemory && c.workMemory.goal==='Sistemare il mazzo tedesco' && c.workMemory.facts.length===2); }));
  // ripresa: la richiesta successiva deve ricevere la memoria nel prompt di sistema
  script = [[{text:'Riprendo dai conteggi.'}]];
  await page.fill('#input','continua'); await page.click('#sendBtn');
  await page.waitForSelector('.bubble:has-text("Riprendo dai conteggi")',{timeout:10000});
  const last = bodies[bodies.length-1];
  console.log('memoria reiniettata:', last.includes('MEMORIA DI LAVORO') && last.includes('4013 carte') && last.includes('Controllare i conteggi'));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
