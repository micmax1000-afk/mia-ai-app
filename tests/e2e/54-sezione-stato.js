/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json','.json':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8094);
(async () => {
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ viewport:{width:390,height:844} });
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
  await page.addInitScript(() => {
    const month = new Date().toISOString().slice(0, 7);
    localStorage.setItem('miaai_v1_settings', JSON.stringify({
      provider:'gemini', profiles:{gemini:{apiKey:'CHIAVE',model:'m1'},groq:{apiKey:'CHIAVE2',model:'m2'}},
      theme:'dark', favorites:[],
      errorLog:[{tool:'github_read_file',error:'404',count:3,last:Date.now()}],
      usageStats:{ [month]: { 'gemini|m1': { n:5, in:1000, out:500 } } }
    }));
  });
  await page.goto('http://localhost:8094/'); await page.waitForSelector('#input');
  await page.click('#menuBtn'); await page.click('#drawer [data-open-settings]').then(()=>page.evaluate(()=>document.querySelectorAll('details.set-sec,details.set-sub').forEach(d=>d.open=true)));
  await page.waitForSelector('#settings:not([hidden])'); await page.waitForTimeout(500);
  const txt = await page.evaluate(()=>document.querySelector('#statusList').textContent);
  console.log('sezione Stato presente =', await page.evaluate(()=>!!document.querySelector('#sec-status')));
  console.log('chiavi elencate =', /Chiavi inserite:/.test(txt) && /Gemini/.test(txt));
  console.log('modelli in pausa riga =', /Nessun modello in pausa/.test(txt));
  console.log('registro errori =', /Registro errori: 3 errori \(1 tipi\)/.test(txt));
  console.log('consumo del mese =', /5 richieste, 1000 token in entrata, 500 in uscita/.test(txt));
  console.log('ERRORS', errs);
  await b.close(); web.close();
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
