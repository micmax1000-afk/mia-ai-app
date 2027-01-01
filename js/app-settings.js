/* Mia AI — impostazioni: sezioni a tendina, modelli di ripiego, cambio rapido
 * modello, drawer, scheda impostazioni, connettori MCP, esporta/importa chat.
 * Estratto da app.js (piano moduli, Fase 2): il codice è spostato tale e quale,
 * tranne lo stato mutabile condiviso reso esplicito (api.isBusy, setPending,
 * get/setPickerMode, getConversations: 8 righe). pickerMode resta in app.js. */
(function (global) {
  'use strict';

  global.MiaAppSettings = function (api) {
    const { $,P,Tools,Files,Mcp,nativePlugin,settings,DEFAULT_SETTINGS,LS_SETTINGS,MAX_FALLBACKS,save,toast,current,persistConvs,profile,isConfigured,addFavorite,applyTheme,autoGrow,keepAwake,maxSteps,workBranch,rememberRepo,renderConvList,renderMessages,renderPending,renderSpeedStats,uid,updateHeader,pausedModels,chatRepo,personal } = api;

  // ─── Impostazioni a sezioni (tendine) ─────────────────────
  const SEC_KEY = 'miaai_set_open';
  /** Ricorda quali sezioni erano aperte (di serie solo la prima). */
  function restoreSections() {
    let st = {};
    try {
      st = JSON.parse(localStorage.getItem(SEC_KEY) || '{}') || {};
    } catch (_) {}
    document.querySelectorAll('details.set-sec, details.set-sub').forEach((d) => {
      if (d.id in st) d.open = !!st[d.id];
      d.addEventListener('toggle', () => {
        st[d.id] = d.open;
        try {
          localStorage.setItem(SEC_KEY, JSON.stringify(st));
        } catch (_) {}
      });
    });
  }

  /** Una riga di riassunto accanto al titolo di ogni sezione, così non serve aprirla per sapere come è impostata. */
  function updateSummaries() {
    const set = (id, t) => {
      const el = document.querySelector('[data-sum="' + id + '"]');
      if (el) el.textContent = t;
    };
    const preset = P.PRESETS[settings.provider] || P.PRESETS.custom;
    const prof = profile();
    set('model', (preset.short || preset.label) + ' · ' + (prof.model || 'nessun modello') + (!preset.needsKey || prof.apiKey ? '' : ' · manca la chiave'));
    const memLines = String(settings.memory || '').split('\n').filter((l) => l.trim()).length + (global.MiaPersonal ? global.MiaPersonal.personalMemoryCount(settings) : 0);
    set('istr', 'Memoria: ' + (memLines ? memLines + (memLines === 1 ? ' riga' : ' righe') : 'vuota') + ' · tema ' + ({ auto: 'automatico', dark: 'Nero Mia', light: 'chiaro', oceano: 'Oceano', fuoco: 'Fuoco', aurora: 'Aurora', cyber: 'Cyber' }[settings.theme] || settings.theme));
    set('fall', (settings.autoFallback !== false ? settings.fallbacks.length + ' modelli di ripiego' : 'ripiego spento') + ' · ripresa automatica ' + (settings.autoResume !== false ? 'sì' : 'no'));
    set('gh', settings.githubRepo ? 'predefinito: ' + settings.githubRepo : settings.githubToken ? 'token inserito, nessun repository predefinito' : 'nessun token');
    set('agent', settings.agentEnabled ? 'attiva · ' + (settings.githubUseBranch !== false ? 'branch di lavoro ' + workBranch() : 'scrive sul principale') + (settings.roleMode ? ' · lavoro a ruoli' : '') : 'spenta');
    set('sync', settings.syncRepo ? settings.syncRepo + (settings.syncAuto ? ' · automatica' : '') : 'non configurata');
    const errN = (settings.errorLog || []).reduce((a, e) => a + (e.count || 1), 0);
    set('status', errN ? errN + ' errori registrati' : 'nessun errore registrato');
    const np = settings.notificationPrefs || {};
    const on = ['done','confirm','updates'].filter((k) => np[k] !== false).length;
    set('notifications', on === 3 ? 'tutte accese' : on === 0 ? 'tutte spente' : on + ' di 3 accese');
  }

  /** Versione dell'app (su Android dal sistema, altrimenti da version.json della versione web). */
  async function showVersion() {
    const el = $('#appVersion');
    if (!el) return;
    try {
      const App = nativePlugin('App');
      if (App && App.getInfo) {
        const i = await App.getInfo();
        el.textContent = 'Mia AI · versione ' + i.version + ' (build ' + i.build + ')';
        return;
      }
    } catch (_) {}
    try {
      const r = await fetch('version.json', { cache: 'no-store' });
      if (r.ok) {
        const v = await r.json();
        el.textContent = 'Mia AI · versione ' + v.version + (v.build ? ' (build ' + v.build + ')' : '');
      }
    } catch (_) {}
  }

  function notificationPrefs() {
    if (!settings.notificationPrefs || typeof settings.notificationPrefs !== 'object') settings.notificationPrefs = { done: settings.notifications !== false, confirm: settings.notifications !== false, updates: true };
    ['done','confirm','updates'].forEach((k) => { if (typeof settings.notificationPrefs[k] !== 'boolean') settings.notificationPrefs[k] = true; });
    return settings.notificationPrefs;
  }
  async function refreshNotificationPermission() {
    const el = $('#notificationPermission'); const btn = $('#notificationAllow');
    if (!el || !btn) return;
    const native = nativePlugin('LocalNotifications');
    if (native && (native.checkPermissions || native.requestPermissions)) {
      let state = 'prompt';
      try { const r = native.checkPermissions ? await native.checkPermissions() : null; state = (r && r.display) || 'prompt'; } catch (_) {}
      el.textContent = state === 'granted' ? 'Permesso Android: concesso.' : state === 'denied' ? 'Permesso Android: negato. Riaccendilo da Impostazioni del telefono → App → Mia AI → Notifiche.' : 'Permesso Android: da chiedere.';
      btn.disabled = state === 'granted';
      btn.textContent = state === 'granted' ? 'Notifiche consentite' : 'Consenti notifiche';
      return state;
    }
    if (typeof Notification !== 'undefined') {
      el.textContent = Notification.permission === 'granted' ? 'Permesso browser: concesso.' : Notification.permission === 'denied' ? 'Permesso browser: negato. Cambialo nelle impostazioni del sito nel browser.' : 'Permesso browser: da chiedere.';
      btn.disabled = Notification.permission === 'granted';
      btn.textContent = Notification.permission === 'granted' ? 'Notifiche consentite' : 'Consenti notifiche';
      return Notification.permission;
    }
    el.textContent = 'Notifiche non disponibili in questo browser.';
    btn.disabled = true;
    return 'denied';
  }
  async function sendTestNotification() {
    const native = nativePlugin('LocalNotifications');
    try {
      if (native && native.schedule) {
        if (native.requestPermissions) {
          const perm = await native.requestPermissions();
          if (perm && perm.display && perm.display !== 'granted') { toast('Permesso notifiche negato'); await refreshNotificationPermission(); return false; }
        }
        await native.schedule({ notifications: [{ id: (Date.now() % 100000) + 77, title: 'Mia AI', body: 'Prova notifica: funziona.' }] });
      } else if (typeof Notification !== 'undefined') {
        const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
        if (perm !== 'granted') { toast('Permesso notifiche negato'); await refreshNotificationPermission(); return false; }
        new Notification('Mia AI', { body: 'Prova notifica: funziona.' });
      } else { toast('Notifiche non disponibili qui'); return false; }
      toast('Notifica di prova inviata');
      await refreshNotificationPermission();
      return true;
    } catch (_) { toast('Prova notifica non riuscita'); return false; }
  }
  function bindNotifications() {
    const prefs = notificationPrefs();
    const map = { notifyDone: 'done', notifyConfirm: 'confirm', notifyUpdates: 'updates' };
    Object.entries(map).forEach(([id, key]) => {
      const el = $('#' + id); if (!el || el.dataset.bound) return; el.dataset.bound = '1'; el.checked = prefs[key] !== false;
      el.addEventListener('change', async () => {
        prefs[key] = el.checked;
        settings.notifications = prefs.done !== false || prefs.confirm !== false;
        save(LS_SETTINGS, settings); updateSummaries();
        if (key === 'updates') {
          const U = nativePlugin('MiaUpdater'); const other = $('#updateAutoCheck');
          if (U && U.setAutoCheck) {
            try { const r = await U.setAutoCheck({ enabled: el.checked }); prefs.updates = !!r.autoCheck; el.checked = prefs.updates; if (other) other.checked = prefs.updates; save(LS_SETTINGS, settings); }
            catch (_) { prefs.updates = !el.checked; el.checked = prefs.updates; if (other) other.checked = prefs.updates; save(LS_SETTINGS, settings); toast('Non sono riuscita a cambiare l\'avviso aggiornamenti'); return; }
          } else if (other) other.checked = el.checked;
        }
        toast(el.checked ? 'Notifica accesa' : 'Notifica spenta');
      });
    });
    const allow = $('#notificationAllow');
    if (allow && !allow.dataset.bound) { allow.dataset.bound = '1'; allow.addEventListener('click', async () => {
      const native = nativePlugin('LocalNotifications');
      try {
        if (native && native.requestPermissions) await native.requestPermissions();
        else if (typeof Notification !== 'undefined') await Notification.requestPermission();
      } catch (_) {}
      await refreshNotificationPermission();
    }); }
    const test = $('#notificationTest');
    if (test && !test.dataset.bound) { test.dataset.bound = '1'; test.addEventListener('click', sendTestNotification); }
    refreshNotificationPermission();
  }

  /** Aggiornamenti automatici (solo app Android, plugin MiaUpdater): voce in
   * Sincronizzazione e dati, sotto la versione. Non tocca chat, chiavi o
   * backup; nella versione web resta disattivata con la spiegazione. */
  async function bindUpdater() {
    const btn = $('#checkUpdates');
    const chk = $('#updateAutoCheck');
    const notifyChk = $('#notifyUpdates');
    const hint = $('#updateHint');
    if (!btn || !chk || !hint) return;
    const U = nativePlugin('MiaUpdater');
    if (!U || !U.getState) {
      btn.disabled = true;
      chk.disabled = true;
      if (notifyChk) notifyChk.disabled = true;
      hint.textContent = "Aggiornamenti automatici: solo nell'app Android. Nella versione web ricarica la pagina per avere l'ultima versione.";
      return;
    }
    try {
      const s = await U.getState();
      chk.checked = s.autoCheck !== false;
      notificationPrefs().updates = chk.checked; if (notifyChk) notifyChk.checked = chk.checked; save(LS_SETTINGS, settings); updateSummaries();
      hint.textContent = 'Versione installata ' + s.versionName + ' (build ' + s.versionCode + '). '
        + 'Controllo automatico ogni 12 ore: avviso una volta per nuova versione, '
        + 'installazione solo con il tuo OK. Chat, chiavi, backup e modelli offline scaricati restano.';
    } catch (_) {
      btn.disabled = true;
      chk.disabled = true;
      if (notifyChk) notifyChk.disabled = true;
      hint.textContent = 'Aggiornamenti automatici non disponibili in questa versione.';
      return;
    }
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await U.checkNow();
      } catch (_) {
        toast('Controllo aggiornamenti non riuscito: riprova');
      } finally {
        btn.disabled = false;
      }
    });
    chk.addEventListener('change', async () => {
      try {
        const r = await U.setAutoCheck({ enabled: chk.checked });
        chk.checked = !!r.autoCheck;
        notificationPrefs().updates = chk.checked; if (notifyChk) notifyChk.checked = chk.checked; save(LS_SETTINGS, settings); updateSummaries();
        toast(chk.checked ? 'Avvisi aggiornamenti accesi' : 'Avvisi aggiornamenti spenti');
      } catch (_) {
        chk.checked = !chk.checked;
        notificationPrefs().updates = chk.checked; if (notifyChk) notifyChk.checked = chk.checked; save(LS_SETTINGS, settings); updateSummaries();
        toast('Non sono riuscita a cambiare l\'avviso aggiornamenti');
      }
    });
  }

  // ─── Modelli di ripiego (in ordine) ───────────────────────
  function renderFallbacks() {
    const ol = $('#fallbackList');
    if (!ol) return;
    ol.innerHTML = '';
    if (!settings.fallbacks.length) {
      const li = document.createElement('li');
      li.className = 'hint';
      li.textContent = 'Nessun modello di ripiego: se il modello scelto è occupato, Mia si ferma con un errore.';
      ol.appendChild(li);
    }
    settings.fallbacks.forEach((f, i) => {
      const li = document.createElement('li');
      li.className = 'fb-item';
      const name = document.createElement('span');
      name.className = 'fb-name';
      const preset = P.PRESETS[f.provider] || P.PRESETS.custom;
      name.textContent = i + 1 + '. ' + (preset.short || preset.label) + ' · ' + f.model + (isConfigured(f) ? '' : ' (manca la chiave)') + (i >= MAX_FALLBACKS ? ' (oltre il limite di ' + MAX_FALLBACKS + ': non usato)' : '');
      li.appendChild(name);
      [['up', '▲', 'Sposta su', i === 0], ['down', '▼', 'Sposta giù', i === settings.fallbacks.length - 1], ['del', '✕', 'Togli', false]].forEach(([k, t, label, off]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'fb-btn';
        b.dataset['fb' + k] = i;
        b.setAttribute('aria-label', label);
        b.textContent = t;
        b.disabled = off;
        li.appendChild(b);
      });
      ol.appendChild(li);
    });
    // suggerimenti per il campo «modello»: preferiti e modello scelto del provider selezionato
    const prov = $('#fbProvider').value;
    const dl = $('#fbModels');
    dl.innerHTML = '';
    const names = new Set(settings.favorites.filter((f) => f.provider === prov).map((f) => f.model));
    if (profile(prov).model) names.add(profile(prov).model);
    names.forEach((m) => {
      const o = document.createElement('option');
      o.value = m;
      dl.appendChild(o);
    });
  }

  function saveFallbacks() {
    save(LS_SETTINGS, settings);
    renderFallbacks();
  }

  function bindFallbacks() {
    const sel = $('#fbProvider');
    Object.entries(P.PRESETS).filter(([id]) => id !== 'offline').forEach(([id, p]) => {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = p.label;
      sel.appendChild(o);
    });
    sel.addEventListener('change', renderFallbacks);
    $('#fallbackList').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const L = settings.fallbacks;
      const k = ['fbup', 'fbdown', 'fbdel'].find((x) => b.dataset[x] !== undefined);
      if (!k) return;
      const i = Number(b.dataset[k]);
      if (k === 'fbdel') L.splice(i, 1);
      else {
        const j = k === 'fbup' ? i - 1 : i + 1;
        if (j < 0 || j >= L.length) return;
        [L[i], L[j]] = [L[j], L[i]];
      }
      saveFallbacks();
    });
    $('#fbAdd').addEventListener('click', () => {
      const provider = $('#fbProvider').value;
      const model = $('#fbModel').value.trim();
      if (!provider || !model) return toast('Scegli il provider e scrivi il nome del modello');
      if (settings.fallbacks.some((f) => f.provider === provider && f.model === model)) return toast('Questo modello è già nell\'elenco');
      settings.fallbacks.push({ provider, model });
      $('#fbModel').value = '';
      if (!isConfigured({ provider, model })) toast('Aggiunto, ma manca la chiave di questo provider: finché non la inserisci viene saltato');
      saveFallbacks();
    });
  }

  // ─── Cambio rapido modello ────────────────────────────────

  function openPicker(mode) {
    api.setPickerMode(mode || 'switch');
    $('#pickerTitle').textContent = api.getPickerMode() === 'retry' ? 'Rigenera la risposta con…' : 'Scegli il modello';
    const ul = $('#pickerList');
    ul.innerHTML = '';
    const p = profile();
    if (isConfigured()) addFavorite(settings.provider, p.model);
    if (!settings.favorites.length) {
      ul.innerHTML = '<li class="hint" style="padding:10px">Nessun modello: aggiungine uno da Impostazioni.</li>';
    }
    settings.favorites.forEach((f, i) => {
      const li = document.createElement('li');
      const active = f.provider === settings.provider && f.model === p.model;
      if (active) li.className = 'active';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pick';
      b.dataset.pick = i;
      const name = document.createElement('span');
      name.textContent = f.model;
      const prov = document.createElement('small');
      const preset = P.PRESETS[f.provider] || P.PRESETS.custom;
      prov.textContent = preset.label + (isConfigured(f) ? '' : ' · manca la chiave');
      b.append(name, prov);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'del-conv';
      del.dataset.unfav = i;
      del.setAttribute('aria-label', 'Rimuovi');
      del.textContent = '✕';
      li.append(b, del);
      if (active) {
        const ok = document.createElement('span');
        ok.className = 'check';
        ok.textContent = '✓';
        b.appendChild(ok);
      }
      ul.appendChild(li);
    });
    if (window.MiaOffline) { window.MiaOffline.refresh().then(() => window.MiaOffline.render()); window.MiaOffline.render(); }
    $('#picker').hidden = false;
  }

  function closePicker() {
    $('#picker').hidden = true;
  }

  function editMessage(index) {
    const c = current();
    if (!c || api.isBusy()) return;
    const msg = c.messages[index];
    if (!msg || msg.role !== 'user') return;
    $('#input').value = msg.content;
    api.setPending((msg.attachments || []).filter((a) => !a.dropped));
    renderPending();
    c.messages = c.messages.slice(0, index);
    c.updated = Date.now();
    persistConvs();
    renderMessages();
    autoGrow();
    $('#input').focus();
  }

  // ─── Drawer ───────────────────────────────────────────────
  function openDrawer() {
    renderConvList();
    $('#drawer').classList.add('open');
    $('#drawer').setAttribute('aria-hidden', 'false');
    $('#scrim').hidden = false;
  }
  function closeDrawer() {
    $('#drawer').classList.remove('open');
    $('#drawer').setAttribute('aria-hidden', 'true');
    $('#scrim').hidden = true;
  }

  // ─── Impostazioni ─────────────────────────────────────────
  function fillProviderFields() {
    const preset = P.PRESETS[$('#provider').value] || P.PRESETS.custom;
    const p = profile($('#provider').value);
    $('#baseUrl').value = p.baseUrl;
    $('#apiKey').value = p.apiKey;
    $('#model').value = p.model;
    $('#keyOptional').hidden = !!preset.needsKey;
    loadedModels = [];
    $('#modelBrowser').hidden = true;
    $('#modelsStatus').textContent = '';
    const hint = $('#providerHint');
    hint.textContent = '';
    if (preset.hint) {
      hint.textContent = preset.hint;
    } else if (preset.keyUrl) {
      hint.append('Chiave: ');
      const a = document.createElement('a');
      a.href = preset.keyUrl;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = preset.keyUrl.replace(/^https:\/\//, '');
      hint.appendChild(a);
    }
  }

  function openSettings() {
    closeDrawer();
    closePicker();
    $('#provider').value = settings.provider;
    fillProviderFields();
    $('#systemPrompt').value = settings.systemPrompt;
    $('#memory').value = settings.memory || '';
    if (personal) { personal.renderPersonalMemory(); personal.renderChatPresets(); if (personal.renderDocuments) personal.renderDocuments(); }
    $('#syncRepo').value = settings.syncRepo || '';
    $('#syncAuto').checked = !!settings.syncAuto;
    $('#temperature').value = settings.temperature;
    $('#tempValue').textContent = Number(settings.temperature).toFixed(1);
    $('#theme').value = settings.theme;
    $('#autoFallback').checked = settings.autoFallback !== false;
    $('#agentEnabled').checked = !!settings.agentEnabled;
    $('#toolPreset').value = settings.toolPreset || 'tutti';
    $('#autoReview').checked = !!settings.autoReview;
    if ($('#roleMode')) $('#roleMode').checked = !!settings.roleMode;
    $('#agentFields').hidden = !settings.agentEnabled;
    $('#imageModel').value = settings.imageModel || '';
    $('#imageProvider').value = settings.imageProvider || 'auto';
    $('#githubScope').checked = settings.githubScope !== false;
    $('#githubUseBranch').checked = settings.githubUseBranch !== false;
    $('#githubReadFirst').checked = settings.githubReadFirst !== false;
    $('#keepAwake').checked = settings.keepAwake !== false;
    updateSummaries();
    $('#showSpeed').checked = settings.showSpeed !== false;
    $('#githubNewChatRepo').checked = !!settings.githubNewChatRepo;
    renderSpeedStats();
    renderErrorLog();
    renderLessons();
    renderStatus();
    $('#autoResume').checked = settings.autoResume !== false;
    { const np = notificationPrefs(); if ($('#notifyDone')) $('#notifyDone').checked = np.done !== false; if ($('#notifyConfirm')) $('#notifyConfirm').checked = np.confirm !== false; if ($('#notifyUpdates')) $('#notifyUpdates').checked = np.updates !== false; refreshNotificationPermission(); }
    renderFallbacks();
    $('#githubWorkBranch').value = settings.githubWorkBranch || 'mia-lavoro';
    $('#nvidiaImageModel').value = settings.nvidiaImageModel || 'flux.1-schnell';
    $('#searchProvider').value = settings.searchProvider == null ? 'gemini' : settings.searchProvider;
    syncSearchFields();
    $('#searchKey').value = settings.searchKey || '';
    $('#preferMcpWeb').checked = settings.preferMcpWeb !== false;
    $('#maxSteps').value = settings.maxSteps || 15;
    renderMcpList();
    const gt = $('#githubToken');
    if (gt) gt.value = settings.githubToken || '';
    const sel = $('#ghRepo');
    if (sel && settings.githubRepo) {
      if (![...sel.options].some((o) => o.value === settings.githubRepo)) {
        const o = document.createElement('option');
        o.value = settings.githubRepo;
        o.textContent = settings.githubRepo;
        sel.appendChild(o);
      }
      sel.value = settings.githubRepo;
    }
    $('#settings').hidden = false;
    document.body.classList.add('sheet-open');
  }

  function saveProviderFields() {
    const pr = $('#provider').value;
    settings.provider = pr;
    settings.profiles[pr] = {
      baseUrl: $('#baseUrl').value.trim(),
      apiKey: $('#apiKey').value.trim(),
      model: $('#model').value.trim()
    };
  }

  function closeSettings() {
    saveProviderFields();
    settings.systemPrompt = $('#systemPrompt').value;
    if ($('#memory').value.slice(0, 4000) !== (settings.memory || '')) settings.memoryUpdated = Date.now();
    settings.memory = $('#memory').value.slice(0, 4000);
    settings.syncRepo = $('#syncRepo').value.trim();
    settings.syncAuto = $('#syncAuto').checked;
    settings.temperature = Number($('#temperature').value);
    settings.theme = $('#theme').value;
    settings.autoFallback = $('#autoFallback').checked;
    settings.agentEnabled = $('#agentEnabled').checked;
    settings.toolPreset = $('#toolPreset').value;
    settings.autoReview = $('#autoReview').checked;
    if ($('#roleMode')) settings.roleMode = $('#roleMode').checked;
    settings.imageModel = $('#imageModel').value.trim() || DEFAULT_SETTINGS.imageModel;
    settings.imageProvider = $('#imageProvider').value || 'auto';
    settings.githubScope = $('#githubScope').checked;
    settings.githubUseBranch = $('#githubUseBranch').checked;
    settings.githubReadFirst = $('#githubReadFirst').checked;
    settings.keepAwake = $('#keepAwake').checked;
    const speedWas = settings.showSpeed !== false;
    settings.showSpeed = $('#showSpeed').checked;
    settings.githubNewChatRepo = $('#githubNewChatRepo').checked;
    if (speedWas !== settings.showSpeed) setTimeout(renderMessages, 0); // l'etichetta sotto i messaggi cambia subito
    settings.autoResume = $('#autoResume').checked;
    { const np = notificationPrefs(); if ($('#notifyDone')) np.done = $('#notifyDone').checked; if ($('#notifyConfirm')) np.confirm = $('#notifyConfirm').checked; if ($('#notifyUpdates')) np.updates = $('#notifyUpdates').checked; settings.notifications = np.done !== false || np.confirm !== false; }
    settings.githubWorkBranch = $('#githubWorkBranch').value.trim() || 'mia-lavoro';
    settings.nvidiaImageModel = $('#nvidiaImageModel').value || 'flux.1-schnell';
    settings.searchProvider = $('#searchProvider').value;
    settings.searchKey = $('#searchKey').value.trim();
    settings.preferMcpWeb = $('#preferMcpWeb').checked;
    settings.maxSteps = Math.min(100, Math.max(3, Math.floor(Number($('#maxSteps').value)) || 15));
    const gt = $('#githubToken');
    if (gt) settings.githubToken = gt.value.trim();
    const sel = $('#ghRepo');
    if (sel && sel.value) {
      settings.githubRepo = sel.value;
      rememberRepo(sel.value);
    }
    if (isConfigured()) addFavorite(settings.provider, profile().model);
    save(LS_SETTINGS, settings);
    if (settings.provider === 'huggingface' && profile().apiKey && !/^hf_/.test(profile().apiKey)) toast('Il token Hugging Face di solito inizia con «hf_»: controlla di averlo copiato per intero.');
    applyTheme();
    updateHeader();
    $('#settings').hidden = true;
    document.body.classList.remove('sheet-open');
  }

  /** La chiave della ricerca serve solo per Tavily, Serper ed Exa (Google usa la chiave Gemini, DuckDuckGo nessuna). */
  function syncSearchFields() {
    const needsKey = ['tavily', 'serper', 'exa'].includes($('#searchProvider').value);
    $('#searchKeyField').hidden = !needsKey;
  }

  // ─── Connettori MCP (impostazioni) ───────────────────────
  function renderMcpList() {
    const box = $('#mcpList');
    box.innerHTML = '';
    settings.mcpServers.forEach((srv, i) => {
      const card = document.createElement('div');
      card.className = 'mcp-server';
      const field = (ph, type, key) => {
        const inp = document.createElement('input');
        inp.type = type;
        inp.placeholder = ph;
        inp.value = srv[key] || '';
        inp.spellcheck = false;
        inp.autocapitalize = 'off';
        inp.addEventListener('input', () => {
          srv[key] = inp.value.trim();
          Mcp.forget(srv.id); // cambiati indirizzo/token: si riconnette alla prossima richiesta
        });
        return inp;
      };
      const en = document.createElement('label');
      en.className = 'toggle';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = srv.enabled !== false;
      cb.addEventListener('change', () => (srv.enabled = cb.checked));
      en.append(cb, document.createTextNode(' Attivo'));
      const status = document.createElement('p');
      status.className = 'mcp-status';
      const toolsBox = document.createElement('div');
      const test = document.createElement('button');
      test.type = 'button';
      test.className = 'btn small';
      test.textContent = 'Prova';
      test.addEventListener('click', async () => {
        status.className = 'mcp-status';
        status.textContent = 'Connessione…';
        toolsBox.innerHTML = '';
        try {
          Mcp.forget(srv.id);
          const r = await Mcp.connect(srv);
          status.className = 'mcp-status ok';
          status.textContent = '✓ Connesso' + (r.info && r.info.name ? ' a ' + r.info.name : '') + ': ' + r.tools.length + ' strumenti.' + (r.tools.length > 25 ? ' Sono molti: disattiva quelli che non servono.' : '');
          const det = document.createElement('details');
          det.innerHTML = '<summary>Strumenti disponibili</summary>';
          r.tools.forEach((t) => {
            const l = document.createElement('label');
            const c = document.createElement('input');
            c.type = 'checkbox';
            c.checked = !(srv.disabled || []).includes(t.name);
            c.addEventListener('change', () => {
              const set = new Set(srv.disabled || []);
              c.checked ? set.delete(t.name) : set.add(t.name);
              srv.disabled = Array.from(set);
            });
            const sp = document.createElement('span');
            sp.textContent = t.name + (t.annotations && t.annotations.readOnlyHint ? ' (sola lettura)' : '');
            l.append(c, sp);
            det.appendChild(l);
          });
          toolsBox.appendChild(det);
        } catch (e) {
          status.className = 'mcp-status err';
          status.textContent = '✗ ' + ((e && e.message) || e) + (/fetch|network/i.test(String((e && e.message) || e)) ? ' (se sei nel browser, il server potrebbe non accettare richieste CORS)' : '');
        }
      });
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'btn small danger-btn';
      rm.textContent = 'Rimuovi';
      rm.addEventListener('click', () => {
        Tools.clearMcp(srv.id);
        Mcp.forget(srv.id);
        settings.mcpServers.splice(i, 1);
        renderMcpList();
      });
      const row = document.createElement('div');
      row.className = 'row';
      row.append(en, test, rm);
      card.append(field('Nome (es. Notion)', 'text', 'name'), field('https://…/mcp', 'url', 'url'), field('Token di accesso (facoltativo)', 'password', 'token'), row, status, toolsBox);
      box.appendChild(card);
    });
  }

  let loadedModels = [];

  function renderModelResults() {
    const ul = $('#modelResults');
    const q = $('#modelSearch').value.trim().toLowerCase();
    const onlyFree = $('#onlyFree').checked;
    const current = $('#model').value.trim();
    const list = loadedModels.filter(
      (m) => (!onlyFree || m.free === true) && (!q || (m.id + ' ' + m.name).toLowerCase().includes(q))
    );
    ul.innerHTML = '';
    if (!list.length) {
      ul.innerHTML = '<li class="hint" style="padding:10px">Nessun modello corrisponde.</li>';
      return;
    }
    list.slice(0, 300).forEach((m) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.model = m.id;
      if (m.id === current) b.className = 'selected';
      const title = document.createElement('span');
      title.textContent = m.name || m.id;
      const id = document.createElement('small');
      id.textContent = m.name ? m.id : '';
      const tags = document.createElement('span');
      tags.className = 'tags';
      if (m.free === true) tags.innerHTML += '<i class="tag free">gratis</i>';
      if (m.vision === true) tags.innerHTML += '<i class="tag">🖼 immagini</i>';
      b.append(title, id, tags);
      li.appendChild(b);
      ul.appendChild(li);
    });
  }

  async function loadModels() {
    saveProviderFields();
    const status = $('#modelsStatus');
    status.textContent = 'Caricamento…';
    try {
      const cfg = Object.assign({ provider: settings.provider }, profile());
      loadedModels = await P.listModels(cfg);
      const nFree = loadedModels.filter((m) => m.free === true).length;
      status.textContent = loadedModels.length
        ? loadedModels.length +
          ' modelli per chattare' +
          (nFree ? ', di cui ' + nFree + ' gratuiti' : '') +
          '. Tocca un modello per sceglierlo.'
        : 'Nessun modello restituito dal server.';
      $('#onlyFree').checked = nFree > 0;
      $('#onlyFree').parentElement.hidden = nFree === 0;
      $('#modelSearch').value = '';
      $('#modelBrowser').hidden = !loadedModels.length;
      renderModelResults();
    } catch (e) {
      status.textContent = P.friendlyError(e, (P.PRESETS[settings.provider] || {}).label);
    }
  }

  async function exportChats() {
    if (!api.getConversations().length) return toast('Nessuna chat da esportare');
    const payload = { app: 'mia-ai', version: 1, exported: new Date().toISOString(), conversations: api.getConversations(), personalMemory: global.MiaPersonal ? global.MiaPersonal.normalizePersonalMemory(settings.personalMemory) : undefined, chatPresets: global.MiaPersonal ? global.MiaPersonal.normalizeChatPresets(settings.chatPresets) : undefined, documents: global.MiaPersonal ? global.MiaPersonal.normalizeDocuments(settings.documents) : undefined };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const name = 'mia-ai-chat-' + new Date().toISOString().slice(0, 10) + '.json';
    try {
      // su Android apre il pannello «Condividi» (da lì: Salva su Drive); nel browser scarica il file
      const how = await Files.shareBlob(blob, name, 'application/json');
      if (how === 'downloaded') toast('File scaricato: caricalo su Drive per portarlo su un altro dispositivo');
    } catch (e) {
      toast((e && e.message) || 'Esportazione non riuscita');
    }
  }

  const finiteNum = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

  /** Ripulisce una conversazione letta da un file: tiene solo i campi noti e scarta il resto. */
  function cleanConversation(c) {
    if (!c || typeof c !== 'object' || !Array.isArray(c.messages)) return null;
    const out = {
      id: str(c.id, 64) || uid(),
      title: str(c.title, 120),
      created: finiteNum(c.created) || Date.now(),
      updated: finiteNum(c.updated) || finiteNum(c.created) || Date.now(),
      messages: []
    };
    if (c.workMemory && typeof c.workMemory === 'object') {
      const arr = (a) => (Array.isArray(a) ? a.slice(0, 20).map((x) => str(x, 300)) : []);
      out.workMemory = { goal: str(c.workMemory.goal, 300), facts: arr(c.workMemory.facts), decisions: arr(c.workMemory.decisions), next: arr(c.workMemory.next), updated: finiteNum(c.workMemory.updated) };
    }
    if (c.recipe && global.MiaPersonal && global.MiaPersonal.recipeById(c.recipe)) out.recipe = c.recipe; // ricetta di lavoro della chat
    if (['tutti', 'lettura', 'github', 'file'].includes(c.toolPreset)) out.toolPreset = c.toolPreset; // preset strumenti solo per questa chat
    if (c.preset && typeof c.preset === 'object') out.preset = { name: str(c.preset.name, 60), instructions: str(c.preset.instructions, 2000) }; // personaggio della chat (snapshot)
    if (c.roleState && typeof c.roleState === 'object' && ['piano', 'esecuzione', 'revisione', 'fatto'].includes(c.roleState.phase))
      out.roleState = { phase: c.roleState.phase, approved: !!c.roleState.approved, task: finiteNum(c.roleState.task), approvedAt: finiteNum(c.roleState.approvedAt), rejectedAt: finiteNum(c.roleState.rejectedAt), updated: finiteNum(c.roleState.updated) }; // lavoro a ruoli della chat
    if (Array.isArray(c.checkpoints))
      out.checkpoints = c.checkpoints.slice(-30).filter((x) => x && typeof x === 'object').map((x) => ({
        at: finiteNum(x.at), kind: str(x.kind, 40), step: str(x.step, 200), task: finiteNum(x.task), msgIndex: finiteNum(x.msgIndex), phase: str(x.phase, 20),
        files: Array.isArray(x.files) ? x.files.slice(0, 30).map((f) => str(f, 400)) : [],
        criteria: Array.isArray(x.criteria) ? x.criteria.slice(0, 20).filter((y) => y && typeof y === 'object').map((y) => ({ text: str(y.text, 300), verify: str(y.verify, 30), verificata: !!y.verificata })) : [],
        workMemory: x.workMemory && typeof x.workMemory === 'object'
          ? { goal: str(x.workMemory.goal, 300), facts: (Array.isArray(x.workMemory.facts) ? x.workMemory.facts : []).slice(0, 20).map((y) => str(y, 300)), decisions: (Array.isArray(x.workMemory.decisions) ? x.workMemory.decisions : []).slice(0, 20).map((y) => str(y, 300)), next: (Array.isArray(x.workMemory.next) ? x.workMemory.next : []).slice(0, 20).map((y) => str(y, 300)), updated: finiteNum(x.workMemory.updated) }
          : null
      })); // checkpoint del lavoro (ultimi 30)
    if (c.pinned) out.pinned = true; // chat fissata in alto
    if (c.archived) out.archived = true; // chat archiviata (fuori dall'elenco normale, non cancellata)
    if (typeof c.repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(c.repo)) out.repo = c.repo; // il repository della chat
    for (const m of c.messages.slice(0, 2000)) {
      if (!m || typeof m !== 'object' || !['user', 'assistant', 'tool'].includes(m.role)) continue;
      if (m.role === 'assistant' && /^(Carico .+ (sul telefono|nella memoria) e genero la risposta|Genero la risposta con .+ già avviato in memoria)/.test(String(m.content || ''))) continue; // indicatore transitorio, mai in backup/sync/import
      const n = { role: m.role, content: str(m.content, 300000) };
      if (m.error) n.error = true;
      if (m.appGate) n.appGate = true;
      if (m.taskCostText) n.taskCostText = str(m.taskCostText, 160); // riga costo del compito // messaggio del cancello di verifica, non una richiesta dell'utente
      if (m.model) n.model = str(m.model, 120);
      if (m.usage && typeof m.usage === 'object') n.usage = { key: str(m.usage.key, 120), in: finiteNum(m.usage.in), out: finiteNum(m.usage.out), est: !!m.usage.est };
      if (m.context) n.context = str(m.context, 20000);
      if (typeof m.imageUrl === 'string' && /^https:\/\//i.test(m.imageUrl)) n.imageUrl = m.imageUrl.slice(0, 2000);
      if (Array.isArray(m.attachments)) {
        n.attachments = m.attachments
          .filter((a) => a && ['image', 'pdf', 'text'].includes(a.kind) && typeof a.name === 'string')
          .slice(0, 12)
          .map((a) => {
            const x = { kind: a.kind, name: str(a.name, 200), mime: str(a.mime, 100) };
            if (typeof a.data === 'string') x.data = a.data;
            if (typeof a.thumb === 'string') x.thumb = a.thumb;
            if (typeof a.text === 'string') x.text = str(a.text, 300000);
            if (a.ocr) x.ocr = true;
            if (finiteNum(a.pages)) x.pages = a.pages;
            if (a.dropped) x.dropped = true;
            return x;
          });
      }
      if (m.role === 'assistant' && Array.isArray(m.toolCalls)) {
        n.toolCalls = m.toolCalls
          .filter((t) => t && typeof t.id === 'string' && typeof t.name === 'string')
          .slice(0, 20)
          .map((t) => {
            const x = { id: str(t.id, 80), name: str(t.name, 80), args: t.args && typeof t.args === 'object' && !Array.isArray(t.args) ? t.args : {} };
            if (typeof t.sig === 'string') x.sig = t.sig;
            return x;
          });
      }
      if (m.role === 'tool') {
        Object.assign(n, { toolCallId: str(m.toolCallId, 80), name: str(m.name, 80), title: str(m.title, 300), preview: str(m.preview, 2000), ok: m.ok !== false, denied: !!m.denied });
        if (Array.isArray(m.commits))
          n.commits = m.commits.slice(0, 50).filter((x) => x && typeof x === 'object').map((x) => ({ base: str(x.base, 200), path: str(x.path, 400), branch: str(x.branch, 120), oldSha: x.oldSha ? str(x.oldSha, 64) : null, newSha: x.newSha ? str(x.newSha, 64) : null, commit: str(x.commit, 64), deleted: !!x.deleted }));
        if (m.undone) n.undone = true;
        // i file creati dagli strumenti restano sul dispositivo d'origine: non si trasferiscono
      }
      out.messages.push(n);
    }
    // coppie richiesta/risultato degli strumenti: se mancano dei pezzi, togli quelli orfani (altrimenti i modelli rifiutano la cronologia)
    const resultIds = new Set(out.messages.filter((m) => m.role === 'tool').map((m) => m.toolCallId));
    out.messages.forEach((m) => {
      if (m.toolCalls && !m.toolCalls.every((t) => resultIds.has(t.id))) delete m.toolCalls;
    });
    const callIds = new Set();
    out.messages.forEach((m) => (m.toolCalls || []).forEach((t) => callIds.add(t.id)));
    out.messages = out.messages.filter((m) => m.role !== 'tool' || callIds.has(m.toolCallId));
    return out.messages.length ? out : null;
  }

  /** Legge un file esportato da Mia e unisce le chat a quelle presenti (vince la più recente). */
  async function importChats(file) {
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) return toast('File troppo grande (massimo 50 MB)');
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch (_) {
      return toast('Il file non è valido: scegli un\'esportazione di Mia (.json)');
    }
    const list = Array.isArray(data) ? data : data && Array.isArray(data.conversations) ? data.conversations : null;
    if (!list) return toast('Il file non contiene chat di Mia');
    const cleaned = list.slice(0, 2000).map(cleanConversation).filter(Boolean);
    // memoria a blocchi esportata: si unisce senza doppioni, non sostituisce quella presente
    if (data && data.personalMemory && global.MiaPersonal) {
      const incoming = global.MiaPersonal.normalizePersonalMemory(data.personalMemory);
      const mine = global.MiaPersonal.normalizePersonalMemory(settings.personalMemory);
      global.MiaPersonal.BLOCKS.forEach(([k]) => incoming[k].forEach((t) => { if (!mine[k].some((x) => x.toLowerCase() === t.toLowerCase())) mine[k].push(t); }));
      settings.personalMemory = global.MiaPersonal.normalizePersonalMemory(mine);
      save(LS_SETTINGS, settings);
    }
    // personaggi esportati: si uniscono per nome, senza sostituire quelli presenti
    if (data && Array.isArray(data.chatPresets) && global.MiaPersonal) {
      const mine = global.MiaPersonal.normalizeChatPresets(settings.chatPresets);
      global.MiaPersonal.normalizeChatPresets(data.chatPresets).forEach((p) => { if (!mine.some((x) => x.name.toLowerCase() === p.name.toLowerCase())) mine.push(p); });
      settings.chatPresets = global.MiaPersonal.normalizeChatPresets(mine);
      save(LS_SETTINGS, settings);
    }
    // documenti esportati: si uniscono per titolo+fonte, rispettando i limiti della libreria
    if (data && Array.isArray(data.documents) && global.MiaPersonal) {
      const mine = global.MiaPersonal.normalizeDocuments(settings.documents);
      global.MiaPersonal.normalizeDocuments(data.documents).forEach((d) => { if (!mine.some((x) => x.title.toLowerCase() === d.title.toLowerCase() && x.source === d.source)) mine.push(d); });
      settings.documents = global.MiaPersonal.normalizeDocuments(mine);
      save(LS_SETTINGS, settings);
    }
    if (!cleaned.length) return toast('Nessuna chat trovata nel file');
    const byId = new Map(api.getConversations().map((c) => [c.id, c]));
    let added = 0;
    let updated = 0;
    let kept = 0;
    cleaned.forEach((c) => {
      const ex = byId.get(c.id);
      if (!ex) {
        api.getConversations().push(c);
        byId.set(c.id, c);
        added++;
      } else if (c.updated > ex.updated) {
        Object.assign(ex, c);
        updated++;
      } else kept++;
    });
    persistConvs();
    renderConvList();
    renderMessages();
    toast(
      'Importate ' + added + ' chat nuove' + (updated ? ', ' + updated + ' aggiornate' : '') + (kept ? ', ' + kept + ' già presenti più recenti' : '')
    );
  }

  // ─── Backup completo cifrato (chat, impostazioni, chiavi) ───
  const BACKUP_ITER = 600000;
  const b64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(String(s || '')), (c) => c.charCodeAt(0));
  async function backupKey(password, salt, iter) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  function backupPassword() {
    const el = $('#backupPassword');
    const pw = el ? el.value : '';
    if (!pw || pw.length < 8) { toast('Scegli una password di almeno 8 caratteri per il backup'); return null; }
    return pw;
  }
  async function exportBackup() {
    const pw = backupPassword();
    if (!pw) return;
    if (!window.crypto || !crypto.subtle) return toast('Cifratura non disponibile in questo ambiente');
    try {
      let notes = null;
      try { notes = JSON.parse(localStorage.getItem('miaai_v1_notes') || 'null'); } catch (_) {}
      const payload = {
        app: 'mia-ai', kind: 'backup', version: 1, exported: new Date().toISOString(),
        settings: JSON.parse(JSON.stringify(settings)),
        conversations: api.getConversations(), currentId: api.getCurrentId(), notes
      };
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await backupKey(pw, salt, BACKUP_ITER);
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
      const file = { app: 'mia-ai-backup', version: 1, kdf: 'PBKDF2-SHA256', iter: BACKUP_ITER, salt: b64(salt), iv: b64(iv), data: b64(data) };
      const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
      const name = 'mia-ai-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      const how = await Files.shareBlob(blob, name, 'application/json');
      toast(how === 'downloaded' ? 'Backup cifrato scaricato: conservalo con la password' : 'Backup cifrato pronto');
    } catch (e) {
      toast('Backup non riuscito: ' + ((e && e.message) || e));
    }
  }
  async function importBackup(file) {
    if (!file) return;
    const pw = backupPassword();
    if (!pw) return;
    if (file.size > 100 * 1024 * 1024) return toast('File troppo grande (massimo 100 MB)');
    let payload;
    try {
      const f = JSON.parse(await file.text());
      if (!f || f.app !== 'mia-ai-backup' || f.version !== 1) return toast('Il file non è un backup di Mia');
      const key = await backupKey(pw, unb64(f.salt), Math.min(2000000, Math.max(100000, Number(f.iter) || BACKUP_ITER)));
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv) }, key, unb64(f.data));
      payload = JSON.parse(new TextDecoder().decode(plain));
    } catch (_) {
      return toast('Password sbagliata o file danneggiato: backup non ripristinato');
    }
    if (!payload || payload.app !== 'mia-ai' || !Array.isArray(payload.conversations))
      return toast('Il backup non contiene dati di Mia');
    const cleaned = payload.conversations.slice(0, 2000).map(cleanConversation).filter(Boolean);
    const replace = confirm('Ripristinare il backup SOSTITUENDO chat, impostazioni e chiavi attuali?\n\nOK = sostituisci tutto\nAnnulla = unisci solo le chat (impostazioni e chiavi restano quelle attuali)');
    if (replace) {
      if (payload.settings && typeof payload.settings === 'object') {
        Object.keys(settings).forEach((k) => delete settings[k]);
        Object.assign(settings, JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), payload.settings);
        save(LS_SETTINGS, settings);
      }
      api.setConversations(cleaned);
      api.setCurrentId(cleaned.some((c) => c.id === payload.currentId) ? payload.currentId : null);
      if (payload.notes) { try { localStorage.setItem('miaai_v1_notes', JSON.stringify(payload.notes)); } catch (_) {} }
      persistConvs();
      applyTheme(); updateHeader(); fillProviderFields(); renderFallbacks(); renderMcpList(); renderErrorLog(); renderLessons();
      renderConvList(); renderMessages();
      toast('Backup ripristinato: chat, impostazioni e chiavi sostituite');
    } else {
      const byId = new Map(api.getConversations().map((c) => [c.id, c]));
      let added = 0;
      cleaned.forEach((c) => {
        const ex = byId.get(c.id);
        if (!ex) { api.getConversations().push(c); added++; }
        else if (c.updated > ex.updated) Object.assign(ex, c);
      });
      persistConvs(); renderConvList(); renderMessages();
      toast('Backup unito: ' + added + ' chat nuove, impostazioni invariate');
    }
  }

  // ─── Registro errori dell'agente e lezioni proposte ───────
  function renderErrorLog() {
    const ul = $('#errorLog');
    if (!ul) return;
    ul.innerHTML = '';
    const log = Array.isArray(settings.errorLog) ? settings.errorLog : [];
    if (!log.length) {
      const li = document.createElement('li');
      li.textContent = 'Nessun errore registrato.';
      ul.appendChild(li);
      return;
    }
    log.slice(0, 10).forEach((e, i) => {
      const li = document.createElement('li');
      li.textContent = e.count + '× ' + e.tool + ' — ' + e.error;
      if (e.count >= 2) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn ghost';
        b.dataset.lessonApprove = i;
        b.textContent = lessonApproved(e) ? '✓ Lezione approvata' : 'Approva lezione';
        b.disabled = lessonApproved(e);
        li.appendChild(b);
      }
      ul.appendChild(li);
    });
  }
  /** Prepara una lezione dagli errori più frequenti: la approva l'utente, non entra da sola in MIA.md. */
  async function proposeLesson() {
    const log = (Array.isArray(settings.errorLog) ? settings.errorLog : []).filter((e) => e.count >= 2);
    if (!log.length) return toast('Nessun errore ripetuto: niente lezione da proporre per ora');
    const lines = log.slice(0, 5).map((e) => '- Con ' + e.tool + ' è successo ' + e.count + ' volte: «' + e.error + '». Prima di riprovare, controlla la causa e cambia strada.');
    const text = 'Lezioni dagli errori di Mia (da approvare prima di aggiungerle a MIA.md):\n' + lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast('Lezione copiata: incollala in chat e chiedi a Mia di aggiungerla a MIA.md');
    } catch (_) {
      await Files.shareBlob(new Blob([text], { type: 'text/plain' }), 'lezione-mia.txt', 'text/plain');
    }
  }
  function clearErrorLog() {
    settings.errorLog = [];
    save(LS_SETTINGS, settings);
    renderErrorLog();
    toast('Registro errori svuotato');
  }

  // ─── Lezioni approvate dall'utente (per repository) ──────
  // Nascono dal registro errori SOLO con l'approvazione dell'utente:
  // settings.lessons = { 'owner/repo': [{text, tool, created}], '': [globali] }.
  // agentPrompt (app-agent.js) le inietta come regole approvate.
  const lessonText = (e) => 'Con ' + e.tool + ' è successo ' + e.count + ' volte: «' + e.error + '». Prima di riprovare, controlla la causa e cambia strada.';
  function lessonsMap() {
    if (!settings.lessons || typeof settings.lessons !== 'object' || Array.isArray(settings.lessons)) settings.lessons = {};
    return settings.lessons;
  }
  function lessonApproved(e) {
    const repo = (chatRepo && chatRepo()) || '';
    return (lessonsMap()[repo] || []).some((l) => l && l.text === lessonText(e));
  }
  function approveLesson(i) {
    const e = (Array.isArray(settings.errorLog) ? settings.errorLog : [])[i];
    if (!e || e.count < 2) return;
    const repo = (chatRepo && chatRepo()) || '';
    const list = lessonsMap()[repo] || (lessonsMap()[repo] = []);
    const text = lessonText(e);
    if (!list.some((l) => l && l.text === text)) {
      list.push({ text, tool: e.tool, created: Date.now() });
      if (list.length > 50) list.splice(0, list.length - 50);
      save(LS_SETTINGS, settings);
    }
    renderErrorLog();
    renderLessons();
    toast(repo ? 'Lezione approvata per ' + repo + ': Mia la seguirà in quel repository' : 'Lezione approvata per tutti i repository');
  }
  function deleteLesson(repo, i) {
    const list = lessonsMap()[repo || ''];
    if (!Array.isArray(list) || !list[i]) return;
    list.splice(i, 1);
    if (!list.length) delete lessonsMap()[repo || ''];
    save(LS_SETTINGS, settings);
    renderErrorLog();
    renderLessons();
    toast('Lezione cancellata');
  }
  function renderLessons() {
    const ul = $('#lessonsList');
    if (!ul) return;
    ul.innerHTML = '';
    const entries = Object.entries(lessonsMap()).filter(([, l]) => Array.isArray(l) && l.length);
    if (!entries.length) {
      const li = document.createElement('li');
      li.textContent = 'Nessuna lezione approvata: compaiono qui quando approvi una lezione dal registro errori qui sopra.';
      ul.appendChild(li);
      return;
    }
    entries.forEach(([repo, list]) => {
      list.forEach((l, i) => {
        const li = document.createElement('li');
        li.textContent = (repo || 'Tutti i repository') + ' — ' + (l && l.text ? l.text : '');
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn ghost';
        b.dataset.lessonDel = i;
        b.dataset.lessonRepo = repo;
        b.setAttribute('aria-label', 'Cancella lezione');
        b.textContent = 'Cancella';
        li.appendChild(b);
        ul.appendChild(li);
      });
    });
  }


  /** Sezione «Stato»: tutto in un posto, riusando i dati già raccolti. */
  function renderStatus() {
    const ul = $('#statusList');
    if (!ul) return;
    ul.innerHTML = '';
    const row = (txt) => { const li = document.createElement('li'); li.textContent = txt; ul.appendChild(li); };
    const ver = ($('#appVersion') && $('#appVersion').textContent) || '';
    row(ver || 'Versione: vedi in fondo a Sincronizzazione e dati');
    const withKey = Object.keys(P.PRESETS).filter((id) => { const pr = profile(id); return pr && pr.apiKey; });
    row('Chiavi inserite: ' + (withKey.length ? withKey.map((id) => (P.PRESETS[id].short || P.PRESETS[id].label)).join(', ') : 'nessuna'));
    const paused = pausedModels ? pausedModels() : [];
    row(paused.length
      ? 'Modelli in pausa (limite raggiunto): ' + paused.map((m) => m.key.replace('|', ' · ') + ' fino alle ' + new Date(m.until).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })).join('; ')
      : 'Nessun modello in pausa');
    const errs = settings.errorLog || [];
    row(errs.length
      ? 'Registro errori: ' + errs.reduce((a, e) => a + (e.count || 1), 0) + ' errori (' + errs.length + ' tipi)'
      : 'Registro errori: vuoto');
    const month = new Date().toISOString().slice(0, 7);
    const usage = (settings.usageStats && settings.usageStats[month]) || {};
    let req = 0, tokIn = 0, tokOut = 0;
    Object.values(usage).forEach((u) => { req += u.n || 0; tokIn += u.in || 0; tokOut += u.out || 0; });
    row('Consumo di ' + month + ': ' + req + ' richieste, ' + tokIn + ' token in entrata, ' + tokOut + ' in uscita');
    const cur = current();
    const rs = cur && cur.roleState;
    row('Lavoro a ruoli: ' + (settings.roleMode ? 'attivo' : 'spento') +
      (rs ? ' · chat corrente: fase «' + rs.phase + '», piano ' + (rs.approved ? 'approvato' : 'non approvato') : ''));
    const libDocs = global.MiaPersonal ? global.MiaPersonal.normalizeDocuments(settings.documents) : [];
    row('Documenti interrogabili: ' + libDocs.length + (libDocs.length ? ' (' + global.MiaPersonal.documentsTotal(libDocs) + ' caratteri)' : ''));
    const cps = cur && Array.isArray(cur.checkpoints) ? cur.checkpoints : [];
    const lastCp = cps[cps.length - 1];
    row(lastCp
      ? 'Checkpoint chat corrente: ' + cps.length + ', ultimo «' + lastCp.kind + '» — ' + lastCp.step +
        (lastCp.files && lastCp.files.length ? ' (file: ' + lastCp.files.join(', ') + ')' : '') +
        ' alle ' + new Date(lastCp.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
      : 'Checkpoint chat corrente: nessuno');
  }

  // ─── Salute di chiavi e modelli ───────────────────────────
  /** Prova le chiavi configurate con l'elenco modelli (nessun messaggio, nessun credito di chat). */
  async function testKeys() {
    saveProviderFields();
    const ul = $('#keyHealth');
    const btn = $('#testKeys');
    if (!ul || !btn) return;
    ul.innerHTML = '';
    btn.disabled = true;
    const rows = [];
    Object.keys(P.PRESETS).forEach((id) => {
      const preset = P.PRESETS[id];
      const prof = profile(id);
      if (preset.needsKey && !prof.apiKey) return;
      if (id === 'custom' && !prof.apiKey) return; // personalizzato: solo se l'utente ha messo una chiave
      const li = document.createElement('li');
      li.textContent = '⏳ ' + preset.label + ' — prova in corso…';
      ul.appendChild(li);
      rows.push({ id, preset, prof, li });
    });
    if (!rows.length) {
      const li = document.createElement('li');
      li.textContent = 'Nessuna chiave inserita: aggiungi almeno una chiave API qui sopra.';
      ul.appendChild(li);
      btn.disabled = false;
      return;
    }
    for (const r of rows) {
      try {
        const models = await P.listModels(Object.assign({ provider: r.id }, r.prof));
        const chosen = r.prof.model;
        const has = chosen && models.some((m) => m.id === chosen);
        r.li.textContent = '✅ ' + r.preset.label + ' — chiave ok, ' + models.length + ' modelli' +
          (chosen ? (has ? ', «' + chosen + '» presente' : ', ⚠️ «' + chosen + '» NON nell\'elenco') : ', nessun modello scelto');
      } catch (e) {
        r.li.textContent = '❌ ' + r.preset.label + ' — ' + P.friendlyError(e, r.preset.label);
      }
    }
    btn.disabled = false;
  }

    return { renderErrorLog, proposeLesson, clearErrorLog, renderLessons, approveLesson, deleteLesson, testKeys, restoreSections, showVersion, bindUpdater, bindNotifications, bindFallbacks, openPicker, closePicker, editMessage, openDrawer, closeDrawer, fillProviderFields, openSettings, saveProviderFields, closeSettings, syncSearchFields, renderMcpList, renderModelResults, loadModels, exportChats, cleanConversation, importChats, exportBackup, importBackup, renderStatus };
  };
})(window);
