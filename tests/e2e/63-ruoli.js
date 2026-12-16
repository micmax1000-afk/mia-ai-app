/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8163);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
const fc = (name,args) => [{functionCall:{name,args}, thoughtSignature:'SIG'}];
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  let script = []; const bodies = []; let reviewBody = ''; let puts = 0; let aExists = false;
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    bodies.push(route.request().postData() || '');
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse(script.shift() || [{text:'Ok.'}])});
  });
  await ctx.route('https://api.groq.com/**', async route => {
    const r=route.request(); if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    reviewBody = r.postData() || '';
    return route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},
      body:'data: '+JSON.stringify({choices:[{delta:{content:'OK: criteri rispettati, A.md verificato con rilettura.'}}]})+'\n\ndata: [DONE]\n\n'});
  });
  await ctx.route('https://api.github.com/**', async route => {
    const r=route.request(), u=new URL(r.url());
    if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    const j=(o,s=200)=>route.fulfill({status:s,headers:{...cors,'content-type':'application/json'},body:JSON.stringify(o)});
    if (u.pathname==='/user') return j({login:'mario'});
    if (u.pathname==='/repos/mario/app') return j({full_name:'mario/app',default_branch:'main'});
    if (u.pathname.includes('/contents/') && r.method()==='GET') {
      const name = u.pathname.split('/').pop();
      if (name === 'A.md' && aExists) return j({name, path:name, sha:'sha-a', content:Buffer.from('contenuto A').toString('base64'), encoding:'base64'});
      return j({message:'Not Found'},404);
    }
    if (u.pathname.includes('/contents/') && r.method()==='PUT') { puts++; aExists = true; return j({commit:{sha:'abcdef123456'},content:{html_url:'https://github.com/mario/app'}},201); }
    return j({message:'Not Found'},404);
  });
  // ruoli attivi, revisore automatico spento: la revisione deve venire dai ruoli (modello di ripiego Groq)
  const settings = {provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'},groq:{apiKey:'gsk-TEST',model:'llama-3.3-70b-versatile'}},fallbacks:[{provider:'groq',model:'llama-3.3-70b-versatile'}],agentEnabled:true,roleMode:true,autoReview:false,githubToken:'tok',githubNewChatRepo:true,githubRepo:'mario/app',githubUseBranch:false,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'x',temperature:0.7};
  await page.addInitScript((s) => { if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify(s)); }, settings);
  await page.goto('http://localhost:8163/');
  const plan = fc('update_plan',{steps:[{text:'scrivi A.md',status:'in_progress'},{text:'rileggi A.md',status:'pending'}],criteria:[{text:'A.md contiene il testo giusto',verify:'rilettura'}],memory:{goal:'creare A.md',facts:[],decisions:[],next:['scrivi A.md']}});
  const writeA = fc('github_write_file',{owner:'mario',repo:'app',path:'A.md',content:'contenuto A',message:'A'});

  // Scenario 1: il Pianificatore prova a scrivere subito (bloccato), poi piano, approvazione, esecuzione, revisione
  script = [writeA, plan, [{text:'Piano: scrivo A.md e lo rileggo. Criterio: A.md contiene il testo giusto.'}],
    writeA, fc('github_read_file',{owner:'mario',repo:'app',path:'A.md'}),
    [{text:'Prove: ho scritto A.md (commit abcdef123456), verificato rileggendo A.md: contiene il testo giusto. Non verificato: nulla.'}]];
  await page.fill('#input','crea il file A.md con il contenuto giusto e poi verificalo rileggendolo');
  await page.click('#sendBtn');
  await page.waitForSelector('#confirm:not([hidden])',{timeout:10000});
  console.log('titolo approvazione piano =', await page.evaluate(()=>document.querySelector('#confirmTitle').textContent));
  console.log('scritture prima dell approvazione (PUT) =', puts);
  console.log('pianificatore nel prompt =', bodies[0].includes('PIANIFICATORE'));
  await page.click('#confirmYes'); // approva il piano
  await page.waitForSelector('#confirm:not([hidden])',{timeout:10000}); // conferma della scrittura dell'Esecutore
  console.log('esecutore dopo approvazione =', bodies.some(x=>x.includes('Piano approvato')));
  await page.click('#confirmYes'); // consente la scrittura
  await page.waitForSelector('.bubble:has-text("OK: criteri rispettati")',{timeout:15000});
  const body1 = await page.evaluate(()=>document.body.innerText);
  console.log('scrittura dopo approvazione (PUT) =', puts);
  console.log('revisione finale in chat =', body1.includes('Revisore (') && body1.includes('OK: criteri rispettati'));
  console.log('al revisore criteri e file =', reviewBody.includes('A.md contiene il testo giusto') && reviewBody.includes('A.md'));
  console.log('stato ruoli finale =', await page.evaluate(()=>{ const c=JSON.parse(localStorage.getItem('miaai_v1_conversations'))[0]; return c.roleState.phase+'/'+c.roleState.approved; }));

  // Scenario 2: piano rifiutato, nessuna esecuzione; anche «procedi» resta bloccato finché non approva
  await page.evaluate(()=>{ localStorage.removeItem('miaai_v1_conversations'); localStorage.removeItem('miaai_v1_current'); });
  await page.reload();
  script = [plan, [{text:'Piano: scrivo A.md e lo rileggo.'}],
    writeA, plan, [{text:'Piano rivisto: scrivo A.md e lo rileggo.'}]];
  await page.fill('#input','crea di nuovo il file A.md con il contenuto giusto e verificalo');
  await page.click('#sendBtn');
  await page.waitForSelector('#confirm:not([hidden])',{timeout:10000});
  await page.click('#confirmNo'); // rifiuta il piano
  await page.waitForSelector('.bubble:has-text("Piano non approvato")',{timeout:10000});
  console.log('piano rifiutato nessuna scrittura (PUT) =', puts);
  await page.fill('#input','procedi');
  await page.click('#sendBtn');
  await page.waitForSelector('#confirm:not([hidden])',{timeout:10000}); // di nuovo approvazione piano, non la scrittura
  console.log('dopo rifiuto chiede ancora il piano =', await page.evaluate(()=>document.querySelector('#confirmTitle').textContent.includes('Approva il piano')));
  console.log('scrittura bloccata dopo rifiuto (PUT) =', puts);
  await page.click('#confirmNo');
  await page.waitForTimeout(500);
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
