/* Mia AI — schermo acceso, notifiche, ripresa automatica, note dal web.
 * Estratto da app.js (ultimi tagli): codice tale e quale, tranne busy reso
 * esplicito con api.isBusy e getWantAwake aggiunto per l'evento di visibilità.
 * keepAwake/notifyUser/scheduleResume arrivano in app.js da inoltri. */
(function (global) {
  'use strict';

  global.MiaAppResume = function (api) {
    const { settings,RESUME_WINDOW,toast,current,isConfigured,nativePlugin,resumeCount,runAssistant,checkpointSummary } = api;

  // ─── Schermo acceso mentre Mia lavora ─────────────────────
  // Su Android si usa il plugin KeepAwake (se presente), altrimenti la funzione standard del browser (Screen Wake Lock).
  let wakeSentinel = null;
  let wantAwake = false;
  async function applyAwake() {
    try {
      const native = nativePlugin('KeepAwake');
      if (wantAwake && settings.keepAwake !== false) {
        if (native && native.keepAwake) await native.keepAwake();
        else if (navigator.wakeLock && !wakeSentinel) {
          wakeSentinel = await navigator.wakeLock.request('screen');
          wakeSentinel.addEventListener('release', () => (wakeSentinel = null));
        }
      } else {
        if (native && native.allowSleep) await native.allowSleep();
        if (wakeSentinel) {
          const sent = wakeSentinel;
          wakeSentinel = null;
          await sent.release();
        }
      }
    } catch (_) {}
  }
  function keepAwake(on) {
    wantAwake = !!on;
    applyAwake();
  }

  // ─── Notifiche (lavoro finito / conferma in attesa) ───────
  // Android: plugin LocalNotifications; web: Notification API solo se il permesso
  // è già stato concesso. In ogni altro caso silenzio: mai bloccare il lavoro.
  let notifySeq = 0;
  async function notifyUser(title, body, type) {
    const prefs = settings.notificationPrefs || {};
    if (type && prefs[type] === false) return;
    if (!type && settings.notifications === false) return;
    try {
      const native = nativePlugin('LocalNotifications');
      if (native && native.schedule) {
        if (native.requestPermissions) {
          const perm = await native.requestPermissions();
          if (perm && perm.display && perm.display !== 'granted') return;
        }
        await native.schedule({ notifications: [{ id: (Date.now() % 100000) + (++notifySeq), title, body }] });
        return;
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification(title, { body });
    } catch (_) {}
  }

  // ─── Ripresa automatica dopo un'interruzione ──────────────
  let resumeTimer = 0;

  /** Riprende l'ultima chat se si è fermata per la connessione caduta (errore «riprendibile»). */
  function tryResume() {
    if (settings.autoResume === false || api.isBusy()) return;
    const c = current();
    if (!c) return;
    const last = c.messages[c.messages.length - 1];
    if (!last || !last.error || !last.resumable || !isConfigured()) return;
    if ((resumeCount[c.id] || 0) >= 3) return;
    resumeCount[c.id] = (resumeCount[c.id] || 0) + 1;
    const cp = checkpointSummary ? checkpointSummary(c) : '';
    toast(cp ? 'Riprendo dal checkpoint: ' + cp + ' (' + resumeCount[c.id] + '/3)…' : 'Riprendo il lavoro (' + resumeCount[c.id] + '/3)…');
    runAssistant(c);
  }
  function scheduleResume(ms) {
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) tryResume();
    }, ms);
  }

  /** All'avvio: se l'app è stata chiusa durante un lavoro recente, lo riprende (non se l'hai fermato tu). */
  function resumeInterrupted() {
    if (settings.autoResume === false || api.isBusy() || !isConfigured()) return;
    const c = current();
    if (!c || c.stopped || !c.messages.length || Date.now() - (c.updated || 0) > RESUME_WINDOW) return;
    let last = c.messages[c.messages.length - 1];
    if (last.error) return; // gli errori si riprendono con tryResume o con «Rigenera»
    // una richiesta di strumenti rimasta senza risultati (app chiusa mentre aspettava la conferma): si toglie e il modello la riproporrà
    if (last.role === 'assistant' && last.toolCalls && last.toolCalls.length) {
      c.messages.pop();
      last = c.messages[c.messages.length - 1];
      if (!last) return;
    }
    if (last.role !== 'tool' && last.role !== 'user') return;
    const cp = checkpointSummary ? checkpointSummary(c) : '';
    toast(cp ? 'Riprendo dal checkpoint: ' + cp + '…' : 'Riprendo il lavoro interrotto…');
    setTimeout(() => !api.isBusy() && runAssistant(c), 800);
  }

  function needsWeb(text) {
    return /\b(cerca|sul web|su internet|notizie|meteo|prezzo|oggi|attual)/i.test(text);
  }

  async function webNotes(text) {
    const q = text.replace(/^(per favore\s+)?(cerca( sul web| su internet)?)\s+/i, '').trim().slice(0, 180);
    if (!q) return '';
    toast('Cerco sul web…');
    const parts = [];
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(
        'https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&q=' + encodeURIComponent(q),
        { signal: ctrl.signal }
      );
      if (res.ok) {
        const d = await res.json();
        if (d.AbstractText) parts.push((d.Heading ? d.Heading + '\n' : '') + d.AbstractText);
        (d.RelatedTopics || []).slice(0, 4).forEach((t) => {
          if (t && t.Text) parts.push(t.Text);
        });
      }
    } catch (_) {}
    try {
      const res = await fetch(
        'https://it.wikipedia.org/w/api.php?action=opensearch&limit=2&namespace=0&format=json&origin=*&search=' +
          encodeURIComponent(q),
        { signal: ctrl.signal }
      );
      if (res.ok) {
        const d = await res.json();
        (d[1] || []).forEach((title, i) => {
          parts.push(title + (d[2] && d[2][i] ? ': ' + d[2][i] : '') + (d[3] && d[3][i] ? '\n' + d[3][i] : ''));
        });
      }
    } catch (_) {}
    clearTimeout(timer);
    return parts.join('\n\n').slice(0, 6000);
  }

  function getWantAwake() { return wantAwake; }

    return { applyAwake, keepAwake, notifyUser, scheduleResume, resumeInterrupted, needsWeb, webNotes, getWantAwake };
  };
})(window);
