/* Mia AI — modifica precisa dei file GitHub e mappa/modifica della struttura (acorn).
 * Estratto da tools.js (piano moduli, Fase 1): il codice è spostato tale e quale.
 * tools.js lo chiama nel punto in cui la sezione stava prima, passandogli le sue
 * utilità interne, così l'ordine di registrazione degli strumenti non cambia.
 * Restituisce parseStruct e topStatements, che tools.js usa nell'anteprima. */
(function (global) {
  'use strict';

  global.MiaToolsEdit = function (api) {
    const { def, need, oneLine, str, clip, short, gh, get, repoArgs, encPath, REPO_PROPS, ensureWorkBranch, needRead, checkMustCount, MUST_COUNT, countOcc, lineCount, checkSyntaxOrThrow, syntaxError, acornMessage, parseJs, warmAcorn, JS_EXT, base64ToUtf8, utf8ToBase64 } = api;

  // ─── Modifica precisa di un file GitHub ────────────────────
  // 22 — github_edit_file
  // Confronto tra due branch (o di un file tra due branch): solo lettura. Serve a controllare il lavoro: file cambiati, righe, conteggi.
  def('github_compare', {
    description:
      'Confronta (sola lettura) il branch di lavoro con il principale. Senza «path» elenca i file cambiati (con righe aggiunte e tolte); con «path» confronta quel file nei due branch (righe, caratteri) e conta quante volte compaiono i testi indicati in «count» (per esempio «front:» per contare le carte). ' +
      'Usalo alla fine di un lavoro per controllare che i numeri siano quelli attesi.',
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        path: { type: 'string', description: 'File da confrontare (facoltativo: senza, si elencano i file cambiati).' },
        base: { type: 'string', description: 'Branch di riferimento (facoltativo, predefinito: principale).' },
        head: { type: 'string', description: 'Branch da controllare (facoltativo, predefinito: branch di lavoro).' },
        count: { type: 'array', items: { type: 'string' }, description: 'Testi da contare nel file nei due branch (con path).' }
      }),
      required: ['owner', 'repo']
    },
    title: (a) => 'Confronta ' + (str(a.path) ? '«' + str(a.path) + '»' : 'i branch') + ' in ' + str(a.owner) + '/' + str(a.repo),
    async run(args, ctx) {
      const { base: api } = repoArgs(args);
      const repo = await gh(ctx, api);
      const baseB = str(args.base).trim() || repo.default_branch;
      const headB = str(args.head).trim() || str(ctx.workBranch).trim() || repo.default_branch;
      if (baseB === headB) return 'Base e head sono lo stesso branch («' + baseB + '»): non c\'è niente da confrontare.';
      if (!str(args.path).trim()) {
        const d = await gh(ctx, api + '/compare/' + encodeURIComponent(baseB) + '...' + encodeURIComponent(headB), { allow404: true });
        if (!d) return 'Il branch «' + headB + '» non esiste ancora (nessuna modifica è stata fatta).';
        const files = d.files || [];
        if (!files.length) return 'Nessuna differenza tra «' + baseB + '» e «' + headB + '» (' + (d.ahead_by || 0) + ' commit avanti, ' + (d.behind_by || 0) + ' indietro).';
        const add = files.reduce((s, f) => s + (f.additions || 0), 0);
        const del = files.reduce((s, f) => s + (f.deletions || 0), 0);
        return (
          '«' + headB + '» rispetto a «' + baseB + '»: ' + (d.ahead_by || 0) + ' commit avanti, ' + (d.behind_by || 0) + ' indietro; ' + files.length + ' file cambiati (+' + add + ' −' + del + ' righe)\n' +
          files.slice(0, 60).map((f) => '  ' + f.status + ' ' + f.filename + ' (+' + (f.additions || 0) + ' −' + (f.deletions || 0) + ')').join('\n') + (files.length > 60 ? '\n  […altri ' + (files.length - 60) + ' file…]' : '')
        );
      }
      const path = need(args, 'path');
      const get = async (ref) => {
        const f = await gh(ctx, api + '/contents/' + encPath(path) + '?ref=' + encodeURIComponent(ref), { allow404: true });
        if (!f || Array.isArray(f) || !f.content) return null;
        return base64ToUtf8(f.content);
      };
      const [a, b] = [await get(baseB), await get(headB)];
      if (a == null && b == null) return '«' + path + '» non esiste né in «' + baseB + '» né in «' + headB + '» (o è troppo grande per essere letto).';
      const stat = (t) => (t == null ? 'non esiste' : lineCount(t) + ' righe, ' + t.length + ' caratteri');
      let out = '«' + path + '»\n  ' + baseB + ': ' + stat(a) + '\n  ' + headB + ': ' + stat(b);
      if (a != null && b != null) out += '\n  differenza: ' + (lineCount(b) - lineCount(a) >= 0 ? '+' : '') + (lineCount(b) - lineCount(a)) + ' righe, ' + (b.length - a.length >= 0 ? '+' : '') + (b.length - a.length) + ' caratteri' + (a === b ? ' (file identico)' : '');
      (Array.isArray(args.count) ? args.count : []).slice(0, 10).forEach((t) => {
        const x = str(t);
        if (x) out += '\n  «' + oneLine(x, 40) + '» compare: ' + baseB + ' ' + (a == null ? '—' : countOcc(a, x)) + ' volte → ' + headB + ' ' + (b == null ? '—' : countOcc(b, x)) + ' volte';
      });
      return out;
    }
  });

  // Cancella un intervallo di righe (per togliere blocchi lunghi, come un mazzo di carte, senza far riscrivere al modello centinaia di righe).
  // Protezioni: servono il testo atteso della prima e dell'ultima riga (letti prima con find/start), con «dry_run» si vedono i bordi
  // dell'intervallo senza scrivere, il controllo della sintassi vale come per le altre modifiche, e dal 20 righe in su la conferma è rossa.
  def('github_delete_lines', {
    description:
      'Cancella le righe da «from_line» a «to_line» (comprese, numerate da 1 come in github_read_file con «find») di un file di GitHub, senza riscrivere il resto. ' +
      'Prima cerca con «find» le righe di inizio e fine, poi chiama con dry_run=true per vedere i bordi dell\'intervallo, poi chiama senza dry_run. ' +
      '«expect_first» e «expect_last» sono pezzi di testo che devono comparire nella prima e nell\'ultima riga da cancellare: se non corrispondono non si cancella nulla. ' +
      'Dopo una cancellazione i numeri di riga cambiano: rifai la ricerca prima della cancellazione successiva.',
    write: (a) => !a.dry_run,
    danger: (a) => !a.dry_run && Number(a.to_line) - Number(a.from_line) + 1 >= 20,
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        path: { type: 'string', description: 'Percorso del file.' },
        from_line: { type: 'integer', description: 'Prima riga da cancellare (da 1).' },
        to_line: { type: 'integer', description: 'Ultima riga da cancellare (compresa).' },
        expect_first: { type: 'string', description: 'Testo che deve comparire nella riga from_line (copialo da github_read_file).' },
        expect_last: { type: 'string', description: 'Testo che deve comparire nella riga to_line.' },
        dry_run: { type: 'boolean', description: 'Se true non scrive nulla: mostra solo le righe ai bordi dell\'intervallo.' },
        must_count: MUST_COUNT,
        message: { type: 'string', description: 'Messaggio del commit (non serve con dry_run).' },
        branch: { type: 'string', description: 'Branch (facoltativo).' }
      }),
      required: ['owner', 'repo', 'path', 'from_line', 'to_line', 'expect_first', 'expect_last']
    },
    title: (a) => {
      const n = Number(a.to_line) - Number(a.from_line) + 1;
      return (a.dry_run ? 'Controlla le righe ' : n >= 20 ? 'ATTENZIONE: cancella ' + n + ' righe — ' : 'Cancella le righe ') + str(a.from_line) + '–' + str(a.to_line) + ' di «' + str(a.path) + '» in ' + str(a.owner) + '/' + str(a.repo);
    },
    details: (a) =>
      'Commit: ' + str(a.message) + (a.branch ? '\nBranch: ' + a.branch : '') + '\nRighe: −' + (Number(a.to_line) - Number(a.from_line) + 1) + ' / +0' +
      '\n\nPrima riga: ' + clip(str(a.expect_first), 120) + '\nUltima riga: ' + clip(str(a.expect_last), 120) + '\n(il testo viene verificato prima di cancellare)',
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const path = need(args, 'path');
      const from = parseInt(args.from_line, 10);
      const to = parseInt(args.to_line, 10);
      if (!(from >= 1) || !(to >= from)) throw new Error('Intervallo non valido: from_line e to_line devono essere numeri da 1 e to_line ≥ from_line.');
      if (to - from + 1 > 5000) throw new Error('Troppe righe in una volta (massimo 5000): fai più cancellazioni.');
      const efirst = need(args, 'expect_first');
      const elast = need(args, 'expect_last');
      const dry = !!args.dry_run;
      if (!dry) needRead(ctx, args, false, 'cancellato');
      const message = dry ? '' : need(args, 'message');
      if (!dry && ctx.workBranch && args.branch === ctx.workBranch) await ensureWorkBranch(ctx, base, args.branch);
      let file = await gh(ctx, base + '/contents/' + encPath(path) + (args.branch ? '?ref=' + encodeURIComponent(args.branch) : ''), { allow404: dry && !!args.branch });
      if (!file && dry) file = await gh(ctx, base + '/contents/' + encPath(path)); // il branch di lavoro non esiste ancora: si guarda il principale
      if (Array.isArray(file) || file.type !== 'file' || !file.content) throw new Error('«' + path + '» non è un file di testo leggibile.');
      const original = base64ToUtf8(file.content);
      if (original.includes('\u0000')) throw new Error('File binario: non modificabile.');
      const lines = original.split('\n');
      if (to > lines.length) throw new Error('Il file ha ' + lines.length + ' righe: to_line (' + to + ') è oltre la fine.');
      const show = (a, b) => lines.slice(a - 1, b).map((l, k) => String(a + k).padStart(6) + ' | ' + clip(l, 160)).join('\n');
      const norm = (t) => str(t).replace(/\s+/g, ' ').trim().toLowerCase();
      const okFirst = norm(lines[from - 1]).includes(norm(efirst));
      const okLast = norm(lines[to - 1]).includes(norm(elast));
      const borders = 'Primo bordo (righe ' + Math.max(1, from - 2) + '–' + Math.min(lines.length, from + 2) + '):\n' + show(Math.max(1, from - 2), Math.min(lines.length, from + 2)) +
        '\nUltimo bordo (righe ' + Math.max(1, to - 2) + '–' + Math.min(lines.length, to + 2) + '):\n' + show(Math.max(1, to - 2), Math.min(lines.length, to + 2));
      if (!okFirst || !okLast)
        throw new Error(
          'Righe diverse da quelle attese: ' + (okFirst ? '' : 'la riga ' + from + ' non contiene «' + clip(efirst, 80) + '». ') + (okLast ? '' : 'la riga ' + to + ' non contiene «' + clip(elast, 80) + '». ') +
            'Non ho cancellato nulla. Rifai la ricerca con find (i numeri cambiano dopo ogni cancellazione).\n' + borders
        );
      const n = to - from + 1;
      if (dry) return 'Controllo riuscito: le righe ' + from + '–' + to + ' (' + n + ' righe) corrispondono a quanto atteso. Il file ha ' + lines.length + ' righe. Non ho scritto nulla.\n' + borders;
      const next = lines.slice(0, from - 1).concat(lines.slice(to)).join('\n');
      checkMustCount(args.must_count, original, next, path);
      await warmAcorn();
      const note = checkSyntaxOrThrow(path, original, next);
      const body = { message, content: utf8ToBase64(next), sha: file.sha };
      if (args.branch) body.branch = args.branch;
      const r = await gh(ctx, base + '/contents/' + encPath(path), { method: 'PUT', body });
      const after = next.split('\n');
      const c0 = Math.max(1, from - 3);
      const c1 = Math.min(after.length, from + 2);
      return (
        'Cancellate ' + n + ' righe (' + from + '–' + to + ') di ' + path + (args.branch ? ' (branch ' + args.branch + ')' : '') + ' — righe ' + lines.length + ' → ' + after.length +
        ' — commit ' + short(r.commit && r.commit.sha) + '.' + note + '\nCosì com\'è ora intorno al punto (righe ' + c0 + '–' + c1 + '):\n' +
        after.slice(c0 - 1, c1).map((l, k) => String(c0 + k).padStart(6) + ' | ' + clip(l, 160)).join('\n') + '\nI numeri di riga sono cambiati: rifai la ricerca prima di un\'altra cancellazione.'
      );
    }
  });

  // ─── Mappa del file e modifiche sulla struttura (con acorn) ─
  // github_outline: elenco di funzioni, classi, variabili, elementi di array e chiavi di oggetto con i numeri di riga, senza leggere il file intero.
  // github_edit_structure: toglie/aggiunge un elemento di un array o una proprietà, o toglie una dichiarazione, trovandola dal sintassi (non dal testo).
  const ID_KEYS = ['id', 'name', 'key', 'slug', 'code', 'title', 'label'];
  function lineIndex(text) {
    const a = [0];
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) a.push(i + 1);
    return a;
  }
  function lineAt(idx, off) {
    let lo = 0;
    let hi = idx.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (idx[m] <= off) lo = m;
      else hi = m - 1;
    }
    return lo + 1;
  }
  const propKey = (p) => (p.computed ? undefined : p.key.type === 'Identifier' ? p.key.name : p.key.value);
  function litValue(n) {
    if (!n) return undefined;
    if (n.type === 'Literal') return n.value;
    if (n.type === 'TemplateLiteral' && !n.expressions.length) return n.quasis[0].value.cooked;
    if (n.type === 'UnaryExpression' && n.operator === '-' && n.argument.type === 'Literal' && typeof n.argument.value === 'number') return -n.argument.value;
    return undefined;
  }
  /** Analizza js/mjs/cjs o json. Restituisce { kind, text, body?, root? }. */
  function parseStruct(path, text) {
    const A = global.acorn;
    if (!A || !A.parse) throw new Error('Il controllo della struttura non è disponibile (libreria acorn non caricata).');
    const e = ((/\.([a-z0-9]+)$/i.exec(str(path)) || [])[1] || '').toLowerCase();
    try {
      if (e === 'json') {
        const root = A.parseExpressionAt(text, 0, { ecmaVersion: 'latest' });
        if (text.slice(root.end).trim()) throw Object.assign(new SyntaxError('Testo dopo la fine del JSON'), { loc: null });
        return { kind: 'json', text, root };
      }
      if (JS_EXT.test(e)) return { kind: 'js', text, body: parseJs(text).ast.body };
    } catch (err) {
      throw new Error('Impossibile analizzare «' + str(path) + '»: ' + (err && err.loc ? acornMessage(err) : str(err && err.message)) + '.');
    }
    throw new Error('Struttura disponibile solo per file .js, .mjs, .cjs e .json (questo è «' + str(path) + '»).');
  }
  function iifeFn(e) {
    if (!e) return null;
    if (e.type === 'UnaryExpression') return iifeFn(e.argument);
    if (e.type === 'CallExpression') {
      let c = e.callee;
      if (c.type === 'MemberExpression' && c.property && /^(call|apply)$/.test(c.property.name)) c = c.object;
      if (c.type === 'FunctionExpression' || c.type === 'ArrowFunctionExpression') return c;
    }
    return null;
  }
  /** Istruzioni di primo livello (anche dentro una funzione richiamata subito, come «(function(){…})()»). */
  function topStatements(body, depth, out) {
    out = out || [];
    (body || []).forEach((st) => {
      let node = st;
      if ((st.type === 'ExportNamedDeclaration' || st.type === 'ExportDefaultDeclaration') && st.declaration) node = st.declaration;
      out.push({ node, stmt: st, depth: depth || 0 });
      if (st.type === 'ExpressionStatement') {
        const f = iifeFn(st.expression);
        if (f && f.body && f.body.type === 'BlockStatement') topStatements(f.body.body, (depth || 0) + 1, out);
      }
    });
    return out;
  }
  function elemLabel(el, text) {
    if (!el) return '(vuoto)';
    if (el.type === 'ObjectExpression') {
      const props = el.properties.filter((p) => p.type === 'Property');
      for (const k of ID_KEYS) {
        const p = props.find((x) => propKey(x) === k && litValue(x.value) !== undefined);
        if (p) return k + '=' + oneLine(String(litValue(p.value)), 50);
      }
      const p = props.find((x) => litValue(x.value) !== undefined);
      if (p) return str(propKey(p)) + '=' + oneLine(String(litValue(p.value)), 50);
      return 'oggetto';
    }
    const v = litValue(el);
    return v !== undefined ? oneLine(JSON.stringify(v), 60) : oneLine(text.slice(el.start, el.end), 60);
  }
  function fnHead(n, text, name) {
    const ps = n.params || [];
    const p = ps.length ? oneLine(text.slice(ps[0].start, ps[ps.length - 1].end), 60) : '';
    return (n.async ? 'async ' : '') + (n.type === 'ArrowFunctionExpression' ? '(' + p + ') =>' : 'function ' + (name || '') + '(' + p + ')');
  }
  function outlineJs(body, text, idx, o) {
    const out = [];
    const L = (n) => {
      const a = lineAt(idx, n.start);
      const b = lineAt(idx, n.end);
      return (a === b ? String(a) : a + '–' + b).padStart(11) + '  ';
    };
    const cap = o.maxItems;
    const lists = (items, ind, label, make) => {
      const n = items.length;
      const show = n > cap ? items.slice(0, Math.ceil(cap / 2)).map((x, i) => [x, i]).concat([[null, -1]], items.slice(n - Math.floor(cap / 2)).map((x, i) => [x, n - Math.floor(cap / 2) + i])) : items.map((x, i) => [x, i]);
      show.forEach(([x, i]) => {
        if (!x) out.push(' '.repeat(11) + '  ' + ind + '  […' + (n - cap) + ' ' + label + ' non mostrati: cerca con find o usa max_items…]');
        else out.push(L(x) + ind + '  ' + make(x, i));
      });
    };
    const value = (name, v, ind) => {
      if (!v) return name;
      if (v.type === 'ArrayExpression') {
        const els = v.elements.filter(Boolean);
        return { head: name + ' = [' + els.length + ' elementi]', kids: () => lists(els, ind, 'elementi', (x, i) => '[' + i + '] ' + elemLabel(x, text)) };
      }
      if (v.type === 'ObjectExpression') {
        const ps = v.properties.filter((p) => p.type === 'Property');
        return {
          head: name + ' = {' + ps.length + ' chiavi}',
          kids: () =>
            lists(ps, ind, 'chiavi', (p) => {
              const k = propKey(p);
              const pv = p.value;
              const t = pv.type === 'FunctionExpression' || pv.type === 'ArrowFunctionExpression' ? fnHead(pv, text, '') : pv.type === 'ArrayExpression' ? '[' + pv.elements.length + ']' : pv.type === 'ObjectExpression' ? '{…}' : oneLine(text.slice(pv.start, pv.end), 40);
              return str(k) + ': ' + t;
            })
        };
      }
      if (v.type === 'FunctionExpression' || v.type === 'ArrowFunctionExpression') return name + ' = ' + fnHead(v, text, '');
      if (v.type === 'ClassExpression') return name + ' = class';
      if (v.type === 'CallExpression') return name + ' = ' + oneLine(text.slice(v.callee.start, v.callee.end), 40) + '(…)';
      return name + ' = ' + oneLine(text.slice(v.start, v.end), 40);
    };
    topStatements(body, 0).forEach((it) => {
      const n = it.node;
      const ind = '  '.repeat(it.depth);
      const emit = (r, where) => {
        const e = typeof r === 'string' ? { head: r } : r;
        if (o.symbol && !e.head.toLowerCase().includes(o.symbol)) return;
        out.push(L(where) + ind + e.head);
        if (e.kids && (o.symbol || it.depth <= 1)) e.kids();
      };
      if (n.type === 'FunctionDeclaration') emit(fnHead(n, text, n.id && n.id.name), it.stmt);
      else if (n.type === 'ClassDeclaration') {
        emit('class ' + (n.id ? n.id.name : '(anonima)'), it.stmt);
        if (!o.symbol || (n.id && n.id.name.toLowerCase().includes(o.symbol)))
          n.body.body.forEach((m) => out.push(L(m) + ind + '  ' + (m.static ? 'static ' : '') + (m.kind && m.kind !== 'method' ? m.kind + ' ' : '') + str(m.key && (m.key.name || m.key.value)) + (m.value && m.value.params ? '(' + m.value.params.length + ' parametri)' : '')));
      } else if (n.type === 'VariableDeclaration') n.declarations.forEach((d) => emit(value(n.kind + ' ' + (d.id.type === 'Identifier' ? d.id.name : '{destrutturazione}'), d.init, ind), n.declarations.length === 1 ? it.stmt : d));
      else if (it.stmt.type === 'ExpressionStatement') {
        const e = it.stmt.expression;
        if (e.type === 'AssignmentExpression') emit(value(oneLine(text.slice(e.left.start, e.left.end), 50) || '(radice)', e.right, ind), it.stmt);
        else if (e.type === 'CallExpression' && e.arguments[0] && litValue(e.arguments[0]) !== undefined && typeof litValue(e.arguments[0]) === 'string' && !iifeFn(e))
          emit(oneLine(text.slice(e.callee.start, e.callee.end), 30) + '(' + JSON.stringify(litValue(e.arguments[0])) + ', …)', it.stmt);
      }
    });
    return out;
  }
  function outlineMd(text) {
    const out = [];
    let fence = false;
    text.split('\n').forEach((l, i) => {
      if (/^\s*(```|~~~)/.test(l)) fence = !fence;
      else if (!fence && /^#{1,6}\s/.test(l)) out.push(String(i + 1).padStart(11) + '  ' + l.trim());
    });
    return out;
  }

  /** Cerca nell'albero il valore indicato da «nome» o «nome.chiave.chiave» (variabile, assegnazione, «default» o la radice di un json). */
  function findTarget(parsed, name) {
    const text = parsed.text;
    const parts = str(name).trim().split('.').filter(Boolean);
    if (parsed.kind === 'json') {
      let node = parsed.root;
      parts.filter((p) => p !== '$' && p !== 'root').forEach((p) => (node = descend(node, p, name)));
      return node;
    }
    if (!parts.length) throw new Error('Manca il nome (target).');
    const items = topStatements(parsed.body, 0);
    const names = [];
    let node = null;
    let used = 1;
    for (const it of items) {
      const n = it.node;
      if (n.type === 'VariableDeclaration') {
        n.declarations.forEach((d) => {
          if (d.id.type === 'Identifier') {
            names.push(d.id.name);
            if (!node && d.id.name === parts[0] && d.init) node = d.init;
          }
        });
      } else if (it.stmt.type === 'ExpressionStatement' && it.stmt.expression.type === 'AssignmentExpression') {
        const e = it.stmt.expression;
        const left = text.slice(e.left.start, e.left.end);
        names.push(left);
        // «window.DECKS = [...]» si indica con «window.DECKS» oppure solo «DECKS»
        for (let k = parts.length; k >= 1 && !node; k--) {
          const cand = parts.slice(0, k).join('.');
          if (left === cand || left.endsWith('.' + cand)) {
            node = e.right;
            used = k;
          }
        }
      } else if (it.stmt.type === 'ExportDefaultDeclaration' && parts[0] === 'default' && !node) node = n;
    }
    if (!node) throw new Error('Non trovo «' + parts[0] + '» tra le dichiarazioni di primo livello. Trovate: ' + (names.slice(0, 40).join(', ') || '(nessuna)') + '. Usa github_outline per vedere la mappa.');
    parts.slice(used).forEach((p) => (node = descend(node, p, name)));
    return node;
  }
  function descend(node, key, full) {
    if (!node || node.type !== 'ObjectExpression') throw new Error('«' + str(full) + '»: prima di «' + key + '» non c\'è un oggetto.');
    const p = node.properties.find((x) => x.type === 'Property' && propKey(x) === key);
    if (!p) throw new Error('«' + str(full) + '»: la chiave «' + key + '» non esiste (chiavi: ' + node.properties.map((x) => str(propKey(x))).slice(0, 30).join(', ') + ').');
    return p.value;
  }
  function matchEl(el, match, text) {
    if (match !== null && typeof match === 'object') {
      if (!el || el.type !== 'ObjectExpression') return false;
      const keys = Object.keys(match);
      if (!keys.length) return false;
      return keys.every((k) => {
        const p = el.properties.find((x) => x.type === 'Property' && propKey(x) === k);
        const v = p && litValue(p.value);
        return v !== undefined && String(v) === String(match[k]);
      });
    }
    const v = litValue(el);
    return v !== undefined && String(v) === String(match);
  }
  /** Tolta l'elemento i da una lista (array o proprietà di un oggetto): via anche la virgola, il resto non si tocca. */
  function removeFromList(text, items, i) {
    let a;
    let b;
    if (items.length === 1) {
      a = items[0].start;
      b = items[0].end;
      const m = /^\s*,/.exec(text.slice(b));
      if (m) b += m[0].length;
    } else if (i < items.length - 1) {
      a = items[i].start;
      b = items[i + 1].start;
    } else {
      a = items[i - 1].end;
      b = items[i].end;
    }
    return { a, b, text: text.slice(0, a) + text.slice(b) };
  }
  function indentOf(text, off) {
    const ls = text.lastIndexOf('\n', off - 1) + 1;
    const m = /^[ \t]*/.exec(text.slice(ls, off));
    return m ? m[0] : '';
  }
  function insertInList(text, arr, items, afterIdx, element) {
    // afterIdx: -1 = all'inizio, altrimenti dopo l'elemento con quell'indice
    if (!items.length) return { at: arr.start + 1, text: text.slice(0, arr.start + 1) + element + text.slice(arr.end - 1) , replaced: arr.end - 1 };
    const multi = /\n/.test(text.slice(arr.start, items[0].start));
    const ind = indentOf(text, items[Math.max(0, afterIdx)].start);
    if (afterIdx < 0) {
      const at = items[0].start;
      return { at, text: text.slice(0, at) + element + ',' + (multi ? '\n' + ind : ' ') + text.slice(at) };
    }
    const it = items[afterIdx];
    const m = /^(\s*),/.exec(text.slice(it.end, arr.end));
    if (afterIdx < items.length - 1 || m) {
      const at = it.end + (m ? m[0].length : 0);
      return { at, text: text.slice(0, at) + (multi ? '\n' + ind : ' ') + element + ',' + text.slice(at) };
    }
    return { at: it.end, text: text.slice(0, it.end) + ',' + (multi ? '\n' + ind : ' ') + element + text.slice(it.end) };
  }

  /** Applica una operazione e restituisce { text, report }. «path» serve a rianalizzare il testo dopo ogni passo. */
  function applyStructOp(path, text, op, k) {
    const idx = lineIndex(text);
    const parsed = parseStruct(path, text);
    const kind = str(op && op.op);
    const lbl = 'Operazione ' + (k + 1) + ' (' + kind + '): ';
    try {
      if (kind === 'remove_element' || kind === 'remove_property') {
        const arr = findTarget(parsed, op.target);
        const isArr = arr.type === 'ArrayExpression';
        if (kind === 'remove_element' && !isArr) throw new Error('«' + str(op.target) + '» non è un array.');
        if (kind === 'remove_property' && arr.type !== 'ObjectExpression') throw new Error('«' + str(op.target) + '» non è un oggetto.');
        const items = isArr ? arr.elements.filter(Boolean) : arr.properties.filter((p) => p.type === 'Property' || p.type === 'SpreadElement');
        let hits;
        if (isArr) {
          if (op.match === undefined || op.match === null || op.match === '') throw new Error('Manca «match» (per esempio {"id":"de"}).');
          hits = items.map((x, i) => i).filter((i) => matchEl(items[i], op.match, text));
        } else {
          if (!str(op.key)) throw new Error('Manca «key» (nome della proprietà da togliere).');
          hits = items.map((x, i) => i).filter((i) => items[i].type === 'Property' && String(propKey(items[i])) === str(op.key));
        }
        const exp = op.expect_matches != null && op.expect_matches !== '' ? Number(op.expect_matches) : op.all ? null : 1;
        if (!hits.length) throw new Error('Nessun elemento corrisponde a ' + JSON.stringify(isArr ? op.match : op.key) + '. Elementi presenti: ' + items.slice(0, 15).map((x) => elemLabel(x.type === 'Property' ? x.key && { type: 'Literal', value: propKey(x), start: x.start, end: x.end } : x, text)).join(', ') + (items.length > 15 ? ', … (' + items.length + ' in tutto)' : '') + '.');
        if (exp !== null && hits.length !== exp) throw new Error('Corrispondono ' + hits.length + ' elementi, attesi ' + exp + ' (se vuoi toglierli tutti passa all=true o expect_matches). Righe: ' + hits.map((i) => lineAt(idx, items[i].start)).join(', ') + '.');
        if (hits.length > 200) throw new Error('Troppi elementi (' + hits.length + '): massimo 200 per operazione.');
        // si toglie dall'ultimo al primo: gli indici dei precedenti non cambiano
        let cur = text;
        const lines = hits.map((i) => lineAt(idx, items[i].start) + '–' + lineAt(idx, items[i].end) + ' ' + elemLabel(items[i], text));
        for (let n = hits.length - 1; n >= 0; n--) {
          const itemsNow = n === hits.length - 1 ? items : null;
          if (itemsNow) cur = removeFromList(cur, items, hits[n]).text;
          else {
            const p2 = parseStruct(path, cur);
            const t2 = findTarget(p2, op.target);
            const l2 = isArr ? t2.elements.filter(Boolean) : t2.properties.filter((p) => p.type === 'Property' || p.type === 'SpreadElement');
            cur = removeFromList(cur, l2, hits[n]).text;
          }
        }
        return { text: cur, report: lbl + 'tolti ' + hits.length + ' elementi da «' + str(op.target) + '» (' + items.length + ' → ' + (items.length - hits.length) + '):\n   righe ' + lines.join('\n   righe ') };
      }
      if (kind === 'add_element') {
        const arr = findTarget(parsed, op.target);
        if (arr.type !== 'ArrayExpression') throw new Error('«' + str(op.target) + '» non è un array.');
        const el = str(op.element).trim();
        if (!el) throw new Error('Manca «element» (il testo del nuovo elemento).');
        let elNode;
        try {
          elNode = global.acorn.parseExpressionAt('(' + el + ')', 0, { ecmaVersion: 'latest' });
        } catch (err) {
          throw new Error('Il nuovo elemento non è valido: ' + (err && err.loc ? acornMessage(err) : str(err && err.message)));
        }
        const items = arr.elements.filter(Boolean);
        const inner = elNode.type === 'ParenthesizedExpression' ? elNode.expression : elNode;
        if (inner.type === 'ObjectExpression') {
          const dupKey = ID_KEYS.find((kk) => inner.properties.some((p) => p.type === 'Property' && propKey(p) === kk && litValue(p.value) !== undefined));
          if (dupKey) {
            const val = litValue(inner.properties.find((p) => propKey(p) === dupKey).value);
            if (items.some((x) => matchEl(x, { [dupKey]: val }, text))) throw new Error('Esiste già un elemento con ' + dupKey + '=' + val + ': non aggiungo un doppione (toglilo prima, se vuoi sostituirlo).');
          }
        }
        let afterIdx = items.length - 1;
        const pos = op.position;
        if (pos === 'start') afterIdx = -1;
        else if (pos && typeof pos === 'object' && pos.after !== undefined) {
          afterIdx = items.findIndex((x) => matchEl(x, pos.after, text));
          if (afterIdx < 0) throw new Error('Non trovo l\'elemento dopo cui inserire (' + JSON.stringify(pos.after) + ').');
        } else if (pos && pos !== 'end') throw new Error('«position» deve essere «start», «end» oppure {"after": {…}}.');
        const r = insertInList(text, arr, items, afterIdx, el);
        const at = lineAt(idx, r.at);
        const nt = r.replaced !== undefined ? text.slice(0, arr.start + 1) + el + text.slice(arr.end - 1) : r.text;
        return { text: nt, report: lbl + 'aggiunto un elemento a «' + str(op.target) + '» (' + items.length + ' → ' + (items.length + 1) + ') alla riga ' + at + ' circa.' };
      }
      if (kind === 'remove_declaration') {
        const name = str(op.name).trim();
        if (!name) throw new Error('Manca «name».');
        const cands = topStatements(parsed.body, 0).filter((it) => {
          const n = it.node;
          if ((n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') && n.id && n.id.name === name) return true;
          return n.type === 'VariableDeclaration' && n.declarations.some((d) => d.id.type === 'Identifier' && d.id.name === name);
        });
        if (!cands.length) throw new Error('Non trovo una funzione, classe o variabile «' + name + '» di primo livello. Usa github_outline.');
        if (cands.length > 1) throw new Error('«' + name + '» compare ' + cands.length + ' volte (righe ' + cands.map((c) => lineAt(idx, c.stmt.start)).join(', ') + '): non so quale togliere.');
        const it = cands[0];
        if (it.node.type === 'VariableDeclaration' && it.node.declarations.length > 1) throw new Error('«' + name + '» è dichiarata insieme ad altre variabili nella stessa istruzione: usa github_edit_file.');
        let a = it.stmt.start;
        let b = it.stmt.end;
        const ls = text.lastIndexOf('\n', a - 1) + 1;
        if (!text.slice(ls, a).trim()) a = ls;
        const m = /^[ \t]*\r?\n/.exec(text.slice(b));
        if (m) b += m[0].length;
        return { text: text.slice(0, a) + text.slice(b), report: lbl + 'tolta «' + name + '» (righe ' + lineAt(idx, it.stmt.start) + '–' + lineAt(idx, it.stmt.end) + ').' };
      }
    } catch (err) {
      throw new Error(lbl + str(err && err.message));
    }
    throw new Error(lbl + 'operazione sconosciuta. Valide: remove_element, remove_property, add_element, remove_declaration.');
  }

  const OP_DOC =
    'Operazioni (applicate in ordine; il file viene rianalizzato dopo ognuna): ' +
    '{"op":"remove_element","target":"DECKS","match":{"id":"de"}} toglie l\'elemento dell\'array «target» con quelle proprietà (deve corrisponderne uno solo, salvo all=true o expect_matches=N); ' +
    '{"op":"add_element","target":"DECKS","element":"{id:\\"fr\\", …}","position":"end"|"start"|{"after":{"id":"de"}}} aggiunge un elemento (testo esatto); ' +
    '{"op":"remove_property","target":"CONFIG","key":"vecchia"} toglie una proprietà da un oggetto; ' +
    '{"op":"remove_declaration","name":"vecchiaFunzione"} toglie una funzione, classe o variabile di primo livello. ' +
    '«target» può essere un percorso come «window.DECKS» o «DATA.mazzi». Per un file .json la radice è «$».';

  def('github_outline', {
    description:
      'Mappa di un file di GitHub (sola lettura): funzioni, classi, variabili, elementi di array (con id/nome) e chiavi di oggetto con i numeri di riga — per i file .js/.mjs/.cjs/.json; titoli per i .md. ' +
      'Usala PRIMA di leggere o modificare un file lungo: ti dice dov\'è ogni cosa senza doverlo rileggere tutto (poi leggi solo il pezzo che serve con github_read_file, start o find). ' +
      'Con «symbol» mostra solo ciò che contiene quel nome, con tutti gli elementi.',
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        path: { type: 'string', description: 'Percorso del file.' },
        symbol: { type: 'string', description: 'Facoltativo: mostra solo le voci con questo nome (per esempio «DECKS»), con tutti i loro elementi.' },
        max_items: { type: 'integer', description: 'Elementi mostrati per array/oggetto (da 5 a 500, predefinito 40; oltre, si vedono i primi e gli ultimi).' },
        ref: { type: 'string', description: 'Branch o commit (facoltativo).' }
      }),
      required: ['owner', 'repo', 'path']
    },
    title: (a) => 'Mappa di «' + str(a.path) + '» in ' + str(a.owner) + '/' + str(a.repo),
    maxResult: 30000,
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const path = need(args, 'path');
      const q = args.ref ? '?ref=' + encodeURIComponent(args.ref) : '';
      let d = await gh(ctx, base + '/contents/' + encPath(path) + q, { allow404: !!args._workRef });
      if (!d && args._workRef) d = await gh(ctx, base + '/contents/' + encPath(path));
      if (Array.isArray(d)) throw new Error('«' + path + '» è una cartella: elenca i file con github_read_file.');
      if (d.type !== 'file' || !d.content) throw new Error('File troppo grande o non leggibile via API (' + d.size + ' byte).');
      const text = base64ToUtf8(d.content);
      const idx = lineIndex(text);
      const e = ((/\.([a-z0-9]+)$/i.exec(path) || [])[1] || '').toLowerCase();
      const head = '«' + path + '» — ' + idx.length + ' righe, ' + text.length + ' caratteri';
      const opts = { symbol: str(args.symbol).trim().toLowerCase(), maxItems: args.symbol ? 500 : Math.min(Math.max(parseInt(args.max_items, 10) || 40, 5), 500) };
      if (args.max_items && args.symbol) opts.maxItems = Math.min(Math.max(parseInt(args.max_items, 10) || 500, 5), 500);
      let lines;
      if (e === 'md' || e === 'markdown') lines = outlineMd(text);
      else {
        await warmAcorn();
        const p = parseStruct(path, text);
        if (p.kind === 'json') {
          const dummy = [{ type: 'ExpressionStatement', start: p.root.start, end: p.root.end, expression: { type: 'AssignmentExpression', left: { start: p.root.start, end: p.root.start }, right: p.root } }];
          lines = outlineJs(dummy, text, idx, opts).map((l) => l.replace(/ = /, ' = '));
        } else lines = outlineJs(p.body, text, idx, opts);
      }
      if (!lines.length) return head + '\nNessuna voce trovata' + (opts.symbol ? ' con «' + args.symbol + '»' : '') + '.';
      const cut = lines.length > 500;
      return head + (d.sha ? '' : '') + '\n(riga di inizio–fine, voce; numeri come in github_read_file con «find»)\n' + lines.slice(0, 500).join('\n') + (cut ? '\n[…altre ' + (lines.length - 500) + ' voci: usa «symbol»…]' : '');
    }
  });

  def('github_edit_structure', {
    description:
      'Modifica un file .js/.mjs/.cjs/.json sulla STRUTTURA (con l\'analisi del codice), senza riscrivere o ricopiare il testo: toglie o aggiunge un elemento di un array (per esempio un mazzo), toglie una proprietà o una funzione/variabile. ' +
      'Più sicuro delle cancellazioni per righe: trova da solo dove inizia e finisce l\'elemento, toglie anche la virgola e controlla la sintassi. ' +
      'Prima usa github_outline, poi chiama con dry_run=true (non scrive e non chiede conferma) per vedere cosa toglieresti, poi senza dry_run. ' + OP_DOC,
    write: (a) => !a.dry_run,
    danger: (a) => !a.dry_run && (Array.isArray(a.operations) ? a.operations : []).some((o) => o && (o.op === 'remove_declaration' || o.all)),
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        path: { type: 'string', description: 'Percorso del file.' },
        operations: {
          type: 'array',
          description: 'Elenco delle operazioni (vedi la descrizione dello strumento).',
          items: {
            type: 'object',
            properties: {
              op: { type: 'string', description: 'remove_element | add_element | remove_property | remove_declaration' },
              target: { type: 'string', description: 'Array o oggetto su cui agire (nome o percorso con punti).' },
              match: { type: 'object', description: 'Proprietà dell\'elemento da togliere, per esempio {"id":"de"}.' },
              key: { type: 'string', description: 'Nome della proprietà da togliere (remove_property).' },
              name: { type: 'string', description: 'Nome della dichiarazione da togliere (remove_declaration).' },
              element: { type: 'string', description: 'Testo del nuovo elemento (add_element).' },
              position: { type: 'string', description: 'add_element: «end» (predefinito) o «start»; per «dopo un elemento» usa after_match.' },
              after_match: { type: 'object', description: 'add_element: inserisci dopo l\'elemento con queste proprietà.' },
              all: { type: 'boolean', description: 'Togli tutti gli elementi che corrispondono (altrimenti ne deve corrispondere uno solo).' },
              expect_matches: { type: 'integer', description: 'Numero esatto di elementi che devono corrispondere.' }
            },
            required: ['op']
          }
        },
        dry_run: { type: 'boolean', description: 'Se true non scrive nulla: mostra cosa cambierebbe.' },
        must_count: MUST_COUNT,
        message: { type: 'string', description: 'Messaggio del commit (non serve con dry_run).' },
        branch: { type: 'string', description: 'Branch (facoltativo).' }
      }),
      required: ['owner', 'repo', 'path', 'operations']
    },
    title: (a) => (a.dry_run ? 'Anteprima struttura di «' : 'Modifica la struttura di «') + str(a.path) + '» in ' + str(a.owner) + '/' + str(a.repo) + ' (' + (Array.isArray(a.operations) ? a.operations.length : 0) + ' operazioni)',
    details: (a) =>
      'Commit: ' + str(a.message) + (a.branch ? '\nBranch: ' + a.branch : '') + '\n\n' +
      (Array.isArray(a.operations) ? a.operations : []).map((o, i) => (i + 1) + '. ' + clip(JSON.stringify(o), 300)).join('\n') + '\n\n(il file viene analizzato, la sintassi controllata prima di salvare)',
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const path = need(args, 'path');
      const ops = Array.isArray(args.operations) ? args.operations : [];
      if (!ops.length) throw new Error('Manca «operations» (almeno un\'operazione).');
      if (ops.length > 20) throw new Error('Troppe operazioni in una volta (massimo 20).');
      // alcuni modelli mettono «after» dentro «position»: si normalizza
      const norm = ops.map((o) => {
        const c = Object.assign({}, o);
        if (c.after_match && !c.position) c.position = { after: c.after_match };
        return c;
      });
      const dry = !!args.dry_run;
      if (!dry) needRead(ctx, args, false, 'modificato');
      const message = dry ? '' : need(args, 'message');
      await warmAcorn();
      if (!dry && ctx.workBranch && args.branch === ctx.workBranch) await ensureWorkBranch(ctx, base, args.branch);
      let file = await gh(ctx, base + '/contents/' + encPath(path) + (args.branch ? '?ref=' + encodeURIComponent(args.branch) : ''), { allow404: dry && !!args.branch });
      if (!file && dry) file = await gh(ctx, base + '/contents/' + encPath(path));
      if (Array.isArray(file) || file.type !== 'file' || !file.content) throw new Error('«' + path + '» non è un file di testo leggibile.');
      const original = base64ToUtf8(file.content);
      if (original.includes('\u0000')) throw new Error('File binario: non modificabile.');
      let cur = original;
      const reports = [];
      norm.forEach((op, k) => {
        const r = applyStructOp(path, cur, op, k);
        cur = r.text;
        reports.push(r.report);
      });
      checkMustCount(args.must_count, original, cur, path);
      const bad = syntaxError(path, cur);
      if (bad) throw new Error('Modifica NON salvata: dopo l\'operazione «' + path + '» non risulterebbe valido (' + bad + '). Il file su GitHub non è cambiato.');
      const b = original.split('\n').length;
      const a = cur.split('\n').length;
      const summary = reports.join('\n') + '\nRighe ' + b + ' → ' + a + ' (' + (a - b >= 0 ? '+' : '') + (a - b) + '), caratteri ' + original.length + ' → ' + cur.length + '. Il file risultante è sintatticamente valido.';
      if (dry) return 'ANTEPRIMA (non ho scritto nulla):\n' + summary;
      const body = { message, content: utf8ToBase64(cur), sha: file.sha };
      if (args.branch) body.branch = args.branch;
      const r = await gh(ctx, base + '/contents/' + encPath(path), { method: 'PUT', body });
      return 'Fatto: ' + path + (args.branch ? ' (branch ' + args.branch + ')' : '') + ' — commit ' + short(r.commit && r.commit.sha) + '.\n' + summary + '\nI numeri di riga sono cambiati: rifai github_outline prima di un\'altra modifica.';
    }
  });

  /** Righe tolte e aggiunte da un insieme di sostituzioni (per la conferma). */
  function editLines(a) {
    let removed = 0;
    let added = 0;
    // righe toccate: gli «a capo» del frammento (almeno 1 se il frammento non è vuoto)
    const n = (t) => (t ? Math.max(1, str(t).split('\n').length - 1) : 0);
    (Array.isArray(a && a.edits) ? a.edits : []).forEach((e) => {
      removed += n(e && e.old_text);
      added += n(e && e.new_text);
    });
    return { removed, added, net: added - removed };
  }

  def('github_edit_file', {
    description:
      'Modifica un file di GitHub sostituendo frammenti di testo esatti (come un «trova e sostituisci»), senza riscrivere tutto il file. ' +
      'Ogni «old_text» deve comparire UNA sola volta nel file: copialo esattamente da github_read_file e aggiungi contesto se serve. ' +
      'Preferiscilo a github_write_file per cambiare poche righe di file esistenti.',
    write: true,
    // una modifica che cancella molte righe è segnalata in rosso nella conferma
    danger: (a) => editLines(a).net <= -20,
    parameters: {
      type: 'object',
      properties: Object.assign({}, REPO_PROPS, {
        path: { type: 'string', description: 'Percorso del file da modificare.' },
        edits: {
          type: 'array',
          description: 'Sostituzioni da fare, in ordine.',
          items: {
            type: 'object',
            properties: {
              old_text: { type: 'string', description: 'Testo esatto da sostituire (unico nel file).' },
              new_text: { type: 'string', description: 'Testo nuovo (vuoto per cancellare).' }
            },
            required: ['old_text', 'new_text']
          }
        },
        must_count: MUST_COUNT,
        message: { type: 'string', description: 'Messaggio del commit.' },
        branch: { type: 'string', description: 'Branch (facoltativo, predefinito: branch principale).' }
      }),
      required: ['owner', 'repo', 'path', 'edits', 'message']
    },
    title: (a) => (editLines(a).net <= -20 ? 'ATTENZIONE: cancella ' + -editLines(a).net + ' righe — ' : '') + 'Modifica «' + str(a.path) + '» in ' + str(a.owner) + '/' + str(a.repo) + ' (' + ((a.edits && a.edits.length) || 0) + ' sostituzioni)',
    details: (a) =>
      'Commit: ' + str(a.message) + (a.branch ? '\nBranch: ' + a.branch : '') + '\nRighe: −' + editLines(a).removed + ' / +' + editLines(a).added + '\n' +
      (Array.isArray(a.edits) ? a.edits : [])
        .map((e, i) => '\n@@ ' + (i + 1) + ' @@\n' + clip(str(e && e.old_text).replace(/^/gm, '- '), 500) + '\n' + clip(str(e && e.new_text).replace(/^/gm, '+ '), 500))
        .join('\n')
        .slice(0, 2500),
    async run(args, ctx) {
      const { base } = repoArgs(args);
      const path = need(args, 'path');
      const message = need(args, 'message');
      const edits = Array.isArray(args.edits) ? args.edits : [];
      if (!edits.length) throw new Error('Nessuna modifica: «edits» è vuoto.');
      needRead(ctx, args, false, 'modificato');
      if (ctx.workBranch && args.branch === ctx.workBranch) await ensureWorkBranch(ctx, base, args.branch);
      const refQ = args.branch ? '?ref=' + encodeURIComponent(args.branch) : '';
      const url = base + '/contents/' + encPath(path);
      const file = await gh(ctx, url + refQ);
      if (Array.isArray(file) || file.type !== 'file' || !file.content) throw new Error('«' + path + '» non è un file di testo leggibile.');
      const original = base64ToUtf8(file.content);
      if (original.includes('\u0000')) throw new Error('File binario: non modificabile.');
      const crlf = original.includes('\r\n');
      let text = original;
      const spots = []; // dove sono finite le sostituzioni (per mostrarle al modello)
      edits.forEach((e, i) => {
        let oldT = str(e && e.old_text);
        let newT = str(e && e.new_text);
        if (!oldT) throw new Error('Modifica ' + (i + 1) + ': «old_text» è vuoto.');
        if (crlf) {
          // il file usa «a capo» di Windows: adatta il testo cercato
          oldT = oldT.replace(/\r?\n/g, '\r\n');
          newT = newT.replace(/\r?\n/g, '\r\n');
        }
        const n = text.split(oldT).length - 1;
        if (n === 0) throw new Error('Modifica ' + (i + 1) + ': testo non trovato nel file. Rileggilo con github_read_file e copia il frammento esatto.');
        if (n > 1) throw new Error('Modifica ' + (i + 1) + ': il testo compare ' + n + ' volte. Aggiungi più righe di contesto per renderlo unico.');
        const at = text.indexOf(oldT);
        text = text.slice(0, at) + newT + text.slice(at + oldT.length);
        const shift = newT.length - oldT.length;
        spots.forEach((p) => p.at > at && (p.at += shift));
        spots.push({ at, len: newT.length });
      });
      if (text === original) throw new Error('Le sostituzioni non cambiano il file.');
      checkMustCount(args.must_count, original, text, path);
      await warmAcorn();
      const note = checkSyntaxOrThrow(path, original, text);
      const body = { message, content: utf8ToBase64(text), sha: file.sha };
      if (args.branch) body.branch = args.branch;
      const r = await gh(ctx, url, { method: 'PUT', body });
      const delta = text.length - original.length;
      const lines = text.split('\n');
      const ctxLines = spots
        .map((p, i) => {
          const first = text.slice(0, p.at).split('\n').length;
          const last = first + Math.max(0, text.slice(p.at, p.at + p.len).split('\n').length - 1);
          const from = Math.max(1, first - 3);
          const to = Math.min(lines.length, last + 3);
          return '@@ sostituzione ' + (i + 1) + ', righe ' + from + '–' + to + ' dopo la modifica @@\n' +
            lines.slice(from - 1, to).map((l, k) => String(from + k).padStart(5) + ' | ' + clip(l, 200)).join('\n');
        })
        .join('\n');
      return (
        'File modificato: ' + path + (args.branch ? ' (branch ' + args.branch + ')' : '') + ' — ' + edits.length + ' sostituzioni, ' +
        (delta >= 0 ? '+' : '') + delta + ' caratteri, righe ' + lineCount(original) + ' → ' + lineCount(text) +
        ' (' + (lineCount(text) - lineCount(original) >= 0 ? '+' : '') + (lineCount(text) - lineCount(original)) + ') — commit ' + short(r.commit && r.commit.sha) + '.' + note +
        '\nControlla qui sotto che il risultato sia quello voluto (se non lo è, correggilo subito):\n' + clip(ctxLines, 6000)
      );
    }
  });

    return { parseStruct, topStatements };
  };
})(window);
