/* Mia AI — strumenti GitHub avanzati (ricerca nel codice, pull request, workflow,
 * controlli sul commit di testa di una pull request).
 * Estratto da tools.js (piano moduli, Fase 1): il codice è spostato tale e quale.
 * tools.js lo chiama nel punto in cui la sezione stava prima, passandogli le sue
 * utilità interne, così l'ordine di registrazione degli strumenti non cambia. */
(function (global) {
  'use strict';

  global.MiaToolsGithub = function (api) {
    const { def, need, oneLine, str, clip, short, gh, whoami, repoArgs, encPath, NAME_RE, REPO_PROPS } = api;

  // ─── GitHub avanzato: ricerca nel codice, pull request, workflow ─
  // 17 — cerca nel codice
  def('github_search_code', {
    description:
      'Cerca testo o codice nei repository GitHub (solo branch principale). Senza owner/repo cerca in tutti i repository dell\'utente.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Testo da cercare, es. «function login» o «TODO».' },
        owner: { type: 'string', description: 'Limita a un proprietario (facoltativo).' },
        repo: { type: 'string', description: 'Limita a un repository (facoltativo, richiede owner).' }
      },
      required: ['query']
    },
    title: (a) => 'Cerca «' + oneLine(a.query, 60) + '» nel codice' + (a.repo ? ' di ' + str(a.owner) + '/' + str(a.repo) : ''),
    async run(args, ctx) {
      const q = need(args, 'query');
      let scope = '';
      if (args.owner && args.repo) {
        repoArgs(args);
        scope = ' repo:' + args.owner + '/' + args.repo;
      } else if (args.owner) {
        if (!NAME_RE.test(str(args.owner))) throw new Error('Proprietario non valido.');
        scope = ' user:' + args.owner;
      } else {
        const me = await whoami(ctx.token, ctx.signal);
        if (me) scope = ' user:' + me;
      }
      const d = await gh(ctx, '/search/code?per_page=15&q=' + encodeURIComponent(q + scope), {
        accept: 'application/vnd.github.text-match+json'
      });
      if (!d.items || !d.items.length) return 'Nessun risultato.';
      return (
        d.total_count + ' risultati (primi ' + d.items.length + '):\n' +
        d.items
          .map((i) => {
            const frag = (i.text_matches && i.text_matches[0] && oneLine(i.text_matches[0].fragment, 160)) || '';
            return i.repository.full_name + ' · ' + i.path + (frag ? '\n   …' + frag + '…' : '');
          })
          .join('\n')
      );
    }
  });

  // 18 — pull request
  // ─── Controlli (test, build) sul commit di testa di una pull request ───
  /** { verdict: 'green'|'red'|'pending'|'none', text, failedRuns:[id] } da check-runs e stati classici del commit. */
  async function checksOf(ctx, base, sha) {
    const items = [];
    try {
      const d = await gh(ctx, base + '/commits/' + sha + '/check-runs?per_page=50');
      (d.check_runs || []).forEach((c) => {
        const m = /\/actions\/runs\/(\d+)/.exec(str(c.details_url) + ' ' + str(c.html_url));
        items.push({ name: c.name, state: c.status !== 'completed' ? 'pending' : ['success', 'skipped', 'neutral'].includes(c.conclusion) ? 'ok' : 'bad', raw: c.status === 'completed' ? c.conclusion : c.status, run: m ? m[1] : '' });
      });
    } catch (_) {}
    try {
      const st = await gh(ctx, base + '/commits/' + sha + '/status');
      (st.statuses || []).forEach((x) => items.push({ name: x.context, state: x.state === 'success' ? 'ok' : x.state === 'pending' ? 'pending' : 'bad', raw: x.state, run: '' }));
    } catch (_) {}
    if (!items.length) return { verdict: 'none', text: 'nessun controllo (test o build) trovato per il commit ' + short(sha) + '.', failedRuns: [] };
    const bad = items.filter((x) => x.state === 'bad');
    const pend = items.filter((x) => x.state === 'pending');
    const icon = (x) => (x.state === 'ok' ? '✅' : x.state === 'bad' ? '❌' : '⏳');
    const verdict = bad.length ? 'red' : pend.length ? 'pending' : 'green';
    const head = verdict === 'red' ? '❌ FALLITI ' + bad.length + ' su ' + items.length : verdict === 'pending' ? '⏳ IN CORSO ' + pend.length + ' su ' + items.length : '✅ tutti passati (' + items.length + ')';
    const failedRuns = [...new Set(bad.map((x) => x.run).filter(Boolean))];
    return {
      verdict,
      failedRuns,
      text:
        head + ' sul commit ' + short(sha) + '\n' + items.map((x) => '  ' + icon(x) + ' ' + x.name + ' · ' + x.raw + (x.run ? ' · run_id ' + x.run : '')).join('\n') +
        (verdict === 'red' ? '\nLeggi gli errori con github_actions action=read_run' + (failedRuns.length ? ' run_id=' + failedRuns[0] : '') + ', correggi e ricontrolla. Non dire che è tutto a posto.' : verdict === 'pending' ? '\nAspetta e ricontrolla prima di dire il risultato o di unire.' : '')
    };
  }

  def('github_pull_requests', {
    description:
      'Gestisce le pull request: «list» (elenco), «read» (dettaglio con file modificati, diff ed esito dei controlli: test e build), «create» (nuova PR da un branch), «comment» (commento), «merge» (unisce la PR; rifiutata se un controllo è fallito o in corso, se ci sono conflitti o se è una bozza).',
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        action: { type: 'string', enum: ['list', 'read', 'create', 'comment', 'merge'], description: 'Azione da eseguire.' },
        number: { type: 'integer', description: 'Numero della PR (per read, comment, merge).' },
        title: { type: 'string', description: 'Titolo (per create).' },
        body: { type: 'string', description: 'Descrizione della PR o testo del commento.' },
        head: { type: 'string', description: 'Branch con le modifiche (per create).' },
        base: { type: 'string', description: 'Branch di destinazione (per create; predefinito: branch principale).' },
        method: { type: 'string', enum: ['merge', 'squash', 'rebase'], description: 'Per merge: tipo di unione (predefinito squash).' },
        state: { type: 'string', enum: ['open', 'closed', 'all'], description: 'Per list: stato (predefinito open).' }
      }),
      required: ['owner', 'repo', 'action']
    },
    write: (a) => ['create', 'comment', 'merge'].includes(a.action),
    danger: (a) => a.action === 'merge',
    title: (a) => {
      const r = str(a.owner) + '/' + str(a.repo);
      if (a.action === 'create') return 'Apri una pull request in ' + r + ': «' + str(a.title) + '» (' + str(a.head) + ' → ' + (str(a.base) || 'principale') + ')';
      if (a.action === 'merge') return 'UNISCI la pull request #' + str(a.number) + ' in ' + r + ' (' + (a.method || 'squash') + ')';
      if (a.action === 'comment') return 'Commenta la PR #' + str(a.number) + ' in ' + r;
      if (a.action === 'read') return 'Leggi la PR #' + str(a.number) + ' in ' + r;
      return 'Elenca le pull request di ' + r;
    },
    details: (a) => clip(str(a.body), 1200),
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const action = args.action;
      if (action === 'list') {
        const state = ['open', 'closed', 'all'].includes(args.state) ? args.state : 'open';
        const list = await gh(ctx, base + '/pulls?per_page=20&state=' + state);
        if (!list.length) return 'Nessuna pull request (' + state + ').';
        return list
          .map((p) => '#' + p.number + ' [' + (p.merged_at ? 'merged' : p.state) + (p.draft ? ', bozza' : '') + '] ' + oneLine(p.title, 90) + ' — ' + p.user.login + ' (' + p.head.ref + ' → ' + p.base.ref + ')')
          .join('\n');
      }
      if (action === 'create') {
        const head = need(args, 'head');
        let baseBranch = str(args.base).trim();
        if (!baseBranch) baseBranch = (await gh(ctx, base)).default_branch;
        const p = await gh(ctx, base + '/pulls', {
          method: 'POST',
          body: { title: need(args, 'title'), head, base: baseBranch, body: str(args.body) }
        });
        return 'Pull request creata: #' + p.number + ' — ' + p.html_url;
      }
      const num = Math.floor(Number(args.number));
      if (!num || num < 1) throw new Error('Parametro mancante: «number».');
      if (action === 'comment') {
        const c = await gh(ctx, base + '/issues/' + num + '/comments', { method: 'POST', body: { body: need(args, 'body') } });
        return 'Commento aggiunto alla PR #' + num + ' — ' + c.html_url;
      }
      if (action === 'merge') {
        const method = ['merge', 'squash', 'rebase'].includes(args.method) ? args.method : 'squash';
        // prima di unire: niente bozze, niente conflitti, nessun controllo rosso o in corso; si unisce solo il commit controllato
        const p = await gh(ctx, base + '/pulls/' + num);
        if (p.merged) return 'La pull request #' + num + ' è già stata unita.';
        if (p.state !== 'open') throw new Error('Non unisco: la pull request #' + num + ' è chiusa.');
        if (p.draft) throw new Error('Non unisco: la pull request #' + num + ' è una bozza.');
        if (p.mergeable === false || p.mergeable_state === 'dirty') throw new Error('Non unisco: la pull request #' + num + ' ha conflitti con «' + p.base.ref + '». Vanno risolti prima.');
        const ck = await checksOf(ctx, base, p.head.sha);
        if (ck.verdict === 'red') throw new Error('Non unisco: ci sono controlli FALLITI sulla pull request #' + num + '.\n' + ck.text);
        if (ck.verdict === 'pending') throw new Error('Non unisco: i controlli della pull request #' + num + ' sono ancora in corso.\n' + ck.text);
        const r = await gh(ctx, base + '/pulls/' + num + '/merge', { method: 'PUT', body: { merge_method: method, sha: p.head.sha } });
        return ((r && r.message) || 'Pull request #' + num + ' unita (' + method + ').') + '\nControlli: ' + ck.text;
      }
      if (action === 'read') {
        const p = await gh(ctx, base + '/pulls/' + num);
        const files = await gh(ctx, base + '/pulls/' + num + '/files?per_page=30');
        let out =
          '#' + p.number + ' [' + (p.merged ? 'merged' : p.state) + (p.draft ? ', bozza' : '') + '] ' + p.title +
          '\n' + p.head.ref + ' → ' + p.base.ref + ' · autore ' + p.user.login +
          (p.merged ? '' : ' · unibile: ' + (p.mergeable_state || 'n/d')) +
          '\n' + p.changed_files + ' file, +' + p.additions + ' −' + p.deletions +
          (p.merged ? '' : '\nControlli: ' + (await checksOf(ctx, base, p.head.sha)).text) +
          '\n\n' + clip(p.body || '(nessuna descrizione)', 2000) + '\n\nFile modificati:';
        files.forEach((f) => {
          out += '\n\n▸ ' + f.filename + ' (' + f.status + ', +' + f.additions + ' −' + f.deletions + ')' + (f.patch ? '\n' + clip(f.patch, 1800) : '');
        });
        return clip(out);
      }
      throw new Error('Azione non valida: usa list, read, create, comment o merge.');
    }
  });

  // 19 — GitHub Actions
  async function ghText(ctx, url) {
    const res = await fetch(url, {
      headers: { Authorization: 'Bearer ' + ctx.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      signal: ctx.signal
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.text();
  }

  def('github_actions', {
    description:
      'GitHub Actions (test e build): «list_runs» (ultime esecuzioni), «read_run» (esito dei job, passaggi falliti e log degli errori), ' +
      '«run_workflow» (avvia un workflow su un branch), «rerun_failed» (rilancia i job falliti), «branch_status» (esito dei test e dei build sull\'ultimo commit di un branch: di serie il branch di lavoro; usalo a fine lavoro prima di proporre la pull request).',
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        action: { type: 'string', enum: ['list_runs', 'read_run', 'run_workflow', 'rerun_failed', 'branch_status'], description: 'Azione da eseguire.' },
        run_id: { type: 'integer', description: 'ID dell\'esecuzione (per read_run e rerun_failed; si ottiene da list_runs).' },
        workflow: { type: 'string', description: 'Nome del file del workflow, es. «build-apk.yml» (per run_workflow).' },
        ref: { type: 'string', description: 'Branch su cui avviare il workflow, o filtro per list_runs.' }
      }),
      required: ['owner', 'repo', 'action']
    },
    write: (a) => a.action === 'run_workflow' || a.action === 'rerun_failed',
    title: (a) => {
      const r = str(a.owner) + '/' + str(a.repo);
      if (a.action === 'run_workflow') return 'Avvia il workflow «' + str(a.workflow) + '» su ' + (str(a.ref) || 'branch principale') + ' in ' + r;
      if (a.action === 'rerun_failed') return 'Rilancia i job falliti dell\'esecuzione ' + str(a.run_id) + ' in ' + r;
      if (a.action === 'read_run') return 'Leggi l\'esecuzione ' + str(a.run_id) + ' di ' + r;
      if (a.action === 'branch_status') return 'Controlla i test del branch ' + (str(a.ref) || 'di lavoro') + ' in ' + r;
      return 'Elenca le esecuzioni di Actions in ' + r;
    },
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const action = args.action;
      if (action === 'list_runs') {
        const q = '?per_page=10' + (args.ref ? '&branch=' + encodeURIComponent(args.ref) : '');
        const d = await gh(ctx, base + '/actions/runs' + q);
        if (!d.workflow_runs.length) return 'Nessuna esecuzione.';
        return d.workflow_runs
          .map((r) => r.id + ' · ' + r.name + ' · ' + r.head_branch + ' · ' + (r.status === 'completed' ? r.conclusion : r.status) + ' · ' + r.created_at.slice(0, 16).replace('T', ' ') + ' · ' + short(r.head_sha))
          .join('\n');
      }
      if (action === 'branch_status') {
        let br = str(args.ref).trim() || str(ctx.workBranch).trim();
        if (!br) br = (await gh(ctx, base)).default_branch;
        const ref = await gh(ctx, base + '/git/ref/heads/' + encPath(br), { allow404: true });
        if (!ref) return 'Il branch «' + br + '» non esiste ancora (nessuna modifica è stata fatta).';
        const sha = ref.object.sha;
        const d = await gh(ctx, base + '/actions/runs?head_sha=' + sha + '&per_page=20');
        const runs = d.workflow_runs || [];
        if (!runs.length)
          return 'Branch «' + br + '», commit ' + short(sha) + ': nessun test o build risulta avviato per questo commit. Se il repository ha dei workflow potrebbero non partire sui branch (controlla i trigger) oppure essere ancora in coda: riprova tra poco. Non dire che i test sono passati.';
        const line = (r) => '  ' + r.name + ' · ' + (r.status === 'completed' ? r.conclusion : r.status) + ' · id ' + r.id;
        const running = runs.filter((r) => r.status !== 'completed');
        const failed = runs.filter((r) => r.status === 'completed' && !['success', 'skipped', 'neutral'].includes(r.conclusion));
        const verdict = running.length ? 'ANCORA IN CORSO: aspetta e riprova prima di dire il risultato.' : failed.length ? 'FALLITI: leggi gli errori con read_run e correggi, oppure dillo all\'utente.' : 'Tutti passati.';
        return 'Branch «' + br + '», commit ' + short(sha) + ': ' + verdict + '\n' + runs.map(line).join('\n');
      }
      if (action === 'run_workflow') {
        const wf = need(args, 'workflow');
        if (!/^[A-Za-z0-9_.-]+$/.test(wf)) throw new Error('Nome del workflow non valido.');
        let ref = str(args.ref).trim();
        if (!ref) ref = (await gh(ctx, base)).default_branch;
        await gh(ctx, base + '/actions/workflows/' + encodeURIComponent(wf) + '/dispatches', { method: 'POST', body: { ref } });
        return 'Workflow «' + wf + '» avviato su ' + ref + '. Usa list_runs tra qualche secondo per vedere l\'esecuzione.';
      }
      const id = Math.floor(Number(args.run_id));
      if (!id || id < 1) throw new Error('Parametro mancante: «run_id» (si ottiene con list_runs).');
      if (action === 'rerun_failed') {
        await gh(ctx, base + '/actions/runs/' + id + '/rerun-failed-jobs', { method: 'POST' });
        return 'Rilanciati i job falliti dell\'esecuzione ' + id + '.';
      }
      if (action === 'read_run') {
        const run = await gh(ctx, base + '/actions/runs/' + id);
        const jobs = (await gh(ctx, base + '/actions/runs/' + id + '/jobs?per_page=30')).jobs;
        let out = run.name + ' · ' + run.head_branch + ' · ' + (run.status === 'completed' ? run.conclusion : run.status) + ' · ' + run.html_url;
        for (const j of jobs) {
          out += '\n\nJob «' + j.name + '»: ' + (j.status === 'completed' ? j.conclusion : j.status);
          const bad = (j.steps || []).filter((s) => s.conclusion === 'failure');
          if (bad.length) out += '\n  Passaggi falliti: ' + bad.map((s) => s.name).join('; ');
          if (j.conclusion === 'failure') {
            let detail = '';
            try {
              const log = await ghText(ctx, 'https://api.github.com' + base + '/actions/jobs/' + j.id + '/logs');
              detail = '\n  Ultime righe del log:\n' + log.split('\n').slice(-60).join('\n').slice(-3500);
            } catch (_) {
              try {
                const an = await gh(ctx, base + '/check-runs/' + j.id + '/annotations');
                if (an && an.length) detail = '\n  Errori segnalati:\n' + an.slice(0, 10).map((x) => '  - ' + oneLine(x.message, 300)).join('\n');
              } catch (_2) {}
              if (!detail) detail = '\n  (log non leggibile da qui: aprilo su ' + j.html_url + ')';
            }
            out += detail;
          }
        }
        return clip(out);
      }
      throw new Error('Azione non valida: usa list_runs, read_run, run_workflow, rerun_failed o branch_status.');
    }
  });
  };
})(window);
