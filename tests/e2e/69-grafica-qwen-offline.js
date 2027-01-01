/* Test end-to-end di Mia AI. Servizi e plugin offline simulati: nessuna chiamata reale. */
/* Grafica approvata + Qwen3 offline: selettore, download/checksum, chat, strumenti spenti, elimina. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8169);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => {
    localStorage.setItem('miaai_offline_hidden_models','[]'); // utente esistente: scelta salvata rispettata
    localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.6-flash'}},agentEnabled:true,toolPreset:'tutti',autoFallback:false,favorites:[{provider:'gemini',model:'gemini-3.6-flash'}],theme:'dark',temperature:0.7}));
    const listeners = {};
    const state = { downloaded: {}, downloads: [], chats: [], deleted: [], notifRequests: 0, partial: {}, attempts: {}, loaded: null, starts: [], stops: [] };
    // Permesso notifiche negato: il download deve partire lo stesso con avviso.
    window.Capacitor = { Plugins: { LocalNotifications: {
      checkPermissions: async () => ({ display: 'prompt' }),
      requestPermissions: async () => { state.notifRequests++; return { display: 'denied' }; }
    } } };
    window.__offlineState = state;
    window.__miaOfflinePlugin = {
      info: async () => ({ totalRamGb: 6, freeBytes: 42000000000, models: Object.fromEntries([...Object.keys(state.downloaded).map(id=>[id,{downloaded:true}]), ...Object.entries(state.partial).map(([id,received])=>[id,{downloaded:false,received}])]) }),
      addListener: async (name, fn) => { listeners[name] = fn; return { remove: async () => { delete listeners[name]; } }; },
      download: async (o) => {
        state.downloads.push(o.id);
        state.attempts[o.id] = (state.attempts[o.id] || 0) + 1;
        const total = o.bytes || 800000000;
        const emit = (received, st) => { if (o.onProgress) o.onProgress({ id:o.id, received, total, state:st }); if (listeners.MiaOfflineProgress) listeners.MiaOfflineProgress({ id:o.id, received, total, state:st }); };
        emit(total/2, 'download');
        await new Promise(r=>setTimeout(r,30));
        if (o.id.includes('0.6b')) throw new Error('checksum mismatch');
        if ((o.id.includes('gemma') || o.id.startsWith('custom-')) && state.attempts[o.id] === 1) { state.partial[o.id] = total/2; emit(total/2, 'retry'); throw new Error('connessione chiusa'); }
        delete state.partial[o.id];
        state.downloaded[o.id] = true;
        return { checksumOk:true };
      },
      cancelDownload: async () => {},
      startModel: async (o) => { state.starts.push(o.id); await new Promise(r=>setTimeout(r,60)); state.loaded=o.id; return {}; },
      stopModel: async (o) => { state.stops.push(o.id); if(state.loaded===o.id) state.loaded=null; return {}; },
      loadedModels: async () => state.loaded ? [state.loaded] : [],
      loadedId: () => state.loaded,
      deleteModel: async (o) => { delete state.downloaded[o.id]; delete state.partial[o.id]; state.deleted.push(o.id); },
      chat: async (o) => {
        state.chats.push(o);
        if (listeners.MiaOfflineToken) { listeners.MiaOfflineToken({id:o.id,text:'Ciao '}); listeners.MiaOfflineToken({id:o.id,text:'offline'}); }
        return { text:'Ciao offline' };
      },
      stop: () => { state.stopped = true; }
    };
  });
  await page.goto('http://localhost:8169/'); await page.waitForTimeout(500);
  console.log('home grafica =', await page.evaluate(()=>document.querySelector('.empty h1').textContent),
    '| suggerimenti =', await page.locator('.suggestion-grid .chip').count(),
    '| modello in alto =', await page.evaluate(()=>document.querySelector('#modelHint').textContent));

  await page.click('#toolsBtn'); await page.waitForTimeout(200);
  console.log('strumenti aperti =', await page.evaluate(()=>!document.querySelector('#toolsSheet').hidden),
    '| preset =', await page.locator('[data-tool-preset]').count());
  await page.click('[data-tool-preset="lettura"]'); await page.waitForTimeout(100);
  console.log('preset lettura salvato =', await page.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_settings')).toolPreset));
  await page.click('#closeTools');
  await page.click('#modelBtn'); await page.waitForTimeout(300);
  console.log('offline nel selettore =', await page.evaluate(()=>document.querySelector('#offlineBox').textContent.includes('gestore modelli offline')));
  await page.click('#openOfflineManager'); await page.waitForTimeout(300);
  console.log('gestore aperto =', await page.evaluate(()=>!document.querySelector('#offlineManager').hidden && document.querySelector('#picker').hidden),
    '| categorie =', await page.evaluate(()=>[...document.querySelectorAll('[data-offline-category]')].map(e=>e.dataset.offlineCategory+':'+e.querySelector('.offline-count').textContent).join(',')),
    '| pulsante dimensione =', await page.evaluate(()=>document.querySelector('[data-offline-id="qwen3-1.7b-q4_k_m"][data-offline-act="download"]').textContent));
  await page.evaluate(()=>{ window.MiaOffline.MODELS.forEach(m=>{ m.url='https://example.invalid/'+m.id+'.gguf'; m.sha256='a'.repeat(64); }); window.MiaOffline.render(); });
  await page.click('[data-offline-id="qwen3-0.6b-q4_k_m"][data-offline-act="download"]'); await page.waitForTimeout(400);
  console.log('checksum errato dichiarato =', await page.evaluate(()=>document.querySelector('#offlineManager').textContent.includes('non integro')),
    '| modello non pronto =', await page.evaluate(()=>!window.MiaOffline.isReady('qwen3-0.6b-q4_k_m')),
    '| permesso notifiche chiesto =', await page.evaluate(()=>window.__offlineState.notifRequests >= 1));
  await page.click('[data-offline-id="qwen3-1.7b-q4_k_m"][data-offline-act="download"]'); await page.waitForTimeout(500);
  console.log('download ok pronto =', await page.evaluate(()=>window.MiaOffline.isReady('qwen3-1.7b-q4_k_m')),
    '| avvia visibile =', await page.evaluate(()=>!!document.querySelector('[data-offline-act="start"]')));
  await page.click('[data-offline-act="start"]'); await page.waitForTimeout(300);
  console.log('avviato in memoria =', await page.evaluate(()=>document.querySelector('#offlineManager').textContent.includes('Avviato in memoria') && !!document.querySelector('[data-offline-act="use"]')));
  await page.click('[data-offline-act="use"]'); await page.waitForTimeout(200);
  console.log('offline selezionato =', await page.evaluate(()=>document.querySelector('#modelHint').textContent + ' / ' + document.querySelector('#modelSub').textContent));
  await page.fill('#input','Ciao, funziono senza internet?');
  await page.click('#sendBtn');
  await page.waitForSelector('.msg.assistant .bubble:has-text("Ciao offline")', {timeout:8000});
  console.log('chat offline streaming = true | contesto =', await page.evaluate(()=>window.__offlineState.chats[0].context), '| max token =', await page.evaluate(()=>window.__offlineState.chats[0].maxTokens),
    '| no_think =', await page.evaluate(()=>window.__offlineState.chats[0].system.includes('/no_think')));

  console.log('prompt anti-loop =', await page.evaluate(()=>{
    const T=window.MiaOffline._test, M=window.MiaOffline.MODELS;
    const msgs=[{role:'system',content:'SYS /no_think'},{role:'user',content:'Ciao'}];
    const chatml=T.buildPrompt(M[1],msgs), gemma=T.buildPrompt(M[2],msgs), llama=T.buildPrompt({template:'llama'},msgs), gen=T.buildPrompt({template:'generico'},msgs);
    const sys=window.__offlineState.chats[0].system;
    return [
      chatml==='<|im_start|>system\nSYS /no_think<|im_end|>\n<|im_start|>user\nCiao<|im_end|>\n<|im_start|>assistant\n',
      gemma.includes('<start_of_turn>user\nSYS /no_think\n\nCiao<end_of_turn>') && gemma.endsWith('<start_of_turn>model\n'),
      llama.startsWith('<|begin_of_text|><|start_header_id|>system') && llama.includes('<|eot_id|>'),
      gen.endsWith('Assistente:'),
      (sys.match(/Sei Mia/g)||[]).length===1 && !sys.includes('utile e cordiale'),
      T.cleanOutput('Risposta.|im_end|Sei Mia, un assistente utile e cordiale.')==='Risposta.',
      T.cleanOutput('Risposta.<end_of_turn>altro')==='Risposta.',
      T.detectLoop('Sei Mia, un assistente utile e cordiale. '.repeat(4)),
      !T.detectLoop('Ciao, come posso aiutarti oggi?'),
      T.stopSequencesFor(M[1]).includes('<|im_end|>') && T.stopSequencesFor(M[2]).includes('<end_of_turn>'),
      T.samplerFor(0).temperature===0.7 && T.samplerFor(0.7).repeatPenalty===1.15
    ].join(',');
  }));

  console.log('caricamento grande =', await page.evaluate(async ()=>{
    const pl=window.__miaOfflinePlugin, orig=pl.chat;
    window.__miaOfflineFirstTokenMs=1800;
    const shown=[];
    pl.chat=async ()=>{ await new Promise(r=>setTimeout(r,2500)); return {text:'tardi'}; };
    let err='';
    try { await window.MiaOffline.chat({model:'qwen3-1.7b-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ciao'}],(t)=>shown.push(t)); }
    catch(e){ err=e.message; }
    pl.chat=async ()=>{ throw new Error('native boom 42'); };
    let err2='';
    try { await window.MiaOffline.chat({model:'qwen3-1.7b-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ciao'}],()=>{}); }
    catch(e){ err2=e.message; }
    pl.chat=orig; delete window.__miaOfflineFirstTokenMs;
    return [shown.some(t=>/Genero la risposta con Qwen3 1\.7B già avviato in memoria.* [1-9] s/.test(t)), err.includes('non ha prodotto testo'), err2.includes('native boom 42')].join(',');
  }));

  // Errore offline con parole «timeout/network»: UN tentativo, un errore vero, indicatore mai salvato.
  await page.evaluate(()=>{ window.__offlineState.failCalls=0; window.__offlineState.origChat=window.__miaOfflinePlugin.chat;
    window.__miaOfflinePlugin.chat=async ()=>{ window.__offlineState.failCalls++; await new Promise(r=>setTimeout(r,1200)); throw new Error('offline native timeout network socket'); }; });
  await page.fill('#input','Dammi 5 idee per una cena veloce');
  await page.click('#sendBtn');
  await page.waitForSelector('.msg.assistant .bubble:has-text("offline non ha risposto")', {timeout:8000});
  await page.waitForTimeout(5500); // oltre retry (1,5+3 s) e ripresa automatica (4 s): non deve succedere altro
  console.log('errore offline singolo =', await page.evaluate(()=>{
    const convs=JSON.parse(localStorage.getItem('miaai_v1_conversations')||'[]');
    const msgs=convs.flatMap(c=>c.messages||[]);
    return [window.__offlineState.failCalls===1,
      msgs.filter(m=>m.error).length===1,
      !msgs.some(m=>/^(Carico .+ (sul telefono|nella memoria) e genero la risposta|Genero la risposta con .+ già avviato in memoria)/.test(String(m.content||''))),
      msgs.filter(m=>m.role==='user' && String(m.content).includes('cena veloce')).length===1,
      !document.body.textContent.includes('Connessione interrotta'),
      !document.body.textContent.includes('rete mobile debole'),
      document.body.textContent.includes('Dettaglio tecnico')].join(',');
  }));
  await page.screenshot({path:'../../mia-grafica-qwen/errore-offline-singolo.png'});
  await page.evaluate(()=>{ window.__miaOfflinePlugin.chat=window.__offlineState.origChat; });
  await page.click('#toolsBtn'); await page.waitForTimeout(200);
  console.log('strumenti spenti offline =', await page.evaluate(()=>document.querySelector('#toolsStatus').textContent.includes('spenti')),
    '| badge =', await page.evaluate(()=>document.querySelector('#toolsBadge').textContent));
  await page.click('#closeTools');
  await page.click('#modelBtn'); await page.waitForTimeout(300);
  await page.click('#openOfflineManager'); await page.waitForTimeout(300);
  await page.click('[data-offline-id="qwen3-1.7b-q4_k_m"][data-offline-act="delete-file"]'); await page.waitForTimeout(400);
  console.log('modello eliminato =', await page.evaluate(()=>!window.MiaOffline.isReady('qwen3-1.7b-q4_k_m') && window.__offlineState.deleted.length >= 1));
  console.log('catalogo modelli =', await page.evaluate(()=>window.MiaOffline.MODELS.length),
    '| gemma nel selettore =', await page.evaluate(()=>document.querySelector('#offlineManager').textContent.includes('Gemma 3 1B')),
    '| qwen2.5 nel selettore =', await page.evaluate(()=>document.querySelector('#offlineManager').textContent.includes('Qwen2.5 1.5B')));
  await page.click('[data-offline-id="gemma3-1b-it-q4_k_m"][data-offline-act="download"]'); await page.waitForTimeout(500);
  console.log('interruzione conserva parziale =', await page.evaluate(()=>document.querySelector('#offlineManager').textContent.includes('Già scaricati')),
    '| pulsante riprendi =', await page.evaluate(()=>document.querySelector('[data-offline-id="gemma3-1b-it-q4_k_m"][data-offline-act="download"]').textContent.startsWith('Riprendi')));
  await page.click('[data-offline-id="gemma3-1b-it-q4_k_m"][data-offline-act="download"]'); await page.waitForTimeout(500);
  console.log('ripresa completata =', await page.evaluate(()=>window.MiaOffline.isReady('gemma3-1b-it-q4_k_m')));
  await page.click('[data-offline-id="gemma3-1b-it-q4_k_m"][data-offline-act="info"]'); await page.waitForTimeout(200);
  console.log('info modello =', await page.evaluate(()=>!document.querySelector('#offlineInfo').hidden && document.querySelector('#offlineInfoBody').textContent.includes('Termini Gemma di Google') && document.querySelector('#offlineInfoBody').textContent.includes('RAM consigliata')));
  await page.click('#closeOfflineInfo');
  await page.click('#toggleCustomModel'); await page.waitForTimeout(100);
  await page.fill('#customModelName','Prova Llama');
  await page.fill('#customModelUrl','http://example.com/modello.gguf');
  await page.click('#addCustomModel'); await page.waitForTimeout(100);
  console.log('personalizzato http rifiutato =', await page.evaluate(()=>document.querySelector('#customModelError').textContent.includes('HTTPS')));
  await page.fill('#customModelUrl','https://utente:segreto@example.com/modello.gguf');
  await page.click('#addCustomModel'); await page.waitForTimeout(100);
  console.log('personalizzato credenziali rifiutate =', await page.evaluate(()=>document.querySelector('#customModelError').textContent.includes('credenziali')));
  await page.fill('#customModelUrl','https://huggingface.co/esempio/modello/resolve/main/prova-llama.gguf');
  await page.selectOption('#customModelTemplate','llama');
  console.log('avviso personalizzato =', await page.evaluate(()=>document.querySelector('#customModelForm').textContent.includes('2,5 GB') && document.querySelector('#customModelForm').textContent.includes('Fonte e licenza sono a carico tuo')));
  await page.click('#addCustomModel'); await page.waitForTimeout(300);
  const customId = await page.evaluate(()=>window.MiaOffline.allModels().find(m=>m.custom).id);
  console.log('personalizzato aggiunto =', await page.evaluate(()=>document.querySelector('[data-offline-category="Personalizzati"]').textContent.includes('Prova Llama')));
  await page.click('[data-offline-id="'+customId+'"][data-offline-act="download"]'); await page.waitForTimeout(500);
  console.log('personalizzato interrotto conserva =', await page.evaluate(()=>document.querySelector('#offlineManager').textContent.includes('Già scaricati')));
  await page.click('[data-offline-id="'+customId+'"][data-offline-act="download"]'); await page.waitForTimeout(500);
  console.log('personalizzato ripreso pronto =', await page.evaluate((id)=>window.MiaOffline.isReady(id), customId));
  await page.click('[data-offline-id="'+customId+'"][data-offline-act="delete-entry"]'); await page.waitForTimeout(400);
  console.log('personalizzato eliminato =', await page.evaluate(()=>!window.MiaOffline.allModels().some(m=>m.custom)));
  console.log('overflow =', await page.evaluate(()=>document.documentElement.scrollWidth > 390));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
