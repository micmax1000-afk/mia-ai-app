/* Mia AI — sincronizzazione chat con il repository GitHub privato.
 * Estratto da app.js (ultimi tagli): codice tale e quale, tranne lo stato
 * mutabile reso esplicito (api.isBusy, get/setConversations, get/setCurrentId,
 * setLastSync: 8 righe). lastSync resta in app.js; toast/renderMessages/
 * renderConvList/cleanConversation arrivano da inoltri in app.js. */
(function (global) {
  'use strict';

  global.MiaAppSync = function (api) {
    const { $,Files,settings,LS_SETTINGS,save,persistConvs,current,cleanConversation,toast,renderConvList,renderMessages } = api;

  // ─── Sincronizzazione chat (repository GitHub privato) ────
  let syncing = false;

  function syncStatus(msg) {
    const el = $('#syncStatus');
    if (el) el.textContent = msg;
  }

  /** auto = true: avvio/uscita dall'app (silenziosa se non è configurata). */
  async function syncNow(auto) {
    if (!window.MiaSync) return;
    if (!settings.syncRepo || !settings.githubToken) {
      if (!auto) toast('Imposta token GitHub e repository privato per la sincronizzazione');
      return;
    }
    if (syncing) return;
    if (api.isBusy()) {
      if (!auto) toast('Aspetta la fine della risposta, poi sincronizza');
      return;
    }
    syncing = true;
    syncStatus('Sincronizzazione in corso…');
    try {
      const r = await window.MiaSync.sync({
        token: settings.githubToken,
        repo: settings.syncRepo,
        local: {
          conversations: api.getConversations(),
          deleted: settings.deletedChats || {},
          memory: { text: settings.memory || '', updated: settings.memoryUpdated || 0 }
        },
        clean: cleanConversation
      });
      if (api.isBusy()) throw new Error('Sincronizzazione rimandata: è iniziata una risposta.');
      // applica il risultato senza sostituire gli oggetti che non cambiano
      const local = new Map(api.getConversations().map((c) => [c.id, c]));
      const keep = [];
      let added = 0;
      let updated = 0;
      r.conversations.forEach((c) => {
        const ex = local.get(c.id);
        if (r.fromRemote.has(c.id)) {
          if (ex) {
            const files = ex.messages.map((m) => m.files);
            Object.assign(ex, c);
            ex.messages.forEach((m, i) => files[i] && !m.files && (m.files = files[i]));
            keep.push(ex);
            updated++;
          } else {
            keep.push(c);
            added++;
          }
        } else keep.push(ex || c);
      });
      const gone = api.getConversations().filter((c) => !keep.includes(c));
      const removed = gone.length;
      dropFiles(gone);
      api.setConversations(keep);
      settings.deletedChats = r.deleted;
      if (r.memoryFromRemote) {
        settings.memory = r.memory.text;
        settings.memoryUpdated = r.memory.updated;
        $('#memory').value = settings.memory; // il pannello è aperto: altrimenti alla chiusura riscriverebbe il testo vecchio
      }
      save(LS_SETTINGS, settings);
      if (api.getCurrentId() && !current()) api.setCurrentId(null);
      persistConvs();
      renderConvList();
      renderMessages();
      api.setLastSync(Date.now());
      const txt =
        'Sincronizzato alle ' + new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) +
        ' · ' + added + ' nuove, ' + updated + ' aggiornate' + (removed > 0 ? ', ' + removed + ' eliminate' : '') + (r.pushed ? ' · inviato' : '');
      syncStatus(txt);
      if (!auto) toast('Chat sincronizzate');
    } catch (e) {
      const msg = e && e.message ? e.message : 'Sincronizzazione non riuscita';
      syncStatus('⚠️ ' + msg);
      if (!auto) toast(msg);
    } finally {
      syncing = false;
    }
  }

  /** Elimina dall'archivio i file creati dagli strumenti nelle conversazioni indicate. */
  function dropFiles(convs) {
    (convs || []).forEach((c) =>
      c.messages.forEach((m) => (m.files || []).forEach((f) => Files.del(f.id).catch(() => {})))
    );
  }

    return { syncNow, dropFiles };
  };
})(window);
