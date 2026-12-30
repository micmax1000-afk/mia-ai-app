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
    localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.6-flash'}},agentEnabled:true,toolPreset:'tutti',autoFallback:false,favorites:[{provider:'gemini',model:'gemini-3.6-flash'}],theme:'dark',temperature:0.7}));
    const listeners = {};
    const state = { downloaded: {}, downloads: [], chats: [], deleted: [], notifRequests: 0 };
    // Permesso notifiche negato: il download deve partire lo stesso con avviso.
    window.Capacitor = { Plugins: { LocalNotifications: {
      checkPermissions: async () => ({ display: 'prompt' }),
      requestPermissions: async () => { state.notifRequests++; return { display: 'denied' }; }
    } } };
    window.__offlineState = state;
    window.__miaOfflinePlugin = {
      info: async () => ({ totalRamGb: 6, freeBytes: 42000000000, models: Object.fromEntries(Object.keys(state.downloaded).map(id=>[id,{downloaded:true}])) }),
      addListener: async (name, fn) => { listeners[name] = fn; return { remove: async () => { delete listeners[name]; } }; },
      download: async (o) => {
        state.downloads.push(o.id);
        if (listeners.MiaOfflineProgress) listeners.MiaOfflineProgress({ id:o.id, received:o.bytes/2, total:o.bytes });
        await new Promise(r=>setTimeout(r,30));
        if (o.id.includes('0.6b')) throw new Error('checksum mismatch');
        state.downloaded[o.id] = true;
        return { checksumOk:true };
      },
      cancelDownload: async () => {},
      deleteModel: async (o) => { delete state.downloaded[o.id]; state.deleted.push(o.id); },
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
  console.log('offline nel selettore =', await page.evaluate(()=>document.querySelector('#offlineBox').textContent.includes('Qwen3 1.7B')),
    '| pulsante dimensione =', await page.evaluate(()=>document.querySelector('[data-offline-id="qwen3-1.7b-q4_k_m"]').textContent));
  await page.evaluate(()=>{ window.MiaOffline.MODELS.forEach(m=>{ m.url='https://example.invalid/'+m.id+'.gguf'; m.sha256='a'.repeat(64); }); window.MiaOffline.render(); });
  await page.click('[data-offline-id="qwen3-0.6b-q4_k_m"][data-offline-act="download"]'); await page.waitForTimeout(400);
  console.log('checksum errato dichiarato =', await page.evaluate(()=>document.querySelector('#offlineBox').textContent.includes('non integro')),
    '| modello non pronto =', await page.evaluate(()=>!window.MiaOffline.isReady('qwen3-0.6b-q4_k_m')),
    '| permesso notifiche chiesto =', await page.evaluate(()=>window.__offlineState.notifRequests >= 1));
  await page.click('[data-offline-id="qwen3-1.7b-q4_k_m"][data-offline-act="download"]'); await page.waitForTimeout(500);
  console.log('download ok pronto =', await page.evaluate(()=>window.MiaOffline.isReady('qwen3-1.7b-q4_k_m')),
    '| usa visibile =', await page.evaluate(()=>!!document.querySelector('[data-offline-act="use"]')));
  await page.click('[data-offline-act="use"]'); await page.waitForTimeout(200);
  console.log('offline selezionato =', await page.evaluate(()=>document.querySelector('#modelHint').textContent + ' / ' + document.querySelector('#modelSub').textContent));
  await page.fill('#input','Ciao, funziono senza internet?');
  await page.click('#sendBtn');
  await page.waitForSelector('.msg.assistant .bubble:has-text("Ciao offline")', {timeout:8000});
  console.log('chat offline streaming = true | contesto =', await page.evaluate(()=>window.__offlineState.chats[0].context),
    '| no_think =', await page.evaluate(()=>window.__offlineState.chats[0].system.includes('/no_think')));
  await page.click('#toolsBtn'); await page.waitForTimeout(200);
  console.log('strumenti spenti offline =', await page.evaluate(()=>document.querySelector('#toolsStatus').textContent.includes('spenti')),
    '| badge =', await page.evaluate(()=>document.querySelector('#toolsBadge').textContent));
  await page.click('#closeTools');
  await page.click('#modelBtn'); await page.waitForTimeout(300);
  await page.click('[data-offline-act="delete"]'); await page.waitForTimeout(400);
  console.log('modello eliminato =', await page.evaluate(()=>!window.MiaOffline.isReady('qwen3-1.7b-q4_k_m') && window.__offlineState.deleted.length >= 1));
  console.log('overflow =', await page.evaluate(()=>document.documentElement.scrollWidth > 390));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
