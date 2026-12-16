/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8147);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
const fc = (name,args) => [{functionCall:{name,args}, thoughtSignature:'SIG'}];
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}}); const page = await ctx.newPage(); const errs=[];
  page.on('pageerror', e => errs.push(e.message));
  let script = [];
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    const next = script.shift();
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse(next)});
  });
  await ctx.route('https://api.github.com/**', async route => {
    const r=route.request(), u=new URL(r.url());
    if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    const j=(o,s=200)=>route.fulfill({status:s,headers:{...cors,'content-type':'application/json'},body:JSON.stringify(o)});
    if (u.pathname==='/user') return j({login:'mario'});
    if (u.pathname==='/repos/mario/app') return j({full_name:'mario/app',default_branch:'main'});
    if (u.pathname.includes('/contents/') && r.method()==='GET') {
      const name = u.pathname.split('/').pop();
      if (name === 'A.md') return j({name, path:name, sha:'sha-a', content:Buffer.from('contenuto A').toString('base64'), encoding:'base64'});
      return j({message:'Not Found'},404);
    }
    if (u.pathname.includes('/contents/') && r.method()==='PUT') return j({commit:{sha:'abcdef123456'},content:{html_url:'https://github.com/mario/app'}},201);
    return j({message:'Not Found'},404);
  });
  const settings = {provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:true,githubToken:'tok',githubNewChatRepo:true,githubRepo:'mario/app',githubUseBranch:false,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'x',temperature:0.7};
  await page.addInitScript((s) => { if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify(s)); }, settings);
  await page.goto('http://localhost:8147/');
  const plan = fc('update_plan',{steps:[{text:'scrivi A e B',status:'in_progress'}],criteria:[{text:'A.md contiene il testo giusto',verify:'rilettura'}]});
  const writeA = fc('github_write_file',{owner:'mario',repo:'app',path:'A.md',content:'contenuto A',message:'A'});
  const writeB = fc('github_write_file',{owner:'mario',repo:'app',path:'B.md',content:'contenuto B',message:'B'});

  // Scenario 1: il modello chiude senza verificare, l'app lo rimanda, lui rilegge e chiude
  script = [plan, writeA, writeB, [{text:'Fatto tutto.'}],
    fc('github_read_file',{owner:'mario',repo:'app',path:'A.md'}),
    [{text:'Verificato: A.md contiene il testo giusto e B.md è stato creato.'}]];
  await page.fill('#input','crea A.md e B.md con i contenuti indicati nel piano di lavoro'); await page.click('#sendBtn');
  for (let i=0;i<2;i++){ await page.waitForSelector('#confirm:not([hidden])',{timeout:10000}); await page.click('#confirmYes'); }
  await page.waitForSelector('.bubble:has-text("Verificato: A.md")',{timeout:15000});
  const body1 = await page.evaluate(()=>document.body.innerText);
  console.log('cancello rimanda a verificare:', body1.includes("[Controllo dell'app]"));
  console.log('nessun avviso finale dopo la verifica:', !body1.includes('Verifiche mancanti'));

  // Scenario 2: il modello chiude due volte senza verificare, l'app segnala all'utente
  await page.evaluate(()=>{ localStorage.removeItem('miaai_v1_conversations'); localStorage.removeItem('miaai_v1_current'); });
  await page.reload();
  const writeC = fc('github_write_file',{owner:'mario',repo:'app',path:'C.md',content:'contenuto C',message:'C'});
  const writeD = fc('github_write_file',{owner:'mario',repo:'app',path:'D.md',content:'contenuto D',message:'D'});
  script = [plan, writeC, writeD, [{text:'Fatto tutto.'}], [{text:'Fatto, fidati.'}]];
  await page.fill('#input','crea di nuovo A.md e B.md con i contenuti indicati nel piano'); await page.click('#sendBtn');
  for (let i=0;i<2;i++){ await page.waitForSelector('#confirm:not([hidden])',{timeout:10000}); await page.click('#confirmYes'); }
  await page.waitForSelector('.bubble:has-text("Verifiche mancanti")',{timeout:15000});
  const body2 = await page.evaluate(()=>document.body.innerText);
  console.log('avviso verifiche mancanti:', body2.includes('Verifiche mancanti (controllo dell'));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
