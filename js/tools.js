/* Mia AI — strumenti per la modalità agente (GitHub, web, note) */
(function (global) {
  'use strict';

  const MAX_RESULT = 12000; // caratteri massimi restituiti al modello per ogni strumento
  const LS_NOTES = 'miaai_v1_notes';
  const NAME_RE = /^[A-Za-z0-9_.-]+$/;

  // ─── Utilità ──────────────────────────────────────────────
  function clip(s, n) {
    s = String(s == null ? '' : s);
    const max = n || MAX_RESULT;
    return s.length > max ? s.slice(0, max) + '\n[…troncato: ' + (s.length - max) + ' caratteri in più…]' : s;
  }

  /** Rende interrompibile una promessa (su Android la richiesta nativa non si ferma con l'AbortSignal): al segnale fallisce subito con AbortError. */
  function raceAbort(promise, signal) {
    if (!signal) return promise;
    return new Promise((resolve, reject) => {
      const stop = () => reject(Object.assign(new Error('Interrotto'), { name: 'AbortError' }));
      if (signal.aborted) return stop();
      signal.addEventListener('abort', stop, { once: true });
      promise.then(
        (v) => {
          signal.removeEventListener('abort', stop);
          resolve(v);
        },
        (e) => {
          signal.removeEventListener('abort', stop);
          reject(e);
        }
      );
    });
  }

  function str(v) {
    return v == null ? '' : String(v);
  }

  function need(args, key) {
    const v = str(args[key]).trim();
    if (!v) throw new Error('Parametro mancante: «' + key + '».');
    return v;
  }

  function repoArgs(args) {
    const owner = need(args, 'owner');
    const repo = need(args, 'repo');
    if (!NAME_RE.test(owner) || !NAME_RE.test(repo)) throw new Error('Nome di proprietario o repository non valido.');
    return { owner, repo, base: '/repos/' + owner + '/' + repo };
  }

  // ─── Limite al repository selezionato ─────────────────────
  // Con ctx.repoLock l'agente può usare GitHub SOLO sul repository scelto nelle Impostazioni (ctx.repoScope = «proprietario/nome»):
  // owner/repo omessi si completano, un altro repository viene rifiutato, la ricerca nel codice è sempre limitata a quel repository.
  const REPO_SCOPED = ['github_read_file', 'github_write_file', 'github_delete_file', 'github_create_branch', 'github_list_branches_commits', 'github_issues', 'github_pull_requests', 'github_actions', 'github_edit_file', 'github_delete_lines', 'github_compare', 'github_outline', 'github_edit_structure', 'github_append_file'];
  function applyScope(name, args, ctx) {
    if (!ctx || !ctx.repoLock || !/^github_/.test(name)) return args;
    const sel = str(ctx.repoScope).trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(sel))
      throw new Error('Nessun repository selezionato in questa chat: l\'agente usa GitHub solo sul repository scelto (riquadro «📁» sopra la casella di scrittura). Chiedi all\'utente di sceglierlo.');
    const [owner, repo] = sel.split('/');
    if (name === 'github_create_repo') throw new Error('Non consentito: l\'agente può lavorare solo sul repository selezionato (' + sel + ') e non può crearne altri.');
    if (name === 'github_list_repos') return args;
    const a = Object.assign({}, args);
    if (name === 'github_search_code') {
      a.owner = owner;
      a.repo = repo;
      return a;
    }
    if (REPO_SCOPED.includes(name)) {
      if (!str(a.owner).trim()) a.owner = owner;
      if (!str(a.repo).trim()) a.repo = repo;
      if (str(a.owner).toLowerCase() !== owner.toLowerCase() || str(a.repo).toLowerCase() !== repo.toLowerCase())
        throw new Error('Repository non consentito: «' + str(a.owner) + '/' + str(a.repo) + '». L\'agente può leggere e modificare solo il repository selezionato (' + sel + ').');
    }
    return a;
  }

  // ─── Branch di lavoro ──────────────────────────────────────
  // Con ctx.workBranch le scritture dell'agente vanno SEMPRE su quel branch (mai sul principale) e le letture
  // partono da lì; il branch si crea da solo dal principale e, se non ha commit propri, viene riallineato al principale.
  const BRANCH_WRITES = ['github_write_file', 'github_edit_file', 'github_delete_file', 'github_delete_lines', 'github_edit_structure', 'github_append_file'];
  function applyBranch(name, args, ctx) {
    const wb = ctx && str(ctx.workBranch).trim();
    if (!wb) return args;
    if (BRANCH_WRITES.includes(name)) return Object.assign({}, args, { branch: wb });
    if ((name === 'github_read_file' || name === 'github_outline') && !str(args.ref).trim()) return Object.assign({}, args, { ref: wb, _workRef: true });
    return args;
  }
  const branchReady = {};
  async function ensureWorkBranch(ctx, base, branch) {
    const key = base + '#' + branch;
    if (branchReady[key]) return;
    const repo = await gh(ctx, base);
    const main = repo.default_branch;
    if (branch === main) throw new Error('Il branch di lavoro non può essere il branch principale («' + main + '»).');
    const mainRef = await gh(ctx, base + '/git/ref/heads/' + encPath(main));
    const existing = await gh(ctx, base + '/git/ref/heads/' + encPath(branch), { allow404: true });
    if (!existing) {
      await gh(ctx, base + '/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha: mainRef.object.sha } });
    } else if (existing.object && existing.object.sha !== mainRef.object.sha) {
      // nessun commit proprio sul branch ma il principale è andato avanti (es. dopo l'unione): si riallinea, senza forzare
      const cmp = await gh(ctx, base + '/compare/' + encodeURIComponent(main) + '...' + encodeURIComponent(branch), { allow404: true });
      if (cmp && cmp.ahead_by === 0 && cmp.behind_by > 0)
        await gh(ctx, base + '/git/refs/heads/' + encPath(branch), { method: 'PATCH', body: { sha: mainRef.object.sha, force: false } });
    }
    branchReady[key] = true;
  }

  // ─── Leggere prima di scrivere ─────────────────────────────
  // ctx.readGuard attiva il controllo; ctx.readState = { read:Set, full:Set } (chiavi «owner/repo/path» in minuscolo) viene ricavato dall'app
  // dalla cronologia della chat: read = file letto (anche solo in parte o con find) o creato/modificato dal modello, full = letto per intero.
  const fileKey = (a) => (str(a.owner) + '/' + str(a.repo) + '/' + encPath(a.path)).toLowerCase();
  function needRead(ctx, args, full, what) {
    if (!ctx || !ctx.readGuard || !ctx.readState) return;
    const key = fileKey(args);
    if (full ? ctx.readState.full.has(key) : ctx.readState.read.has(key)) return;
    throw new Error(
      full
        ? 'Non ho scritto nulla: «' + str(args.path) + '» esiste già e in questa chat non l\'hai letto per intero (la lettura può essere parziale). Non sostituire il file intero: leggilo con github_read_file e cambia solo le parti necessarie con github_edit_file (o github_delete_lines).'
        : 'Non ho ' + what + ' nulla: in questa chat non hai ancora letto «' + str(args.path) + '». Leggilo prima con github_read_file (o cerca con «find» la parte da cambiare), poi riprova.'
    );
  }

  // ─── Regole sul contenuto: «quante volte compare un testo» ─
  const MUST_COUNT = {
    type: 'array',
    description:
      'Regole da rispettare (consigliate per i file di dati): dopo l\'operazione ogni «text» deve comparire «equals» volte nel file, oppure variare di «change» rispetto a prima. Se una regola non è rispettata non si salva nulla. Esempio: [{"text":"front:","equals":4012}].',
    items: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Testo da contare (per esempio «front:»).' },
        equals: { type: 'integer', description: 'Numero esatto di occorrenze dopo l\'operazione.' },
        change: { type: 'integer', description: 'Variazione rispetto a prima (per esempio -1003).' }
      },
      required: ['text']
    }
  };
  const countOcc = (t, s) => (s ? str(t).split(s).length - 1 : 0);
  function checkMustCount(rules, before, after, path) {
    if (!Array.isArray(rules) || !rules.length) return;
    rules.forEach((r, i) => {
      const text = str(r && r.text);
      if (!text) throw new Error('Regola ' + (i + 1) + ': «text» è vuoto.');
      const hasEq = r.equals != null && r.equals !== '';
      const hasCh = r.change != null && r.change !== '';
      if (!hasEq && !hasCh) throw new Error('Regola ' + (i + 1) + ' («' + text + '»): serve «equals» oppure «change».');
      const b = countOcc(before, text);
      const a = countOcc(after, text);
      const bad = hasEq ? a !== Number(r.equals) : a - b !== Number(r.change);
      if (bad)
        throw new Error(
          'Modifica NON salvata: la regola su «' + oneLine(text, 40) + '» non è rispettata (' + str(path) + '): prima compariva ' + b + ' volte, dopo ' + a + ' volte, ' +
            (hasEq ? 'attese ' + Number(r.equals) : 'attesa una variazione di ' + Number(r.change) + ' (è ' + (a - b) + ')') + '. Il file su GitHub non è cambiato. Controlla cosa stai cambiando.'
        );
    });
  }

  // ─── Regole del progetto (file nel repository) ─────────────
  const rulesCache = {};
  /** Legge MIA.md (o AGENTS.md, CLAUDE.md) dal branch principale del repository: regole che valgono per quel progetto. Restituisce { name, text } o null. */
  async function projectRules(ctx, sel) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(str(sel)) || !ctx.token) return null;
    const hit = rulesCache[sel];
    if (hit && Date.now() - hit.t < 300000) return hit.v;
    let v = null;
    for (const name of ['MIA.md', 'AGENTS.md', 'CLAUDE.md']) {
      try {
        const d = await gh(ctx, '/repos/' + sel + '/contents/' + name, { allow404: true });
        if (d && d.content && !Array.isArray(d)) {
          v = { name, text: clip(base64ToUtf8(d.content), 4000) };
          break;
        }
      } catch (_) {
        break; // niente token valido o rete: nessuna regola, il lavoro continua
      }
    }
    rulesCache[sel] = { t: Date.now(), v };
    return v;
  }

  // ─── Controllo della sintassi (js/json) prima di salvare ──
  // Con acorn (caricato solo quando serve, vedi warmAcorn) si controllano anche i moduli (import/export) e si dà la posizione dell'errore;
  // senza acorn (non ancora caricato o caricamento fallito) resta il vecchio controllo con new Function.
  // Restituisce null se il testo è valido, il messaggio d'errore se non lo è, oppure undefined se non si può controllare.
  const JS_EXT = /^(js|cjs|mjs)$/;
  function acornOpts(type) {
    return { ecmaVersion: 'latest', sourceType: type, allowHashBang: true, allowAwaitOutsideFunction: true, allowReturnOutsideFunction: type === 'script' };
  }
  function acornMessage(err) {
    const loc = err && err.loc;
    const msg = str(err && err.message).replace(/\s*\(\d+:\d+\)\s*$/, '');
    return msg + (loc ? ' (riga ' + loc.line + ', colonna ' + (loc.column + 1) + ')' : '');
  }
  /** Analizza un file js/mjs/cjs con acorn: restituisce { ast, type } oppure lancia l'errore di acorn (quello più probabile). */
  function parseJs(text) {
    const A = global.acorn;
    const looksModule = /^\s*(import|export)\b/m.test(text);
    const order = looksModule ? ['module', 'script'] : ['script', 'module'];
    let first = null;
    for (const type of order) {
      try {
        return { ast: A.parse(text, acornOpts(type)), type };
      } catch (err) {
        if (!first) first = err;
      }
    }
    throw first;
  }
  function syntaxError(path, text) {
    const ext = (/\.([a-z0-9]+)$/i.exec(str(path)) || [])[1];
    if (!ext) return undefined;
    const e = ext.toLowerCase();
    try {
      if (e === 'json') {
        JSON.parse(text);
        return null;
      }
      if (JS_EXT.test(e)) {
        if (global.acorn && global.acorn.parse) {
          try {
            parseJs(text);
            return null;
          } catch (err) {
            if (err && err.loc) return acornMessage(err);
            return undefined;
          }
        }
        if (/^\s*(import|export)\b/m.test(text)) return undefined; // moduli: senza acorn non controllabili
        try {
          new Function(text); // solo analisi: il codice NON viene eseguito
        } catch (err) {
          if (!(err instanceof SyntaxError)) return undefined;
          const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
          new AsyncFn(text); // ammette «await» al primo livello
        }
        return null;
      }
    } catch (err) {
      if (err instanceof SyntaxError) return err.message;
      return undefined;
    }
    return undefined;
  }
  function checkSyntaxOrThrow(path, before, after) {
    const now = syntaxError(path, after);
    if (now === undefined || now === null) return '';
    const prev = before == null ? null : syntaxError(path, before);
    if (prev === null)
      throw new Error(
        'Modifica NON salvata: dopo la modifica «' + path + '» non sarebbe più valido (' + now + '). Il file su GitHub non è cambiato. ' +
          'Rileggi la zona interessata (find/start) e riprova con frammenti corretti.'
      );
    return ' Attenzione: il file non risulta valido (' + now + ')' + (prev ? ', ma non lo era nemmeno prima.' : '.');
  }
  const lineCount = (t) => (t ? str(t).split('\n').length : 0);

  function encPath(p) {
    return str(p)
      .replace(/^\/+|\/+$/g, '')
      .split('/')
      .filter(Boolean)
      .map(encodeURIComponent)
      .join('/');
  }

  function utf8ToBase64(s) {
    const bytes = new TextEncoder().encode(s);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    const bin = atob(String(b64).replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function abortError() {
    const e = new Error('Interrotto');
    e.name = 'AbortError';
    return e;
  }

  // ─── GitHub ───────────────────────────────────────────────
  let cachedUser = null; // { token, login }

  async function gh(ctx, path, opts) {
    if (!ctx.token) throw new Error('Manca il token GitHub: inseriscilo in Impostazioni → Modalità agente.');
    opts = opts || {};
    const method = opts.method || 'GET';
    // anteprima (preview): nessuna scrittura; la scrittura che lo strumento farebbe viene «catturata» per mostrare le differenze
    if (ctx.preview && method !== 'GET') {
      if (/\/contents\//.test(path) && (method === 'PUT' || method === 'DELETE')) throw Object.assign(new Error('anteprima'), { previewSignal: { method, body: opts.body || {} } });
      throw new Error('Anteprima non disponibile per questa azione.');
    }
    const res = await fetch('https://api.github.com' + path, {
      method: opts.method || 'GET',
      headers: Object.assign(
        {
          Authorization: 'Bearer ' + ctx.token,
          Accept: opts.accept || 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28'
        },
        opts.body ? { 'Content-Type': 'application/json' } : {}
      ),
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctx.signal
    });
    if (res.status === 204) return null;
    let data = null;
    try {
      data = await res.json();
    } catch (_) {}
    if (!res.ok) {
      if (opts.allow404 && res.status === 404) return null;
      let msg = (data && data.message) || 'Errore GitHub';
      if (data && Array.isArray(data.errors) && data.errors.length)
        msg += ' — ' + data.errors.map((e) => (typeof e === 'string' ? e : e.message || e.code)).join('; ');
      if (res.status === 401) msg = 'Token GitHub non valido o scaduto (' + msg + ')';
      else if (res.status === 403 && /rate limit/i.test(msg)) msg = 'Limite di richieste GitHub raggiunto: riprova più tardi.';
      else if (res.status === 403 || res.status === 404) {
        msg += ' (se il repository esiste, il token potrebbe non avere accesso o i permessi necessari)';
        // dettagli per capire quale permesso manca
        const h = (n) => {
          try {
            return res.headers.get(n);
          } catch (_) {
            return null;
          }
        };
        const kind = /^github_pat_/.test(ctx.token) ? 'fine-grained' : /^gh[pousr]_/.test(ctx.token) ? 'classic o altro' : 'sconosciuto';
        const needP = h('x-accepted-github-permissions');
        const scopes = h('x-oauth-scopes');
        msg += ' — richiesta: ' + (opts.method || 'GET') + ' ' + path.split('?')[0] + ' · token: ' + kind;
        if (needP) msg += ' · permessi richiesti da GitHub: ' + needP;
        if (scopes !== null && scopes !== undefined) msg += ' · scope del token: ' + (scopes || 'nessuno');
        if (data && data.documentation_url) msg += ' · guida: ' + data.documentation_url;
      }
      throw new Error(msg + ' [HTTP ' + res.status + ']');
    }
    // ogni commit fatto su un file viene comunicato all'app (serve ad «Annulla le modifiche»)
    if (ctx.onCommit && (method === 'PUT' || method === 'DELETE') && /\/contents\//.test(path)) {
      try {
        const [b, rest] = path.split('/contents/');
        const body = opts.body || {};
        ctx.onCommit({
          base: b,
          path: rest.split('?')[0].split('/').map(decodeURIComponent).join('/'),
          branch: str(body.branch),
          oldSha: body.sha || null,
          newSha: method === 'DELETE' ? null : (data && data.content && data.content.sha) || null,
          commit: (data && data.commit && data.commit.sha) || '',
          deleted: method === 'DELETE'
        });
      } catch (_) {}
    }
    return data;
  }

  /** Login dell'utente GitHub (serve a dire al modello «chi sei») o null se il token non funziona. */
  async function whoami(token, signal) {
    if (!token) return null;
    if (cachedUser && cachedUser.token === token) return cachedUser.login;
    try {
      const u = await gh({ token, signal }, '/user');
      cachedUser = { token, login: u.login };
      return u.login;
    } catch (_) {
      return null;
    }
  }

  const short = (sha) => str(sha).slice(0, 7);
  const oneLine = (s, n) => str(s).replace(/\s+/g, ' ').trim().slice(0, n || 120);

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
      'Memoria personale dell\'utente (fatti stabili: nome, preferenze, progetti), aggiunta a ogni conversazione. «add» aggiunge una riga, «list» la elenca, «remove» toglie le righe che contengono il testo dato. Salva solo ciò che l\'utente chiede di ricordare o che è chiaramente stabile; mai password o dati sensibili.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'list', 'remove'], description: 'Azione da eseguire.' },
        text: { type: 'string', description: 'Il fatto da ricordare (add) o parte del testo da togliere (remove).' }
      },
      required: ['action']
    },
    write: (a) => a.action === 'add' || a.action === 'remove',
    title: (a) => (a.action === 'add' ? 'Ricorda: «' + str(a.text) + '»' : a.action === 'remove' ? 'Dimentica: «' + str(a.text) + '»' : 'Mostra la memoria'),
    async run(args, ctx) {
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

  // ─── File creati: js/tools-files.js ───
  const { mimeFor, safeName, fileResult, needZip, warmAcorn, base64ToBlob, ocrImages } =
    global.MiaToolsFiles({ def, need, oneLine, str });

  // ─── GitHub avanzato e controlli PR: js/tools-github.js ───
  global.MiaToolsGithub({ def, need, oneLine, str, clip, short, gh, whoami, repoArgs, encPath, NAME_RE, REPO_PROPS });

  // ─── Esecuzione JavaScript/Python in ambiente isolato: js/tools-sandbox.js ───
  const { runSandbox } = global.MiaToolsSandbox({ def, need, abortError, safeName, mimeFor, clip, str, fileResult });

  // ─── Modifica precisa e struttura: js/tools-edit.js ───
  const { parseStruct, topStatements } = global.MiaToolsEdit({
    def, need, oneLine, str, clip, short, gh, get, repoArgs, encPath, REPO_PROPS,
    ensureWorkBranch, needRead, checkMustCount, MUST_COUNT, countOcc, lineCount,
    checkSyntaxOrThrow, syntaxError, acornMessage, parseJs, warmAcorn, JS_EXT,
    base64ToUtf8, utf8ToBase64
  });

  // ─── Ricerca web: js/tools-web.js ───
  global.MiaToolsWeb({ def, need, oneLine, str });

  // ─── Piano di lavoro ───────────────────────────────────────
  // 24 — update_plan (nessun effetto: serve a organizzarsi e a mostrare i progressi)
  function planProgress(a) {
    const steps = Array.isArray(a && a.steps) ? a.steps : [];
    return { total: steps.length, done: steps.filter((s) => s && s.status === 'done').length };
  }
  def('update_plan', {
    description:
      'Scrive o aggiorna l\'elenco dei passi di un compito con più passaggi (visibile all\'utente). ' +
      'Usalo all\'inizio di un lavoro lungo e aggiornalo man mano che completi i passi. Non fa altro: dopo averlo chiamato continua con il lavoro vero.',
    parameters: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          description: 'L\'elenco completo e aggiornato dei passi.',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string', description: 'Cosa fare in questo passo.' },
              status: { type: 'string', enum: ['pending', 'in_progress', 'done'], description: 'Stato del passo.' }
            },
            required: ['text', 'status']
          }
        }
      },
      required: ['steps']
    },
    title: (a) => {
      const p = planProgress(a);
      return 'Piano di lavoro: ' + p.done + '/' + p.total + ' passi completati';
    },
    async run(args) {
      const steps = Array.isArray(args.steps) ? args.steps : [];
      if (!steps.length) throw new Error('Il piano è vuoto.');
      const p = planProgress(args);
      return 'Piano aggiornato: ' + p.done + '/' + p.total + ' completati. Continua con il prossimo passo.';
    }
  });

  // ─── Strumenti dei connettori MCP (registrati a runtime) ──
  const DYN = {}; // nome → strumento
  const DYN_BY_SERVER = {}; // id server → [nomi]

  /** Rende lo schema accettabile da Gemini e dalle API OpenAI (toglie parole chiave non supportate). */
  function cleanSchema(s, defs, depth) {
    if (!s || typeof s !== 'object' || depth > 8) return { type: 'string' };
    if (s.$ref) return cleanSchema((defs || {})[String(s.$ref).split('/').pop()] || {}, defs, depth + 1);
    let t = s.type;
    if (Array.isArray(t)) t = t.find((x) => x !== 'null') || 'string';
    const alt = s.anyOf || s.oneOf || s.allOf;
    if (!t && Array.isArray(alt)) {
      const first = alt.find((x) => x && x.type !== 'null') || {};
      const c = cleanSchema(first, defs, depth + 1);
      if (s.description && !c.description) c.description = String(s.description).slice(0, 300);
      return c;
    }
    if (!t) t = s.properties ? 'object' : s.items ? 'array' : 'string';
    const out = { type: ['string', 'number', 'integer', 'boolean', 'object', 'array'].includes(t) ? t : 'string' };
    if (s.description) out.description = String(s.description).slice(0, 300);
    if (out.type === 'string' && Array.isArray(s.enum)) out.enum = s.enum.map(String);
    if (out.type === 'object') {
      const keys = Object.keys(s.properties || {});
      if (depth > 0 && !keys.length) return { type: 'string', description: (out.description ? out.description + ' ' : '') + '(oggetto JSON scritto come testo)' };
      out.properties = {};
      keys.forEach((k) => (out.properties[k] = cleanSchema(s.properties[k], defs, depth + 1)));
      if (Array.isArray(s.required)) {
        const req = s.required.filter((k) => keys.includes(k));
        if (req.length) out.required = req;
      }
    }
    if (out.type === 'array') out.items = cleanSchema(s.items || { type: 'string' }, defs, depth + 1);
    return out;
  }

  function mcpContent(result) {
    const texts = [];
    const files = [];
    (result.content || []).forEach((c) => {
      if (c.type === 'text') texts.push(c.text);
      else if (c.type === 'image' && c.data) {
        const mime = c.mimeType || 'image/png';
        files.push({ name: 'immagine-mcp-' + (files.length + 1) + '.' + (/jpe?g/.test(mime) ? 'jpg' : /webp/.test(mime) ? 'webp' : 'png'), mime, blob: base64ToBlob(c.data, mime) });
        texts.push('[immagine allegata]');
      } else if (c.type === 'resource' && c.resource) texts.push(c.resource.text || '[risorsa ' + (c.resource.uri || '') + ']');
      else if (c.type === 'resource_link') texts.push('[collegamento: ' + (c.name || '') + ' ' + (c.uri || '') + ']');
      else if (c.type === 'audio') texts.push('[audio non mostrabile]');
    });
    if (!texts.length && result.structuredContent) texts.push(JSON.stringify(result.structuredContent, null, 2));
    return { text: texts.join('\n') || '(nessun contenuto)', files };
  }

  /** Sostituisce gli strumenti di un connettore. `disabled` = nomi da non esporre. */
  function setMcpTools(server, tools, disabled) {
    clearMcp(server.id);
    const label = server.name || str(server.url).replace(/^https?:\/\//, '').split('/')[0];
    const slug = str(label).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 12) || 'srv';
    const names = [];
    (tools || []).forEach((t) => {
      if ((disabled || []).includes(t.name)) return;
      let name = ('mcp_' + slug + '_' + t.name.replace(/[^A-Za-z0-9_-]+/g, '_')).slice(0, 64);
      while (TOOLS[name] || DYN[name]) name = name.slice(0, 60) + Math.random().toString(36).slice(2, 5);
      const readOnly = !!(t.annotations && t.annotations.readOnlyHint === true);
      const params = cleanSchema(t.inputSchema || { type: 'object', properties: {} }, (t.inputSchema && (t.inputSchema.$defs || t.inputSchema.definitions)) || {}, 0);
      if (params.type !== 'object') params.type = 'object';
      if (!params.properties) params.properties = {};
      DYN[name] = {
        name,
        mcp: true,
        description: ('[' + label + '] ' + str(t.description || t.title || t.name)).slice(0, 700),
        parameters: params,
        write: !readOnly, // senza l'indicazione «sola lettura» dal server, chiede sempre conferma
        title: () => label + ' → ' + (t.title || t.name),
        details: (a) => clip(JSON.stringify(a, null, 2), 1200),
        async run(args, ctx) {
          const r = await global.MiaMcp.call(server, t.name, args, ctx.signal);
          const out = mcpContent(r);
          if (r.isError) throw new Error(out.text);
          return out;
        }
      };
      names.push(name);
    });
    DYN_BY_SERVER[server.id] = names;
    return names.length;
  }

  function clearMcp(serverId) {
    (DYN_BY_SERVER[serverId] || []).forEach((n) => delete DYN[n]);
    delete DYN_BY_SERVER[serverId];
  }

  // ─── API pubblica ─────────────────────────────────────────
  function get(name) {
    if (Object.prototype.hasOwnProperty.call(TOOLS, name)) return TOOLS[name];
    return Object.prototype.hasOwnProperty.call(DYN, name) ? DYN[name] : null;
  }

  /** Strumenti di ricerca/lettura web offerti dai connettori: { search, fetch } (nomi) o null. */
  function connectorWeb() {
    const names = Object.keys(DYN);
    const search = names.find((n) => /_web_search$/.test(n)) || null;
    const fetchT = names.find((n) => /_web_fetch$/.test(n)) || null;
    return { search, fetch: fetchT };
  }

  /**
   * Schemi da inviare al modello. Con opts.preferConnectors, se un connettore offre una ricerca (o una lettura) web,
   * gli strumenti equivalenti di Mia vengono nascosti, così il modello non deve scegliere tra due.
   */
  function definitions(opts) {
    const hide = new Set();
    if (opts && opts.preferConnectors) {
      const w = connectorWeb();
      if (w.search) hide.add('web_search');
      if (w.fetch) hide.add('read_webpage');
    }
    return Object.values(TOOLS)
      .concat(Object.values(DYN))
      .filter((t) => !hide.has(t.name))
      .map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
  }

  function needsConfirm(name, args) {
    const t = get(name);
    if (!t) return false;
    return typeof t.write === 'function' ? !!t.write(args || {}) : !!t.write;
  }

  function describe(name, args) {
    const t = get(name);
    args = args || {};
    let title = name;
    let details = '';
    try {
      if (t && t.title) title = t.title(args);
      if (t && t.details) details = t.details(args);
    } catch (_) {}
    const danger = t && (typeof t.danger === 'function' ? t.danger(args) : t.danger);
    return { title, details, danger: !!danger };
  }

  /** Esegue uno strumento. Restituisce { text, files: [{ name, mime, blob }] }. */
  // ─── Anteprima delle modifiche, differenze, prova del codice ─
  const PREVIEWABLE = ['github_write_file', 'github_edit_file', 'github_delete_lines', 'github_edit_structure', 'github_delete_file', 'github_append_file'];
  /** Calcola cosa cambierebbe uno strumento di scrittura SENZA scrivere: { path, branch, before, after } (after null = file eliminato), { error } oppure null. */
  async function preview(name, args, ctx) {
    if (!PREVIEWABLE.includes(name) || !args || args.dry_run) return null;
    const t = get(name);
    const a = Object.assign({}, args);
    const { base } = repoArgs(a);
    const path = need(a, 'path');
    let ref = str(a.branch).trim();
    if (ref) {
      const ex = await gh(ctx, base + '/git/ref/heads/' + encPath(ref), { allow404: true });
      if (!ex) {
        delete a.branch; // il branch di lavoro non esiste ancora: verrà creato dal principale
        ref = '';
      }
    }
    const cur = await gh(ctx, base + '/contents/' + encPath(path) + (ref ? '?ref=' + encodeURIComponent(ref) : ''), { allow404: true });
    let before = null;
    if (cur && !Array.isArray(cur) && cur.content) {
      try {
        before = base64ToUtf8(cur.content);
      } catch (_) {}
    }
    const pctx = Object.assign({}, ctx, { preview: true, workBranch: '', onCommit: null, confirm: async () => true });
    await warmAcorn();
    try {
      await t.run(a, pctx);
      return null;
    } catch (e) {
      const sig = e && e.previewSignal;
      if (!sig) return { path, error: str(e && e.message) };
      return { path, branch: ref, before, after: sig.method === 'DELETE' ? null : base64ToUtf8(sig.body.content || '') };
    }
  }

  /** Differenze riga per riga: { lines:[{t:'+'|'-'|' '|'…', a, b, text}], add, del, cut }. */
  function lineDiff(beforeText, afterText, ctxN, maxShow) {
    ctxN = ctxN == null ? 3 : ctxN;
    maxShow = maxShow || 400;
    const A = beforeText == null ? [] : str(beforeText).split('\n');
    const B = afterText == null ? [] : str(afterText).split('\n');
    let p = 0;
    while (p < A.length && p < B.length && A[p] === B[p]) p++;
    let s = 0;
    while (s < A.length - p && s < B.length - p && A[A.length - 1 - s] === B[B.length - 1 - s]) s++;
    const a1 = A.slice(p, A.length - s);
    const b1 = B.slice(p, B.length - s);
    let mid = [];
    const n = a1.length;
    const m = b1.length;
    if (n && m && n * m <= 2000000) {
      const w = m + 1;
      const T = new Uint32Array((n + 1) * w);
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i * w + j] = a1[i] === b1[j] ? T[(i + 1) * w + j + 1] + 1 : Math.max(T[(i + 1) * w + j], T[i * w + j + 1]);
      let i = 0;
      let j = 0;
      while (i < n && j < m) {
        if (a1[i] === b1[j]) {
          mid.push([' ', a1[i]]);
          i++;
          j++;
        } else if (T[(i + 1) * w + j] >= T[i * w + j + 1]) mid.push(['-', a1[i++]]);
        else mid.push(['+', b1[j++]]);
      }
      while (i < n) mid.push(['-', a1[i++]]);
      while (j < m) mid.push(['+', b1[j++]]);
    } else mid = a1.map((l) => ['-', l]).concat(b1.map((l) => ['+', l]));
    const all = A.slice(0, p).map((l) => [' ', l]).concat(mid, A.slice(A.length - s).map((l) => [' ', l]));
    // numeri di riga e righe da mostrare (le modifiche con ctxN righe intorno)
    let ai = 0;
    let bi = 0;
    const num = all.map(([t, l]) => {
      const o = { t, text: l, a: t === '+' ? null : ++ai, b: t === '-' ? null : ++bi };
      if (t === '+') o.a = null;
      return o;
    });
    const keep = new Uint8Array(num.length);
    num.forEach((o, k) => {
      if (o.t !== ' ') for (let x = Math.max(0, k - ctxN); x <= Math.min(num.length - 1, k + ctxN); x++) keep[x] = 1;
    });
    const lines = [];
    let gap = false;
    let cut = false;
    for (let k = 0; k < num.length; k++) {
      if (!keep[k]) {
        gap = true;
        continue;
      }
      if (gap && lines.length) lines.push({ t: '…', text: '' });
      gap = false;
      if (lines.length >= maxShow) {
        cut = true;
        break;
      }
      lines.push(num[k]);
    }
    const add = mid.filter((x) => x[0] === '+').length;
    const del = mid.filter((x) => x[0] === '-').length;
    return { lines, add, del, cut };
  }
  /** Le differenze come testo (per il revisore e per i test). */
  function diffText(d, max) {
    const out = d.lines.map((o) => (o.t === '…' ? '…' : o.t + ' ' + (o.t === '+' ? o.b : o.a) + ' | ' + o.text)).join('\n');
    return clip(out, max || 6000) + (d.cut ? '\n[…altre differenze non mostrate…]' : '');
  }

  /** Conteggi delle variabili di primo livello (array → elementi, oggetti → chiavi), per confrontare prima e dopo. */
  function topCounts(path, text) {
    const out = {};
    if (text == null || !global.acorn) return out;
    let p;
    try {
      p = parseStruct(path, text);
    } catch (_) {
      return null;
    }
    const put = (name, v) => {
      if (!v || !name) return;
      if (v.type === 'ArrayExpression') out[name] = v.elements.length + (v.elements.length === 1 ? ' elemento' : ' elementi');
      else if (v.type === 'ObjectExpression') out[name] = v.properties.length + (v.properties.length === 1 ? ' chiave' : ' chiavi');
    };
    if (p.kind === 'json') put('(radice)', p.root);
    else
      topStatements(p.body, 0).forEach((it) => {
        const n = it.node;
        if (n.type === 'VariableDeclaration') n.declarations.forEach((d) => d.id.type === 'Identifier' && put(d.id.name, d.init));
        else if (n.type === 'FunctionDeclaration' && n.id) out[n.id.name + '()'] = 'funzione';
        else if (it.stmt.type === 'ExpressionStatement' && it.stmt.expression.type === 'AssignmentExpression') {
          const e = it.stmt.expression;
          put(text.slice(e.left.start, e.left.end), e.right);
        }
      });
    return out;
  }
  /** Prova del file modificato: si esegue (isolato, senza rete) prima e dopo, e si confrontano i conteggi. Restituisce { ok, text } o null. */
  async function codeCheck(path, before, after, signal) {
    const e = ((/\.([a-z0-9]+)$/i.exec(str(path)) || [])[1] || '').toLowerCase();
    if (!/^(js|cjs|mjs|json)$/.test(e) || after == null) return null;
    await warmAcorn();
    const cb = topCounts(path, before);
    const ca = topCounts(path, after);
    const parts = [];
    let ok = true;
    if (ca === null) return { ok: false, text: 'Il file modificato non si riesce ad analizzare (sintassi non valida).' };
    // esecuzione isolata: solo script (non moduli), file non troppo grandi
    const isModule = /^\s*(import|export)\b/m.test(after);
    if (/^(js|cjs)$/.test(e) && !isModule && after.length < 1500000) {
      const runIt = async (t) => {
        if (t == null) return null;
        try {
          const r = await runSandbox('var window = (typeof window !== "undefined") ? window : globalThis;\n' + t + '\n;return "ok";', 4000, signal);
          return r.ok ? '' : str(r.error || 'errore');
        } catch (err) {
          if (err && err.name === 'AbortError') throw err;
          return str(err && err.message);
        }
      };
      const ea = await runIt(after);
      const eb = before == null ? null : await runIt(before);
      if (ea === '') parts.push('si esegue senza errori' + (eb ? ' (prima della modifica invece dava errore)' : ''));
      else if (eb === '') {
        ok = false;
        parts.push('⚠️ PRIMA si eseguiva, DOPO la modifica dà errore: ' + clip(ea, 200));
      } else parts.push('non si può eseguire da solo (' + clip(ea, 120) + (eb ? '; anche prima' : '') + '): controllati solo struttura e conteggi');
    }
    const names = [...new Set(Object.keys(cb || {}).concat(Object.keys(ca)))];
    const changes = names
      .filter((k) => (cb || {})[k] !== ca[k])
      .map((k) => (cb && cb[k] && !ca[k] ? k + ': tolto (era ' + cb[k] + ')' : !(cb && cb[k]) ? k + ': nuovo (' + ca[k] + ')' : k + ': ' + cb[k] + ' → ' + ca[k]));
    if (changes.length) parts.push('cambiano: ' + changes.slice(0, 12).join(', ') + (changes.length > 12 ? '…' : ''));
    else if (names.length) parts.push('nessun conteggio cambiato (' + names.slice(0, 6).map((k) => k + ' ' + ca[k]).join(', ') + ')');
    if (!parts.length) return null;
    return { ok, text: 'Prova del codice: ' + parts.join('; ') + '.' };
  }

  // ─── Mappa del progetto (per non far esplorare il repository a ogni chat) ─
  const mapCache = {};
  const mapPending = {};
  /** Mappa del progetto. Con opts.noWait restituisce subito quella già pronta (o '') e, se manca, la prepara in background. */
  function projectMap(ctx, sel, opts) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(str(sel)) || !ctx.token) return Promise.resolve('');
    const hit = mapCache[sel];
    if (hit && Date.now() - hit.t < 600000) return Promise.resolve(hit.v);
    if (!mapPending[sel])
      mapPending[sel] = buildMap({ token: ctx.token }, sel).finally(() => delete mapPending[sel]); // senza il signal della chat: «Stop» non la interrompe
    if (opts && opts.noWait) {
      mapPending[sel].catch(() => {});
      return Promise.resolve(hit ? hit.v : '');
    }
    return mapPending[sel];
  }
  async function buildMap(ctx, sel) {
    let v = '';
    try {
      const base = '/repos/' + sel;
      const repo = await gh(ctx, base);
      const br = repo.default_branch;
      const tree = await gh(ctx, base + '/git/trees/' + encodeURIComponent(br) + '?recursive=1');
      const files = (tree && tree.tree ? tree.tree : []).filter((f) => f.type === 'blob' && !/(^|\/)(node_modules|\.git|dist|build|www)\//.test(f.path));
      if (!files.length) return '';
      const kb = (n) => (n >= 1024 ? Math.round(n / 1024) + ' KB' : (n || 0) + ' B');
      let list = files.map((f) => f.path + ' (' + kb(f.size) + ')').join('\n');
      if (list.length > 2500) list = files.slice(0, 120).map((f) => f.path).join('\n') + '\n[…altri ' + Math.max(0, files.length - 120) + ' file…]';
      v = 'Mappa del progetto «' + sel + '» (branch ' + br + ', ' + files.length + ' file' + (tree.truncated ? ', elenco incompleto' : '') + '):\n' + list;
      // i file di codice più grandi: solo le voci di primo livello (per sapere dove sono i dati senza leggerli)
      await warmAcorn();
      const big = files.filter((f) => /\.(js|json)$/i.test(f.path) && f.size > 200 && f.size < 400000).sort((x, y) => y.size - x.size).slice(0, 3);
      for (const f of big) {
        try {
          const d = await gh(ctx, base + '/contents/' + encPath(f.path));
          const c = topCounts(f.path, base64ToUtf8(d.content));
          const items = Object.keys(c || {}).map((k) => k + (c[k] === 'funzione' ? '' : ' [' + c[k] + ']'));
          if (items.length) v += '\n' + f.path + ' contiene: ' + clip(items.join(', '), 400);
        } catch (_) {}
      }
    } catch (_) {
      v = '';
    }
    mapCache[sel] = { t: Date.now(), v };
    return v;
  }

  // ─── Annulla le modifiche (commit registrati con ctx.onCommit) ─
  /** Per ogni file toccato: cosa fare per tornare a com'era prima e se è cambiato dopo. */
  async function undoPlan(ctx, commits) {
    const byPath = new Map();
    (commits || []).forEach((c) => {
      const k = c.base + '|' + c.branch + '|' + c.path;
      if (!byPath.has(k)) byPath.set(k, { base: c.base, branch: c.branch, path: c.path, oldSha: c.oldSha, last: c });
      else byPath.get(k).last = c;
    });
    const plan = [];
    for (const it of byPath.values()) {
      const cur = await gh(ctx, it.base + '/contents/' + encPath(it.path) + (it.branch ? '?ref=' + encodeURIComponent(it.branch) : ''), { allow404: true });
      const curSha = cur && !Array.isArray(cur) ? cur.sha : null;
      const changedAfter = it.last.deleted ? !!curSha : curSha !== it.last.newSha;
      plan.push(Object.assign(it, { curSha, changedAfter, action: it.oldSha ? 'ripristina' : 'elimina (era nuovo)' }));
    }
    return plan;
  }
  async function undoApply(ctx, plan, message) {
    const out = [];
    for (const it of plan) {
      const url = it.base + '/contents/' + encPath(it.path);
      if (!it.oldSha) {
        if (it.curSha) {
          const body = { message, sha: it.curSha };
          if (it.branch) body.branch = it.branch;
          await gh(ctx, url, { method: 'DELETE', body });
        }
        out.push(it.path + ': eliminato (era stato creato)');
        continue;
      }
      const blob = await gh(ctx, it.base + '/git/blobs/' + it.oldSha);
      const body = { message, content: str(blob.content).replace(/\s+/g, '') };
      if (it.curSha) body.sha = it.curSha;
      if (it.branch) body.branch = it.branch;
      await gh(ctx, url, { method: 'PUT', body });
      out.push(it.path + ': ripristinato');
    }
    return out;
  }

  async function run(name, args, ctx) {
    const t = get(name);
    if (!t) throw new Error('Strumento sconosciuto: ' + name);
    if (ctx && ctx.signal && ctx.signal.aborted) throw abortError();
    args = applyBranch(name, applyScope(name, args || {}, ctx), ctx);
    const out = await raceAbort(t.run(args, ctx || {}), ctx && ctx.signal);
    const max = t.maxResult || MAX_RESULT; // github_read_file gestisce da sé i tagli e li segnala («FILE INCOMPLETO»)
    if (out && typeof out === 'object' && typeof out.text === 'string') return { text: clip(out.text, max), files: out.files || [], imageUrl: out.imageUrl };
    return { text: clip(out, max), files: [] };
  }

  global.MiaTools = { projectRules, projectMap, preview, lineDiff, diffText, codeCheck, undoPlan, undoApply, applyScope, applyBranch, syntaxError, ocrImages, definitions, connectorWeb, get, needsConfirm, describe, run, whoami, needZip, setMcpTools, clearMcp, count: () => Object.keys(TOOLS).length };
})(window);
