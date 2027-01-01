/* Test end-to-end di Mia AI. Plugin offline simulato.
 * GPU automatica: interruttore default spento (CPU), nGpuLayers -1/0,
 * fallback CPU una volta con interruttore spento, badge/modalità,
 * misure caricamento/risposta. Temi colorati: selettore, persistenza,
 * contrasto variabili, overflow, screenshot Oceano/Aurora. */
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
    const state = { loaded:null, mode:null, starts:[], chats:[], failGpuStart:false, failGpuChat:false };
    window.__gpuState = state;
    window.__miaOfflinePlugin = {
      info: async () => ({ totalRamGb:6, freeBytes:42000000000, models:{
        'gemma3-1b-it-q4_k_m':{downloaded:true,path:'/tmp/gemma.gguf'}
      }}),
      addListener: async () => ({ remove: async () => {} }),
      startModel: async (o) => {
        state.starts.push({id:o.id, gpu:o.gpu, nGpuLayers:o.nGpuLayers});
        await new Promise(r=>setTimeout(r,250));
        if (o.gpu && state.failGpuStart) { state.failGpuStart=false; throw new Error('vulkan device lost'); }
        state.loaded=o.id; state.mode=o.gpu?'gpu':'cpu'; return {mode:state.mode};
      },
      stopModel: async (o) => { if(state.loaded===o.id){state.loaded=null;state.mode=null;} return {}; },
      loadedModels: async () => state.loaded ? [state.loaded] : [],
      loadedId: () => state.loaded,
      loadedMode: () => state.mode,
      chat: async (o) => {
        state.chats.push({id:o.id, gpu:o.gpu, nGpuLayers:o.nGpuLayers});
        await new Promise(r=>setTimeout(r,300));
        if (o.gpu && state.failGpuChat) { state.failGpuChat=false; throw new Error('vulkan out of memory'); }
        state.loaded=o.id; state.mode=o.gpu?'gpu':'cpu';
        return { text:'Risposta offline di prova.', tokenCount:30 };
      },
      stop: () => {}
    };
  });
  await page.goto('http://localhost:8179/'); await page.waitForTimeout(600);
  await page.evaluate(()=>window.MiaOffline.openManager()); await page.waitForTimeout(400);
  const gemma='[data-offline-model="gemma3-1b-it-q4_k_m"]';
  console.log('gpu default spenta cpu =', await page.evaluate(()=>!document.querySelector('#offlineGpu').checked && /CPU attiva/.test(document.querySelector('#offlineGpuStatus').textContent) && /GPU da verificare/.test(document.querySelector('.offline-gpu').textContent)));

  // Avvio CPU: nGpuLayers 0, badge CPU, misura caricamento.
  await page.evaluate(()=>document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').scrollIntoView());
  await page.click(gemma+' [data-offline-act="start"]'); await page.waitForTimeout(700);
  console.log('avvio cpu =', await page.evaluate(()=>{
    const card=document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent;
    return window.__gpuState.starts.at(-1).nGpuLayers===0 && /Avviato in memoria/.test(card) && /CPU/.test(card) && /Ultimo caricamento CPU:/.test(card);
  }));

  // Accendi GPU con modello avviato: conferma, ferma e riavvia GPU (-1).
  await page.evaluate(()=>document.querySelector('.offline-gpu').scrollIntoView());
  await page.click('#offlineGpu'); await page.waitForTimeout(900);
  console.log('avvio gpu badge misura =', await page.evaluate(()=>{
    const card=document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent;
    return document.querySelector('#offlineGpu').checked && window.__gpuState.starts.at(-1).nGpuLayers===-1
      && /GPU automatica/.test(card) && /Ultimo caricamento GPU automatica:/.test(card);
  }));
  await page.screenshot({path:'../../mia-grafica-qwen/gpu-automatica.png'});

  // Chat GPU ok: misura risposta + token/s.
  const chatOut = await page.evaluate(async ()=>{
    const out=await window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ciao'}],()=>{});
    window.MiaOffline.render();
    return out;
  });
  await page.waitForTimeout(200);
  console.log('chat gpu misura =', chatOut.mode==='gpu' && chatOut.seconds>0 && chatOut.tokensPerSecond>0,
    '| scheda =', await page.evaluate(()=>/Ultima risposta GPU automatica:.*token\/s/.test(document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent)));

  // Chat GPU fallisce: fallback CPU una volta, interruttore spento, una risposta.
  await page.evaluate(()=>{ window.__gpuState.failGpuChat=true; window.__gpuState.chats.length=0; });
  const fb = await page.evaluate(async ()=>{
    const shown=[];
    const out=await window.MiaOffline.chat({model:'gemma3-1b-it-q4_k_m',systemPrompt:'',temperature:0.7},[{role:'user',content:'Ciao'}],t=>shown.push(t));
    window.MiaOffline.render();
    return {out, shown};
  });
  console.log('fallback chat cpu =', fb.out.mode==='cpu' && fb.out.text==='Risposta offline di prova.'
    && await page.evaluate(()=>window.__gpuState.chats.length===2 && window.__gpuState.chats[0].nGpuLayers===-1 && window.__gpuState.chats[1].nGpuLayers===0 && !document.querySelector('#offlineGpu').checked));

  // Avvio GPU fallisce: fallback CPU, interruttore resta spento.
  await page.evaluate(async ()=>{
    await window.MiaOffline.stopModel(window.MiaOffline.allModels().find(m=>m.id==='gemma3-1b-it-q4_k_m'));
    window.MiaOffline.setGpuEnabled(true); window.__gpuState.failGpuStart=true; window.__gpuState.starts.length=0; window.MiaOffline.render();
  });
  await page.click(gemma+' [data-offline-act="start"]'); await page.waitForTimeout(1000);
  console.log('fallback avvio cpu =', await page.evaluate(()=>{
    const card=document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent;
    return window.__gpuState.starts.length===2 && window.__gpuState.starts[0].nGpuLayers===-1 && window.__gpuState.starts[1].nGpuLayers===0
      && !document.querySelector('#offlineGpu').checked && /GPU non riuscita, uso CPU/.test(card) && /Avviato in memoria/.test(card);
  }));

  // Temi: Oceano da selettore, screenshot home, persistenza dopo ricarica.
  await page.evaluate(()=>{ window.MiaOffline.closeManager(false); document.querySelector('#menuBtn')?.click(); });
  await page.waitForTimeout(400);
  // Apri drawer con il pulsante menu della topbar (primo icon-btn).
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
  await page.screenshot({path:'../../mia-grafica-qwen/tema-oceano.png'});
  await page.reload(); await page.waitForTimeout(700);
  console.log('tema persistente =', await page.evaluate(()=>document.documentElement.dataset.theme==='oceano'));

  // Aurora + contrasto variabili testo/sfondo e accento.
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
  await page.screenshot({path:'../../mia-grafica-qwen/tema-aurora.png'});
  console.log('overflow =', await page.evaluate(()=>document.documentElement.scrollWidth>390));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})();