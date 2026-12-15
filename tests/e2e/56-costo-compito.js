/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8156);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  let script = [];
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    const parts = script.shift() || [{text:'Ok.'}];
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},
      body:'data: '+JSON.stringify({candidates:[{content:{parts}}],usageMetadata:{promptTokenCount:1200,candidatesTokenCount:300,thoughtsTokenCount:100,totalTokenCount:1600}})+'\n\n'});
  });
  await page.addInitScript(() => {
    try { if (sessionStorage.getItem('init')) return; sessionStorage.setItem('init','1'); } catch (_) { return; }
    localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:true,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'x',temperature:0.7,
      prices:{'gemini|gemini-3.5-flash':{in:1,out:2}}}));
  });
  await page.goto('http://localhost:8156/'); await page.waitForSelector('#input');
  const send = async (t) => { await page.fill('#input',t); await page.click('#sendBtn');
    await page.waitForFunction(()=>document.querySelector('#sendBtn').textContent.trim()==='↑',{timeout:20000}); await page.waitForTimeout(300); };

  // risposta semplice senza strumenti: nessuna riga costo
  script = [[{text:'Ciao!'}]];
  await send('ciao');
  console.log('risposta semplice senza riga costo =', await page.locator('.task-cost').count() === 0);

  // lavoro con strumento: 2 risposte da 1200→400 token, prezzo 1/2 $ per milione
  script = [[{functionCall:{name:'run_javascript',args:{code:'return 1+1;'}}}],[{text:'Fa 2.'}]];
  await send('Calcola quanto fa uno più uno usando uno strumento, per favore');
  const cost1 = await page.locator('.task-cost').last().textContent().catch(()=>'');
  console.log('riga costo con prezzo =', cost1.trim());
  console.log('costo salvato nella chat =', await page.evaluate(()=>{
    const c=JSON.parse(localStorage.getItem('miaai_v1_conversations'))[0];
    return c.messages.some(m=>m.taskCostText && m.taskCostText.includes('costo stimato'));
  }));

  // senza prezzo noto: solo token
  await page.evaluate(()=>{ const s=JSON.parse(localStorage.getItem('miaai_v1_settings')); s.prices={}; localStorage.setItem('miaai_v1_settings',JSON.stringify(s)); });
  await page.reload(); await page.waitForSelector('#input');
  await page.click('#newChatBtn'); await page.waitForTimeout(200);
  script = [[{functionCall:{name:'run_javascript',args:{code:'return 2+2;'}}}],[{text:'Fa 4.'}]];
  await send('Calcola quanto fa due più due usando uno strumento, per favore');
  const cost2 = await page.locator('.task-cost').last().textContent().catch(()=>'');
  console.log('riga costo senza prezzo =', cost2.trim(), '| nessun dollaro =', !cost2.includes('$'));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
