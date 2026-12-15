/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8145);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}}); const page = await ctx.newPage(); const errs=[];
  page.on('pageerror', e => errs.push(e.message));
  const seen = [];
  // Groq risponde con l'elenco modelli, Mistral rifiuta la chiave (401)
  await ctx.route('https://api.groq.com/**', async route => {
    const r=route.request(); if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    seen.push('groq ' + new URL(r.url()).pathname);
    return route.fulfill({status:200,headers:{...cors,'content-type':'application/json'},body:JSON.stringify({data:[{id:'llama-3.3-70b-versatile'},{id:'llama-3.1-8b-instant'}]})});
  });
  await ctx.route('https://api.mistral.ai/**', async route => {
    const r=route.request(); if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    seen.push('mistral ' + new URL(r.url()).pathname);
    return route.fulfill({status:401,headers:{...cors,'content-type':'application/json'},body:JSON.stringify({error:{message:'Invalid API Key'}})});
  });
  await page.addInitScript(() => { localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'groq',profiles:{groq:{apiKey:'gsk-TEST',model:'llama-3.3-70b-versatile'},mistral:{apiKey:'mk-ERRATA',model:'mistral-small-latest'}},theme:'dark',favorites:[]})); });
  await page.goto('http://localhost:8145/');
  await page.click('#menuBtn').catch(()=>{});
  await page.click('#drawer [data-open-settings]');
  await page.evaluate(()=>document.querySelectorAll('details.set-sec,details.set-sub').forEach(d=>d.open=true));
  await page.waitForSelector('#settings:not([hidden])');
  await page.click('#testKeys');
  await page.waitForFunction(()=>{ const t=document.querySelector('#keyHealth').textContent; return t.includes('✅') && t.includes('❌'); },{timeout:10000});
  const health = await page.evaluate(()=>[...document.querySelectorAll('#keyHealth li')].map(li=>li.textContent).join(' | '));
  console.log('salute chiavi:', health);
  console.log('solo elenchi modelli, nessun messaggio:', seen.join(', '), '| chat =', seen.some(s=>s.includes('chat')));
  console.log('pulsante riattivato:', await page.evaluate(()=>!document.querySelector('#testKeys').disabled));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
