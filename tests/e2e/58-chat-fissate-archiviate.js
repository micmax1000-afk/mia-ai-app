/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8158);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  const T = Date.now();
  const convs = [
    {id:'vecchia',title:'Chat vecchia',created:T-9e4,updated:T-9e4,messages:[{role:'user',content:'uno'}]},
    {id:'media',title:'Chat media',created:T-5e4,updated:T-5e4,messages:[{role:'user',content:'due'}]},
    {id:'nuova',title:'Chat nuova',created:T-1e4,updated:T-1e4,messages:[{role:'user',content:'tre'}]}
  ];
  await page.addInitScript((c)=>{ try {
    if(!localStorage.getItem('miaai_v1_settings')){
      localStorage.setItem('miaai_v1_settings',JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'m'}},theme:'dark',favorites:[]}));
      localStorage.setItem('miaai_v1_conversations',JSON.stringify(c));
    } } catch (_) {} }, convs);
  await page.goto('http://localhost:8158/'); await page.waitForSelector('#input');
  await page.click('#menuBtn'); await page.waitForSelector('#convList .open-conv');
  const layout = () => page.evaluate(()=>[...document.querySelectorAll('#convList > li')].map(li =>
    li.classList.contains('conv-label') ? '['+li.textContent+']' : li.querySelector('.open-conv > span').textContent).join(' | '));
  console.log('elenco iniziale =', await layout());

  // fissa la più vecchia: va in alto, nella sezione Fissate
  await page.click('[data-pin="vecchia"]'); await page.waitForTimeout(200);
  console.log('dopo fissa =', await layout());
  // archivia la media: fuori dall'elenco normale, nella sezione Archiviate, non cancellata
  await page.click('[data-archive="media"]'); await page.waitForTimeout(200);
  console.log('dopo archivia =', await layout());
  console.log('flag salvati =', await page.evaluate(()=>{
    const c=JSON.parse(localStorage.getItem('miaai_v1_conversations'));
    const v=c.find(x=>x.id==='vecchia'), m=c.find(x=>x.id==='media');
    return v.pinned===true && m.archived===true && c.length===3;
  }));
  // la ricerca trova anche le archiviate
  await page.fill('#convSearch','Chat media'); await page.waitForTimeout(200);
  console.log('archiviata trovata in ricerca =', (await layout()).includes('Chat media'));
  await page.fill('#convSearch',''); await page.waitForTimeout(200);
  // ripristina e sblocca
  await page.click('[data-archive="media"]'); await page.waitForTimeout(200);
  await page.click('[data-pin="vecchia"]'); await page.waitForTimeout(200);
  const after = await layout();
  console.log('dopo ripristina e sblocca =', after, '| nessuna sezione speciale =', !/Fissate|Archiviate/.test(after));

  // importazione: i flag nel file vengono conservati (stessa pulizia di backup e sincronizzazione)
  const payload = JSON.stringify({app:'mia-ai',version:1,conversations:[
    {id:'importata',title:'Chat importata fissata',created:T,updated:T+1000,pinned:true,messages:[{role:'user',content:'quattro'}]},
    {id:'importata-arch',title:'Chat importata archiviata',created:T,updated:T+1000,archived:true,messages:[{role:'user',content:'cinque'}]}
  ]});
  await page.setInputFiles('#importInput',{name:'chat.json',mimeType:'application/json',buffer:Buffer.from(payload)});
  await page.waitForTimeout(500);
  console.log('dopo importazione =', await layout());
  console.log('flag importati conservati =', await page.evaluate(()=>{
    const c=JSON.parse(localStorage.getItem('miaai_v1_conversations'));
    return c.find(x=>x.id==='importata').pinned===true && c.find(x=>x.id==='importata-arch').archived===true;
  }));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
