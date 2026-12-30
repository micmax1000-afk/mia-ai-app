/* Mia AI — modello offline Qwen3 sul telefono (llama.cpp via plugin nativo).
 * Il modello NON sta nell'APK né nel repository: si scarica solo su tap
 * esplicito, con dimensione nel pulsante, checksum SHA-256 verificato dal
 * plugin nativo e possibilità di eliminarlo. Su web/PWA non è disponibile.
 * Nei test il plugin è simulato con window.__miaOfflinePlugin. */
(function (global) {
  'use strict';
  const LS = 'miaai_offline_models';
  const MODELS = [
    {
      id: 'qwen3-1.7b-q4_k_m', name: 'Qwen3 1.7B', quant: 'Q4_K_M',
      bytes: 1282439264, sizeLabel: '1,28 GB', minRamGb: 6, context: 2048,
      url: 'https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF/resolve/daeb8e2d528a760970442092f6bf1e55c3b659eb/Qwen3-1.7B-Q4_K_M.gguf', sha256: 'd2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5',
      note: 'Consigliato se il telefono ha almeno 6 GB di RAM: italiano migliore, chat e Robottino senza internet.'
    },
    {
      id: 'qwen3-0.6b-q4_k_m', name: 'Qwen3 0.6B', quant: 'Q4_K_M',
      bytes: 396705472, sizeLabel: '397 MB', minRamGb: 4, context: 2048,
      url: 'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf', sha256: 'ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a',
      note: 'Alternativa leggera e più veloce: risposte più semplici, meno RAM e meno calore.'
    }
  ];
  let api = null;
  let info = null;
  let downloading = null;
  let progress = {};
  let lastError = {};

  const $ = (s) => document.querySelector(s);
  const byId = (id) => MODELS.find((m) => m.id === id) || null;

  // Adapter per i plugin Dust (Apache-2.0, Capacitor 7): Serve scarica e
  // verifica SHA-256, LLM esegue GGUF con llama.cpp (streaming + annulla).
  let dustAdapterCache = null;
  function dustAdapter() {
    const cap = global.Capacitor;
    const Serve = cap && cap.Plugins && cap.Plugins.Serve;
    const LLM = cap && cap.Plugins && cap.Plugins.LLM;
    if (!Serve || !LLM) return null;
    if (dustAdapterCache) return dustAdapterCache;
    const paths = {};
    let loadedId = null;
    const descriptor = (m, url) => ({ id: m.id, name: m.name, format: 'gguf', sizeBytes: m.bytes, version: '1', url: url || m.url, sha256: m.sha256, quantization: m.quant });
    async function registerAll() { for (const m of MODELS) { if (m.url && m.sha256) await Serve.registerModel({ descriptor: descriptor(m) }); } }
    dustAdapterCache = {
      async info() {
        await registerAll();
        const out = { models: {} };
        try {
          const list = await Serve.listModels();
          (list.models || []).forEach((e) => {
            const id = e.descriptor && e.descriptor.id;
            if (!id) return;
            const ready = e.status && e.status.kind === 'ready';
            if (ready && e.status.path) paths[id] = e.status.path;
            out.models[id] = { downloaded: !!ready, path: paths[id] || '' };
          });
        } catch (_) {}
        if (navigator.deviceMemory) out.totalRamGb = navigator.deviceMemory;
        try {
          if (navigator.storage && navigator.storage.estimate) {
            const est = await navigator.storage.estimate();
            if (est && est.quota) out.freeBytes = Math.max(0, est.quota - (est.usage || 0));
          }
        } catch (_) {}
        return out;
      },
      async addListener(name, fn) {
        // Traduce gli eventi Dust negli eventi usati dall'interfaccia Mia.
        if (name === 'MiaOfflineProgress') return Serve.addListener('modelProgress', (e) => fn({ id: e.modelId, received: e.bytesDownloaded, total: e.totalBytes }));
        if (name === 'MiaOfflineToken') return LLM.addListener('inferenceToken', (e) => fn({ id: e.modelId, text: e.token }));
        return { remove: async () => {} };
      },
      async download(o) {
        const m = byId(o.id);
        await Serve.registerModel({ descriptor: descriptor(m, o.url) });
        return await new Promise(async (resolve, reject) => {
          let done = false;
          const handles = [];
          const finish = async (fn, v) => { if (done) return; done = true; for (const h of handles) { try { await h.remove(); } catch (_) {} } fn(v); };
          try {
            handles.push(await Serve.addListener('modelReady', (e) => { if (e.modelId === o.id) { paths[o.id] = e.path; finish(resolve, { checksumOk: true }); } }));
            handles.push(await Serve.addListener('modelFailed', (e) => {
              if (e.modelId !== o.id) return;
              const code = e.error && e.error.code;
              finish(reject, new Error(code === 'verificationFailed' || code === 'modelCorrupted' ? 'checksum mismatch' : code === 'cancelled' ? 'cancelled' : 'download failed: ' + (code || 'unknown')));
            }));
            await Serve.downloadModel({ modelId: o.id });
            // Alcune versioni risolvono downloadModel a fine download senza evento.
            const st = await Serve.getModelStatus({ modelId: o.id }).catch(() => null);
            if (st && st.status && st.status.kind === 'ready') { if (st.status.path) paths[o.id] = st.status.path; finish(resolve, { checksumOk: true }); }
          } catch (e) { finish(reject, e); }
        });
      },
      async cancelDownload(o) { try { await Serve.cancelDownload({ modelId: o.id }); } catch (_) {} },
      async deleteModel(o) {
        if (loadedId === o.id) { try { await LLM.unloadModel({ modelId: o.id }); } catch (_) {} loadedId = null; }
        delete paths[o.id];
        await Serve.deleteModel({ modelId: o.id });
      },
      async chat(o) {
        const m = byId(o.id);
        if (!paths[o.id]) { const inf = await this.info(); if (inf.models[o.id]) paths[o.id] = inf.models[o.id].path; }
        if (!paths[o.id]) throw new Error('model file not found');
        if (loadedId !== o.id) {
          if (loadedId) { try { await LLM.unloadModel({ modelId: loadedId }); } catch (_) {} }
          await LLM.loadModel({ descriptor: descriptor(m, paths[o.id]), config: { contextSize: o.context || 2048, batchSize: 256, nGpuLayers: 0 }, priority: 1 });
          loadedId = o.id;
        }
        const messages = [{ role: 'system', content: o.system }].concat(o.messages || []);
        let prompt = null;
        try {
          const tpl = await LLM.applyTemplate({ modelId: o.id, messages, addGenerationPrompt: true, enableThinking: false });
          prompt = tpl && tpl.prompt;
        } catch (_) {}
        return await new Promise(async (resolve, reject) => {
          let done = false; const handles = [];
          const finish = async (fn, v) => { if (done) return; done = true; for (const h of handles) { try { await h.remove(); } catch (_) {} } fn(v); };
          try {
            handles.push(await LLM.addListener('inferenceComplete', (e) => { if (e.modelId === o.id) finish(resolve, { text: e.text || '' }); }));
            handles.push(await LLM.addListener('inferenceFailed', (e) => { if (e.modelId === o.id) finish(reject, new Error(e.error || 'inference failed')); }));
            const req = { modelId: o.id, maxTokens: 512, sampler: { temperature: o.temperature == null ? 0.7 : o.temperature, topP: 0.9, repeatPenalty: 1.1 } };
            // Le versioni Dust fissate (LLM 0.2.12) vogliono sempre `prompt`:
            // se applyTemplate non risponde, costruisci il ChatML di Qwen3 a mano.
            req.prompt = prompt || messages.map((x) => '<|im_start|>' + x.role + '\n' + x.content + '<|im_end|>').join('\n') + '\n<|im_start|>assistant\n';
            await LLM.streamGenerate(req);
          } catch (e) { finish(reject, e); }
        });
      },
      stop() { if (loadedId) LLM.cancelGeneration({ modelId: loadedId }).catch(() => {}); }
    };
    return dustAdapterCache;
  }
  function plugin() {
    if (global.__miaOfflinePlugin) return global.__miaOfflinePlugin;
    const cap = global.Capacitor;
    return (cap && cap.Plugins && cap.Plugins.MiaOffline) || dustAdapter();
  }
  function isNative() {
    const cap = global.Capacitor;
    return !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  }
  function saved() {
    try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (_) { return {}; }
  }
  function saveState(v) { try { localStorage.setItem(LS, JSON.stringify(v)); } catch (_) {} }
  function isReady(id) {
    const m = byId(id);
    if (!m) return false;
    if (info && info.models && info.models[id]) return !!info.models[id].downloaded;
    return !!saved()[id];
  }
  function fmtBytes(n) {
    if (!Number.isFinite(n)) return '';
    if (n >= 1e9) return (n / 1e9).toFixed(2).replace('.', ',') + ' GB';
    return Math.round(n / 1e6) + ' MB';
  }
  async function refresh() {
    const pl = plugin();
    if (!pl || !pl.info) { info = null; return null; }
    try {
      info = await pl.info();
      const st = saved();
      MODELS.forEach((m) => {
        if (info && info.models && info.models[m.id] && info.models[m.id].downloaded) st[m.id] = true;
        else if (info && info.models && info.models[m.id]) delete st[m.id];
      });
      saveState(st);
    } catch (_) { info = null; }
    return info;
  }
  function recommended() {
    const ram = info && Number(info.totalRamGb);
    if (ram && ram < 6) return MODELS[1].id;
    return MODELS[0].id;
  }
  function render() {
    const box = $('#offlineModels');
    if (!box) return;
    const pl = plugin();
    const rec = recommended();
    box.innerHTML = '';
    if (!pl) {
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = isNative()
        ? 'Motore offline non presente in questa build: serve l’APK con il plugin llama.cpp.'
        : 'Non disponibile nella versione web: il modello offline funziona solo nell’app Android.';
      box.appendChild(p);
    }
    if (info && (info.totalRamGb || info.freeBytes)) {
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = 'Telefono: ' + (info.totalRamGb ? 'RAM circa ' + info.totalRamGb + ' GB' : '') +
        (info.freeBytes ? ' · spazio libero ' + fmtBytes(info.freeBytes) : '') + '.';
      box.appendChild(p);
    }
    MODELS.forEach((m) => {
      const ready = isReady(m.id);
      const active = api && api.settings.provider === 'offline' && api.profile('offline').model === m.id;
      const div = document.createElement('div');
      div.className = 'offline-model';
      div.dataset.offlineModel = m.id;
      const h = document.createElement('h4');
      h.textContent = m.name + ' · ' + m.quant + (m.id === rec ? ' · consigliato' : '') + (active ? ' · in uso' : ready ? ' · pronto' : '');
      const p = document.createElement('p');
      p.textContent = m.note + ' Contesto ' + m.context + ' token. Licenza Apache 2.0.';
      div.append(h, p);
      if (downloading === m.id) {
        const pr = progress[m.id] || {};
        const pct = pr.total ? Math.min(100, Math.round((pr.received / pr.total) * 100)) : 0;
        const bar = document.createElement('div');
        bar.className = 'offline-progress';
        bar.innerHTML = '<i style="width:' + pct + '%"></i>';
        const t = document.createElement('p');
        t.textContent = 'Download in corso: ' + pct + '% (' + fmtBytes(pr.received || 0) + ' di ' + m.sizeLabel + '). Puoi annullare.';
        div.append(bar, t);
      }
      if (lastError[m.id]) {
        const e = document.createElement('p');
        e.className = 'hint';
        e.textContent = lastError[m.id];
        div.appendChild(e);
      }
      const actions = document.createElement('div');
      actions.className = 'offline-actions';
      const mk = (label, act, cls) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn small ' + (cls || 'ghost');
        b.textContent = label;
        b.dataset.offlineAct = act;
        b.dataset.offlineId = m.id;
        actions.appendChild(b);
        return b;
      };
      if (downloading === m.id) mk('Annulla download', 'cancel');
      else if (!ready) {
        const b = mk('Scarica ' + m.name + ' · ' + m.sizeLabel, 'download', '');
        b.disabled = !pl || !m.url || !m.sha256;
        if (!m.url || !m.sha256) b.title = 'Fonte del modello non ancora verificata';
      } else {
        if (!active) mk('Usa offline', 'use', '');
        mk('Elimina modello', 'delete');
      }
      div.appendChild(actions);
      box.appendChild(div);
    });
  }
  // Il download Dust gira in foreground service con notifica di avanzamento:
  // chiedi il permesso notifiche (Android 13+) prima di partire. Se negato
  // il download continua lo stesso, ma l'avanzamento si vede solo in app.
  async function askNotificationPermission() {
    try {
      const cap = global.Capacitor;
      const ln = cap && cap.Plugins && cap.Plugins.LocalNotifications;
      if (!ln || !ln.checkPermissions) return true;
      let st = await ln.checkPermissions();
      if (st && st.display !== 'granted' && ln.requestPermissions) st = await ln.requestPermissions();
      return !st || st.display === 'granted';
    } catch (_) { return true; }
  }
  async function download(m) {
    const pl = plugin();
    if (!pl || downloading) return;
    if (!m.url || !m.sha256) { lastError[m.id] = 'Fonte del modello non verificata: download bloccato.'; return render(); }
    const ok = global.confirm('Scaricare ' + m.name + ' (' + m.sizeLabel + ')?\n\nUsa il Wi-Fi se puoi: con i dati mobili il download consuma ' + m.sizeLabel + ' del tuo piano. Il file resta solo sul telefono e puoi eliminarlo quando vuoi.');
    if (!ok) return;
    if (!(await askNotificationPermission()) && api) {
      api.toast('Notifiche spente: il download continua, ma l’avanzamento si vede solo in questa schermata.');
    }
    downloading = m.id;
    progress[m.id] = { received: 0, total: m.bytes };
    delete lastError[m.id];
    render();
    let handle = null;
    try {
      if (pl.addListener) {
        handle = await pl.addListener('MiaOfflineProgress', (ev) => {
          if (ev && ev.id === m.id) { progress[m.id] = ev; render(); }
        });
      }
      const out = await pl.download({ id: m.id, url: m.url, sha256: m.sha256, bytes: m.bytes });
      if (out && out.checksumOk === false) throw new Error('checksum');
      const st = saved(); st[m.id] = true; saveState(st);
      await refresh();
      if (api) api.toast(m.name + ' pronto: ora funziona anche senza internet');
    } catch (e) {
      const msg = String((e && e.message) || e || '');
      lastError[m.id] = /checksum|sha/i.test(msg)
        ? 'File scaricato non integro (checksum diverso): è stato rimosso, non verrà usato. Riprova con una connessione stabile.'
        : /cancel|annull/i.test(msg)
          ? 'Download annullato. Nessun modello è stato attivato.'
          : 'Download non riuscito: ' + msg.slice(0, 160) + '. Controlla connessione e spazio libero, poi riprova.';
      const st = saved(); delete st[m.id]; saveState(st);
      try { if (pl.deleteModel) await pl.deleteModel({ id: m.id }); } catch (_) {}
    } finally {
      downloading = null;
      if (handle && handle.remove) try { await handle.remove(); } catch (_) {}
      render();
    }
  }
  async function onAction(act, id) {
    const m = byId(id);
    const pl = plugin();
    if (!m) return;
    if (act === 'download') return download(m);
    if (act === 'cancel') { if (pl && pl.cancelDownload) await pl.cancelDownload({ id }); return; }
    if (act === 'use') {
      if (!isReady(id)) return;
      api.selectModel('offline', id);
      api.closePicker();
      api.toast('Modello offline: ' + m.name + ' (strumenti spenti)');
      return;
    }
    if (act === 'delete') {
      if (!global.confirm('Eliminare ' + m.name + ' dal telefono? Libera ' + m.sizeLabel + '. Potrai riscaricarlo.')) return;
      try { if (pl && pl.deleteModel) await pl.deleteModel({ id }); } catch (_) {}
      const st = saved(); delete st[id]; saveState(st);
      await refresh();
      render();
      if (api) api.toast('Modello eliminato: spazio liberato');
    }
  }
  async function chat(cfg, messages, onText) {
    const pl = plugin();
    const m = byId(cfg.model);
    if (!pl || !m) throw new Error('Modello offline non disponibile in questa build. Scegli un modello cloud oppure installa l’APK con Qwen3.');
    if (!isReady(m.id)) throw new Error(m.name + ' non è scaricato. Apri il selettore modello e tocca «Scarica ' + m.name + ' · ' + m.sizeLabel + '».');
    const hasAtt = messages.some((x) => (x.attachments || []).some((a) => a.data && !a.dropped));
    if (hasAtt) {
      const e = new Error('Qwen3 offline legge solo testo: togli gli allegati oppure scegli un modello cloud per foto e PDF.');
      e.attachmentError = true;
      throw e;
    }
    const clean = messages
      .filter((x) => x.role === 'user' || x.role === 'assistant')
      .slice(-12)
      .map((x) => ({ role: x.role, content: String(x.content || '').slice(0, 6000) }));
    const system = 'Sei Mia, un’assistente personale. Rispondi in italiano, in modo chiaro e breve. Sei un modello piccolo sul telefono, senza internet e senza strumenti: se ti chiedono dati aggiornati, GitHub o azioni, dillo e suggerisci un modello cloud. /no_think\n' + String(cfg.systemPrompt || '').slice(0, 1500);
    let full = '';
    let handle = null;
    try {
      if (pl.addListener) {
        handle = await pl.addListener('MiaOfflineToken', (ev) => {
          if (!ev || ev.id !== m.id) return;
          full += String(ev.text || '');
          if (onText) onText(full);
        });
      }
      const out = await pl.chat({ id: m.id, context: m.context, system, messages: clean, temperature: Number(cfg.temperature) || 0.7 });
      const text = String((out && out.text) || full || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      if (!text) throw new Error('Qwen3 non ha prodotto testo. Riprova con una domanda più breve o usa il modello 0.6B.');
      if (onText) onText(text);
      return { text, toolCalls: [], usage: null, truncated: false };
    } catch (e) {
      const msg = String((e && e.message) || e || '');
      if (/memory|ram|oom|alloc/i.test(msg)) throw new Error('Memoria insufficiente per ' + m.name + ' su questo telefono. Chiudi altre app, oppure usa Qwen3 0.6B o un modello cloud.');
      throw e;
    } finally {
      if (handle && handle.remove) try { await handle.remove(); } catch (_) {}
    }
  }
  function stop() {
    const pl = plugin();
    if (pl && pl.stop) { try { pl.stop(); } catch (_) {} }
  }
  function init(a) {
    api = a;
    const box = $('#offlineModels');
    if (box) box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-offline-act]');
      if (b && !b.disabled) {
        // Nessun errore del percorso offline deve restare silenzioso.
        Promise.resolve(onAction(b.dataset.offlineAct, b.dataset.offlineId)).catch((err) => {
          lastError[b.dataset.offlineId] = 'Operazione non riuscita: ' + String((err && err.message) || err || 'errore sconosciuto').slice(0, 160) + '. Riprova.';
          downloading = null;
          render();
        });
      }
    });
    refresh().then(render);
    render();
  }
  global.MiaOffline = { MODELS, init, render, refresh, isReady, chat, stop, plugin };
})(window);
