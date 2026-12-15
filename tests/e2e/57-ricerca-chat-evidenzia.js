/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8157);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  const T = Date.now();
  const convs = [
    {id:'a',title:'Ricetta lasagne',created:T-5e3,updated:T-5e3,messages:[{role:'user',content:'Come faccio le lasagne con besciamella?'},{role:'assistant',content:'Servono sfoglie e besciamella: inforna 40 minuti.'}]},
    {id:'b',title:'Viaggio a Lisbona',created:T-4e3,updated:T-4e3,messages:[{role:'user',content:'Cosa vedere a Lisbona?'},{role:'assistant',content:'Belém e Alfama.'}]},
    {id:'c',title:'Codice Python',created:T-3e3,updated:T-3e3,messages:[{role:'user',content:'Scrivi una funzione per ordinare una lista'}]}
  ];
  await page.addInitScript((c)=>{ try {
    if(!localStorage.getItem('miaai_v1_settings')){
      localStorage.setItem('miaai_v1_settings',JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'m'}},theme:'dark',favorites:[]}));
      localStorage.setItem('miaai_v1_conversations',JSON.stringify(c));
    } } catch (_) {} }, convs);
  await page.goto('http://localhost:8157/'); await page.waitForSelector('#input');
  await page.click('#menuBtn'); await page.waitForSelector('#convSearch',{state:'visible'});

  // cerca una parola presente solo nel testo dei messaggi
  await page.fill('#convSearch','besciamella');
  console.log('trovata dal testo =', (await page.locator('#convList .open-conv > span').allTextContents()).join(' | '));
  console.log('anteprima con evidenziazione =', await page.evaluate(()=>{
    const m=document.querySelector('#convList .conv-snippet mark');
    return !!m && m.textContent.toLowerCase()==='besciamella';
  }));

  // cerca nel titolo: evidenziato anche lì
  await page.fill('#convSearch','Lisbona');
  console.log('titolo evidenziato =', await page.evaluate(()=>{
    const m=document.querySelector('#convList .open-conv > span mark');
    return !!m && m.textContent==='Lisbona';
  }));

  // testo cercato ostile: resta testo, nessun elemento iniettato
  await page.fill('#convSearch','<img src=x onerror=alert(1)>');
  console.log('nessun elemento iniettato =', (await page.locator('#convList img').count())===0);

  // tocco sul risultato apre la chat
  await page.fill('#convSearch','besciamella');
  await page.locator('#convList .open-conv').first().click(); await page.waitForTimeout(300);
  console.log('tocco apre la chat =', (await page.locator('.msg.user .bubble').first().textContent()).includes('besciamella'));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
