/* Mia AI — secondo parere, riepilogo del lavoro, annulla modifiche, push risposta.
 * Estratto da app.js (ultimi tagli): codice tale e quale, tranne busy reso
 * esplicito con api.isBusy. undoButton/taskStart/shareDoc/shareText arrivano
 * in app.js da inoltri perché rendering e giro agente sono chiamati prima. */
(function (global) {
  'use strict';

  global.MiaAppUndo = function (api) {
    const { Files,GH,Tools,settings,toast,copyText,persistConvs,renderMessages,chatRepo,workBranch,askConfirm,toolContext,nativePlugin,openSettings } = api;

  // ─── Secondo parere e riepilogo (condivisione con altre app) ───
  // Niente chiavi e niente richieste: si prepara un testo completo e si apre il pannello «Condividi» di Android (o si copia / scarica nel browser).
  const CHANGE_TOOLS = new Set(['github_write_file', 'github_append_file', 'github_edit_file', 'github_delete_lines', 'github_edit_structure', 'github_delete_file', 'github_create_branch', 'create_file', 'create_zip', 'create_pdf', 'create_xlsx', 'create_svg']);
  const clipTxt = (t, n) => {
    t = String(t || '').trim();
    return t.length > n ? t.slice(0, n) + '\n[…tagliato…]' : t;
  };

  /** Indice della richiesta dell'utente da cui parte il lavoro che finisce al messaggio `index` (ultima richiesta «vera», ≥ 40 caratteri). */
  function taskStart(c, index) {
    let any = -1;
    for (let i = index - 1; i >= 0; i--) {
      const m = c.messages[i];
      if (m.role !== 'user' || m.appGate) continue; // il messaggio del cancello di verifica non è una nuova richiesta
      if (any < 0) any = i;
      if (String(m.content || '').trim().length >= 40) return i;
    }
    return any;
  }
  const toolMsgs = (c, from, to) => c.messages.slice(Math.max(0, from), to).filter((m) => m.role === 'tool');
  const hasWorkImpl = (c, index) => toolMsgs(c, taskStart(c, index), index).length > 0;

  // ─── Annulla le modifiche di una risposta (commit registrati dagli strumenti GitHub) ───
  function turnStart(c, index) {
    for (let i = index - 1; i >= 0; i--) if (c.messages[i].role === 'user') return i;
    return -1;
  }
  const turnCommitTools = (c, index) => toolMsgs(c, turnStart(c, index) + 1, index).filter((m) => m.commits && m.commits.length);
  function undoButton(c, index, msg) {
    if (!c || (msg.toolCalls && msg.toolCalls.length)) return ''; // solo sulla risposta finale del turno
    const t = turnCommitTools(c, index);
    if (!t.length) return '';
    if (t.every((m) => m.undone)) return '<span class="undone-tag">↶ modifiche annullate</span>';
    return '<button type="button" data-act="undo">Annulla modifiche</button>';
  }
  async function undoTurn(c, index) {
    if (api.isBusy()) return toast('Aspetta che Mia finisca il lavoro in corso.');
    const tms = turnCommitTools(c, index).filter((m) => !m.undone);
    const commits = [].concat(...tms.map((m) => m.commits));
    if (!commits.length) return;
    const ctx = toolContext();
    let plan;
    try {
      plan = await Tools.undoPlan(ctx, commits);
    } catch (e) {
      return toast('Non riesco a controllare i file su GitHub: ' + ((e && e.message) || e));
    }
    const later = plan.filter((p) => p.changedAfter);
    const onMain = plan.filter((p) => !p.branch);
    const details =
      plan.map((p) => '• ' + p.path + ' (' + (p.branch ? 'branch ' + p.branch : 'branch principale') + '): ' + p.action + (p.changedAfter ? ' — ⚠️ cambiato dopo' : '')).join('\n') +
      (later.length ? '\n\n⚠️ ' + later.length + ' file sono stati cambiati dopo questa risposta: annullando si perdono anche quelle modifiche.' : '') +
      (onMain.length ? '\n\n⚠️ Alcune modifiche sono sul branch principale.' : '') +
      '\n\nOgni file torna com\'era prima di questa risposta, con un nuovo commit (la cronologia su GitHub resta).';
    const yes = await askConfirm({ title: 'Annulla le modifiche di questa risposta (' + plan.length + ' file)', details, danger: !!(later.length || onMain.length) });
    if (!yes) return;
    try {
      const done = await Tools.undoApply(ctx, plan, 'Annulla le modifiche di Mia: ' + plan.map((p) => p.path).join(', ').slice(0, 200));
      tms.forEach((m) => (m.undone = true));
      const msg = c.messages[index];
      msg.context = (msg.context ? msg.context + '\n' : '') + '[Nota dell\'app: l\'utente ha ANNULLATO le modifiche di questa risposta; i file sono tornati com\'erano prima: ' + done.join('; ') + '.]';
      c.updated = Date.now();
      persistConvs();
      renderMessages();
      toast('Modifiche annullate: ' + done.length + ' file');
    } catch (e) {
      toast('Annullamento non riuscito: ' + ((e && e.message) || e));
    }
  }
  const filesOf = (tools) => [...new Set(tools.map((m) => (/«([^»]+)»/.exec(m.title || '') || [])[1]).filter(Boolean))];
  const commitOf = (m) => (/commit ([0-9a-f]{7})/.exec(String(m.content || '')) || [])[1];

  function secondOpinionText(c, index) {
    const from = taskStart(c, index);
    const req = from >= 0 ? c.messages[from].content : '';
    const changes = toolMsgs(c, from, index).filter((m) => m.ok && CHANGE_TOOLS.has(m.name));
    let out =
      'Vorrei un secondo parere. Sono l\'utente di Mia, un\'app di chat con un assistente AI. Qui sotto trovi la mia richiesta, cosa ha fatto l\'assistente e cosa ha risposto.\n\n' +
      '## Richiesta\n' + clipTxt(req, 1500) + '\n';
    if (changes.length) {
      out += '\n## Modifiche fatte (' + changes.length + ')\n';
      changes.slice(-12).forEach((m) => {
        out += '- ' + (m.title || m.name) + '\n' + clipTxt(String(m.content || '').split('\n').slice(0, 12).join('\n'), 450).replace(/^/gm, '    ') + '\n';
      });
    }
    out +=
      '\n## Risposta dell\'assistente\n' + clipTxt(c.messages[index].content, 2500) + '\n\n' +
      '## Domanda\nControlla il lavoro: ci sono errori, cose dimenticate o rischi (dati persi, file rotti, riferimenti non aggiornati, modifiche non richieste)? Cosa correggeresti? Rispondi in italiano, con punti brevi; se proponi modifiche al codice, mostrale esattamente.';
    return out;
  }

  function workSummaryText(c, index) {
    const from = taskStart(c, index);
    const tools = toolMsgs(c, from, index);
    let out = '# Riepilogo del lavoro\n\n**Richiesta:** ' + clipTxt(from >= 0 ? c.messages[from].content : '', 1200) + '\n';
    if (chatRepo()) out += '\n**Repository:** ' + chatRepo() + (settings.githubUseBranch !== false ? ' · branch di lavoro: ' + workBranch() : '') + '\n';
    out += '\n## Azioni (' + tools.length + ')\n';
    tools.forEach((m, i) => {
      const cm = commitOf(m);
      out += i + 1 + '. ' + (m.denied ? '⛔ rifiutata' : m.ok ? '✓' : '✗') + ' ' + (m.title || m.name) + (cm ? ' — commit ' + cm : '') + '\n';
      if (!m.ok && !m.denied) out += '    ' + clipTxt(String(m.content || '').split('\n')[0], 200) + '\n';
    });
    const changed = filesOf(tools.filter((m) => m.ok && CHANGE_TOOLS.has(m.name)));
    if (changed.length) out += '\n## File toccati\n' + changed.map((f) => '- ' + f).join('\n') + '\n';
    out += '\n## Risposta finale dell\'assistente\n' + clipTxt(c.messages[index].content, 3000) + '\n';
    return out;
  }

  async function shareDoc(text, name) {
    try {
      const how = await Files.shareBlob(new Blob([text], { type: 'text/markdown' }), name, 'text/markdown');
      if (how === 'downloaded') toast('File scaricato: ' + name);
    } catch (e) {
      toast((e && e.message) || 'Condivisione non riuscita');
    }
  }

  function askOpinion(c, index) {
    const text = secondOpinionText(c, index);
    c.opinionAt = Date.now();
    persistConvs();
    toast('Scegli l\'app a cui chiedere il parere; poi condividi la risposta con Mia');
    if (text.length > 7500) shareDoc(text, 'secondo-parere.md');
    else shareText(text);
  }

  async function shareText(text) {
    const body = String(text || '').trim();
    if (!body) return;
    const Share = nativePlugin('Share');
    try {
      if (Share) {
        await Share.share({ title: 'Mia', text: body.slice(0, 8000), dialogTitle: 'Condividi con…' });
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: 'Mia', text: body.slice(0, 8000) });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
    copyText(body);
    toast('Copiato. Da qui puoi incollarlo in un’altra app.');
  }

  async function pushAnswer(text) {
    const body = String(text || '').trim();
    if (!body) return;
    if (!settings.githubToken || !settings.githubRepo || settings.githubRepo.indexOf('/') < 1) {
      toast('In Impostazioni scegli il token e il repository');
      openSettings();
      return;
    }
    const slash = settings.githubRepo.indexOf('/');
    const owner = settings.githubRepo.slice(0, slash);
    const repo = settings.githubRepo.slice(slash + 1);
    const path = 'note/mia-' + new Date().toISOString().slice(0, 10) + '-' + Date.now() + '.md';
    toast('Invio su GitHub…');
    try {
      await GH.putFile(settings.githubToken, owner, repo, path, body, 'Risposta da Mia');
      toast('Salvato in ' + settings.githubRepo);
    } catch (e) {
      toast(e.message || 'Push non riuscito');
    }
  }

    return { taskStart, hasWorkImpl, undoButton, undoTurn, workSummaryText, shareDoc, askOpinion, shareText, pushAnswer };
  };
})(window);
