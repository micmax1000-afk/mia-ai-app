/* Test end-to-end di Mia AI. Plugin offline simulato.
 * Avvia modello: caricamento visibile con secondi, avviato in memoria,
 * usa in chat, ferma, cambio modello scarica il precedente, errore,
 * chat distingue «Carico» da «Genero». */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8175);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => {
    localStorage.setItem('miaai_offline_hidden_models','[]'); // utente esistente: scelta salvata rispettata
    localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.6-flash'}},agentEnabled:true,toolPreset:'tutti',autoFallback:false,favorites:[],theme:'dark',temperature:0.7}));
    const state = { loaded:null, starts:[], stops:[], failNext:false };
    window.__avviaState = state;
    window.__miaOfflinePlugin = {
      info: async () => ({ totalRamGb:6, freeBytes:42000000000, models:{
        'gemma3-1b-it-q4_k_m':{downloaded:true,path:'/tmp/gemma.gguf'},
        'qwen3-0.6b-q4_k_m':{downloaded:true,path:'/tmp/qwen.gguf'}
      }}),
      addListener: async () => ({ remove: async () => {} }),
      startModel: async (o) => {
        state.starts.push(o.id);
        await new Promise(r=>setTimeout(r,1600));
        if (state.failNext) { state.failNext=false; throw new Error('out of memory native 42'); }
        if (state.loaded && state.loaded!==o.id) state.stops.push(state.loaded); // unload precedente
        state.loaded=o.id; return {};
      },
      stopModel: async (o) => { state.stops.push(o.id); if(state.loaded===o.id) state.loaded=null; return {}; },
      loadedModels: async () => state.loaded ? [state.loaded] : [],
      loadedId: () => state.loaded,
      chat: async (o) => { await new Promise(r=>setTimeout(r,900)); state.loaded=o.id; return { text:'Risposta offline.' }; },
      stop: () => {}
    };
  });
  await page.goto('http://localhost:8175/'); await page.waitForTimeout(600);
  await page.evaluate(()=>window.MiaOffline.openManager()); await page.waitForTimeout(400);
  const gemma='[data-offline-model="gemma3-1b-it-q4_k_m"]';
  await page.evaluate(()=>document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').scrollIntoView());
  await page.waitForTimeout(200);
  console.log('pulsante avvia =', await page.evaluate(()=>document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"] [data-offline-act="start"]').textContent.trim()));
  await page.screenshot({path:'../../mia-grafica-qwen/avvia-modello.png'});
  await page.click(gemma+' [data-offline-act="start"]');
  await page.waitForTimeout(300);
  const loading1 = await page.evaluate(()=>document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent);
  await page.screenshot({path:'../../mia-grafica-qwen/caricamento-modello.png'});
  await page.waitForTimeout(1100);
  const secs = await page.evaluate(()=>document.querySelector('[data-loading-seconds]')?.textContent||'');
  console.log('caricamento visibile =', /Carico Gemma 3 1B nella memoria/.test(loading1) && /non dice la percentuale/.test(loading1) && /Ferma caricamento/.test(loading1),
    '| secondi avanzano =', secs);
  await page.waitForTimeout(900);
  console.log('avviato in memoria =', await page.evaluate(()=>document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent.includes('Avviato in memoria')),
    '| usa in chat =', await page.evaluate(()=>!!document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"] [data-offline-act="use"]')),
    '| ferma =', await page.evaluate(()=>!!document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"] [data-offline-act="stop"]')),
    '| scelto =', await page.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_settings')).provider));
  await page.screenshot({path:'../../mia-grafica-qwen/modello-avviato.png'});

  // Chat con modello già avviato: fase «Genero», niente «Carico».
  const phases = await page.evaluate(async ()=>{
    const shown=[];
    await window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ciao'}],t=>shown.push(t));
    return shown;
  });
  console.log('chat già avviato genera =', phases.some(t=>/^Genero la risposta con Gemma 3 1B già avviato in memoria/.test(t)) && !phases.some(t=>/^Carico/.test(t)));

  // Ferma: memoria liberata, pulsante Avvia torna.
  await page.click(gemma+' [data-offline-act="stop"]'); await page.waitForTimeout(300);
  console.log('fermato =', await page.evaluate(()=>window.__avviaState.loaded===null && !!document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"] [data-offline-act="start"]')));

  // Chat senza avvio: fase «Carico … nella memoria».
  const phases2 = await page.evaluate(async ()=>{
    const shown=[];
    await window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ciao'}],t=>shown.push(t));
    return shown;
  });
  console.log('chat non avviato carica =', phases2.some(t=>/^Carico Gemma 3 1B nella memoria \(CPU\) e genero/.test(t)));

  // Cambio modello: avviare Qwen scarica Gemma dalla memoria.
  await page.evaluate(()=>{ window.MiaOffline.render(); document.querySelector('[data-offline-model="qwen3-0.6b-q4_k_m"]').scrollIntoView(); });
  await page.waitForTimeout(200);
  await page.click('[data-offline-model="qwen3-0.6b-q4_k_m"] [data-offline-act="start"]');
  await page.waitForTimeout(2200);
  console.log('cambio scarica precedente =', await page.evaluate(()=>window.__avviaState.loaded==='qwen3-0.6b-q4_k_m' && window.__avviaState.stops.includes('gemma3-1b-it-q4_k_m')));

  // Errore avvio: italiano semplice + dettaglio, stato ripristinato.
  await page.evaluate(()=>{ window.__avviaState.failNext=true; });
  await page.click('[data-offline-model="gemma3-1b-it-q4_k_m"] [data-offline-act="start"]');
  await page.waitForTimeout(2200);
  console.log('errore avvio semplice =', await page.evaluate(()=>{
    const t=document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent;
    return /Memoria insufficiente per avviare Gemma 3 1B/.test(t) && /Dettaglio tecnico: out of memory native 42/.test(t)
      && !!document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"] [data-offline-act="start"]');
  }));
  console.log('overflow =', await page.evaluate(()=>document.documentElement.scrollWidth>390));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})();
