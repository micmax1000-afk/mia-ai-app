/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8159);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
const fc = (name,args) => [{functionCall:{name,args}, thoughtSignature:'SIG'}];
const b64 = (s) => Buffer.from(s).toString('base64');
(async () => {
  const b = await chromium.launch(); const errs = [];
  async function setup({ cap, autoReview, repo }) {
    const ctx = await b.newContext({viewport:{width:390,height:844}});
    const page = await ctx.newPage();
    page.on('pageerror', e => errs.push(e.message));
    const st = { script: [], bodies: [], reviewBody: '' };
    await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
      st.bodies.push(route.request().postData() || '');
      const next = st.script.shift() || [{text:'ok'}];
      await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse(next)});
    });
    await ctx.route('https://api.groq.com/**', async route => {
      const r=route.request(); if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
      st.reviewBody = r.postData() || '';
      return route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},
        body:'data: '+JSON.stringify({choices:[{delta:{content:'ATTENZIONE: file delicato, controlla le conseguenze nascoste.'}}]})+'\n\ndata: [DONE]\n\n'});
    });
    await ctx.route('https://api.github.com/**', async route => {
      const r=route.request(), u=new URL(r.url());
      if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
      const j=(o,s=200)=>route.fulfill({status:s,headers:{...cors,'content-type':'application/json'},body:JSON.stringify(o)});
      if (u.pathname==='/user') return j({login:'mario'});
      if (u.pathname==='/repos/mario/'+repo) return j({full_name:'mario/'+repo,default_branch:'main'});
      if (u.pathname.includes('/git/trees/')) {
        const files = cap
          ? [{path:'capacitor.config.json',type:'blob',size:60},{path:'package.json',type:'blob',size:120},{path:'index.html',type:'blob',size:200}]
          : [{path:'index.html',type:'blob',size:200},{path:'README.md',type:'blob',size:100}];
        return j({tree:files});
      }
      if (u.pathname.includes('/contents/')) {
        const p = decodeURIComponent(u.pathname.split('/contents/')[1]);
        if (r.method()==='PUT') return j({commit:{sha:'abcdef123456'},content:{html_url:'https://github.com/mario/'+repo}},201);
        if (r.method()==='GET') {
          if (p==='package.json') return j({name:p,path:p,type:'file',sha:'sha-p',content:b64('{"name":"app","dependencies":{"@capacitor/core":"7.0.0"}}'),encoding:'base64'});
          if (p==='capacitor.config.json') return j({name:p,path:p,type:'file',sha:'sha-c',content:b64('{"appId":"com.esempio.app"}'),encoding:'base64'});
          return j({message:'Not Found'},404);
        }
      }
      return j({message:'Not Found'},404);
    });
    const settings = {provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'},groq:{apiKey:'gsk-TEST',model:'llama-3.3-70b-versatile'}},fallbacks:[{provider:'groq',model:'llama-3.3-70b-versatile'}],agentEnabled:true,autoReview:!!autoReview,githubToken:'tok',githubNewChatRepo:true,githubRepo:'mario/'+repo,githubUseBranch:false,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'x',temperature:0.7};
    await page.addInitScript((s) => { localStorage.setItem('miaai_v1_settings', JSON.stringify(s)); }, settings);
    await page.goto('http://localhost:8159/');
    await page.waitForTimeout(800); // la mappa del progetto si prepara in background (preloadMap)
    return { ctx, page, st };
  }
  const systemOf = (st) => { try { return JSON.parse(st.bodies[0]).systemInstruction.parts[0].text; } catch (_) { return ''; } };

  // 1) Repository Capacitor: regole anti-errore + checklist nel prompt
  {
    const { ctx, page, st } = await setup({ cap:true, autoReview:false, repo:'appcap' });
    st.script = [[{text:'Risposta semplice.'}]];
    await page.fill('#input','dimmi in una riga a cosa serve questa app del progetto'); await page.click('#sendBtn');
    await page.waitForSelector('.bubble:has-text("Risposta semplice")',{timeout:15000});
    const sys = systemOf(st);
    console.log('regole anti-errore nel prompt:', sys.includes('REGOLE ANTI-ERRORE') && sys.includes('già a posto') && sys.includes('conseguenze nascoste') && sys.includes('PROVE'));
    console.log('checklist Capacitor nel prompt:', sys.includes('CHECKLIST CAPACITOR/ANDROID') && sys.includes('ACCESS_FINE_LOCATION') && sys.includes('drawable-v24') && sys.includes('chiavi inventate'));
    await ctx.close();
  }

  // 2) Repository senza Capacitor: niente checklist
  {
    const { ctx, page, st } = await setup({ cap:false, autoReview:false, repo:'appweb' });
    st.script = [[{text:'Risposta semplice.'}]];
    await page.fill('#input','dimmi in una riga a cosa serve questa app del progetto'); await page.click('#sendBtn');
    await page.waitForSelector('.bubble:has-text("Risposta semplice")',{timeout:15000});
    const sys = systemOf(st);
    console.log('senza Capacitor niente checklist:', sys.includes('REGOLE ANTI-ERRORE') && !sys.includes('CHECKLIST CAPACITOR'));
    await ctx.close();
  }

  // 3) File delicato: avviso in conferma; cancello rimanda se mancano prove, accetta con le prove
  {
    const { ctx, page, st } = await setup({ cap:true, autoReview:false, repo:'appcap2' });
    st.script = [
      fc('github_read_file',{owner:'mario',repo:'appcap2',path:'package.json'}),
      fc('github_write_file',{owner:'mario',repo:'appcap2',path:'package.json',content:'{"name":"app","dependencies":{"@capacitor/core":"7.0.0","@capacitor/geolocation":"7.0.0"}}',message:'aggiungi geolocation'}),
      [{text:'Fatto tutto.'}],
      fc('github_read_file',{owner:'mario',repo:'appcap2',path:'package.json'}),
      [{text:'Prove: toccato package.json; riletto dopo la modifica e verificato che contiene @capacitor/geolocation. Permesso di posizione nel manifest, build CI e prova sul telefono: non verificati.'}]
    ];
    await page.fill('#input','aggiungi il plugin di geolocalizzazione alle dipendenze del progetto'); await page.click('#sendBtn');
    await page.waitForSelector('#confirm:not([hidden])',{timeout:15000});
    const det = await page.evaluate(()=>document.querySelector('#confirmDetails').textContent);
    console.log('avviso file delicato in conferma:', det.includes('File delicato') && det.includes('dipendenze'));
    await page.click('#confirmYes');
    await page.waitForSelector('.bubble:has-text("Prove: toccato package.json")',{timeout:15000});
    const body = await page.evaluate(()=>document.body.innerText);
    console.log('cancello rimanda se mancano le prove:', body.includes("[Controllo dell'app]"));
    console.log('con le prove nessun avviso finale:', !body.includes('Verifiche mancanti'));
    await ctx.close();
  }

  // 4) Revisore automatico attivo: parte sempre su un file delicato, anche per una modifica piccola
  {
    const { ctx, page, st } = await setup({ cap:true, autoReview:true, repo:'appcap3' });
    st.script = [
      fc('github_read_file',{owner:'mario',repo:'appcap3',path:'capacitor.config.json'}),
      fc('github_write_file',{owner:'mario',repo:'appcap3',path:'capacitor.config.json',content:'{"appId":"com.esempio.app","appName":"App"}',message:'nome app'}),
      [{text:'Non modifico: prima controllo le conseguenze.'}]
    ];
    await page.fill('#input','imposta il nome dell app nella configurazione del progetto'); await page.click('#sendBtn');
    await page.waitForSelector('#confirm:not([hidden])',{timeout:15000});
    await page.waitForFunction(()=>document.querySelector('#confirmOpinion').textContent.includes('ATTENZIONE'),{timeout:15000});
    console.log('revisore su file delicato:', await page.evaluate(()=>document.querySelector('#confirmOpinion').textContent.includes('Revisione automatica')));
    console.log('al revisore è detto che è delicato:', st.reviewBody.includes('File delicato'));
    await page.click('#confirmNo');
    await page.waitForSelector('.bubble:has-text("Non modifico")',{timeout:15000});
    await ctx.close();
  }
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
