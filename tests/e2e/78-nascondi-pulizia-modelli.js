/* Test end-to-end di Mia AI. Plugin offline simulato.
 * Nascondi/Mostra modelli (persistente, file conservato, attivo fermato e
 * selezione spostata) e rimozione LFM/MiniCPM dal catalogo con scheda di
 * pulizia dei file già scaricati, solo su conferma. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8178);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  const dialogs=[]; page.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await page.addInitScript(() => {
    localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'offline',profiles:{offline:{model:'lfm2.5-1.2b-instruct-q4_k_m'},gemini:{apiKey:'k',model:'gemini-3.6-flash'}},agentEnabled:true,toolPreset:'tutti',autoFallback:false,favorites:[],theme:'dark',temperature:0.7}));
    localStorage.setItem('miaai_offline_custom_models', JSON.stringify([
      {id:'custom-loquace-test',name:'Loquace Tiny ITA',url:'https://example.com/loquace.gguf',template:'chatml',sha256:'',bytes:668000000,sizeLabel:'668 MB'}
    ]));
    const state = {
      loaded:'lfm2.5-1.2b-instruct-q4_k_m', order:[],
      models:{
        'gemma3-1b-it-q4_k_m':{downloaded:true,path:'/tmp/gemma.gguf',received:806058240},
        'qwen3-0.6b-q4_k_m':{downloaded:true,path:'/tmp/qwen06.gguf',received:396705472},
        'custom-loquace-test':{downloaded:true,path:'/tmp/loquace.gguf',received:668000000},
        'lfm2.5-1.2b-instruct-q4_k_m':{downloaded:true,path:'/tmp/lfm.gguf',received:730895168},
        'minicpm5-1b-q4_k_m':{downloaded:false,path:'',received:100000000}
      }
    };
    window.__hideState = state;
    window.__miaOfflinePlugin = {
      info: async () => ({ totalRamGb:6, freeBytes:42000000000, models: JSON.parse(JSON.stringify(state.models)) }),
      addListener: async () => ({ remove: async () => {} }),
      startModel: async (o) => { state.loaded=o.id; return {}; },
      stopModel: async (o) => { state.order.push('stop:'+o.id); if(state.loaded===o.id) state.loaded=null; return {}; },
      loadedModels: async () => state.loaded ? [state.loaded] : [],
      loadedId: () => state.loaded,
      deleteModel: async (o) => { state.order.push('delete:'+o.id); delete state.models[o.id]; return {}; },
      chat: async () => ({ text:'Ciao' }),
      stop: () => {}
    };
  });
  await page.goto('http://localhost:8178/'); await page.waitForTimeout(700);
  await page.evaluate(()=>window.MiaOffline.openManager()); await page.waitForTimeout(500);

  console.log('catalogo senza lfm mini =', await page.evaluate(()=>window.MiaOffline.MODELS.length===4
    && !document.querySelector('[data-offline-category="Da provare in italiano"]')
    && !document.querySelector('[data-offline-model^="lfm"]')
    && !document.querySelector('[data-offline-model^="minicpm"]')),
    '| categorie =', await page.evaluate(()=>[...document.querySelectorAll('[data-offline-category]')].map(e=>e.dataset.offlineCategory+':'+e.querySelector('.offline-count').textContent).join(',')),
    '| gemma consigliato =', await page.evaluate(()=>document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent.includes('Consigliato per te')));
  console.log('selezione rimossa spostata =', await page.evaluate(()=>{ const s=JSON.parse(localStorage.getItem('miaai_v1_settings')); return s.provider==='offline' && s.profiles.offline.model==='gemma3-1b-it-q4_k_m' && window.__hideState.loaded===null; }));
  console.log('scheda pulizia =', await page.evaluate(()=>{ const t=document.querySelector('[data-offline-cleanup]').textContent; return t.includes('LFM e MiniCPM rimossi dal catalogo') && t.includes('LFM2.5 1.2B Instruct (731 MB)') && t.includes('MiniCPM5 1B (100 MB)') && t.includes('Elimina i file · 831 MB') && t.includes('non li cancella da sola'); }),
    '| personalizzato intatto =', await page.evaluate(()=>!!document.querySelector('[data-offline-model="custom-loquace-test"]')));
  const shotDir = path.resolve(root, '..', 'mia-grafica-qwen');
  fs.mkdirSync(shotDir, { recursive:true });
  await page.screenshot({path:path.join(shotDir,'pulizia-lfm-minicpm.png')});
  console.log('screenshot pulizia = true');

  // Nascondi Qwen piccolo: sparisce da categorie/conteggi, file resta.
  const qwen='[data-offline-model="qwen3-0.6b-q4_k_m"]';
  await page.evaluate(()=>document.querySelector('[data-offline-model="qwen3-0.6b-q4_k_m"]').scrollIntoView());
  await page.click(qwen+' [data-offline-act="hide"]'); await page.waitForTimeout(350);
  console.log('nascosto sparisce file resta =', await page.evaluate(()=>!document.querySelector('[data-offline-model="qwen3-0.6b-q4_k_m"]')
    && window.MiaOffline.isReady('qwen3-0.6b-q4_k_m')
    && document.querySelector('[data-offline-category="Consigliati"] .offline-count').textContent==='1'
    && document.body.textContent.includes('Modelli nascosti (1)')
    && JSON.parse(localStorage.getItem('miaai_offline_hidden_models')).includes('qwen3-0.6b-q4_k_m')));

  // Persistenza dopo ricarica, poi Mostra.
  await page.reload(); await page.waitForTimeout(700);
  await page.evaluate(()=>window.MiaOffline.openManager()); await page.waitForTimeout(500);
  console.log('nascosto persistente =', await page.evaluate(()=>!document.querySelector('[data-offline-model="qwen3-0.6b-q4_k_m"]')
    && document.body.textContent.includes('Modelli nascosti (1)')));
  await page.evaluate(()=>document.querySelector('[data-offline-hidden]').scrollIntoView());
  await page.click('[data-offline-act="toggle-hidden"]'); await page.waitForTimeout(300);
  await page.screenshot({path:path.join(shotDir,'modelli-nascosti.png')});
  console.log('screenshot nascosti = true');
  await page.click('[data-offline-hidden-model="qwen3-0.6b-q4_k_m"] [data-offline-act="show"]'); await page.waitForTimeout(350);
  console.log('mostra rimette scheda =', await page.evaluate(()=>!!document.querySelector('[data-offline-model="qwen3-0.6b-q4_k_m"]')
    && document.querySelector('[data-offline-category="Consigliati"] .offline-count').textContent==='2'
    && !document.querySelector('[data-offline-hidden]')));

  // Nascondi modello attivo/avviato: ferma prima, selezione al cloud.
  const gemma='[data-offline-model="gemma3-1b-it-q4_k_m"]';
  await page.evaluate(()=>document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').scrollIntoView());
  await page.click(gemma+' [data-offline-act="start"]'); await page.waitForTimeout(450);
  await page.click(gemma+' [data-offline-act="hide"]'); await page.waitForTimeout(450);
  console.log('nascondi attivo ferma e sposta =', await page.evaluate(()=>{ const s=JSON.parse(localStorage.getItem('miaai_v1_settings'));
    return window.__hideState.loaded===null && window.__hideState.order.includes('stop:gemma3-1b-it-q4_k_m')
      && s.provider==='gemini' && !document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]')
      && window.MiaOffline.isReady('gemma3-1b-it-q4_k_m'); }));
  await page.evaluate(()=>document.querySelector('[data-offline-hidden]').scrollIntoView());
  if (!(await page.$('[data-offline-hidden-model="gemma3-1b-it-q4_k_m"] [data-offline-act="show"]'))) {
    await page.click('[data-offline-act="toggle-hidden"]'); await page.waitForTimeout(250);
  }
  await page.click('[data-offline-hidden-model="gemma3-1b-it-q4_k_m"] [data-offline-act="show"]'); await page.waitForTimeout(350);
  console.log('gemma rimostrato =', await page.evaluate(()=>!!document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]')));

  // Pulizia file rimossi: solo su conferma, personalizzato intatto.
  await page.evaluate(()=>document.querySelector('[data-offline-cleanup]').scrollIntoView());
  await page.click('[data-offline-act="cleanup-removed"]'); await page.waitForTimeout(500);
  console.log('pulizia confermata =', await page.evaluate(()=>!document.querySelector('[data-offline-cleanup]')
    && !window.__hideState.models['lfm2.5-1.2b-instruct-q4_k_m']
    && !window.__hideState.models['minicpm5-1b-q4_k_m']
    && !!document.querySelector('[data-offline-model="custom-loquace-test"]')),
    '| conferma mb =', dialogs.some(x=>x.includes('Libera circa 831 MB') && x.includes('LFM2.5 1.2B Instruct')));
  console.log('overflow =', await page.evaluate(()=>document.documentElement.scrollWidth>390));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
