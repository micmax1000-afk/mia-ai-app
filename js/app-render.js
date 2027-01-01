/* Mia AI — rendering: helper UI (toast, tema, header), messaggi, lista chat.
 * Estratto da app.js (piano moduli, Fase 2): il codice è spostato tale e quale,
 * tranne lo stato mutabile condiviso reso esplicito (api.isBusy,
 * getConversations, getCurrentId: 6 righe). fmtTok/speedText/updateChatBar
 * (app-stats), canUseMic (app-device) e hasWork arrivano da funzioni di
 * inoltro in app.js, perché quei moduli vengono chiamati più sotto. */
(function (global) {
  'use strict';

  global.MiaAppRender = function (api) {
    const { $,MD,Tools,Files,settings,current,profile,isConfigured,modelLabel,searchChats,chatRepo,undoButton,fmtTok,speedText,updateChatBar,canUseMic,hasWork } = api;

  // ─── UI helpers ───────────────────────────────────────────
  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2200);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch (_) {}
      ta.remove();
    }
    toast('Copiato');
  }

  const THEME_BG = { dark: '#000000', light: '#ffffff', oceano: '#04141f', fuoco: '#1c0d08', aurora: '#0d1026', cyber: '#070812' };
  function applyTheme() {
    const theme = THEME_BG[settings.theme] || settings.theme === 'auto' ? settings.theme : 'auto';
    document.documentElement.dataset.theme = theme;
    const light = theme === 'light' || (theme === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);
    const bg = THEME_BG[theme] || (light ? '#ffffff' : '#000000');
    $('#themeColor').setAttribute('content', bg);
    document.querySelectorAll('[data-theme-choice]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeChoice === theme)));
    const sel = $('#theme'); if (sel && sel.value !== theme) sel.value = theme;
    const toggle = $('#themeToggle');
    if (toggle) toggle.textContent = light ? 'Passa al tema Nero Mia' : 'Passa al tema chiaro';
    const sb = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.StatusBar;
    if (sb && window.Capacitor.isNativePlatform()) {
      try {
        sb.setStyle({ style: light ? 'LIGHT' : 'DARK' });
        sb.setBackgroundColor({ color: bg });
      } catch (_) {}
    }
  }

  function updateHeader() {
    const c = current();
    const titled = c && c.messages && c.messages.length && c.title;
    $('#chatTitle').textContent = titled ? c.title : '';
    const p = profile();
    $('#micBtn').hidden = !canUseMic();
    const voiceBtn = $('#voiceBtn');
    if (voiceBtn) voiceBtn.hidden = !canUseMic();
    const ready = isConfigured();
    $('#modelHint').textContent = ready ? (settings.provider === 'offline' ? modelLabel(settings.provider, p.model).replace('Offline · ', '') : p.model) : 'Scegli il modello';
    const sub = $('#modelSub'); if (sub) sub.textContent = settings.provider === 'offline' ? (ready ? 'Sul telefono · senza internet' : 'Scarica un modello per usarlo offline') : ready ? modelLabel(settings.provider, p.model).split(' · ')[0] + ' · chiave attiva' : 'Cloud con le tue chiavi o modelli offline';
    $('#setupHint').hidden = isConfigured();
  }

  function scrollToBottom(force) {
    const box = $('#messages');
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    if (force || near) box.scrollTop = box.scrollHeight;
  }

  // ─── Rendering messaggi ───────────────────────────────────
  function fmtSize(b) {
    return b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
  }

  /** Scheda di un file creato da uno strumento: anteprima (se immagine) + pulsante Condividi/Salva. */
  function fileCardEl(f, k) {
    const card = document.createElement('div');
    card.className = 'file-card';
    if (/^image\/(png|jpe?g|webp|svg\+xml)$/.test(f.mime)) {
      const img = document.createElement('img');
      img.alt = f.name;
      card.appendChild(img);
      Files.get(f.id)
        .then((blob) => {
          if (!blob) return img.remove();
          img.onload = () => URL.revokeObjectURL(img.src);
          img.src = URL.createObjectURL(blob);
        })
        .catch(() => img.remove());
    }
    const row = document.createElement('div');
    row.className = 'file-row';
    const info = document.createElement('span');
    info.className = 'file-info';
    info.textContent = '📎 ' + f.name + ' · ' + fmtSize(f.size);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small';
    btn.dataset.file = k;
    btn.textContent = 'Condividi / Salva';
    row.append(info, btn);
    card.appendChild(row);
    return card;
  }

  function toolEl(msg, index) {
    const wrap = document.createElement('div');
    wrap.className = 'msg tool';
    wrap.dataset.index = index;
    const det = document.createElement('details');
    det.className = 'tool-card' + (msg.denied ? ' denied' : msg.ok === false ? ' fail' : '');
    const sum = document.createElement('summary');
    sum.textContent =
      (msg.denied ? '✋ ' : msg.ok === false ? '⚠️ ' : '🔧 ') +
      (msg.title || msg.name) +
      (msg.denied ? ' — rifiutato' : msg.ok === false ? ' — errore' : '');
    const pre = document.createElement('pre');
    pre.textContent = (msg.preview ? 'Richiesta:\n' + msg.preview + '\n\n' : '') + 'Risultato:\n' + String(msg.content || '').slice(0, 4000);
    det.append(sum, pre);
    wrap.appendChild(det);
    (msg.files || []).forEach((f, k) => wrap.appendChild(fileCardEl(f, k)));
    return wrap;
  }

  const OCR_PAGES = 10;

  /** PDF senza testo selezionabile: propone l'OCR di NVIDIA (le pagine vanno a un servizio di prova di terzi, quindi si chiede prima). */
  async function ocrScan(file, att) {
    const key = profile('nvidia').apiKey;
    if (!key || !window.MiaDocs || !window.MiaTools) return;
    const n = Math.min(att.pages || 1, OCR_PAGES);
    if (
      !confirm(
        'Il PDF «' + att.name + '» sembra una scansione (senza testo).\n\nVuoi riconoscere il testo con l\'OCR di NVIDIA (prime ' + n +
          ' pagine)? Le pagine vengono inviate a NVIDIA, servizio di PROVA: non farlo con documenti personali, sanitari, finanziari o riservati. ' +
          'I modelli Gemini e OpenRouter leggono già le scansioni da soli.'
      )
    )
      return;
    toast('Riconoscimento del testo in corso…');
    try {
      const imgs = await window.MiaDocs.pdfPageImages(await file.arrayBuffer(), OCR_PAGES);
      const r = await window.MiaTools.ocrImages(imgs, { nvidiaKey: key });
      att.text = r.text;
      att.ocr = true;
      toast('Testo riconosciuto' + (r.failed ? ' (' + r.failed + ' pagine non lette)' : '') + (att.pages > OCR_PAGES ? ' — solo le prime ' + OCR_PAGES + ' pagine' : ''));
    } catch (e) {
      toast((e && e.message) || 'OCR non riuscito');
    }
  }

  function messageEl(msg, index) {
    if (msg.role === 'tool') return toolEl(msg, index);
    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length && !(msg.content || '').trim()) return null;
    const wrap = document.createElement('div');
    wrap.className = 'msg ' + msg.role + (msg.error ? ' error' : '');
    wrap.dataset.index = index;
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    if (msg.attachments && msg.attachments.length) wrap.appendChild(attachmentsEl(msg.attachments, false));
    if (msg.role === 'user' || msg.error) bubble.textContent = msg.content;
    else bubble.innerHTML = MD.render(msg.content);
    if (msg.imageUrl) {
      const img = document.createElement('img');
      img.className = 'gen-img';
      img.alt = msg.content || 'immagine';
      img.src = msg.imageUrl;
      img.addEventListener('error', () => {
        img.replaceWith(document.createTextNode('Immagine non disponibile.'));
      });
      bubble.appendChild(img);
    }
    if (msg.content || msg.role !== 'user') wrap.appendChild(bubble);
    if (msg.role === 'assistant') (msg.files || []).forEach((f, k) => wrap.appendChild(fileCardEl(f, k)));

    const actions = document.createElement('div');
    actions.className = 'msg-actions';
    if (!msg.error) actions.innerHTML = '<button type="button" data-act="copy">Copia</button>';
    if (msg.role === 'user') actions.innerHTML += '<button type="button" data-act="edit">Modifica</button>';
    else {
      actions.innerHTML +=
        '<button type="button" data-act="retry">Rigenera</button>' +
        '<button type="button" data-act="retry-with">Prova con…</button>';
      if (msg.content && !msg.error) {
        actions.innerHTML +=
          '<button type="button" data-act="share">Condividi</button>' +
          '<button type="button" data-act="opinion">Secondo parere</button>' +
          (hasWork(current() || { messages: [] }, index) ? '<button type="button" data-act="summary">Riepilogo</button>' : '') +
          undoButton(current(), index, msg) +
          '<button type="button" data-act="push">Push</button>' +
          '<button type="button" data-act="read">Ascolta</button>';
      }
      if (msg.model) {
        const tag = document.createElement('span');
        tag.className = 'model-tag';
        tag.textContent = msg.model + (msg.speed && settings.showSpeed !== false ? ' · ' + speedText(msg.speed) : '') + (msg.usage && settings.showSpeed !== false ? ' · ' + (msg.usage.est ? '≈' : '') + fmtTok(msg.usage.in) + '→' + fmtTok(msg.usage.out) + ' tk' : '');
        actions.appendChild(tag);
      }
    }
    wrap.appendChild(actions);
    if (msg.role === 'assistant' && msg.taskCostText) {
      const cost = document.createElement('div');
      cost.className = 'task-cost';
      cost.textContent = msg.taskCostText;
      wrap.appendChild(cost);
    }
    return wrap;
  }

  /** Anteprime degli allegati: nel messaggio (removable=false) o nel composer (true). */
  function attachmentsEl(list, removable) {
    const box = document.createElement('div');
    box.className = 'attachments';
    list.forEach((a, i) => {
      const el = document.createElement('div');
      el.className = 'att ' + a.kind + (a.dropped ? ' dropped' : '');
      if (a.kind === 'image' && (a.thumb || a.data)) {
        const img = document.createElement('img');
        img.src = 'data:image/jpeg;base64,' + (a.thumb || a.data);
        img.alt = a.name;
        el.appendChild(img);
      } else {
        const icon = document.createElement('span');
        icon.className = 'att-icon';
        icon.textContent = a.kind === 'pdf' ? '📕' : a.kind === 'image' ? '🖼' : '📄';
        const name = document.createElement('span');
        name.className = 'att-name';
        name.textContent = a.name;
        el.append(icon, name);
      }
      if (removable) {
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'att-remove';
        x.dataset.removeAtt = i;
        x.setAttribute('aria-label', 'Rimuovi allegato');
        x.textContent = '✕';
        el.appendChild(x);
      }
      box.appendChild(el);
    });
    return box;
  }


  /** Prepara in background la mappa del progetto della chat (così l'agente la trova pronta, senza aspettare). */
  function preloadMap() {
    if (!settings.agentEnabled || !settings.githubToken || settings.githubScope === false) return;
    const sel = String(chatRepo() || '');
    if (/^[\w.-]+\/[\w.-]+$/.test(sel)) Tools.projectMap({ token: settings.githubToken }, sel, { noWait: true }).catch(() => {});
  }

  function renderMessages() {
    preloadMap();
    const box = $('#messages');
    const c = current();
    box.querySelectorAll('.msg').forEach((n) => n.remove());
    const msgs = (c && c.messages) || [];
    $('#emptyState').hidden = msgs.length > 0;
    updateChatBar();
    msgs.forEach((m, i) => {
      const el = messageEl(m, i);
      if (el) box.appendChild(el);
    });
    // mostra «Rigenera» solo sull'ultima risposta
    ['retry', 'retry-with'].forEach((act) => {
      box.querySelectorAll('.msg.assistant [data-act="' + act + '"]').forEach((b, i, all) => {
        b.hidden = i !== all.length - 1 || api.isBusy();
      });
    });
    box.querySelectorAll('[data-act="edit"]').forEach((b) => (b.hidden = api.isBusy()));
    updateHeader();
    scrollToBottom(true);
  }

  /** Scrive `text` in `el` evidenziando con <mark> le parole cercate (solo nodi di testo: niente HTML iniettato). */
  function highlightInto(el, text, q) {
    const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    el.textContent = '';
    if (!words.length) { el.textContent = text; return; }
    const re = new RegExp('(' + words.join('|') + ')', 'gi');
    String(text || '').split(re).forEach((part) => {
      if (!part) return;
      if (words.some((w) => part.toLowerCase() === w.replace(/\\/g, ''))) {
        const m = document.createElement('mark');
        m.textContent = part;
        el.appendChild(m);
      } else el.appendChild(document.createTextNode(part));
    });
  }

  /** Riga di una chat nell'elenco: apri, fissa/sblocca, archivia/ripristina, elimina. */
  function convLi(c, snippet, q) {
    const li = document.createElement('li');
    li.className = (c.id === api.getCurrentId() ? 'active' : '') + (c.archived ? ' archived' : '');
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'open-conv';
    open.dataset.id = c.id;
    const title = document.createElement('span');
    if (q) highlightInto(title, c.title || 'Nuova chat', q);
    else title.textContent = c.title || 'Nuova chat';
    open.appendChild(title);
    if (snippet) {
      const sn = document.createElement('small');
      sn.className = 'conv-snippet';
      highlightInto(sn, snippet, q);
      open.appendChild(sn);
    }
    const act = (dataset, label, text, on) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'conv-act' + (on ? ' on' : '');
      Object.assign(b.dataset, dataset);
      b.setAttribute('aria-label', label);
      b.title = label;
      b.textContent = text;
      return b;
    };
    const del = act({ del: c.id }, 'Elimina', '×', false);
    del.className = 'del-conv';
    li.append(open,
      act({ pin: c.id }, c.pinned ? 'Sblocca chat' : 'Fissa chat in alto', '📌', !!c.pinned),
      act({ archive: c.id }, c.archived ? 'Ripristina chat' : 'Archivia chat', c.archived ? '↩' : '🗄', !!c.archived),
      del);
    return li;
  }

  function renderConvList() {
    const ul = $('#convList');
    ul.innerHTML = '';
    const q = ($('#convSearch') && $('#convSearch').value || '').trim();
    const all = api.getConversations();
    if (q) {
      const found = searchChats(q, 50);
      if (!found.length) {
        const li = document.createElement('li');
        li.className = 'hint';
        li.style.padding = '10px';
        li.textContent = 'Nessuna chat contiene «' + q + '».';
        ul.appendChild(li);
      }
      found.forEach((r) => {
        const c = all.find((x) => x.id === r.id) || { id: r.id, title: r.title };
        ul.appendChild(convLi(c, r.snippet, q));
      });
      return;
    }
    if (!all.length) {
      ul.innerHTML = '<li class="hint" style="padding:10px">Nessuna conversazione.</li>';
      return;
    }
    const sorted = [...all].sort((a, b) => b.updated - a.updated);
    const section = (label, list) => {
      if (!list.length) return;
      const head = document.createElement('li');
      head.className = 'conv-label';
      head.textContent = label;
      ul.appendChild(head);
      list.forEach((c) => ul.appendChild(convLi(c)));
    };
    section('📌 Fissate', sorted.filter((c) => c.pinned && !c.archived));
    const order = ['Oggi', 'Ieri', 'Ultimi 7 giorni', 'Precedenti'];
    const groups = {};
    sorted.filter((c) => !c.pinned && !c.archived).forEach((c) => {
      const label = dayGroup(c.updated);
      (groups[label] || (groups[label] = [])).push(c);
    });
    order.forEach((label) => section(label, groups[label] || []));
    section('🗄 Archiviate', sorted.filter((c) => c.archived));
  }

  function dayGroup(ts) {
    const d = new Date(ts);
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const then = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const days = Math.round((start - then) / 86400000);
    if (days <= 0) return 'Oggi';
    if (days === 1) return 'Ieri';
    if (days < 7) return 'Ultimi 7 giorni';
    return 'Precedenti';
  }

    return { toast, copyText, applyTheme, updateHeader, scrollToBottom, ocrScan, attachmentsEl, preloadMap, renderMessages, renderConvList };
  };
})(window);
