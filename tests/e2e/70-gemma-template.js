/* Test end-to-end di Mia AI. Plugin Dust simulati: nessun modello vero. */
/* Errore reale 2026-12-30: con Gemma il template del GGUF fallisce ("Expected 'defined' after 'is'"). */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; fs.readFile(path.join(root,p),(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(p)]||'application/octet-stream'}); r.end(d);});}).listen(8170);
(async () => {
  const b = await chromium.launch(); const page = await (await b.newContext()).newPage();
  const errs=[]; page.on('pageerror', e => errs.push(e.message));
  await page.addInitScript(() => {
    const calls = window.__calls = { generate: [], generateChat: [] };
    const listener = async () => ({ remove: async () => {} });
    window.Capacitor = { Plugins: {
      Serve: { registerModel: async () => {}, addListener: listener,
        listModels: async () => ({ models: ['gemma3-1b-it-q4_k_m','qwen3-0.6b-q4_k_m'].map(id => ({ descriptor: { id }, status: { kind: 'ready', path: '/m/' + id } })) }),
        getModelStatus: async () => ({}) },
      LLM: { loadModel: async () => {}, unloadModel: async () => {}, cancelGeneration: async () => {}, addListener: listener,
        generate: async (o) => { calls.generate.push(o); return { text: 'Rosa di sera.<end_of_turn>' }; },
        generateChat: async (o) => { calls.generateChat.push(o); if (o.modelId.startsWith('gemma')) throw new Error("Expected 'defined' after 'is'"); return { text: 'Ciao' }; } }
    } };
    localStorage.setItem('miaai_offline_models', JSON.stringify({ 'gemma3-1b-it-q4_k_m': true, 'qwen3-0.6b-q4_k_m': true }));
  });
  await page.goto('http://localhost:8170/'); await page.waitForTimeout(500);
  const ask = (model) => page.evaluate(async (model) => {
    try { return (await window.MiaOffline.chat({ model, systemPrompt: '', temperature: 0.7 }, [{ role: 'user', content: 'Dimmi una poesia' }], () => {})).text; }
    catch (e) { return 'ERRORE ' + e.message; }
  }, model);
  console.log('gemma risponde =', await ask('gemma3-1b-it-q4_k_m'));
  console.log('gemma prompt proprio =', await page.evaluate(() => { const c = window.__calls; const p = (c.generate[0] || {}).prompt || ''; return c.generateChat.length === 0 && p.startsWith('<start_of_turn>user\n') && p.includes('Dimmi una poesia<end_of_turn>') && p.endsWith('<start_of_turn>model\n'); }));
  console.log('qwen risponde =', await ask('qwen3-0.6b-q4_k_m'));
  console.log('qwen usa ancora il template del modello =', await page.evaluate(() => window.__calls.generateChat.length === 1 && window.__calls.generate.length === 1));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
