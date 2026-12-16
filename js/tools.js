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

  // warmAcorn sta in tools-files.js, chiamato più sotto per non cambiare l'ordine
  // di registrazione: questa funzione lo inoltra, così il nucleo può riceverlo subito
  function warmAcorn() { return warmAcornImpl.apply(null, arguments); }

  // ─── Definizioni strumenti base: js/tools-core.js ───
  const { TOOLS, def, REPO_PROPS } = global.MiaToolsCore({
    need, oneLine, str, clip, short, gh, repoArgs, encPath, NAME_RE, ensureWorkBranch,
    needRead, checkMustCount, MUST_COUNT, lineCount, checkSyntaxOrThrow, syntaxError,
    warmAcorn, base64ToUtf8, utf8ToBase64, MAX_RESULT, LS_NOTES
  });

  // ─── File creati: js/tools-files.js ───
  const { mimeFor, safeName, fileResult, needZip, warmAcorn: warmAcornImpl, base64ToBlob, ocrImages } =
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
      'Usalo all\'inizio di un lavoro lungo e aggiornalo man mano che completi i passi. Dichiara anche i criteria (cosa conta come «fatto» e come lo verificherai): a fine lavoro l\'app controlla che le verifiche dichiarate siano avvenute dopo l\'ultima modifica, e se mancano ti rimanda a farle. Non fa altro: dopo averlo chiamato continua con il lavoro vero.',
    parameters: {
      type: 'object',
      properties: {
        memory: {
          type: 'object',
          description: 'Memoria di lavoro del compito: resta salvata nella chat e ti viene rimostrata a ogni ripresa, anche dopo un interruzione. Aggiornala quando impari un fatto o prendi una decisione.',
          properties: {
            goal: { type: 'string', description: 'Obiettivo del compito in una riga.' },
            facts: { type: 'array', items: { type: 'string' }, description: 'Fatti accertati (file, valori, esiti), uno per voce.' },
            decisions: { type: 'array', items: { type: 'string' }, description: 'Decisioni prese e perché.' },
            next: { type: 'array', items: { type: 'string' }, description: 'Prossimi passi in ordine.' }
          }
        },
        criteria: {
          type: 'array',
          description: 'Criteri di «fatto» del lavoro, ognuno con come lo verificherai: l app controlla che la verifica sia davvero avvenuta dopo l ultima modifica.',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string', description: 'Cosa deve essere vero alla fine.' },
              verify: { type: 'string', enum: ['rilettura', 'confronto', 'controlli', 'prova_codice', 'altro'], description: 'Come lo verifichi: rilettura = rileggi i file modificati; confronto = github_compare; controlli = github_actions o controlli PR; prova_codice = run_javascript/run_python; altro = dichiara nella risposta cosa non hai potuto verificare.' }
            },
            required: ['text', 'verify']
          }
        },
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
  // Preset di strumenti per tipo di compito (Impostazioni → Modalità agente):
  // meno strumenti = meno confusione per i modelli piccoli e nessuna scrittura
  // dove non serve. I connettori MCP restano solo in «tutti».
  const PRESET_TOOLS = {
    lettura: (t) => !t.write && !/^(create_|generate_image$|memory$|notes$)/.test(t.name),
    github: (t) => t.name.startsWith('github_') || t.name === 'update_plan',
    file: (t) => /^(create_|generate_image|run_|notes$|update_plan$|web_search$|read_webpage$|search_documents$|browse_web$)/.test(t.name)
  };
  function presetAllows(name, preset) {
    const fn = PRESET_TOOLS[preset];
    if (!fn) return true;
    const t = TOOLS[name];
    return !!t && fn(t);
  }
  function definitions(opts) {
    const hide = new Set();
    const preset = opts && PRESET_TOOLS[opts.preset];
    if (opts && opts.preferConnectors) {
      const w = connectorWeb();
      if (w.search) hide.add('web_search');
      if (w.fetch) hide.add('read_webpage');
    }
    return Object.values(TOOLS)
      .concat(preset ? [] : Object.values(DYN))
      .filter((t) => !hide.has(t.name) && (!preset || preset(t)))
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
  // ─── Anteprima, mappa del progetto, annulla: js/tools-preview.js ───
  const { preview, lineDiff, diffText, codeCheck, projectMap, undoPlan, undoApply } =
    global.MiaToolsPreview({ need, str, clip, gh, get, repoArgs, encPath, base64ToUtf8, warmAcorn, parseStruct, topStatements, runSandbox });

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

  global.MiaTools = { projectRules, projectMap, preview, lineDiff, diffText, codeCheck, undoPlan, undoApply, applyScope, applyBranch, syntaxError, ocrImages, definitions, presetAllows, connectorWeb, get, needsConfirm, describe, run, whoami, needZip, setMcpTools, clearMcp, count: () => Object.keys(TOOLS).length };
})(window);
