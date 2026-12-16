/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8164);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
const fc = (name,args) => [{functionCall:{name,args}, thoughtSignature:'SIG'}];
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  let script = []; const bodies = []; const exists = new Set();
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    bodies.push(route.request().postData() || '');
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse(script.shift() || [{text:'Ok.'}])});
  });
  await ctx.route('https://api.github.com/**', async route => {
    const r=route.request(), u=new URL(r.url());
    if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    const j=(o,s=200)=>route.fulfill({status:s,headers:{...cors,'content-type':'application/json'},body:JSON.stringify(o)});
    if (u.pathname==='/user') return j({login:'mario'});
    if (u.pathname==='/repos/mario/app') return j({full_name:'mario/app',default_branch:'main'});
    if (u.pathname.includes('/contents/')) {
      const name = u.pathname.split('/').pop();
      if (r.method()==='GET' && exists.has(name))
        return j({name, path:name, sha:'sha-'+name, content:Buffer.from('contenuto '+name).toString('base64'), encoding:'base64'});
      if (r.method()==='PUT') { exists.add(name); return j({commit:{sha:'abcdef123456'},content:{html_url:'https://github.com/mario/app'}},201); }
      return j({message:'Not Found'},404);
    }
    return j({message:'Not Found'},404);
  });
  const settings = {provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:true,roleMode:true,githubToken:'tok',githubNewChatRepo:true,githubRepo:'mario/app',githubUseBranch:false,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'x',temperature:0.7};
  await page.addInitScript((s) => { if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify(s)); }, settings);
  await page.goto('http://localhost:8164/');
  const plan = fc('update_plan',{steps:[{text:'scrivi A.md e B.md',status:'in_progress'},{text:'rileggi A.md',status:'pending'}],criteria:[{text:'A.md e B.md creati',verify:'rilettura'}],memory:{goal:'creare A.md e B.md',facts:['repository mario/app'],decisions:[],next:['rileggi A.md']}});
  const write = (n) => fc('github_write_file',{owner:'mario',repo:'app',path:n,content:'contenuto '+n,message:n});
  const finalText = [{text:'Prove: ho scritto A.md e B.md (commit abcdef123456), verificato rileggendo A.md. Non verificato: nulla.'}];

  script = [plan, [{text:'Piano: scrivo A.md e B.md, poi rileggo A.md.'}],
    write('A.md'), write('B.md'), fc('github_read_file',{owner:'mario',repo:'app',path:'A.md'}), finalText];
  await page.fill('#input','crea i file A.md e B.md con i contenuti indicati e poi verificali');
  await page.click('#sendBtn');
  await page.waitForSelector('#confirm:not([hidden])',{timeout:10000});
  await page.click('#confirmYes'); // approva il piano -> checkpoint piano-approvato
  await page.waitForSelector('#confirm:not([hidden])',{timeout:10000});
  await page.click('#confirmYes'); // consente A.md -> checkpoint scrittura
  await page.waitForSelector('#confirm:not([hidden])',{timeout:10000}); // conferma B.md: il lavoro è ancora in corso
  const mid = await page.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_conversations'))[0].checkpoints);
  console.log('checkpoint salvati subito (lavoro in corso) =', mid.map(x=>x.kind).join(','));
  console.log('checkpoint scrittura con file e memoria =', JSON.stringify(mid[1].files), mid[1].workMemory.goal, mid[1].criteria[0].text);
  await page.click('#confirmYes'); // consente B.md
  await page.waitForSelector('.bubble:has-text("Prove: ho scritto A.md e B.md")',{timeout:15000});
  const cps = await page.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_conversations'))[0].checkpoints);
  console.log('checkpoint finali =', cps.map(x=>x.kind).join(','));
  console.log('ultimo checkpoint file toccati =', cps[cps.length-1].files.join(','));
  console.log('ultimo checkpoint passo e fase =', cps[cps.length-1].step, '/', cps[cps.length-1].phase);

  // Interruzione simulata: la chat finisce con un risultato strumento, l'app si riapre e riprende dal checkpoint
  await page.evaluate(()=>{
    const convs = JSON.parse(localStorage.getItem('miaai_v1_conversations'));
    const c = convs[0];
    while (c.messages.length && c.messages[c.messages.length-1].role !== 'tool') c.messages.pop();
    c.updated = Date.now(); c.stopped = false;
    localStorage.setItem('miaai_v1_conversations', JSON.stringify(convs));
  });
  bodies.length = 0;
  script = [finalText];
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Riprendo dal checkpoint'),{timeout:10000}).catch(()=>{});
  console.log('ripresa dichiara il checkpoint =', await page.evaluate(()=>document.querySelector('#toast').textContent));
  await page.waitForSelector('.bubble:has-text("Prove: ho scritto A.md e B.md")',{timeout:15000});
  console.log('checkpoint nel prompt di ripresa =', bodies.some(x=>x.includes('ULTIMO CHECKPOINT') && x.includes('B.md')));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
