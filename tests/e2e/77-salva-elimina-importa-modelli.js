/* Test end-to-end di Mia AI. Plugin offline simulato.
 * Salva in Download, elimina file/voce (fermando prima il modello avviato),
 * elimina parziale, importa GGUF da file ed errori semplici. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8177);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  const dialogs=[]; page.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await page.addInitScript(() => {
    localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.6-flash'}},agentEnabled:true,toolPreset:'tutti',autoFallback:false,favorites:[],theme:'dark',temperature:0.7}));
    localStorage.setItem('miaai_offline_custom_models', JSON.stringify([
      {id:'custom-loquace-test',name:'Loquace Tiny ITA',url:'https://example.com/loquace.gguf',template:'chatml',sha256:'',bytes:668000000,sizeLabel:'668 MB'}
    ]));
    const state = {
      loaded:'gemma3-1b-it-q4_k_m', order:[], exports:[], imports:[], importMode:'ok',
      models:{
        'gemma3-1b-it-q4_k_m':{downloaded:true,path:'/tmp/gemma.gguf',received:806058240},
        'custom-loquace-test':{downloaded:true,path:'/tmp/loquace.gguf',received:668000000},
        'qwen3-0.6b-q4_k_m':{downloaded:false,path:'',received:100000000}
      }
    };
    window.__fileState = state;
    window.__miaOfflinePlugin = {
      info: async () => ({ totalRamGb:6, freeBytes:42000000000, models: JSON.parse(JSON.stringify(state.models)) }),
      addListener: async () => ({ remove: async () => {} }),
      startModel: async (o) => { state.loaded=o.id; return {}; },
      stopModel: async (o) => { state.order.push('stop:'+o.id); if(state.loaded===o.id) state.loaded=null; return {}; },
      loadedModels: async () => state.loaded ? [state.loaded] : [],
      loadedId: () => state.loaded,
      deleteModel: async (o) => { state.order.push('delete:'+o.id); delete state.models[o.id]; return {}; },
      exportModel: async (o) => {
        state.exports.push(o);
        if (o.onProgress) { o.onProgress({id:o.id,kind:'export',received:400000000,total:806058240}); await new Promise(r=>setTimeout(r,80)); }
        return { uri:'content://downloads/gemma', fileName:o.fileName, bytes:806058240, folder:'Download/Mia AI modelli' };
      },
      importModel: async (o) => {
        state.imports.push(o);
        if (state.importMode==='space') throw new Error('spazio insufficiente sul telefono');
        if (state.importMode==='bad') throw new Error('il file scelto non è un modello GGUF valido');
        if (o.onProgress) o.onProgress({id:o.id,kind:'import',received:668000000,total:668000000});
        state.models[o.id]={downloaded:true,path:'/tmp/importato.gguf',received:668000000};
        return { path:'/tmp/importato.gguf', fileName:'Loquace.gguf', bytes:668000000, sha256:'a'.repeat(64) };
      },
      chat: async () => ({ text:'Ciao' }),
      stop: () => {}
    };
  });
  await page.goto('http://localhost:8177/'); await page.waitForTimeout(600);
  await page.evaluate(()=>window.MiaOffline.openManager()); await page.waitForTimeout(500);

  const gemma='[data-offline-model="gemma3-1b-it-q4_k_m"]';
  await page.evaluate(()=>document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').scrollIntoView());
  await page.waitForTimeout(250);
  const shotDir = path.resolve(root, '..', 'mia-grafica-qwen');
  fs.mkdirSync(shotDir, { recursive:true });
  await page.screenshot({path:path.join(shotDir,'salva-elimina-modello.png')});
  console.log('azioni scheda =', await page.evaluate(()=>{
    const t=document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"]').textContent;
    return t.includes('Usa in chat') && t.includes('Ferma modello') && t.includes('Salva in Download') && t.includes('Elimina file');
  }));
  console.log('screenshot salva elimina = true');

  // Salva copia: conferma con dimensione, progresso, percorso giusto.
  await page.click(gemma+' [data-offline-act="export"]'); await page.waitForTimeout(350);
  console.log('salva in download =', await page.evaluate(()=>window.__fileState.exports.length===1
    && window.__fileState.exports[0].fileName==='Gemma-3-1B-Q4_K_M.gguf'
    && window.__fileState.exports[0].sha256.length===64),
    '| conferma dimensione =', dialogs.some(x=>x.includes('Download/Mia AI modelli') && x.includes('806 MB')));

  // Elimina modello avviato: prima stop, poi delete; stato torna Scarica.
  await page.click(gemma+' [data-offline-act="delete-file"]'); await page.waitForTimeout(450);
  console.log('elimina avviato ferma prima =', await page.evaluate(()=>window.__fileState.order.join(',')==='stop:gemma3-1b-it-q4_k_m,delete:gemma3-1b-it-q4_k_m'
    && !window.MiaOffline.isReady('gemma3-1b-it-q4_k_m')
    && !!document.querySelector('[data-offline-model="gemma3-1b-it-q4_k_m"] [data-offline-act="download"]')),
    '| conferma libera =', dialogs.some(x=>x.includes('Libera circa 806 MB') && x.includes('lo ferma prima')));

  // Personalizzato: elimina solo file, voce resta; poi elimina voce e file.
  const custom='[data-offline-model="custom-loquace-test"]';
  await page.evaluate(()=>document.querySelector('[data-offline-model="custom-loquace-test"]').scrollIntoView());
  await page.click(custom+' [data-offline-act="delete-file"]'); await page.waitForTimeout(400);
  console.log('personalizzato file eliminato voce resta =', await page.evaluate(()=>window.MiaOffline.allModels().some(m=>m.id==='custom-loquace-test')
    && !window.MiaOffline.isReady('custom-loquace-test')
    && !!document.querySelector('[data-offline-model="custom-loquace-test"] [data-offline-act="download"]')));
  await page.click(custom+' [data-offline-act="delete-entry"]'); await page.waitForTimeout(400);
  console.log('personalizzato voce eliminata =', await page.evaluate(()=>!window.MiaOffline.allModels().some(m=>m.id==='custom-loquace-test')));

  // Parziale: elimina parziale, torna Scarica senza Riprendi.
  const partial='[data-offline-model="qwen3-0.6b-q4_k_m"]';
  await page.evaluate(()=>document.querySelector('[data-offline-model="qwen3-0.6b-q4_k_m"]').scrollIntoView());
  await page.click(partial+' [data-offline-act="delete-file"]'); await page.waitForTimeout(400);
  console.log('parziale eliminato =', await page.evaluate(()=>{
    const t=document.querySelector('[data-offline-model="qwen3-0.6b-q4_k_m"]').textContent;
    return t.includes('Scarica · 397 MB') && !t.includes('Riprendi');
  }));

  // Importa da file: nome/formato, voce pronta con Avvia.
  await page.evaluate(()=>document.querySelector('#toggleImportModel').scrollIntoView());
  await page.click('#toggleImportModel');
  await page.fill('#importModelName','Loquace salvato');
  await page.selectOption('#importModelTemplate','chatml');
  await page.click('#chooseImportModel'); await page.waitForTimeout(600);
  console.log('importa gguf pronto =', await page.evaluate(()=>{
    const m=window.MiaOffline.allModels().find(x=>x.name==='Loquace salvato');
    return !!m && m.imported===true && window.MiaOffline.isReady(m.id)
      && !!document.querySelector('[data-offline-model="'+m.id+'"] [data-offline-act="start"]')
      && window.__fileState.imports.length===1;
  }));

  // Errori import semplici: spazio e file non GGUF, voce con errore resta gestibile.
  await page.evaluate(()=>{ window.__fileState.importMode='space'; document.querySelector('#toggleImportModel').scrollIntoView(); });
  await page.click('#toggleImportModel');
  await page.fill('#importModelName','Troppo grande');
  await page.click('#chooseImportModel'); await page.waitForTimeout(500);
  console.log('errore spazio semplice =', await page.evaluate(()=>document.body.textContent.includes('Spazio insufficiente per importare Troppo grande')));
  await page.evaluate(()=>{ window.__fileState.importMode='bad'; document.querySelector('#toggleImportModel').scrollIntoView(); });
  await page.click('#toggleImportModel');
  await page.fill('#importModelName','File sbagliato');
  await page.click('#chooseImportModel'); await page.waitForTimeout(500);
  console.log('errore gguf semplice =', await page.evaluate(()=>document.body.textContent.includes('non è un modello GGUF valido')));
  console.log('overflow =', await page.evaluate(()=>document.documentElement.scrollWidth>390));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
