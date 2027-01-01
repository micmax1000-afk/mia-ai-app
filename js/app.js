/* Mia AI — logica dell'app */
(function () {
  'use strict';

  const P = window.MiaProviders;
  const MD = window.MiaMarkdown;
  const Tools = window.MiaTools;
  const Files = window.MiaFiles;
  const Mcp = window.MiaMcp;
  const GH = window.MiaGitHub;
  const $ = (s) => document.querySelector(s);

  const LS_SETTINGS = 'miaai_v1_settings';
  const LS_CONVS = 'miaai_v1_conversations';
  const LS_CURRENT = 'miaai_v1_current';
  const MAX_HISTORY = 60; // messaggi inviati al modello come contesto
  const MAX_HISTORY_HARD = 220; // limite assoluto quando si tengono nel contesto le ultime richieste dell'utente
  const PIN_USER_MESSAGES = 3; // ultime richieste dell'utente sempre nel contesto
  const MAX_FALLBACKS = 8; // modelli di ripiego provati al massimo
  const RESUME_WINDOW = 15 * 60 * 1000; // un lavoro interrotto si riprende da solo solo se è recente
  const KEEP_TOOL_RESULTS = 6; // risultati di strumenti recenti inviati per intero (i più vecchi vengono accorciati)
  const MAX_TEXT_FILE = 200 * 1024; // caratteri massimi di un file di testo
  const MAX_BINARY = 8 * 1024 * 1024; // byte massimi di un PDF
  const IMAGE_MAX_SIDE = 1280; // le foto vengono ridimensionate
  const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|xml|html?|css|js|mjs|ts|jsx|tsx|py|java|kt|c|h|cpp|cs|go|rs|rb|php|sh|sql|yaml|yml|ini|toml|log|srt)$/i;

  // ─── Stato ────────────────────────────────────────────────
  const DEFAULT_SETTINGS = {
    provider: 'gemini',
    profiles: {}, // { [provider]: { baseUrl, apiKey, model } }
    systemPrompt: 'Sei Mia, un assistente utile e cordiale. Rispondi in italiano, in modo chiaro e conciso, salvo richiesta diversa.',
    temperature: 0.7,
    theme: 'auto',
    favorites: [], // [{ provider, model }] — modelli per il cambio rapido
    fallbacks: null, // [{ provider, model }] — modelli di ripiego IN ORDINE (null = non ancora creata: si parte dai preferiti)
    keepAwake: true, // schermo acceso mentre Mia lavora
    showSpeed: true, // mostra il tempo di ogni risposta sotto il messaggio
    speedStats: {}, // { 'provider|modello': { n, ms, words, first, sn } } — velocità misurate
    autoResume: true, // riprende da sola dopo una connessione caduta o un'app chiusa durante un lavoro
    notifications: true, // compatibilità vecchia preferenza generale
    notificationPrefs: { done: true, confirm: true, updates: true }, // tipi: lavoro finito/errore, conferma, aggiornamenti
    autoFallback: true, // se il modello è occupato, prova da solo gli altri dell'elenco
    toolPreset: 'tutti', // preset strumenti: tutti | lettura | github | file
    errorLog: [], // registro locale degli errori dell'agente [{tool, error, count, last}]
    lessons: {}, // lezioni approvate dall'utente: { 'owner/repo': [{text, tool, created}], '': [globali] }
    autoReview: false, // un secondo modello (di ripiego) rivede da solo le modifiche rischiose nella conferma
    roleMode: false, // lavoro a ruoli facoltativo: Pianificatore (piano+criteri, niente scritture) → approvazione → Esecutore → Revisore
    agentEnabled: false, // modalità agente: il modello può usare gli strumenti (GitHub, web, note, file, codice)
    githubToken: '',
    githubRepo: '', // repository predefinito (Impostazioni → GitHub); ogni chat ha poi il suo (c.repo)
    githubNewChatRepo: false, // le chat nuove partono dal repository predefinito (di serie: senza repository)
    recentRepos: [], // ultimi repository scelti nelle chat
    prices: {}, // { 'provider|modello': { in, out } } — dollari per milione di token
    usageStats: {}, // { 'AAAA-MM': { 'provider|modello': { n, in, out, est } } }
    githubReadFirst: true, // l'agente deve aver letto un file prima di modificarlo
    githubUseBranch: true, // le modifiche dell'agente vanno su un branch di lavoro, mai sul principale
    githubWorkBranch: 'mia-lavoro',
    githubScope: true, // l'agente usa GitHub solo sul repository selezionato (githubRepo)
    imageModel: 'gemini-2.5-flash-image', // modello Gemini per generate_image
    nvidiaImageModel: 'flux.1-schnell', // modello NVIDIA per le immagini: 'flux.1-schnell' | 'flux.1-dev'
    imageProvider: 'auto', // generate_image: 'auto' (NVIDIA FLUX, poi Gemini, poi Pollinations) | 'nvidia' | 'gemini' | 'pollinations'
    searchProvider: 'gemini', // ricerca web: 'gemini' (Google, con la chiave Gemini) | 'ddg' | 'tavily' | 'serper' | 'exa' | '' (disattivata)
    searchKey: '',
    memory: '', // «Memoria»: fatti sull'utente (uno per riga) aggiunti alle istruzioni di sistema
    personalMemory: { fatti: [], preferenze: [], progetti: [] }, chatPresets: null, documents: [], // memoria a blocchi, personaggi (null = 3 di partenza) e libreria documenti (js/app-personal.js)
    memoryUpdated: 0,
    syncRepo: '', // repository GitHub PRIVATO per la sincronizzazione delle chat (nome-utente/nome-repo)
    syncAuto: false, // sincronizza da solo all'avvio e quando si lascia l'app
    deletedChats: {}, // { idChat: istanteEliminazione } — perché le chat eliminate non ricompaiano dagli altri dispositivi
    preferMcpWeb: true, // se un connettore offre ricerca/lettura web, usa quella al posto di quella di Mia
    maxSteps: 15, // giri massimi modello → strumenti → modello per ogni richiesta
    mcpServers: [] // connettori MCP: { id, name, url, token, enabled, disabled: [nomi strumenti] }
  };

  function load(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (_) {
      return fallback;
    }
  }
  function save(key, value) {
    try {
      // con l'archivio sicuro attivo le impostazioni salvate in locale non
      // contengono segreti: chiavi e token stanno solo nel Keystore Android
      const v = key === LS_SETTINGS && secretsReady() ? secretsImpl.stripSecrets(value) : value;
      localStorage.setItem(key, JSON.stringify(v));
      if (key === LS_SETTINGS && secretsReady()) secretsImpl.secureWrite(secretsImpl.collectSecrets(value));
    } catch (_) {
      toast('Memoria piena: elimina qualche chat.');
    }
  }

  // ─── Segreti nell'archivio sicuro: js/app-secrets.js ───
  // Chiamato più sotto (dopo settings): save() qui sopra lo inoltra.
  function secretsReady() { return secretsImpl ? secretsImpl.isReady() : false; }
  let secretsImpl = null;

  let settings = Object.assign({}, DEFAULT_SETTINGS, load(LS_SETTINGS, {}));
  if (!Array.isArray(settings.favorites)) settings.favorites = [];
  if (!Array.isArray(settings.fallbacks)) settings.fallbacks = settings.favorites.map((f) => ({ provider: f.provider, model: f.model })); // una tantum: l'elenco di ripiego parte dai preferiti
  if (!Array.isArray(settings.recentRepos)) settings.recentRepos = [];
  if (!settings.prices || typeof settings.prices !== 'object') settings.prices = {};
  if (!settings.usageStats || typeof settings.usageStats !== 'object') settings.usageStats = {};
  if (!settings.speedStats || typeof settings.speedStats !== 'object' || Array.isArray(settings.speedStats)) settings.speedStats = {};
  if (!Array.isArray(settings.mcpServers)) settings.mcpServers = [];
  if (!settings.notificationPrefs || typeof settings.notificationPrefs !== 'object') settings.notificationPrefs = { done: settings.notifications !== false, confirm: settings.notifications !== false, updates: true };
  ['done','confirm','updates'].forEach((k) => { if (typeof settings.notificationPrefs[k] !== 'boolean') settings.notificationPrefs[k] = true; });
  if (!settings.lessons || typeof settings.lessons !== 'object' || Array.isArray(settings.lessons)) settings.lessons = {};
  if (settings.searchProvider === 'brave') settings.searchProvider = 'gemini'; // Brave Search non è più tra le scelte
  if (typeof settings.githubRepo !== 'string') settings.githubRepo = '';
  let conversations = load(LS_CONVS, []);
  conversations.forEach((c) => {
    if (c && typeof c.repo !== 'string') c.repo = settings.githubRepo || ''; // chat esistenti: restano sul repository di prima
    // indicatori di caricamento offline salvati per errore come risposte (bug 2026-12-30): via da chat e cronologia
    if (c && Array.isArray(c.messages)) c.messages = c.messages.filter((m) => !(m && m.role === 'assistant' && /^(Carico .+ (sul telefono|nella memoria) e genero la risposta|Genero la risposta con .+ già avviato in memoria)/.test(String(m.content || ''))));
  });
  let currentId = load(LS_CURRENT, null);
  let busy = false;

  secretsImpl = window.MiaAppSecrets({
    LS_SETTINGS, save, toast, updateHeader, getSettings: () => settings,
    fillProviderFields: () => fillProviderFields()
  });
  const initSecrets = secretsImpl.initSecrets;
  // github-ui.js scrive le impostazioni da sé: passa da qui, così i segreti
  // finiscono nell'archivio sicuro e non in locale
  window.MiaPersistSettings = (partial) => {
    Object.assign(settings, partial || {});
    save(LS_SETTINGS, settings);
  };

  // ─── Helper di stato: js/app-state.js ───
  const { profile, readState, workBranch, memoryPrompt, searchChats, chatConfig,
    isConfigured, modelLabel, addFavorite, selectModel, current, persistConvs,
    markDeleted } = window.MiaAppState({
      P, settings, LS_SETTINGS, LS_CONVS, LS_CURRENT, save, toast, updateHeader,
      getConversations: () => conversations, getCurrentId: () => currentId
    });

  // toast/renderMessages/renderConvList stanno in app-render.js e
  // cleanConversation in app-settings.js, chiamati più sotto: inoltri
  function toast() { return toastImpl.apply(null, arguments); }
  function renderMessages() { return renderMessagesImpl.apply(null, arguments); }
  function renderConvList() { return renderConvListImpl.apply(null, arguments); }
  function cleanConversation() { return cleanConversationImpl.apply(null, arguments); }
  function updateHeader() { return updateHeaderImpl.apply(null, arguments); }

  // ─── Sincronizzazione chat: js/app-sync.js ───
  let lastSync = 0;
  const { syncNow, dropFiles } = window.MiaAppSync({
      $, Files, settings, LS_SETTINGS, save, persistConvs, current, cleanConversation, toast,
      renderConvList, renderMessages,
      isBusy: () => busy, getConversations: () => conversations,
      setConversations: (v) => (conversations = v),
      getCurrentId: () => currentId, setCurrentId: (v) => (currentId = v),
      setLastSync: (v) => (lastSync = v)
    });

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  // fmtTok/speedText/updateChatBar stanno in app-stats.js, canUseMic in
  // app-device.js e hasWork più sotto: queste funzioni li inoltrano, così il
  // rendering può riceverli subito
  function fmtTok() { return fmtTokImpl.apply(null, arguments); }
  function speedText() { return speedTextImpl.apply(null, arguments); }
  function updateChatBar() { return updateChatBarImpl.apply(null, arguments); }
  function canUseMic() { return canUseMicImpl.apply(null, arguments); }
  function hasWork() { return hasWorkImpl.apply(null, arguments); }

  // undoButton/taskStart/shareDoc/shareText stanno in app-undo.js, chiamato
  // più sotto: inoltri per rendering e giro agente
  function undoButton() { return undoButtonImpl.apply(null, arguments); }
  function taskStart() { return taskStartImpl.apply(null, arguments); }
  function shareDoc() { return shareDocImpl.apply(null, arguments); }
  function shareText() { return shareTextImpl.apply(null, arguments); }
  function openSettings() { return openSettingsImpl.apply(null, arguments); }
  function closeSettings() { return closeSettingsImpl.apply(null, arguments); } function closeDrawer() { return closeDrawerImpl.apply(null, arguments); }

  // ─── Rendering: js/app-render.js ───
  const { toast: toastImpl, copyText, applyTheme, updateHeader: updateHeaderImpl, scrollToBottom, ocrScan, attachmentsEl,
    preloadMap, renderMessages: renderMessagesImpl, renderConvList: renderConvListImpl } = window.MiaAppRender({
      $, MD, Tools, Files, settings, current, profile, isConfigured, modelLabel, searchChats,
      chatRepo, undoButton, fmtTok, speedText, updateChatBar, canUseMic, hasWork,
      isBusy: () => busy, getConversations: () => conversations, getCurrentId: () => currentId
    });

  // ─── Allegati nel composer: js/app-attachments.js ───
  let pending = []; // allegati pronti per il prossimo messaggio
  const { renderPending, addFiles } = window.MiaAppAttachments({
    $, toast, attachmentsEl, ocrScan, TEXT_EXT, MAX_TEXT_FILE, MAX_BINARY, IMAGE_MAX_SIDE, getPending: () => pending
  });

  // ─── Chat ─────────────────────────────────────────────────
  let pendingStart = null; // ricetta/personaggio scelti prima che la chat esista (snapshot sulla chat)
  function newChat() {
    if (busy) stopAll();
    const c = current();
    if (c && !c.messages.length) {
      closeDrawer();
      $('#input').focus();
      return; // già vuota
    }
    currentId = null;
    pendingRepo = null; pendingStart = null; // la chat nuova parte senza repository, ricetta o personaggio
    save(LS_CURRENT, currentId);
    renderMessages();
    closeDrawer();
    $('#input').focus();
  }

  function ensureConversation(firstText) {
    let c = current();
    if (!c) {
      c = { id: uid(), title: '', messages: [], created: Date.now(), updated: Date.now(), repo: chatRepo() };
      if (pendingStart) Object.assign(c, pendingStart); pendingRepo = null; pendingStart = null;
      conversations.push(c);
      currentId = c.id;
    }
    if (c && !c.messages.length && pendingStart) { Object.assign(c, pendingStart); pendingStart = null; }
    if (!c.title && firstText) c.title = firstText.replace(/\s+/g, ' ').trim().slice(0, 48);
    return c;
  }

  // keepAwake/notifyUser/scheduleResume stanno in app-resume.js, chiamato
  // più sotto: inoltri
  function keepAwake() { return keepAwakeImpl.apply(null, arguments); }
  function notifyUser() { return notifyUserImpl.apply(null, arguments); }
  function scheduleResume() { return scheduleResumeImpl.apply(null, arguments); }

  function setBusy(v) {
    busy = v;
    keepAwake(v);
    const btn = $('#sendBtn');
    btn.classList.toggle('stop', v);
    btn.textContent = v ? '■' : '↑';
    btn.setAttribute('aria-label', v ? 'Ferma' : 'Invia');
  }

  // recordSpeed/recordUsage stanno in app-stats.js, chiamato più sotto:
  // queste funzioni li inoltrano, così il giro agente può riceverli subito
  function recordSpeed() { return recordSpeedImpl.apply(null, arguments); }
  function recordUsage() { return recordUsageImpl.apply(null, arguments); }
  function taskCostText() { return taskCostTextImpl.apply(null, arguments); }
  const resumeCount = {}; // riprese automatiche per chat (al massimo 3 di seguito)

  // ─── Giro agente: js/app-agent.js ───
  let toolCtl = null; // AbortController degli strumenti in corso
  let reviewCtx = null; // { tc, extra, asked } mentre il riquadro di conferma è aperto
  const { maxSteps, stopAll, askConfirm, answerConfirm, abortError, toolContext, askOtherApp,
    setOpinion, addStreamBubble, runAssistant, REPO_RE, pausedModels, checkpointSummary } = window.MiaAppAgent({
      $, P, MD, Tools, Files, Mcp, settings, LS_SETTINGS, MAX_FALLBACKS, MAX_HISTORY,
      MAX_HISTORY_HARD, KEEP_TOOL_RESULTS, PIN_USER_MESSAGES, save, toast, current, profile,
      isConfigured, modelLabel, chatConfig, chatRepo, workBranch, uid, readState, addFavorite, setBusy,
      persistConvs, renderMessages, renderConvList, scrollToBottom, preloadMap, searchChats,
      recordSpeed, recordUsage, taskCostText, resumeCount, scheduleResume, taskStart, shareDoc, shareText, notifyUser,
      getToolCtl: () => toolCtl, setToolCtl: (v) => (toolCtl = v),
      getReviewCtx: () => reviewCtx, setReviewCtx: (v) => (reviewCtx = v)
    });

  // ─── Statistiche velocità e consumo: js/app-stats.js ───
  const { speedText: speedTextImpl, recordSpeed: recordSpeedImpl, renderSpeedStats, fmtTok: fmtTokImpl, recordUsage: recordUsageImpl, taskCostText: taskCostTextImpl, updateChatBar: updateChatBarImpl, bindRepoUsage } =
    window.MiaAppStats({ $, settings, save, toast, current, chatRepo, setChatRepo, openRepoSheet, loadRepoList, REPO_RE, LS_SETTINGS });

  // ─── Repository di ogni chat ──────────────────────────────
  let pendingRepo = null; // repository scelto prima che la chat esista (null = non scelto)
  let repoCache = [];

  /** Repository della chat corrente («» = nessuno). Una chat nuova parte senza, salvo l'opzione nelle Impostazioni. */
  function chatRepo() {
    const c = current();
    if (c) return typeof c.repo === 'string' ? c.repo : settings.githubRepo || '';
    if (pendingRepo !== null) return pendingRepo;
    return settings.githubNewChatRepo ? settings.githubRepo || '' : '';
  }
  function rememberRepo(full) {
    if (!REPO_RE.test(full || '')) return;
    settings.recentRepos = [full].concat((settings.recentRepos || []).filter((r) => r !== full)).slice(0, 8);
    save(LS_SETTINGS, settings);
  }
  function setChatRepo(full) {
    full = REPO_RE.test(full || '') ? full : '';
    const c = current();
    if (c) {
      c.repo = full;
      c.updated = Date.now();
      persistConvs();
    } else pendingRepo = full;
    if (full) rememberRepo(full);
    updateChatBar();
  }
  function openRepoSheet() {
    const ul = $('#repoList');
    ul.innerHTML = '';
    const cur = chatRepo();
    const names = [''].concat([...new Set([settings.githubRepo, ...(settings.recentRepos || []), ...repoCache].filter((r) => REPO_RE.test(r || '')))]);
    names.forEach((n) => {
      const li = document.createElement('li');
      if (n === cur) li.className = 'active';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pick';
      b.dataset.repo = n;
      const name = document.createElement('span');
      name.textContent = n || 'Nessun repository';
      b.appendChild(name);
      if (n === cur) {
        const ok = document.createElement('span');
        ok.className = 'check';
        ok.textContent = '✓';
        b.appendChild(ok);
      }
      li.appendChild(b);
      ul.appendChild(li);
    });
    $('#repoInput').value = '';
    $('#repoSheet').hidden = false;
  }
  async function loadRepoList() {
    if (!settings.githubToken) return toast('Inserisci il token GitHub in Impostazioni');
    toast('Carico i repository…');
    try {
      const repos = await GH.listRepos(settings.githubToken);
      repoCache = (repos || []).map((r) => r.full_name).filter(Boolean).slice(0, 100);
      openRepoSheet();
    } catch (e) {
      toast((e && e.message) || 'GitHub non raggiungibile');
    }
  }

  // ─── Ripresa e schermo: js/app-resume.js ───
  const { applyAwake, keepAwake: keepAwakeImpl, notifyUser: notifyUserImpl,
    scheduleResume: scheduleResumeImpl, resumeInterrupted, needsWeb, webNotes,
    getWantAwake } = window.MiaAppResume({
      settings, RESUME_WINDOW, toast, current, isConfigured, nativePlugin,
      resumeCount, runAssistant, checkpointSummary, isBusy: () => busy
    });

  // ─── Annulla e secondo parere: js/app-undo.js ───
  const { taskStart: taskStartImpl, hasWorkImpl, undoButton: undoButtonImpl, undoTurn,
    workSummaryText, shareDoc: shareDocImpl, askOpinion, shareText: shareTextImpl,
    pushAnswer } = window.MiaAppUndo({
      Files, GH, Tools, settings, toast, copyText, persistConvs, renderMessages,
      chatRepo, workBranch, askConfirm, toolContext, nativePlugin, openSettings,
      isBusy: () => busy
    });

  function asksRepo(text) {
    return /repo|github|progetto/i.test(text) && /controll|guarda|leggi|analizz|revision|spieg|dimmi|vedi/i.test(text);
  }

  function repoNamedIn(text) {
    const m = String(text || '').match(/\b([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\b/);
    return m ? m[1] : '';
  }

  async function send(text) {
    text = (text || '').trim();
    if ((!text && !pending.length) || busy) return;
    if (!isConfigured()) {
      toast('Configura prima il provider');
      openSettings();
      return;
    }
    if (isImageAsk(text) && !pending.length) {
      $('#input').value = '';
      autoGrow();
      await runImage(text);
      return;
    }
    const edit = editCommand(text);
    if (edit) {
      $('#input').value = '';
      autoGrow();
      await runFileEdit(edit.path, edit.ask, text);
      return;
    }
    let context = '';
    // Con la modalità agente è il modello a leggere il repository con i suoi strumenti.
    if (!settings.agentEnabled && asksRepo(text)) {
      const explicit = /repo|github/i.test(text); // «progetto» da solo è ambiguo: non deve bloccare un messaggio normale
      const full = (explicit && repoNamedIn(text)) || chatRepo() || settings.githubRepo || (($('#ghRepo') && $('#ghRepo').value) || '');
      const ready = settings.githubToken && full && full.indexOf('/') >= 1;
      if (!ready && explicit) {
        toast(settings.githubToken ? 'Scegli il repository in Impostazioni, poi riprova' : 'Serve il token GitHub in Impostazioni');
        openSettings();
        return;
      }
      if (ready) {
        toast('Leggo ' + full + '…');
        try {
          context =
            'Questi file li ha scaricati l\'app da GitHub. Sono già qui: non dire che non hai accesso a siti esterni. Di\' cosa fa il progetto e cosa sistemare.\n\n' +
            (await GH.readRepo(settings.githubToken, full));
          settings.githubRepo = full;
          save(LS_SETTINGS, settings);
        } catch (e) {
          toast(e.message || 'GitHub non raggiungibile');
          return;
        }
      }
    }
    if (!context && needsWeb(text)) {
      try {
        const notes = await webNotes(text);
        if (notes) {
          context =
            'Queste note le ha cercate l\'app sul web. Usale se servono. Non dire che non hai accesso a siti esterni.\n\n' +
            notes;
        }
      } catch (_) {}
    }
    const c = ensureConversation(text || pending.map((a) => a.name).join(', '));
    const msg = { role: 'user', content: text };
    if (context) msg.context = context;
    if (pending.length) msg.attachments = pending;
    c.messages.push(msg);
    pending = [];
    renderPending();
    c.updated = Date.now();
    persistConvs();
    $('#input').value = '';
    autoGrow();
    await runAssistant(c);
  }

  function retryLast(pick) {
    const c = current();
    if (!c || busy) return;
    if (pick && !isConfigured(pick)) {
      toast('Manca la chiave per ' + (P.PRESETS[pick.provider] || {}).label);
      return;
    }
    while (c.messages.length && ['assistant', 'tool'].includes(c.messages[c.messages.length - 1].role)) c.messages.pop();
    if (!c.messages.length) return;
    runAssistant(c, pick);
  }

  // nativePlugin sta in app-device.js, chiamato in fondo: questa funzione lo
  // inoltra, così le impostazioni possono riceverlo subito
  function nativePlugin() { return nativePluginImpl.apply(null, arguments); }

  const personal = window.MiaAppPersonal({ $, P, settings, LS_SETTINGS, save, toast, uid, current, newChat, selectModel, profile, closeSettings, closeDrawer, autoGrow, setPendingStart: (v) => (pendingStart = v) }); // memoria a blocchi, ricette, personaggi: js/app-personal.js

  // ─── Impostazioni: js/app-settings.js ───
  if (window.MiaOffline) window.MiaOffline.init({ settings, profile, selectModel, closePicker: () => closePicker(), openPicker: () => openPicker('switch'), toast });
  let pickerMode = 'switch'; // 'switch' = cambia modello attivo, 'retry' = rigenera l'ultima risposta
  const { restoreSections, showVersion, bindUpdater, bindNotifications, bindFallbacks, openPicker, closePicker, editMessage,
    openDrawer, closeDrawer: closeDrawerImpl, fillProviderFields, openSettings: openSettingsImpl, saveProviderFields,
    closeSettings: closeSettingsImpl, syncSearchFields, renderMcpList, renderModelResults, loadModels, testKeys, renderErrorLog, proposeLesson, clearErrorLog,
    exportChats, cleanConversation: cleanConversationImpl, importChats, exportBackup, importBackup, approveLesson, deleteLesson } = window.MiaAppSettings({
      $, P, Tools, Files, Mcp, settings, DEFAULT_SETTINGS, LS_SETTINGS, MAX_FALLBACKS, save, toast,
      current, persistConvs, profile, isConfigured, addFavorite, applyTheme, autoGrow, keepAwake,
      maxSteps, workBranch, rememberRepo, renderConvList, renderMessages, renderPending,
      renderSpeedStats, uid, updateHeader, nativePlugin, pausedModels, chatRepo, personal,
      isBusy: () => busy, setPending: (v) => (pending = v),
      getPickerMode: () => pickerMode, setPickerMode: (v) => (pickerMode = v),
      getConversations: () => conversations, setConversations: (v) => (conversations = v),
      getCurrentId: () => currentId, setCurrentId: (v) => (currentId = v)
    });

  // ─── Composer ─────────────────────────────────────────────
  function autoGrow() {
    const ta = $('#input');
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, window.innerHeight * 0.4) + 'px';
    $('#composer').classList.toggle('has-text', !!ta.value.trim());
  }

  // ─── Eventi ───────────────────────────────────────────────
  function bind() {
    $('#composer').addEventListener('submit', (e) => {
      e.preventDefault();
      if (busy) stopAll();
      else send($('#input').value);
    });
    $('#input').addEventListener('input', autoGrow);
    $('#micBtn').addEventListener('click', toggleMicrophone);
    $('#voiceBtn').addEventListener('click', voiceLoop);
    $('#cameraBtn').addEventListener('click', takePhoto);
    const ghEdit = $('#ghEdit');
    if (ghEdit) {
      ghEdit.addEventListener('click', () => {
        const path = ($('#ghPath') && $('#ghPath').value.trim()) || '';
        const ask = ($('#ghEditAsk') && $('#ghEditAsk').value.trim()) || '';
        if (!path || !ask) return toast('Scrivi il percorso e cosa cambiare');
        $('#closeSettings').click();
        runFileEdit(path, ask, 'Modifica il file ' + path + ': ' + ask);
      });
    }
    $('#attachBtn').addEventListener('click', () => !busy && $('#fileInput').click());
    $('#fileInput').addEventListener('change', async (e) => {
      await addFiles(e.target.files);
      e.target.value = '';
    });
    $('#cameraInput').addEventListener('change', async (e) => {
      await addFiles(e.target.files);
      e.target.value = '';
    });
    $('#pendingAtt').addEventListener('click', (e) => {
      const x = e.target.closest('[data-remove-att]');
      if (!x) return;
      pending.splice(Number(x.dataset.removeAtt), 1);
      renderPending();
    });
    $('#input').addEventListener('paste', (e) => {
      const files = Array.from((e.clipboardData && e.clipboardData.files) || []);
      if (files.length) {
        e.preventDefault();
        addFiles(files);
      }
    });
    $('#input').addEventListener('keydown', (e) => {
      // Invio = invia su desktop; su telefono Invio va a capo
      const touch = window.matchMedia('(pointer: coarse)').matches;
      if (e.key === 'Enter' && !e.shiftKey && !touch && !e.isComposing) {
        e.preventDefault();
        $('#composer').requestSubmit();
      }
    });

    $('#menuBtn').addEventListener('click', openDrawer);
    $('#scrim').addEventListener('click', closeDrawer);
    $('#newChatBtn').addEventListener('click', newChat);
    $('#drawerNew').addEventListener('click', newChat);

    $('#convSearch').addEventListener('input', renderConvList);
    $('#convList').addEventListener('click', (e) => {
      const open = e.target.closest('[data-id]');
      const del = e.target.closest('[data-del]');
      const pin = e.target.closest('[data-pin]'), arc = e.target.closest('[data-archive]');
      if (pin || arc) {
        const c = conversations.find((x) => x.id === (pin ? pin.dataset.pin : arc.dataset.archive));
        if (c) { if (pin) c.pinned = !c.pinned; else c.archived = !c.archived; c.updated = Date.now(); persistConvs(); renderConvList(); }
      } else if (del) {
        if (!confirm('Eliminare questa conversazione?')) return;
        if (del.dataset.del === currentId) {
          if (busy) stopAll();
          currentId = null;
        }
        dropFiles(conversations.filter((c) => c.id === del.dataset.del));
        markDeleted([del.dataset.del]);
        conversations = conversations.filter((c) => c.id !== del.dataset.del);
        persistConvs();
        renderConvList();
        renderMessages();
      } else if (open) {
        if (busy) stopAll();
        currentId = open.dataset.id;
        save(LS_CURRENT, currentId);
        renderMessages();
        closeDrawer();
      }
    });

    $('#messages').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-prompt]');
      if (chip) return send(chip.dataset.prompt);
      const cc = e.target.closest('.copy-code');
      if (cc) return copyText(cc.closest('.code').querySelector('code').textContent);
      const fileBtn = e.target.closest('[data-file]');
      if (fileBtn) {
        const c0 = current();
        const m0 = c0 && c0.messages[Number(fileBtn.closest('.msg').dataset.index)];
        const f0 = m0 && m0.files && m0.files[Number(fileBtn.dataset.file)];
        if (!f0) return;
        Files.share(f0)
          .then((how) => how === 'downloaded' && toast('File scaricato'))
          .catch((err) => toast((err && err.message) || 'Impossibile condividere il file'));
        return;
      }
      const act = e.target.closest('[data-act]');
      if (!act) return;
      const index = Number(act.closest('.msg').dataset.index);
      const c = current();
      if (act.dataset.act === 'copy' && c) copyText(c.messages[index].content);
      else if (act.dataset.act === 'retry') retryLast();
      else if (act.dataset.act === 'retry-with') openPicker('retry');
      else if (act.dataset.act === 'read' && c) readAloud(c.messages[index].content);
      else if (act.dataset.act === 'share' && c) shareText(c.messages[index].content);
      else if (act.dataset.act === 'opinion' && c) askOpinion(c, index);
      else if (act.dataset.act === 'summary' && c) shareDoc(workSummaryText(c, index), 'riepilogo-lavoro.md');
      else if (act.dataset.act === 'undo' && c) undoTurn(c, index);
      else if (act.dataset.act === 'push' && c) pushAnswer(c.messages[index].content);
      else if (act.dataset.act === 'edit') editMessage(index);
    });

    function openSettingsSection(id) {
      $('#toolsSheet').hidden = true;
      openSettings();
      const sec = document.getElementById(id);
      if (sec) { sec.open = true; sec.scrollIntoView({ block: 'start' }); }
    }
    function renderToolsSheet() {
      const offline = settings.provider === 'offline';
      $('#toolsStatus').textContent = offline
        ? 'Modello offline attivo: strumenti GitHub, web e MCP spenti. Chat, Robottino, memoria e documenti locali sul telefono.'
        : (settings.agentEnabled ? 'Modalità agente attiva. Scegli quali strumenti Mia può usare.' : 'Modalità agente spenta: scegli un preset per attivarla.');
      $('#toolsBadge').textContent = settings.provider === 'offline' || !settings.agentEnabled ? '0' : ({ tutti: '5', lettura: '2', github: '3', file: '3' }[settings.toolPreset || 'tutti'] || '3');
      document.querySelectorAll('[data-tool-preset]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.toolPreset === (settings.toolPreset || 'tutti'))));
    }
    function openTools() { closeDrawer(); renderToolsSheet(); $('#toolsSheet').hidden = false; }
    document.addEventListener('click', (e) => {
      const sec = e.target.closest('[data-open-section]');
      if (sec) return openSettingsSection(sec.dataset.openSection);
      if (e.target.closest('[data-open-recipes]')) { closeDrawer(); newChat(); toast('Scegli una ricetta di lavoro qui sotto'); return; }
      if (e.target.closest('[data-open-settings]')) openSettings();
    });
    $('#toolsBtn').addEventListener('click', openTools);
    const THEME_NAMES = { dark: 'Nero Mia', light: 'Chiaro', oceano: 'Oceano', fuoco: 'Fuoco', aurora: 'Aurora', cyber: 'Cyber' };
    document.querySelectorAll('[data-theme-choice]').forEach((b) => b.addEventListener('click', () => {
      settings.theme = b.dataset.themeChoice;
      save(LS_SETTINGS, settings); applyTheme();
      toast('Tema ' + (THEME_NAMES[settings.theme] || settings.theme) + ' attivo');
    }));
    $('#themeToggle').addEventListener('click', () => {
      const light = document.documentElement.dataset.theme === 'light' || (settings.theme === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);
      settings.theme = light ? 'dark' : 'light';
      save(LS_SETTINGS, settings); applyTheme();
      toast(settings.theme === 'light' ? 'Tema chiaro attivo' : 'Tema Nero Mia attivo');
    });
    $('#drawerTools').addEventListener('click', openTools);
    $('#closeTools').addEventListener('click', () => ($('#toolsSheet').hidden = true));
    $('#toolsSheet').addEventListener('click', (e) => {
      if (e.target.id === 'toolsSheet') return ($('#toolsSheet').hidden = true);
      const b = e.target.closest('[data-tool-preset]');
      if (!b) return;
      settings.toolPreset = b.dataset.toolPreset;
      settings.agentEnabled = settings.provider !== 'offline';
      save(LS_SETTINGS, settings);
      renderToolsSheet();
      toast(settings.provider === 'offline' ? 'Preset salvato: con il modello offline gli strumenti restano spenti' : 'Strumenti: ' + b.querySelector('b').textContent);
    });
    $('#closeSettings').addEventListener('click', closeSettings);

    $('#modelBtn').addEventListener('click', () => openPicker('switch'));
    $('#closePicker').addEventListener('click', closePicker);
    $('#picker').addEventListener('click', (e) => {
      if (e.target.id === 'picker') return closePicker();
      const un = e.target.closest('[data-unfav]');
      const pk = e.target.closest('[data-pick]');
      if (un) {
        settings.favorites.splice(Number(un.dataset.unfav), 1);
        save(LS_SETTINGS, settings);
        openPicker(pickerMode);
      } else if (pk) {
        const f = settings.favorites[Number(pk.dataset.pick)];
        if (!f) return;
        closePicker();
        if (pickerMode === 'retry') retryLast(f);
        else {
          if (!isConfigured(f)) {
            selectModel(f.provider, f.model);
            toast('Inserisci la chiave per questo provider');
            openSettings();
            return;
          }
          selectModel(f.provider, f.model);
          toast('Modello: ' + modelLabel(f.provider, f.model));
        }
      }
    });
    $('#settings').addEventListener('click', (e) => {
      if (e.target.id === 'settings') closeSettings();
      const ap = e.target.closest('[data-lesson-approve]'), dl = e.target.closest('[data-lesson-del]');
      if (ap) approveLesson(Number(ap.dataset.lessonApprove));
      else if (dl) deleteLesson(dl.dataset.lessonRepo || '', Number(dl.dataset.lessonDel));
    });
    $('#provider').addEventListener('change', () => {
      // salva i campi del provider precedente prima di cambiare
      const prev = settings.provider;
      settings.profiles[prev] = {
        baseUrl: $('#baseUrl').value.trim(),
        apiKey: $('#apiKey').value.trim(),
        model: $('#model').value.trim()
      };
      settings.provider = $('#provider').value;
      fillProviderFields();
    });
    $('#toggleKey').addEventListener('click', () => {
      const k = $('#apiKey');
      k.type = k.type === 'password' ? 'text' : 'password';
    });
    $('#loadModels').addEventListener('click', loadModels);
    $('#testKeys').addEventListener('click', testKeys);
    $('#errorLesson').addEventListener('click', proposeLesson);
    $('#errorClear').addEventListener('click', clearErrorLog);
    $('#modelSearch').addEventListener('input', renderModelResults);
    $('#onlyFree').addEventListener('change', renderModelResults);
    $('#modelResults').addEventListener('click', (e) => {
      const b = e.target.closest('[data-model]');
      if (!b) return;
      $('#model').value = b.dataset.model;
      saveProviderFields();
      renderModelResults();
      toast('Modello scelto: ' + b.dataset.model);
    });
    $('#agentEnabled').addEventListener('change', (e) => {
      $('#agentFields').hidden = !e.target.checked;
    });
    $('#searchProvider').addEventListener('change', syncSearchFields);
    $('#mcpAdd').addEventListener('click', () => {
      settings.mcpServers.push({ id: uid(), name: '', url: '', token: '', enabled: true, disabled: [] });
      renderMcpList();
    });
    $('#confirmYes').addEventListener('click', () => answerConfirm(true));
    $('#confirmNo').addEventListener('click', () => answerConfirm(false));
    $('#confirmLater').addEventListener('click', async () => {
      if (reviewCtx && !reviewCtx.asked) await askOtherApp(); // se il parere non è ancora stato chiesto, lo si chiede adesso
      answerConfirm('later');
    });
    $('#askOtherApp').addEventListener('click', () => askOtherApp());
    $('#pasteOpinion').addEventListener('click', async () => {
      $('#pasteBox').hidden = false;
      try {
        const t = navigator.clipboard && navigator.clipboard.readText ? await navigator.clipboard.readText() : '';
        if (t && !$('#pasteText').value) $('#pasteText').value = t;
      } catch (_) {}
      $('#pasteText').focus();
    });
    $('#pasteUse').addEventListener('click', () => {
      const t = $('#pasteText').value.trim();
      if (!t) return toast('Incolla prima il parere');
      setOpinion(t);
      $('#pasteBox').hidden = true;
    });
    $('#temperature').addEventListener('input', (e) => {
      $('#tempValue').textContent = Number(e.target.value).toFixed(1);
    });
    $('#exportBtn').addEventListener('click', exportChats);
    $('#importBtn').addEventListener('click', () => $('#importInput').click());
    $('#importInput').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      await importChats(f);
    });
    $('#backupBtn').addEventListener('click', exportBackup);
    $('#restoreBtn').addEventListener('click', () => $('#restoreInput').click());
    $('#restoreInput').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      await importBackup(f);
    });
    bindFallbacks();
    personal.bind();
    bindRepoUsage();
    restoreSections();
    showVersion();
    bindNotifications();
    bindUpdater();
    $('#speedReset').addEventListener('click', () => {
      settings.speedStats = {};
      save(LS_SETTINGS, settings);
      renderSpeedStats();
    });
    $('#syncNow').addEventListener('click', () => {
      settings.syncRepo = $('#syncRepo').value.trim();
      settings.syncAuto = $('#syncAuto').checked;
      save(LS_SETTINGS, settings);
      syncNow(false);
    });
    if (settings.syncAuto) setTimeout(() => syncNow(true), 1500);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        if (getWantAwake()) applyAwake(); // il sistema rilascia il blocco quando l'app va in secondo piano
        scheduleResume(800);
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (!settings.syncAuto) return;
      if (document.visibilityState === 'hidden') syncNow(true);
      else if (Date.now() - lastSync > 60000) syncNow(true);
    });
    $('#clearAll').addEventListener('click', () => {
      if (!confirm('Eliminare TUTTE le conversazioni? Non si può annullare.')) return;
      if (busy) stopAll();
      dropFiles(conversations);
      markDeleted(conversations.map((c) => c.id));
      conversations = [];
      currentId = null;
      persistConvs();
      renderMessages();
      toast('Chat eliminate');
    });

    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);

    function paintNet() {
      document.documentElement.dataset.offline = navigator.onLine ? '0' : '1';
    }
    paintNet();
    window.addEventListener('online', () => {
      paintNet();
      scheduleResume(1000);
    });
    window.addEventListener('offline', () => {
      paintNet();
      toast('Connessione assente. I messaggi ripartono quando torni online.');
    });

    // Tasto «indietro» Android
    const App = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (App && window.Capacitor.isNativePlatform()) {
      App.addListener('backButton', () => {
        if (!$('#confirm').hidden) answerConfirm(false);
        else if (robottino && robottino.isOpen()) robottino.close();
        else if (!$('#picker').hidden) closePicker();
        else if (!$('#settings').hidden) closeSettings();
        else if ($('#drawer').classList.contains('open')) closeDrawer();
        else if (busy) stopAll();
        else App.exitApp();
      });
    }
  }

  // ─── Avvio ────────────────────────────────────────────────
  function init() {
    const sel = $('#provider');
    Object.entries(P.PRESETS).forEach(([id, p]) => {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = p.label;
      sel.appendChild(o);
    });
    if (!P.PRESETS[settings.provider]) settings.provider = 'gemini';
    if (currentId && !current()) currentId = null;
    applyTheme();
    bind();
    renderMessages();
    renderConvList(); // su schermi larghi la barra delle chat è sempre visibile: l'elenco va compilato subito
    initSecrets();
    setTimeout(resumeInterrupted, 1200);
    initSpeechRecognition();
    watchShares();
  }

  // ─── Voce e dispositivo: js/app-device.js ───
  const { nativePlugin: nativePluginImpl, canUseMic: canUseMicImpl, initSpeechRecognition, toggleMicrophone, isImageAsk,
    editCommand, runImage, runFileEdit, voiceLoop, takePhoto, watchShares, readAloud, listenOnce, stopVoice } =
    window.MiaAppDevice({
      $, P, Tools, Files, GH, settings, toast, current, ensureConversation, persistConvs,
      setBusy, renderMessages, renderConvList, addFiles, autoGrow, abortError, askConfirm,
      chatConfig, isConfigured, modelLabel, openSettings, send, setOpinion, toolContext, uid, addStreamBubble,
      isBusy: () => busy, getReviewCtx: () => reviewCtx,
      getToolCtl: () => toolCtl, setToolCtl: (v) => (toolCtl = v)
    });

  // ─── Modalità Robottino: js/app-robottino.js ───
  const robottino = window.MiaAppRobottino({
    $, toast, send, current, isConfigured, listenOnce, readAloud, stopVoice, stopAll,
    canUseMic: canUseMicImpl, isBusy: () => busy
  });

  init();
})();
