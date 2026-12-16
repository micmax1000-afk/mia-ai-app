/* Mia AI — definizioni degli strumenti base (GitHub, read_webpage, note,
 * ricerca nelle chat e Memoria) e registro TOOLS/def.
 * Estratto da tools.js (piano moduli, Fase 1): il codice è spostato tale e quale.
 * tools.js lo chiama nel punto in cui la sezione stava prima, passandogli le sue
 * utilità interne; restituisce TOOLS, def e REPO_PROPS, che tools.js passa agli
 * altri moduli, così l'ordine di registrazione degli strumenti non cambia. */
(function (global) {
  'use strict';

  global.MiaToolsCore = function (api) {
    const { need, oneLine, str, clip, short, gh, repoArgs, encPath, NAME_RE, ensureWorkBranch, needRead, checkMustCount, MUST_COUNT, lineCount, checkSyntaxOrThrow, syntaxError, warmAcorn, base64ToUtf8, utf8ToBase64, MAX_RESULT, LS_NOTES } = api;

  // ─── Definizione degli strumenti ──────────────────────────
  const TOOLS = {};

  function def(name, spec) {
    TOOLS[name] = Object.assign({ name }, spec);
  }

  const REPO_PROPS = {
    owner: { type: 'string', description: 'Proprietario del repository (utente o organizzazione GitHub).' },
    repo: { type: 'string', description: 'Nome del repository.' }
  };

  // 1 — elenco repository
  def('github_list_repos', {
    description: 'Elenca i repository GitHub dell\'utente (i più recentemente aggiornati per primi).',
    parameters: {
      type: 'object',
      properties: {
        visibility: { type: 'string', enum: ['all', 'public', 'private'], description: 'Filtro di visibilità (predefinito: all).' },
        limit: { type: 'integer', description: 'Quanti repository restituire (1-100, predefinito 30).' }
      }
    },
    title: () => 'Elenca i tuoi repository',
    async run(args, ctx) {
      if (ctx.repoLock) return 'L\'agente lavora solo sul repository selezionato: ' + (str(ctx.repoScope) || '(nessuno: sceglilo in Impostazioni → GitHub)') + '.';
      const per = Math.min(100, Math.max(1, Number(args.limit) || 30));
      const vis = ['all', 'public', 'private'].includes(args.visibility) ? args.visibility : 'all';
      const list = await gh(ctx, '/user/repos?sort=updated&per_page=' + per + '&visibility=' + vis);
      if (!list.length) return 'Nessun repository.';
      return list
        .map(
          (r) =>
            r.full_name +
            (r.private ? ' [privato]' : ' [pubblico]') +
            (r.archived ? ' [archiviato]' : '') +
            ' · branch: ' +
            r.default_branch +
            (r.language ? ' · ' + r.language : '') +
            (r.description ? ' · ' + oneLine(r.description, 100) : '')
        )
        .join('\n');
    }
  });

  // 2 — crea repository
  def('github_create_repo', {
    description: 'Crea un nuovo repository GitHub per l\'utente, con un README iniziale. Privato per impostazione predefinita.',
    write: true,
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Nome del repository (lettere, numeri, trattini, punti).' },
        description: { type: 'string', description: 'Descrizione breve (facoltativa).' },
        private: { type: 'boolean', description: 'true = privato (predefinito), false = pubblico.' }
      },
      required: ['name']
    },
    title: (a) => 'Crea il repository «' + str(a.name) + '»',
    details: (a) => 'Visibilità: ' + (a.private === false ? 'PUBBLICO' : 'privato') + (a.description ? '\nDescrizione: ' + a.description : ''),
    async run(args, ctx) {
      const name = need(args, 'name');
      if (!NAME_RE.test(name)) throw new Error('Nome repository non valido (usa lettere, numeri, - _ .).');
      const r = await gh(ctx, '/user/repos', {
        method: 'POST',
        body: { name, description: str(args.description), private: args.private !== false, auto_init: true }
      });
      return 'Repository creato: ' + r.full_name + ' (' + (r.private ? 'privato' : 'pubblico') + ') — ' + r.html_url;
    }
  });

  // 3 — leggi file o cartella
  def('github_read_file', {
    maxResult: 45000,
    description:
      'Legge un file di testo di un repository oppure elenca il contenuto di una cartella (path vuoto = radice del repository). ' +
      'Restituisce al massimo ~12000 caratteri per volta: se il file è più lungo l\'esito dice «FILE INCOMPLETO»; leggi il resto con «start», oppure cerca una parola con «find» (restituisce le righe con il numero).',
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        path: { type: 'string', description: 'Percorso del file o della cartella, es. «src/index.js». Vuoto per la radice.' },
        ref: { type: 'string', description: 'Branch, tag o commit (facoltativo, predefinito: branch principale).' },
        start: { type: 'integer', description: 'Carattere da cui iniziare a leggere (per i file lunghi; predefinito 0).' },
        length: { type: 'integer', description: 'Quanti caratteri leggere (500–40000, predefinito 12000).' },
        find: { type: 'string', description: 'Testo da cercare: restituisce le righe che lo contengono, con il numero di riga (senza leggere tutto il file).' }
      }),
      required: ['owner', 'repo']
    },
    title: (a) => 'Leggi ' + (str(a.path) || '/') + ' in ' + str(a.owner) + '/' + str(a.repo),
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const q = args.ref ? '?ref=' + encodeURIComponent(args.ref) : '';
      let d = await gh(ctx, base + '/contents/' + encPath(args.path) + q, { allow404: !!args._workRef });
      if (!d && args._workRef) d = await gh(ctx, base + '/contents/' + encPath(args.path)); // il branch di lavoro non esiste ancora: si legge il principale
      if (Array.isArray(d)) {
        if (!d.length) return 'Cartella vuota.';
        return d.map((f) => (f.type === 'dir' ? '📁 ' : '📄 ') + f.path + (f.type === 'file' ? ' (' + f.size + ' B)' : '')).join('\n');
      }
      if (d.type !== 'file') return 'Elemento di tipo «' + d.type + '»: non leggibile come testo.';
      if (!d.content) return 'File troppo grande o non leggibile via API (' + d.size + ' byte).';
      let text;
      try {
        text = base64ToUtf8(d.content);
      } catch (_) {
        return 'File binario: non leggibile come testo.';
      }
      if (text.includes('\u0000')) return 'File binario: non leggibile come testo.';
      const total = text.length;
      const head = 'File ' + d.path + ' (' + d.size + ' byte, ' + total + ' caratteri)';
      if (args.find) {
        const needle = str(args.find).toLowerCase();
        const lines = text.split('\n');
        const hits = [];
        lines.forEach((l, i) => l.toLowerCase().includes(needle) && hits.push('riga ' + (i + 1) + ': ' + clip(l.trim(), 200)));
        if (!hits.length) return head + '\n\nNessuna riga contiene «' + str(args.find) + '».';
        return head + ' — ' + lines.length + ' righe\n\n' + hits.slice(0, 60).join('\n') + (hits.length > 60 ? '\n[…altre ' + (hits.length - 60) + ' righe…]' : '');
      }
      const start = Math.min(Math.max(parseInt(args.start, 10) || 0, 0), total);
      const len = Math.min(Math.max(parseInt(args.length, 10) || MAX_RESULT, 500), 40000);
      let end = Math.min(start + len, total);
      if (end < total) {
        const nl = text.lastIndexOf('\n', end - 1); // si taglia a fine riga
        if (nl > start + len / 2) end = nl + 1;
      }
      let out = head + (start > 0 || end < total ? ' — MOSTRATI i caratteri ' + start + '–' + end + ' di ' + total : '') + '\n\n' + text.slice(start, end);
      if (end < total)
        out +=
          '\n\n[FILE INCOMPLETO: restano ' + (total - end) + ' caratteri. Leggi il resto con start=' + end + ' oppure cerca con «find». ' +
          'NON riscrivere questo file con github_write_file (perderesti la parte che non hai letto): per cambiarlo usa github_edit_file.]';
      return out;
    }
  });

  // 4 — crea o modifica file
  def('github_write_file', {
    description:
      'Crea un nuovo file o sostituisce per intero il contenuto di un file esistente, con un commit. ' +
      'Per cambiare poche righe di un file esistente usa invece github_edit_file. Sostituisci un file per intero solo se lo hai letto TUTTO (se la lettura dice «FILE INCOMPLETO» non farlo): ' +
      'se il nuovo contenuto è molto più corto dell\'originale l\'utente dovrà confermare di nuovo.',
    write: true,
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        path: { type: 'string', description: 'Percorso del file, es. «docs/guida.md».' },
        content: { type: 'string', description: 'Contenuto COMPLETO del file (oppure, con partial=true, la PRIMA parte di un file nuovo lungo).' },
        partial: { type: 'boolean', description: 'true = file nuovo scritto a pezzi: questa è la prima parte, le altre si aggiungono con github_append_file (la sintassi si controlla all\'ultimo pezzo).' },
        must_count: MUST_COUNT,
        message: { type: 'string', description: 'Messaggio del commit.' },
        branch: { type: 'string', description: 'Branch di destinazione (facoltativo, predefinito: branch principale).' }
      }),
      required: ['owner', 'repo', 'path', 'content', 'message']
    },
    title: (a) => (a.partial ? 'Inizia «' : 'Scrivi «') + str(a.path) + (a.partial ? '» (prima parte) in ' : '» in ') + str(a.owner) + '/' + str(a.repo) + (a.branch ? ' (branch ' + a.branch + ')' : ''),
    details: (a) => 'Commit: ' + str(a.message) + (a.branch ? '\nBranch: ' + a.branch : '') + '\nNuovo contenuto: ' + lineCount(a.content) + ' righe, ' + str(a.content).length + ' caratteri\n\n' + clip(str(a.content), 1200),
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const path = need(args, 'path');
      const message = need(args, 'message');
      if (typeof args.content !== 'string') throw new Error('Parametro mancante: «content».');
      if (ctx.workBranch && args.branch === ctx.workBranch) await ensureWorkBranch(ctx, base, args.branch);
      const refQ = args.branch ? '?ref=' + encodeURIComponent(args.branch) : '';
      const url = base + '/contents/' + encPath(path);
      const existing = await gh(ctx, url + refQ, { allow404: true });
      if (existing && Array.isArray(existing)) throw new Error('«' + path + '» è una cartella, non un file.');
      let oldText = null;
      if (existing && existing.content) {
        try {
          oldText = base64ToUtf8(existing.content);
        } catch (_) {}
      }
      if (existing && existing.sha) needRead(ctx, Object.assign({}, args, { path }), true);
      checkMustCount(args.must_count, oldText || '', args.content, path);
      await warmAcorn();
      if (args.partial && existing && existing.sha) throw new Error('«' + path + '» esiste già: partial=true serve solo per iniziare un file NUOVO. Per aggiungere in fondo usa github_append_file.');
      const note = args.partial ? ' File in costruzione: aggiungi le altre parti con github_append_file (last=true sull\'ultima, così si controlla la sintassi).' : checkSyntaxOrThrow(path, oldText, args.content);
      // protezione: un file esistente che si riduce di molto di solito è una riscrittura parziale (il modello ha letto solo l'inizio):
      // si chiede all'utente una seconda conferma, con le dimensioni, e senza conferma non si scrive.
      if (existing && existing.content) {
        let oldLen = 0;
        try {
          oldLen = base64ToUtf8(existing.content).length;
        } catch (_) {}
        const newLen = args.content.length;
        if (oldLen > 2000 && newLen < oldLen * 0.5) {
          const ok = ctx.confirm
            ? await ctx.confirm({
                title: 'ATTENZIONE: «' + path + '» passa da ' + oldLen + ' a ' + newLen + ' caratteri (−' + Math.round(100 - (newLen * 100) / oldLen) + '%)',
                details: 'Il file esistente verrebbe SOSTITUITO da uno molto più corto: se non te l\'aspetti, rifiuta. Il vecchio contenuto resta comunque nella cronologia di GitHub.',
                danger: true
              })
            : false;
          if (!ok)
            throw new Error(
              'Scrittura annullata: «' + path + '» passerebbe da ' + oldLen + ' a ' + newLen + ' caratteri (sembra una riscrittura parziale). ' +
                'Non riscrivere il file: leggilo per intero (start/find) e cambia solo le parti necessarie con github_edit_file.'
            );
        }
      }
      const body = { message, content: utf8ToBase64(args.content) };
      if (args.branch) body.branch = args.branch;
      if (existing && existing.sha) body.sha = existing.sha;
      const r = await gh(ctx, url, { method: 'PUT', body });
      return (
        (existing ? 'File aggiornato: ' : 'File creato: ') + path + (args.branch ? ' (branch ' + args.branch + ')' : '') + ' — commit ' + short(r.commit && r.commit.sha) +
        ' — righe: ' + (oldText != null ? lineCount(oldText) + ' → ' : '') + lineCount(args.content) + '.' + note + ' — ' + (r.content && r.content.html_url)
      );
    }
  });

  // 4b — aggiunge in fondo a un file (per scrivere file lunghi a pezzi, con modelli che hanno poco spazio per rispondere)
  def('github_append_file', {
    description:
      'Aggiunge testo IN FONDO a un file di GitHub, senza riscrivere il resto. Serve a scrivere file lunghi a pezzi: crea il file con github_write_file (partial=true) e poi aggiungi una parte alla volta (100–150 righe) con questo strumento; ' +
      'sull\'ultima parte metti last=true: si controlla la sintassi del file finito (js/json). Il testo va esattamente in coda (aggiungi tu un a capo iniziale se serve).',
    write: true,
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        path: { type: 'string', description: 'Percorso del file (deve esistere).' },
        content: { type: 'string', description: 'Testo da aggiungere in fondo.' },
        last: { type: 'boolean', description: 'true se è l\'ultima parte: si controlla che il file finito sia valido.' },
        must_count: MUST_COUNT,
        message: { type: 'string', description: 'Messaggio del commit.' },
        branch: { type: 'string', description: 'Branch (facoltativo).' }
      }),
      required: ['owner', 'repo', 'path', 'content', 'message']
    },
    title: (a) => 'Aggiungi ' + lineCount(a.content) + ' righe in fondo a «' + str(a.path) + '»' + (a.last ? ' (ultima parte)' : '') + ' in ' + str(a.owner) + '/' + str(a.repo),
    details: (a) => 'Commit: ' + str(a.message) + (a.branch ? '\nBranch: ' + a.branch : '') + '\nRighe: −0 / +' + lineCount(a.content) + '\n\n' + clip(str(a.content), 1200),
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const path = need(args, 'path');
      const message = need(args, 'message');
      if (typeof args.content !== 'string' || !args.content) throw new Error('Parametro mancante: «content».');
      needRead(ctx, Object.assign({}, args, { path }), false, 'aggiunto');
      if (ctx.workBranch && args.branch === ctx.workBranch) await ensureWorkBranch(ctx, base, args.branch);
      const url = base + '/contents/' + encPath(path);
      const file = await gh(ctx, url + (args.branch ? '?ref=' + encodeURIComponent(args.branch) : ''), { allow404: true });
      if (!file) throw new Error('«' + path + '» non esiste: crealo prima con github_write_file (partial=true per la prima parte).');
      if (Array.isArray(file) || !file.content) throw new Error('«' + path + '» non è un file di testo leggibile.');
      const before = base64ToUtf8(file.content);
      const after = before + args.content;
      checkMustCount(args.must_count, before, after, path);
      let note = '';
      if (args.last) {
        await warmAcorn();
        const bad = syntaxError(path, after);
        if (bad) throw new Error('Ultima parte NON aggiunta: il file finito non sarebbe valido (' + bad + '). Il file su GitHub non è cambiato. Controlla la fine del file (github_read_file con find) e correggi l\'ultima parte.');
        if (bad === null) note = ' Il file finito è sintatticamente valido.';
      }
      const body = { message, content: utf8ToBase64(after), sha: file.sha };
      if (args.branch) body.branch = args.branch;
      const r = await gh(ctx, url, { method: 'PUT', body });
      const lines = after.split('\n');
      const tail = lines.slice(-3).map((l, k) => String(lines.length - 2 + k).padStart(6) + ' | ' + clip(l, 160)).join('\n');
      return (
        'Aggiunte ' + lineCount(args.content) + ' righe in fondo a ' + path + (args.branch ? ' (branch ' + args.branch + ')' : '') + ' — righe ' + lineCount(before) + ' → ' + lines.length +
        ' — commit ' + short(r.commit && r.commit.sha) + '.' + note + (args.last ? '' : ' Continua con la parte successiva (last=true sull\'ultima).') + '\nFine del file adesso:\n' + tail
      );
    }
  });

  // 5 — elimina file
  def('github_delete_file', {
    description: 'Elimina un file da un repository, con un commit.',
    write: true,
    danger: true,
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        path: { type: 'string', description: 'Percorso del file da eliminare.' },
        message: { type: 'string', description: 'Messaggio del commit.' },
        branch: { type: 'string', description: 'Branch (facoltativo, predefinito: branch principale).' }
      }),
      required: ['owner', 'repo', 'path', 'message']
    },
    title: (a) => 'ELIMINA «' + str(a.path) + '» da ' + str(a.owner) + '/' + str(a.repo),
    details: (a) => 'Commit: ' + str(a.message) + (a.branch ? '\nBranch: ' + a.branch : ''),
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const path = need(args, 'path');
      const message = need(args, 'message');
      if (ctx.workBranch && args.branch === ctx.workBranch) await ensureWorkBranch(ctx, base, args.branch);
      const refQ = args.branch ? '?ref=' + encodeURIComponent(args.branch) : '';
      const url = base + '/contents/' + encPath(path);
      const existing = await gh(ctx, url + refQ);
      if (Array.isArray(existing) || !existing.sha) throw new Error('«' + path + '» non è un file eliminabile.');
      const body = { message, sha: existing.sha };
      if (args.branch) body.branch = args.branch;
      const r = await gh(ctx, url, { method: 'DELETE', body });
      return 'File eliminato: ' + path + ' — commit ' + short(r.commit && r.commit.sha);
    }
  });

  // 6 — crea branch
  def('github_create_branch', {
    description: 'Crea un nuovo branch a partire da un branch esistente.',
    write: true,
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        branch: { type: 'string', description: 'Nome del nuovo branch.' },
        from: { type: 'string', description: 'Branch di partenza (facoltativo, predefinito: branch principale).' }
      }),
      required: ['owner', 'repo', 'branch']
    },
    title: (a) => 'Crea il branch «' + str(a.branch) + '» in ' + str(a.owner) + '/' + str(a.repo),
    details: (a) => (a.from ? 'Parte da: ' + a.from : 'Parte dal branch principale'),
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const branch = need(args, 'branch');
      let from = str(args.from).trim();
      if (!from) from = (await gh(ctx, base)).default_branch;
      const ref = await gh(ctx, base + '/git/ref/heads/' + encPath(from));
      await gh(ctx, base + '/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha: ref.object.sha } });
      return 'Branch creato: ' + branch + ' (da ' + from + ', ' + short(ref.object.sha) + ')';
    }
  });

  // 7 — branch e commit
  def('github_list_branches_commits', {
    description: 'Elenca i branch di un repository oppure gli ultimi commit di un branch.',
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        what: { type: 'string', enum: ['branches', 'commits'], description: '«branches» per i branch, «commits» per gli ultimi commit.' },
        branch: { type: 'string', description: 'Solo per «commits»: branch (facoltativo, predefinito: principale).' },
        limit: { type: 'integer', description: 'Quanti elementi (1-50, predefinito 15).' }
      }),
      required: ['owner', 'repo', 'what']
    },
    title: (a) => (a.what === 'commits' ? 'Ultimi commit' : 'Branch') + ' di ' + str(a.owner) + '/' + str(a.repo),
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const per = Math.min(50, Math.max(1, Number(args.limit) || 15));
      if (args.what === 'commits') {
        const q = '?per_page=' + per + (args.branch ? '&sha=' + encodeURIComponent(args.branch) : '');
        const list = await gh(ctx, base + '/commits' + q);
        if (!list.length) return 'Nessun commit.';
        return list
          .map((c) => short(c.sha) + ' · ' + str(c.commit.author && c.commit.author.date).slice(0, 10) + ' · ' + oneLine(c.commit.message, 100))
          .join('\n');
      }
      if (args.what !== 'branches') throw new Error('«what» deve essere «branches» o «commits».');
      const list = await gh(ctx, base + '/branches?per_page=' + per);
      return list.map((b) => b.name + (b.protected ? ' [protetto]' : '')).join('\n') || 'Nessun branch.';
    }
  });

  // 8 — issue
  def('github_issues', {
    description:
      'Gestisce le issue di un repository: «list» (elenco), «read» (dettaglio con commenti), «create» (nuova issue), «comment» (aggiunge un commento).',
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        action: { type: 'string', enum: ['list', 'read', 'create', 'comment'], description: 'Azione da eseguire.' },
        number: { type: 'integer', description: 'Numero dell\'issue (per read e comment).' },
        title: { type: 'string', description: 'Titolo (per create).' },
        body: { type: 'string', description: 'Testo dell\'issue o del commento (per create e comment).' },
        state: { type: 'string', enum: ['open', 'closed', 'all'], description: 'Per list: stato (predefinito open).' }
      }),
      required: ['owner', 'repo', 'action']
    },
    write: (a) => a.action === 'create' || a.action === 'comment',
    title: (a) => {
      const r = str(a.owner) + '/' + str(a.repo);
      if (a.action === 'create') return 'Apri una issue in ' + r + ': «' + str(a.title) + '»';
      if (a.action === 'comment') return 'Commenta l\'issue #' + str(a.number) + ' in ' + r;
      if (a.action === 'read') return 'Leggi l\'issue #' + str(a.number) + ' in ' + r;
      return 'Elenca le issue di ' + r;
    },
    details: (a) => clip(str(a.body), 1200),
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const action = args.action;
      if (action === 'list') {
        const state = ['open', 'closed', 'all'].includes(args.state) ? args.state : 'open';
        const list = await gh(ctx, base + '/issues?per_page=30&state=' + state);
        if (!list.length) return 'Nessuna issue (' + state + ').';
        return list
          .map((i) => '#' + i.number + (i.pull_request ? ' [PR]' : '') + ' [' + i.state + '] ' + oneLine(i.title, 100) + ' — ' + i.user.login)
          .join('\n');
      }
      if (action === 'create') {
        const i = await gh(ctx, base + '/issues', { method: 'POST', body: { title: need(args, 'title'), body: str(args.body) } });
        return 'Issue creata: #' + i.number + ' — ' + i.html_url;
      }
      const num = Math.floor(Number(args.number));
      if (!num || num < 1) throw new Error('Parametro mancante: «number».');
      if (action === 'comment') {
        const c = await gh(ctx, base + '/issues/' + num + '/comments', { method: 'POST', body: { body: need(args, 'body') } });
        return 'Commento aggiunto all\'issue #' + num + ' — ' + c.html_url;
      }
      if (action === 'read') {
        const i = await gh(ctx, base + '/issues/' + num);
        const cs = i.comments ? await gh(ctx, base + '/issues/' + num + '/comments?per_page=20') : [];
        let out = '#' + i.number + ' [' + i.state + '] ' + i.title + '\nAutore: ' + i.user.login + '\n\n' + clip(i.body || '(nessun testo)', 5000);
        cs.forEach((c) => (out += '\n\n— ' + c.user.login + ':\n' + clip(c.body, 1500)));
        return clip(out);
      }
      throw new Error('Azione non valida: usa list, read, create o comment.');
    }
  });

  // 9 — pagina web
  def('read_webpage', {
    description:
      'Legge il testo di una pagina web pubblica (http/https). Utile per documentazione, articoli, README. ' +
      'Prova prima l\'indirizzo diretto; se il sito lo blocca usa il servizio r.jina.ai.',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', description: 'Indirizzo completo, es. «https://example.com/pagina».' } },
      required: ['url']
    },
    title: (a) => 'Leggi la pagina ' + str(a.url),
    async run(args, ctx) {
      const url = need(args, 'url');
      if (!/^https?:\/\//i.test(url)) throw new Error('Servono indirizzi http:// o https://');
      let text = null;
      try {
        const res = await fetch(url, { signal: ctx.signal });
        if (res.ok) text = await res.text();
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
      }
      let via = 'diretto';
      if (text == null) {
        via = 'r.jina.ai';
        const res = await fetch('https://r.jina.ai/' + url, { signal: ctx.signal, headers: { Accept: 'text/plain' } });
        if (!res.ok) throw new Error('Pagina non raggiungibile [HTTP ' + res.status + ']');
        text = await res.text();
      } else if (/<html|<!doctype/i.test(text.slice(0, 500))) {
        // HTML grezzo: estrai il testo
        const doc = new DOMParser().parseFromString(text, 'text/html');
        doc.querySelectorAll('script,style,noscript,svg,nav,footer,header').forEach((n) => n.remove());
        text = (doc.title ? doc.title + '\n\n' : '') + (doc.body ? doc.body.innerText || doc.body.textContent : '');
        text = text.replace(/\n{3,}/g, '\n\n');
      }
      return '[' + url + ' — via ' + via + ']\n\n' + clip(text.trim() || '(pagina vuota)');
    }
  });

  // 10 — note locali
  function loadNotes() {
    try {
      const v = JSON.parse(localStorage.getItem(LS_NOTES) || '[]');
      return Array.isArray(v) ? v : [];
    } catch (_) {
      return [];
    }
  }
  function saveNotes(list) {
    try {
      localStorage.setItem(LS_NOTES, JSON.stringify(list));
    } catch (_) {
      throw new Error('Memoria piena: non riesco a salvare la nota.');
    }
  }

  def('notes', {
    description:
      'Note personali salvate sul telefono: «save» (salva o aggiorna una nota per titolo), «list» (elenco), «read» (legge per titolo), «delete» (elimina per titolo), «search» (cerca parole nel titolo e nel testo di tutte le note).',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['save', 'list', 'read', 'delete', 'search'], description: 'Azione da eseguire.' },
        query: { type: 'string', description: 'Parole da cercare nei titoli e nei testi delle note (per search).' },
        title: { type: 'string', description: 'Titolo della nota (per save, read, delete).' },
        text: { type: 'string', description: 'Testo della nota (per save).' }
      },
      required: ['action']
    },
    write: (a) => a.action === 'delete',
    title: (a) => {
      if (a.action === 'delete') return 'Elimina la nota «' + str(a.title) + '»';
      if (a.action === 'save') return 'Salva la nota «' + str(a.title) + '»';
      if (a.action === 'read') return 'Leggi la nota «' + str(a.title) + '»';
      if (a.action === 'search') return 'Cerca «' + str(a.query) + '» nelle note';
      return 'Elenca le note';
    },
    async run(args) {
      const list = loadNotes();
      const find = (t) => list.findIndex((n) => n.title.toLowerCase() === str(t).trim().toLowerCase());
      if (args.action === 'list') {
        if (!list.length) return 'Nessuna nota.';
        return list.map((n) => '• ' + n.title + ' (' + new Date(n.updated).toLocaleDateString('it-IT') + ')').join('\n');
      }
      if (args.action === 'search') {
        const words = need(args, 'query').toLowerCase().split(/\s+/).filter(Boolean);
        const hits = list.filter((n) => words.every((w) => (n.title + '\n' + n.text).toLowerCase().includes(w)));
        if (!hits.length) return 'Nessuna nota contiene «' + str(args.query) + '».';
        return hits.map((n) => '• ' + n.title + ': ' + clip(str(n.text).replace(/\s+/g, ' ').slice(0, 160))).join('\n');
      }
      if (args.action === 'save') {
        const title = need(args, 'title');
        const i = find(title);
        const note = { title, text: str(args.text), updated: Date.now() };
        if (i >= 0) list[i] = note;
        else list.push(note);
        saveNotes(list);
        return (i >= 0 ? 'Nota aggiornata: ' : 'Nota salvata: ') + title;
      }
      const i = find(need(args, 'title'));
      if (i < 0) throw new Error('Nota non trovata.');
      if (args.action === 'read') return list[i].title + '\n\n' + clip(list[i].text);
      if (args.action === 'delete') {
        const t = list[i].title;
        list.splice(i, 1);
        saveNotes(list);
        return 'Nota eliminata: ' + t;
      }
      throw new Error('Azione non valida: usa save, list, read, delete o search.');
    }
  });

  // ─── Ricerca nelle chat e Memoria ─────────────────────────
  def('search_chats', {
    description: 'Cerca parole nelle conversazioni salvate sul dispositivo (titoli, messaggi, nomi degli allegati). Restituisce titolo, data e un estratto.',
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'Parole da cercare (devono comparire tutte).' } }, required: ['query'] },
    title: (a) => 'Cerca «' + str(a.query) + '» nelle chat',
    async run(args, ctx) {
      const found = ctx.searchChats ? ctx.searchChats(need(args, 'query')) : [];
      if (!found.length) return 'Nessuna chat contiene «' + str(args.query) + '».';
      return found.map((r) => '• ' + r.title + ' (' + new Date(r.updated).toLocaleDateString('it-IT') + ')' + (r.snippet ? ': ' + r.snippet : '')).join('\n');
    }
  });

  def('memory', {
    description:
      'Memoria personale dell\'utente, aggiunta a ogni conversazione. Con «block» (fatti, preferenze o progetti) lavori sulla memoria a blocchi; senza, sulla Memoria libera riga per riga. «add» propone di salvare una voce: l\'app chiede SEMPRE conferma all\'utente prima di salvare, quindi non chiedere conferma a parole e non dire che hai salvato finché lo strumento non conferma. «list» elenca, «remove» toglie le voci che contengono il testo dato. Proponi solo ciò che l\'utente chiede di ricordare o che è chiaramente stabile; mai password o dati sensibili.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'list', 'remove'], description: 'Azione da eseguire.' },
        block: { type: 'string', enum: ['fatti', 'preferenze', 'progetti'], description: 'Blocco della memoria personale (facoltativo: senza, Memoria libera).' },
        text: { type: 'string', description: 'Il fatto da ricordare (add) o parte del testo da togliere (remove).' }
      },
      required: ['action']
    },
    write: (a) => a.action === 'add' || a.action === 'remove',
    title: (a) => (a.action === 'add' ? 'Salvare in memoria' + (a.block ? ' (' + a.block + ')' : '') + ': «' + str(a.text) + '»?' : a.action === 'remove' ? 'Dimentica: «' + str(a.text) + '»' : 'Mostra la memoria'),
    async run(args, ctx) {
      // memoria a blocchi: stessa conferma dell'app (write), mai salvataggio silenzioso
      if (args.block) {
        if (!['fatti', 'preferenze', 'progetti'].includes(args.block)) throw new Error('Blocco non valido: usa fatti, preferenze o progetti.');
        if (!ctx.getPersonalMemory || !ctx.setPersonalMemory) throw new Error('Memoria a blocchi non disponibile.');
        const mem = ctx.getPersonalMemory();
        const list = Array.isArray(mem[args.block]) ? mem[args.block] : [];
        if (args.action === 'list') return list.length ? list.map((l) => '• ' + l).join('\n') : 'Il blocco «' + args.block + '» è vuoto.';
        const text = need(args, 'text').trim().replace(/\s+/g, ' ').slice(0, 300);
        if (args.action === 'add') {
          if (list.some((l) => l.toLowerCase() === text.toLowerCase())) return 'Già in memoria (' + args.block + '): ' + text;
          if (list.length >= 50) throw new Error('Blocco «' + args.block + '» pieno: togli qualche voce prima.');
          mem[args.block] = list.concat(text);
          ctx.setPersonalMemory(mem);
          return 'Salvato in memoria (' + args.block + '), con l\'approvazione dell\'utente: ' + text;
        }
        if (args.action === 'remove') {
          const keep = list.filter((l) => !l.toLowerCase().includes(text.toLowerCase()));
          if (keep.length === list.length) return 'Nessuna voce di «' + args.block + '» contiene «' + text + '».';
          mem[args.block] = keep;
          ctx.setPersonalMemory(mem);
          return 'Tolte ' + (list.length - keep.length) + ' voci da «' + args.block + '».';
        }
        throw new Error('Azione non valida: usa add, list o remove.');
      }
      if (!ctx.getMemory) throw new Error('Memoria non disponibile.');
      const lines = ctx.getMemory().split('\n').map((l) => l.trim()).filter(Boolean);
      if (args.action === 'list') return lines.length ? lines.map((l) => '• ' + l).join('\n') : 'La memoria è vuota.';
      const text = need(args, 'text').trim().replace(/\s*\n\s*/g, ' ');
      if (args.action === 'add') {
        if (lines.some((l) => l.toLowerCase() === text.toLowerCase())) return 'Già in memoria: ' + text;
        if (lines.join('\n').length + text.length > 3800) throw new Error('Memoria piena: togli qualche riga prima.');
        lines.push(text);
        ctx.setMemory(lines.join('\n'));
        return 'Ricordato: ' + text;
      }
      if (args.action === 'remove') {
        const keep = lines.filter((l) => !l.toLowerCase().includes(text.toLowerCase()));
        if (keep.length === lines.length) return 'Nessuna riga contiene «' + text + '».';
        ctx.setMemory(keep.join('\n'));
        return 'Tolte ' + (lines.length - keep.length) + ' righe dalla memoria.';
      }
      throw new Error('Azione non valida: usa add, list o remove.');
    }
  });

  // ─── Documenti interrogabili (libreria locale, punto 5) ──
  def('search_documents', {
    description:
      'Cerca nei documenti che l\'utente ha salvato nella libreria locale di Mia (Impostazioni → Documenti interrogabili): restituisce i pezzi più pertinenti per parole chiave, ognuno con la sua fonte. ' +
      'Usalo quando la domanda riguarda il contenuto di quei documenti. Nella risposta cita SEMPRE la fonte di ogni informazione presa dai pezzi (titolo del documento e numero del pezzo, es. [Fonte: titolo — pezzo 2]); se i pezzi non bastano, dillo invece di inventare.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Parole chiave della domanda (poche parole significative).' },
        limit: { type: 'integer', description: 'Quanti pezzi restituire (1-8, predefinito 5).' }
      },
      required: ['query']
    },
    title: (a) => 'Cerca nei documenti: «' + oneLine(a.query, 80) + '»',
    async run(args, ctx) {
      const q = need(args, 'query');
      const docs = ctx.getDocuments ? ctx.getDocuments() : [];
      if (!docs.length) return 'La libreria documenti è vuota: l\'utente può aggiungere documenti in Impostazioni → Istruzioni, memoria e aspetto → Documenti interrogabili.';
      if (!global.MiaPersonal || !global.MiaPersonal.searchDocuments) throw new Error('Libreria documenti non disponibile.');
      const hits = global.MiaPersonal.searchDocuments(docs, q, args.limit);
      if (!hits.length) return 'Nessun pezzo dei ' + docs.length + ' documenti contiene le parole cercate («' + oneLine(q, 80) + '»). Dillo all\'utente: non inventare il contenuto dei documenti.';
      return 'Pezzi pertinenti dalla libreria locale. Cita la fonte di ogni informazione (titolo e pezzo) e non aggiungere fatti che i pezzi non dicono:\n\n' +
        hits.map((h) => '[Fonte: ' + h.title + ' — pezzo ' + h.index + '/' + h.of + (h.source ? ' (' + h.source + ')' : '') + ']\n' + clip(h.text, 1500)).join('\n\n');
    }
  });

    return { TOOLS, def, REPO_PROPS };
  };
})(window);
