/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mia-test-'));
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8092);
const T = Date.now();
(async () => {
  const b = await chromium.launch(); const errs = [];
  // dispositivo 1: chat, chiavi e token presenti; crea il backup
  const c1 = await b.newContext({ viewport:{width:390,height:844}, acceptDownloads:true });
  const p1 = await c1.newPage(); p1.on('pageerror', e => errs.push(e.message));
  await p1.addInitScript((T) => {
    localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'CHIAVE-BACKUP',model:'m1'}},githubToken:'ghp_BACKUP',theme:'dark',favorites:[{provider:'gemini',model:'m1'}],fallbacks:[{provider:'gemini',model:'m1'}],errorLog:[{tool:'x',error:'e',count:2,last:T}]}));
    localStorage.setItem('miaai_v1_conversations', JSON.stringify([{id:'chat-a',title:'Chat A',created:T-5000,updated:T,messages:[{role:'user',content:'ciao A'},{role:'assistant',content:'risposta A'}]}]));
    localStorage.setItem('miaai_v1_current', JSON.stringify('chat-a'));
  }, T);
  await p1.goto('http://localhost:8092/'); await p1.waitForSelector('#input');
  await p1.click('#menuBtn'); await p1.click('#drawer [data-open-settings]').then(()=>p1.evaluate(()=>document.querySelectorAll('details.set-sec,details.set-sub').forEach(d=>d.open=true)));
  await p1.waitForSelector('#settings:not([hidden])');
  await p1.fill('#backupPassword', 'password-di-prova');
  const [dl] = await Promise.all([p1.waitForEvent('download'), p1.click('#backupBtn')]);
  const file = path.join(TMP, dl.suggestedFilename()); await dl.saveAs(file);
  const raw = fs.readFileSync(file, 'utf8'); const parsed = JSON.parse(raw);
  console.log('BACKUP creato =', parsed.app === 'mia-ai-backup' && parsed.version === 1, '| segreti in chiaro nel file =', /CHIAVE-BACKUP|ghp_BACKUP|ciao A/.test(raw));
  await c1.close();

  // dispositivo 2: vuoto; password sbagliata, file manomesso, poi ripristino completo
  const c2 = await b.newContext({ viewport:{width:390,height:844} });
  const p2 = await c2.newPage(); p2.on('pageerror', e => errs.push(e.message));
  await p2.addInitScript(() => { if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{},theme:'dark',favorites:[]})); });
  await p2.goto('http://localhost:8092/'); await p2.waitForSelector('#input');
  await p2.click('#menuBtn'); await p2.click('#drawer [data-open-settings]').then(()=>p2.evaluate(()=>document.querySelectorAll('details.set-sec,details.set-sub').forEach(d=>d.open=true)));
  await p2.waitForSelector('#settings:not([hidden])');
  let acceptNext = true;
  p2.on('dialog', d => acceptNext ? d.accept() : d.dismiss());
  const restore = async (pw, f, accept) => {
    acceptNext = accept;
    await p2.fill('#backupPassword', pw);
    await p2.setInputFiles('#restoreInput', f);
    await p2.waitForTimeout(2500);
    return (await p2.textContent('#toast')).trim();
  };
  console.log('password sbagliata →', await restore('password-sbagliata', file, true));
  const tampered = path.join(TMP, 'manomesso.json');
  const t2 = JSON.parse(raw); t2.data = (t2.data[0] === 'A' ? 'B' : 'A') + t2.data.slice(1);
  fs.writeFileSync(tampered, JSON.stringify(t2));
  console.log('file manomesso →', await restore('password-di-prova', tampered, true));
  console.log('chat dopo i rifiuti =', await p2.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_conversations')||'[]').length));
  console.log('ripristino completo →', await restore('password-di-prova', file, true));
  const st = await p2.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_settings')));
  const convs = await p2.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_conversations')||'[]'));
  console.log('chat ripristinate =', convs.length === 1 && convs[0].title === 'Chat A', '| chiave ripristinata =', st.profiles.gemini.apiKey === 'CHIAVE-BACKUP', '| token ripristinato =', st.githubToken === 'ghp_BACKUP', '| registro errori =', Array.isArray(st.errorLog) && st.errorLog.length === 1);
  console.log('unione (Annulla) →', await restore('password-di-prova', file, false));
  console.log('ERRORS', errs);
  await b.close(); web.close();
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
