/* Test end-to-end di Mia AI. Plugin offline simulato.
 * Modo leggero CPU: niente GPU/Vulkan, contesto 1536, max 256 token,
 * streaming a pezzi con filtro marcatori/think e carattere spezzato,
 * fallback risposta intera Dust se streaming fallisce prima del testo,
 * watchdog caricamento/chat con Ferma, catalogo nuovo utente con Gemma
 * visibile e Qwen nascosti, scelta esistente rispettata, temi. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8179);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => {
    if (!localStorage.getItem('miaai_v1_settings')) {
      localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.6-flash'}},agentEnabled:true,toolPreset:'tutti',autoFallback:false,favorites:[],theme:'dark',temperature:0.7}));
    }
    const state = { loaded:null, starts:[], chats:[], hangStart:false, hangChat:false, cancels:0, stops:0, releaseStart:null, releaseChat:null };
    window.__lightState = state;
    window.__miaOfflinePlugin = {
      info: async () => ({ totalRamGb:6, freeBytes:42000000000, models:{
        'gemma3-1b-it-q4_k_m':{downloaded:true,path:'/tmp/gemma.gguf'}
      }}),
      addListener: async () => ({ remove: async () => {} }),
      startModel: async (o) => {
        state.starts.push({id:o.id, gpu:o.gpu, nGpuLayers:o.nGpuLayers, context:o.context, maxTokens:o.maxTokens, threads:o.threads});
        if (state.hangStart) { state.hangStart=false; await new Promise((res,rej)=>{ state.releaseStart=()=>rej(new Error('unloaded')); }); }
        await new Promise(r=>setTimeout(r,250));
        state.loaded=o.id; return {mode:'cpu'};
      },
      stopModel: async (o) => { state.stops++; if(state.releaseStart){const r=state.releaseStart;state.releaseStart=null;r();} if(state.loaded===o.id) state.loaded=null; return {}; },
      loadedModels: async () => state.loaded ? [state.loaded] : [],
      loadedId: () => state.loaded,
      loadedMode: () => state.loaded ? 'cpu' : null,
      chat: async (o) => {
        state.chats.push({id:o.id, gpu:o.gpu, nGpuLayers:o.nGpuLayers, context:o.context, maxTokens:o.maxTokens, messages:o.messages.length, threads:o.threads, system:o.system});
        if (state.hangChat) { state.hangChat=false; await new Promise((res,rej)=>{ state.releaseChat=()=>rej(new Error('cancelled')); }); }
        // Pezzi streaming: think, carattere spezzato (U+FFFD), emoji,
        // accentate e marcatore di fine turno da filtrare.
        const pieces = ['<think>ragiono</think>Ciao ', 'citt\uFFFD', 'à, perché caffè 🍕', '<end_of_turn>altro'];
        for (const piece of pieces) { if (o.onToken) o.onToken(piece); await new Promise(r=>setTimeout(r,60)); }
        state.loaded=o.id;
        return { text:'Ciao città, perché caffè 🍕', tokenCount:30, streamed:true };
      },
      stop: () => { state.cancels++; if(state.releaseChat){const r=state.releaseChat;state.releaseChat=null;r();} }
    };
  });
  await page.goto('http://localhost:8179/'); await page.waitForTimeout(600);
  await page.evaluate(()=>window.MiaOffline.openManager()); await page.waitForTimeout(400);
  const gemma='[data-offline-model="gemma3-1b-it-q4_k_m"]';
  console.log('catalogo leggero nuovo utente =', await page.evaluate(()=>{
    const cats=[...document.querySelectorAll('[data-offline-category]')].map(e=>e.dataset.offlineCategory+':'+e.querySelector('.offline-count').textContent).join(',');
    return !document.querySelector('#offlineGpu')
      && /Modo leggero · CPU/.test(document.querySelector('.offline-light').textContent)
      && /contesto 1536 token, risposta massimo 256 token/i.test(document.querySelector('#offlineLightStatus').textContent)
      && !!document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]')
      && document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent.includes('Consigliato per te')
      && !document.querySelector('[data-offline-model^="qwen"]')
      && document.body.textContent.includes('Modelli nascosti (3)')
      && cats==='Consigliati:1,Personalizzati:0';
  }));

  // Mostra un Qwen: torna visibile e resta dopo ricarica.
  await page.evaluate(()=>document.querySelector('[data-offline-hidden]').scrollIntoView());
  await page.click('[data-offline-act="toggle-hidden"]'); await page.waitForTimeout(250);
  await page.click('[data-offline-hidden-model="qwen3-0.6b-q4_k_m"] [data-offline-act="show"]'); await page.waitForTimeout(300);
  await page.reload(); await page.waitForTimeout(600);
  await page.evaluate(()=>window.MiaOffline.openManager()); await page.waitForTimeout(400);
  console.log('mostra qwen persistente =', await page.evaluate(()=>!!document.querySelector('[data-offline-model="qwen3-0.6b-q4_k_m"]')
    && document.body.textContent.includes('Modelli nascosti (2)')));

  // Scelta esistente vuota rispettata: tutti i modelli visibili.
  await page.evaluate(()=>localStorage.setItem('miaai_offline_hidden_models','[]'));
  await page.reload(); await page.waitForTimeout(600);
  await page.evaluate(()=>window.MiaOffline.openManager()); await page.waitForTimeout(400);
  console.log('scelta esistente rispettata =', await page.evaluate(()=>window.MiaOffline.visibleModels().length===4
    && !document.querySelector('[data-offline-hidden]')));

  // Avvio CPU leggero: nGpuLayers 0, contesto 1536, misura CPU, niente badge GPU.
  await page.evaluate(()=>document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').scrollIntoView());
  await page.click(gemma+' [data-offline-act="start"]'); await page.waitForTimeout(700);
  console.log('avvio cpu leggero =', await page.evaluate(()=>{
    const card=document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent;
    const start=window.__lightState.starts.at(-1);
    return start.nGpuLayers===0 && start.gpu===false && start.context===1536 && start.maxTokens===256
      && /Avviato in memoria/.test(card) && /Ultimo caricamento CPU:/.test(card) && !/GPU automatica/.test(card);
  }));
  const shotDir = path.resolve(root, '..', 'mia-grafica-qwen');
  fs.mkdirSync(shotDir, { recursive:true });
  await page.screenshot({path:path.join(shotDir,'cpu-leggera.png')});

  // Streaming: pezzi visibili filtrati, finale autorevole senza duplicati.
  const stream = await page.evaluate(async ()=>{
    const shown=[];
    const history=Array.from({length:10},(_,i)=>({role:i%2?'assistant':'user',content:'messaggio '+i}));
    const out=await window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},history,t=>shown.push(t));
    window.MiaOffline.render();
    return {out, shown, chat:window.__lightState.chats.at(-1)};
  });
  await page.waitForTimeout(200);
  console.log('streaming cpu filtrato =', stream.out.mode==='cpu'
    && stream.out.text==='Ciao città, perché caffè 🍕'
    && stream.shown.some(t=>t==='Ciao')
    && !stream.shown.some(t=>/think|�|end_of_turn|altro/.test(t))
    && stream.chat.context===1536 && stream.chat.maxTokens===256 && stream.chat.nGpuLayers===0 && stream.chat.messages<=6,
    '| scheda =', await page.evaluate(()=>/Ultima risposta CPU \(Automatico\):.*token\/s/.test(document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent)));

  // Chat appesa: avviso + Ferma risposta.
  await page.evaluate(()=>{
    window.__miaOfflineCpuWarnMs=100; window.__miaOfflineFirstTokenMs=5000;
    window.__lightState.hangChat=true; window.__lightState.cancels=0; window.__shown=[];
    window.__chatPromise=window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ciao'}],t=>window.__shown.push(t))
      .then(out=>({out}),e=>({error:e.message}));
  });
  await page.waitForTimeout(500);
  const warnShown = await page.evaluate(()=>!!document.querySelector('.offline-stop-switch')
    && /Ferma risposta/.test(document.querySelector('.offline-stop-switch').textContent)
    && /se non arriva testo entro 5 s/.test((window.__shown||[]).at(-1)||''));
  await page.click('.offline-stop-switch');
  const manualOut = await page.evaluate(async ()=>await window.__chatPromise);
  console.log('ferma risposta =', warnShown && /Risposta fermata/.test(manualOut.error||'')
    && await page.evaluate(()=>window.__lightState.cancels>=1 && !document.querySelector('.offline-stop-switch')));

  // Chat appesa senza tocco: watchdog inattività -> errore chiaro.
  await page.evaluate(()=>{ window.__miaOfflineFirstTokenMs=600; window.__lightState.hangChat=true; });
  const watchdogOut = await page.evaluate(async ()=>{
    try { await window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ciao'}],()=>{}); return 'nessun errore'; }
    catch(e){ return e.message; }
  });
  console.log('watchdog chat cpu =', /non ha prodotto testo entro 1 secondi|non ha prodotto testo entro 0 secondi/.test(watchdogOut)
    || /non ha prodotto testo/.test(watchdogOut));

  // Caricamento appeso: Ferma caricamento in scheda.
  await page.evaluate(async ()=>{
    await window.MiaOffline.stopModel(window.MiaOffline.allModels().find(m=>m.id==='gemma3-1b-it-q4_k_m'));
    window.__miaOfflineCpuLoadMs=5000; window.__miaOfflineCpuGraceMs=1000;
    window.__lightState.hangStart=true; window.MiaOffline.render();
    document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').scrollIntoView();
  });
  await page.click(gemma+' [data-offline-act="start"]'); await page.waitForTimeout(400);
  const loadBtn = await page.evaluate(()=>!!document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"] [data-offline-act="stop-loading"]'));
  await page.click(gemma+' [data-offline-act="stop-loading"]'); await page.waitForTimeout(700);
  console.log('ferma caricamento =', loadBtn && await page.evaluate(()=>{
    const card=document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent;
    return /Caricamento di Gemma 3 1B fermato/.test(card) && !!document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"] [data-offline-act="start"]');
  }));

  // Caricamento appeso senza tocco: watchdog automatico.
  await page.evaluate(()=>{ window.__miaOfflineCpuLoadMs=600; window.__lightState.hangStart=true; window.MiaOffline.render(); });
  await page.click(gemma+' [data-offline-act="start"]'); await page.waitForTimeout(1200);
  console.log('watchdog caricamento cpu =', await page.evaluate(()=>{
    const card=document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent;
    return /troppo lento/.test(card) && !!document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"] [data-offline-act="start"]');
  }));

  // Adapter Dust simulato a livello plugin: streaming fallisce prima del
  // testo -> risposta intera; dopo testo visibile -> errore, niente doppia
  // generazione. Config nativa CPU/contesto/batch verificata.
  const ctx2 = await b.newContext({viewport:{width:390,height:844}});
  const page2 = await ctx2.newPage(); page2.on('pageerror',e=>errs.push(e.message));
  await page2.addInitScript(() => {
    localStorage.setItem('miaai_offline_hidden_models','[]');
    localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'offline',profiles:{offline:{model:'gemma3-1b-it-q4_k_m'}},agentEnabled:true,toolPreset:'tutti',autoFallback:false,favorites:[],theme:'dark',temperature:0.7}));
    const handlers={};
    const state={loaded:null,loads:[],streams:0,wholes:0,streamMode:'fail-before'};
    window.__dustState=state;
    const emit=(name,e)=>{ (handlers[name]||[]).slice().forEach(fn=>fn(e)); };
    window.Capacitor={ isNativePlatform:()=>true, Plugins:{
      Serve:{
        registerModel:async()=>{},
        listModels:async()=>({models:[{descriptor:{id:'gemma3-1b-it-q4_k_m'},status:{kind:'ready',path:'/tmp/gemma.gguf'}}]}),
        getModelStatus:async()=>({status:{kind:'ready',path:'/tmp/gemma.gguf'}})
      },
      LLM:{
        loadModel:async(o)=>{ state.loads.push(o.config); state.loaded=o.descriptor.id; return {}; },
        unloadModel:async()=>{ state.loaded=null; },
        listLoadedModels:async()=>({modelIds:state.loaded?[state.loaded]:[]}),
        addListener:async(name,fn)=>{ (handlers[name]=handlers[name]||[]).push(fn); return {remove:async()=>{ handlers[name]=(handlers[name]||[]).filter(x=>x!==fn); }}; },
        streamGenerate:async(o)=>{
          state.streams++;
          if(state.streamMode==='fail-before'){ emit('inferenceFailed',{modelId:o.modelId,error:'stream rotto',tokenCount:0}); return; }
          if(state.streamMode==='fail-after'){ emit('inferenceToken',{modelId:o.modelId,token:'Ciao '}); emit('inferenceFailed',{modelId:o.modelId,error:'stream rotto dopo testo',tokenCount:1}); return; }
          emit('inferenceToken',{modelId:o.modelId,token:'Ciao '});
          emit('inferenceToken',{modelId:o.modelId,token:'città 🍕'});
          emit('inferenceComplete',{modelId:o.modelId,text:'Ciao città 🍕',completionTokens:5});
        },
        generate:async()=>{ state.wholes++; return {text:'Risposta intera di ripiego',tokenCount:4}; },
        cancelGeneration:async()=>{}
      }
    }};
  });
  await page2.goto('http://localhost:8179/'); await page2.waitForTimeout(700);
  const dust = await page2.evaluate(async ()=>{
    const shown=[];
    const first=await window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ciao'}],t=>shown.push(t));
    window.__dustState.streamMode='ok';
    const second=await window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ciao'}],t=>shown.push(t));
    window.__dustState.streamMode='fail-after';
    let thirdError='';
    try { await window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ciao'}],t=>shown.push(t)); }
    catch(e){ thirdError=e.message; }
    return {first,second,thirdError,shown,state:{loads:window.__dustState.loads,streams:window.__dustState.streams,wholes:window.__dustState.wholes}};
  });
  console.log('fallback streaming dust =', dust.first.text==='Risposta intera di ripiego'
    && dust.second.text==='Ciao città 🍕' && dust.shown.includes('Ciao')
    && /stream rotto dopo testo/.test(dust.thirdError)
    && dust.state.streams===3 && dust.state.wholes===1
    && dust.state.loads.length>=1 && dust.state.loads.every(c=>c.nGpuLayers===0 && c.contextSize===1536 && c.batchSize===1536),
    '| parti =', [dust.first.text, dust.second.text, dust.shown.includes('Ciao'), dust.thirdError, dust.state.streams, dust.state.wholes, JSON.stringify(dust.state.loads)].join(' / '));
  await ctx2.close();

  // Velocità senza perdita: preload acceso, thread Automatico, prompt
  // snello snapshot, cambio thread riavvia e consiglio dai dati.
  await page.evaluate(()=>window.MiaOffline.openManager()); await page.waitForTimeout(300);
  console.log('controlli velocita =', await page.evaluate(()=>
    document.querySelector('#offlinePreload').checked===true
    && document.querySelector('[data-offline-threads="0"]').getAttribute('aria-pressed')==='true'
    && /Prepara modello all’apertura/.test(document.body.textContent)
    && /Thread CPU/.test(document.body.textContent)));
  await page.evaluate(()=>document.querySelector('.offline-light').scrollIntoView()); await page.waitForTimeout(200);
  await page.screenshot({path:path.join(shotDir,'velocita-precisa.png')});
  const promptSnap = await page.evaluate(async ()=>{
    await window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ciao'}],()=>{});
    return window.__lightState.chats.at(-1);
  });
  console.log('prompt snello snapshot =', promptSnap.system==='Sei Mia, un’assistente personale. Rispondi in italiano, in modo chiaro e breve. Senza internet né strumenti: per dati aggiornati, GitHub o azioni suggerisci un modello cloud.'
    && promptSnap.context===1536 && promptSnap.maxTokens===256 && promptSnap.threads===0);
  await page.evaluate(async ()=>{
    // Modello caldo: già avviato, nuova chat non ricarica.
    const before=window.__lightState.starts.length;
    await window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ancora'}],()=>{});
    window.__warmStarts=window.__lightState.starts.length-before;
  });
  console.log('modello caldo niente ricarica =', await page.evaluate(()=>window.__warmStarts===0));
  await page.click('[data-offline-threads="4"]'); await page.waitForTimeout(800);
  console.log('cambio thread riavvia =', await page.evaluate(()=>
    window.__lightState.starts.at(-1).threads===4
    && document.querySelector('[data-offline-threads="4"]').getAttribute('aria-pressed')==='true'
    && JSON.parse(localStorage.getItem('miaai_offline_prefs')).threads===4));
  await page.evaluate(()=>{
    const m=JSON.parse(localStorage.getItem('miaai_offline_metrics')||'{}');
    m['gemma3-1b-it-q4_k_m'].cpu.threads={'0':{tokensPerSecond:10},'4':{tokensPerSecond:14},'6':{tokensPerSecond:12}};
    localStorage.setItem('miaai_offline_metrics',JSON.stringify(m));
    window.MiaOffline.render();
  });
  console.log('consiglio thread dai dati =', await page.evaluate(()=>
    /Consiglio dai tuoi dati: 4 thread è il più veloce misurato/.test(document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent)));
  // Render throttle: raffica di pezzi -> pochi aggiornamenti, finale intero.
  const throttle = await page.evaluate(async ()=>{
    const shown=[];
    const orig=window.__miaOfflinePlugin.chat;
    window.__miaOfflinePlugin.chat=async(o)=>{ for(let i=0;i<20;i++) o.onToken('parola'+i+' '); return {text:'finale autorevole',tokenCount:20,streamed:true}; };
    const out=await window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Vai'}],t=>shown.push(t));
    window.__miaOfflinePlugin.chat=orig;
    return {shown:shown.length,last:shown.at(-1),out:out.text};
  });
  console.log('render throttle 100ms =', throttle.shown<=4 && throttle.last==='finale autorevole' && throttle.out==='finale autorevole',
    '| aggiornamenti =', throttle.shown);
  // Preload all'apertura: provider offline + modello pronto -> un solo avvio.
  const ctx3 = await b.newContext({viewport:{width:390,height:844}});
  const page3 = await ctx3.newPage(); page3.on('pageerror',e=>errs.push(e.message));
  await page3.addInitScript(() => {
    localStorage.setItem('miaai_offline_hidden_models','[]');
    localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'offline',profiles:{offline:{model:'gemma3-1b-it-q4_k_m'}},agentEnabled:true,toolPreset:'tutti',autoFallback:false,favorites:[],theme:'dark',temperature:0.7}));
    const state={loaded:null,starts:0};
    window.__preloadState=state;
    window.__miaOfflinePlugin={
      info:async()=>({models:{'gemma3-1b-it-q4_k_m':{downloaded:true,path:'/tmp/gemma.gguf'}}}),
      addListener:async()=>({remove:async()=>{}}),
      startModel:async(o)=>{ state.starts++; state.loaded=o.id; return {mode:'cpu'}; },
      stopModel:async()=>{ state.loaded=null; return {}; },
      loadedModels:async()=>state.loaded?[state.loaded]:[],
      loadedId:()=>state.loaded,
      chat:async()=>({text:'ok',tokenCount:1}), stop:()=>{}
    };
  });
  await page3.goto('http://localhost:8179/'); await page3.waitForTimeout(900);
  await page3.evaluate(()=>window.MiaOffline.openManager()); await page3.waitForTimeout(300);
  console.log('preload apertura un solo avvio =', await page3.evaluate(()=>
    window.__preloadState.starts===1 && window.MiaOffline.loadedModelId()==='gemma3-1b-it-q4_k_m'
    && /Avviato in memoria/.test(document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent)));
  await ctx3.close();

  // Temi restano: Oceano da selettore, persistenza, Aurora contrasto.
  await page.evaluate(()=>{ window.MiaOffline.closeManager(false); });
  await page.evaluate(()=>{
    const drawer=document.querySelector('#drawer');
    if (!drawer.classList.contains('open')) document.querySelector('.topbar .icon-btn').click();
  });
  await page.waitForTimeout(400);
  await page.click('#drawer [data-theme-choice="oceano"]'); await page.waitForTimeout(300);
  console.log('tema oceano =', await page.evaluate(()=>document.documentElement.dataset.theme==='oceano'
    && document.querySelector('#drawer [data-theme-choice="oceano"]').getAttribute('aria-pressed')==='true'
    && JSON.parse(localStorage.getItem('miaai_v1_settings')).theme==='oceano'));
  await page.evaluate(()=>{ document.querySelector('#scrim')?.click(); });
  await page.waitForTimeout(300);
  await page.screenshot({path:path.join(shotDir,'tema-oceano.png')});
  await page.reload(); await page.waitForTimeout(700);
  console.log('tema persistente =', await page.evaluate(()=>document.documentElement.dataset.theme==='oceano'));
  await page.evaluate(()=>{
    const s=JSON.parse(localStorage.getItem('miaai_v1_settings')); s.theme='aurora'; localStorage.setItem('miaai_v1_settings',JSON.stringify(s));
  });
  await page.reload(); await page.waitForTimeout(700);
  const contrast = await page.evaluate(()=>{
    const cs=getComputedStyle(document.documentElement);
    const rgb=(v)=>{ const n=parseInt(v.trim().slice(1),16); return [n>>16&255,n>>8&255,n&255]; };
    const lum=(c)=>c.map(x=>{x/=255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4);}).reduce((a,x,i)=>a+x*[0.2126,0.7152,0.0722][i],0);
    const ratio=(a,b)=>{const x=lum(rgb(a)),y=lum(rgb(b));return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};
    return { theme:document.documentElement.dataset.theme,
      textBg:ratio(cs.getPropertyValue('--text'),cs.getPropertyValue('--bg')),
      mutedBg:ratio(cs.getPropertyValue('--muted'),cs.getPropertyValue('--bg')),
      accentBg:ratio(cs.getPropertyValue('--accent'),cs.getPropertyValue('--bg')) };
  });
  console.log('tema aurora contrasto =', contrast.theme==='aurora' && contrast.textBg>=7 && contrast.mutedBg>=4.5 && contrast.accentBg>=3,
    '| valori =', JSON.stringify(contrast));
  await page.screenshot({path:path.join(shotDir,'tema-aurora.png')});
  console.log('overflow =', await page.evaluate(()=>document.documentElement.scrollWidth>390));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
