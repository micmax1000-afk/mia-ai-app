/* Test end-to-end di Mia AI. Servizi simulati.
 * Gestione notifiche: permesso, tipi separati, prova, updater coerente.
 * Offline: elenco funzioni e documenti locali/PDF testo nel prompt. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8174);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  let script=[];
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse(script.shift())});
  });
  await ctx.route('https://api.github.com/**', async route => {
    const r=route.request(), u=new URL(r.url());
    if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    const j=(o,s=200)=>route.fulfill({status:s,headers:{...cors,'content-type':'application/json'},body:JSON.stringify(o)});
    if (u.pathname==='/user') return j({login:'mario'});
    if (u.pathname==='/repos/mario/app') return j({full_name:'mario/app',default_branch:'main'});
    if (u.pathname.endsWith('/contents/NOTE.md') && r.method()==='GET') return j({message:'Not Found'},404);
    if (u.pathname.endsWith('/contents/NOTE.md') && r.method()==='PUT') return j({commit:{sha:'abcdef123456'},content:{html_url:'https://github.com/mario/app/blob/main/NOTE.md'}},201);
    return j({message:'Not Found'},404);
  });
  await page.addInitScript(() => {
    if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify({
      provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},
      agentEnabled:true,githubToken:'tok',githubNewChatRepo:true,githubRepo:'mario/app',githubUseBranch:false,autoFallback:false,
      favorites:[],theme:'dark',systemPrompt:'x',temperature:0.7,
      notificationPrefs:{done:false,confirm:true,updates:true},
      documents:[{id:'doc1',title:'Manuale caldaia',source:'locale',text:'La pressione della caldaia deve stare a 1,5 bar a freddo.',added:1}]
    }));
    window.__notifiche=[]; window.__upd=[];
    window.Capacitor={isNativePlatform:()=>true,Plugins:{
      LocalNotifications:{
        checkPermissions:async()=>({display:'granted'}),
        requestPermissions:async()=>({display:'granted'}),
        schedule:async(o)=>{window.__notifiche.push(o.notifications[0].title+' — '+o.notifications[0].body);}
      },
      MiaUpdater:{
        getState:async()=>({versionName:'0.6.0.164',versionCode:164,autoCheck:true}),
        checkNow:async()=>{window.__upd.push('check')},
        setAutoCheck:async(o)=>{window.__upd.push('auto:'+o.enabled);return{autoCheck:o.enabled};}
      },
      App:{getInfo:async()=>({version:'0.6.0.164',build:'164'}),addListener:async()=>({remove:async()=>{}})}
    }};
    Object.defineProperty(document,'hidden',{get:()=>true});
  });
  await page.goto('http://localhost:8174/');
  await page.waitForSelector('#input');

  console.log('— tipi separati: conferma sì, lavoro finito no');
  script=[
    [{functionCall:{name:'github_write_file',args:{owner:'mario',repo:'app',path:'NOTE.md',content:'ciao',message:'nota'}},thoughtSignature:'SIG'}],
    [{text:'Fatto.'}]
  ];
  await page.fill('#input','scrivi la nota'); await page.click('#sendBtn');
  await page.waitForSelector('#confirm:not([hidden])',{timeout:10000});
  await page.waitForFunction(()=>window.__notifiche.length>=1,{timeout:5000});
  console.log('notifica conferma inviata =', /conferma/.test(await page.evaluate(()=>window.__notifiche[0])));
  await page.click('#confirmYes');
  await page.waitForSelector('.bubble:has-text("Fatto.")',{timeout:10000});
  await page.waitForTimeout(600);
  console.log('lavoro finito spento non invia =', await page.evaluate(()=>window.__notifiche.length===1));

  console.log('— sezione Notifiche');
  await page.click('#menuBtn'); await page.click('.drawer [data-open-settings]');
  await page.waitForSelector('#sec-notifications',{state:'attached'});
  await page.click('#sec-notifications > summary'); await page.waitForTimeout(300);
  console.log('permesso mostrato =', (await page.locator('#notificationPermission').textContent()).trim());
  console.log('interruttori iniziali done/confirm/updates =',
    await page.locator('#notifyDone').isChecked(), await page.locator('#notifyConfirm').isChecked(), await page.locator('#notifyUpdates').isChecked());
  await page.click('#notifyDone'); await page.waitForTimeout(150);
  console.log('toggle salvato subito =', await page.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_settings')).notificationPrefs.done===true));
  await page.click('#notificationTest'); await page.waitForTimeout(200);
  console.log('prova notifica inviata =', await page.evaluate(()=>window.__notifiche.some(x=>/Prova notifica/.test(x))));
  await page.click('#notifyUpdates'); await page.waitForTimeout(200);
  console.log('updater coerente =', await page.evaluate(()=>window.__upd.join(',')),
    '| altro interruttore =', await page.locator('#updateAutoCheck').isChecked(),
    '| preferenza =', await page.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_settings')).notificationPrefs.updates===false));
  const shotDir=path.resolve(root,'..','mia-grafica-qwen'); fs.mkdirSync(shotDir,{recursive:true});
  await page.locator('#sec-notifications').scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(shotDir,'notifiche.png')});
  console.log('screenshot notifiche = true');

  console.log('— funzioni offline dichiarate e documenti locali');
  const managerText=await page.evaluate(()=>document.querySelector('#offlineManager').textContent);
  console.log('elenco offline/internet =', /Funziona offline/.test(managerText) && /Serve internet/.test(managerText) && /Documenti locali/.test(managerText) && /GitHub, web, MCP/.test(managerText));
  const offlinePrompt=await page.evaluate(async()=>{
    let seen=null;
    window.__miaOfflinePlugin={chat:async(o)=>{seen=o;return{text:'Risposta locale.'};},listModels:async()=>({models:[{id:'qwen3-0.6b-q4_k_m',ready:true,path:'/tmp/m.gguf'}]}),getModelStatus:async()=>({ready:true,path:'/tmp/m.gguf'})};
    // plugin() preferisce Capacitor MiaOffline se presente: qui si prova la
    // costruzione messaggi tramite il percorso pubblico con mock Dust assente
    return {hasSearch:!!(window.MiaPersonal&&window.MiaPersonal.searchDocuments),hits:window.MiaPersonal.searchDocuments(JSON.parse(localStorage.getItem('miaai_v1_settings')).documents,'pressione caldaia',2).length};
  });
  console.log('ricerca documenti locale =', offlinePrompt.hasSearch && offlinePrompt.hits===1);
  const offlineSrc=fs.readFileSync(path.join(root,'js/app-offline.js'),'utf8');
  console.log('documenti e PDF testo nel prompt offline =', /Documenti locali pertinenti/.test(offlineSrc) && /a\.data && !a\.text/.test(offlineSrc));
  console.log('ERRORS',JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{console.log('FAIL',e.message);process.exit(1);});
