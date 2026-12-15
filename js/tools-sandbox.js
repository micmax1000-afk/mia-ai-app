/* Mia AI — strumenti sandbox: esecuzione JavaScript e Python in ambiente isolato.
 * Estratto da tools.js (piano moduli, Fase 1): il codice è spostato tale e quale.
 * tools.js lo chiama nel punto in cui la sezione stava prima, passandogli le sue
 * utilità interne, così l'ordine di registrazione degli strumenti non cambia.
 * Restituisce runSandbox, che tools.js usa per la prova del codice (codeCheck). */
(function (global) {
  'use strict';

  global.MiaToolsSandbox = function (api) {
    const { def, need, abortError, safeName, mimeFor, clip, str, fileResult } = api;

  // ─── Esecuzione di JavaScript in ambiente isolato ─────────
  // iframe «sandbox» (origine opaca, nessun accesso ai dati dell'app) con CSP che blocca la rete,
  // dentro un Worker che si può terminare se il codice va in loop.
  function workerMain() {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    let lines = 0;
    let fileBytes = 0;
    const fmt = (a) =>
      a
        .map((x) => {
          if (typeof x === 'string') return x;
          try {
            return JSON.stringify(x, (k, v) => (typeof v === 'bigint' ? v.toString() : v));
          } catch (_) {
            return String(x);
          }
        })
        .join(' ');
    const log = (prefix) => (...a) => {
      if (++lines <= 500) postMessage({ t: 'log', line: prefix + fmt(a) });
    };
    const con = { log: log(''), info: log(''), debug: log(''), warn: log('[warn] '), error: log('[error] ') };
    const files = [];
    const saveFile = (name, content, mime) => {
      let data = content;
      if (typeof data !== 'string') {
        if (data instanceof ArrayBuffer) data = new Uint8Array(data.slice(0));
        else if (ArrayBuffer.isView(data)) data = new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
        else data = JSON.stringify(data, null, 2);
      }
      fileBytes += typeof data === 'string' ? data.length : data.byteLength;
      if (fileBytes > 20 * 1024 * 1024) throw new Error('File troppo grandi (massimo 20 MB in totale).');
      if (files.length >= 10) throw new Error('Massimo 10 file per esecuzione.');
      files.push({ name: String(name), mime: mime ? String(mime) : '', data });
    };
    self.onmessage = async (e) => {
      try {
        const fn = new AsyncFunction('console', 'saveFile', e.data.code);
        const r = await fn(con, saveFile);
        let result;
        try {
          result = r === undefined ? undefined : JSON.stringify(r, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 2);
        } catch (_) {
          result = String(r);
        }
        postMessage({ t: 'done', ok: true, result, files });
      } catch (err) {
        postMessage({ t: 'done', ok: false, error: String((err && err.message) || err), files: [] });
      }
    };
  }

  function frameMain(workerSrc) {
    let worker = null;
    window.addEventListener('message', (e) => {
      try {
        if (!worker) {
          worker = new Worker(URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' })));
          worker.onmessage = (m) => parent.postMessage(m.data, '*');
          worker.onerror = (ev) => parent.postMessage({ t: 'done', id: e.data && e.data.id, ok: false, error: String(ev.message || 'Errore'), files: [] }, '*');
        }
        worker.postMessage(e.data);
      } catch (err) {
        parent.postMessage({ t: 'done', id: e.data && e.data.id, ok: false, error: 'Ambiente isolato non disponibile: ' + err.message, files: [] }, '*');
      }
    });
  }

  function sandboxHtml(csp, workerSrc) {
    return (
      '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + csp + '">' +
      '<script>(' + frameMain.toString() + ')(' + JSON.stringify(workerSrc) + ')<\/script>'
    );
  }

  const SANDBOX_HTML = sandboxHtml(
    "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:",
    '(' + workerMain.toString() + ')()'
  );

  function runSandbox(code, timeoutMs, signal) {
    return new Promise((resolve, reject) => {
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.style.display = 'none';
      frame.srcdoc = SANDBOX_HTML;
      const logs = [];
      let chars = 0;
      let done = false;
      let timer = null;
      const finish = (fn, v) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        if (signal) signal.removeEventListener('abort', onAbort);
        frame.remove();
        fn(v);
      };
      const onMsg = (e) => {
        if (e.source !== frame.contentWindow || !e.data) return;
        if (e.data.t === 'log') {
          if (chars < 30000) {
            logs.push(String(e.data.line));
            chars += String(e.data.line).length;
          }
        } else if (e.data.t === 'done') finish(resolve, Object.assign({ logs }, e.data));
      };
      const onAbort = () => finish(reject, abortError());
      timer = setTimeout(
        () => finish(resolve, { logs, ok: false, files: [], error: 'Tempo scaduto dopo ' + timeoutMs / 1000 + ' secondi: esecuzione interrotta.' }),
        timeoutMs
      );
      window.addEventListener('message', onMsg);
      if (signal) {
        if (signal.aborted) return onAbort();
        signal.addEventListener('abort', onAbort);
      }
      frame.onload = () => frame.contentWindow.postMessage({ code }, '*');
      document.body.appendChild(frame);
    });
  }

  def('run_javascript', {
    description:
      'Esegue codice JavaScript in un ambiente isolato (senza internet, senza accesso al telefono né alla pagina) e restituisce output e risultato. ' +
      'Usalo per calcoli precisi, conversioni e analisi di dati, parsing, test di piccole funzioni, generazione di file. ' +
      'Il codice è il corpo di una funzione async: puoi usare await e «return valore». Stampa con console.log. ' +
      'Per creare un file chiama saveFile(nome, contenuto, mime): comparirà in chat con Condividi/Salva.',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Codice JavaScript da eseguire (corpo di funzione).' },
        timeout_seconds: { type: 'integer', description: 'Tempo massimo in secondi (1-30, predefinito 10).' }
      },
      required: ['code']
    },
    title: (a) => 'Esegui codice JavaScript (' + str(a.code).split('\n').length + ' righe)',
    details: (a) => clip(str(a.code), 1500),
    async run(args, ctx) {
      const code = need(args, 'code');
      const secs = Math.min(30, Math.max(1, Math.floor(Number(args.timeout_seconds)) || 10));
      const t0 = Date.now();
      const r = await runSandbox(code, secs * 1000, ctx.signal);
      const out = r.logs.length ? 'Output:\n' + r.logs.join('\n') : '';
      if (!r.ok) throw new Error((r.error || 'Errore') + (out ? '\n' + out : ''));
      const files = (r.files || [])
        .map((f) => {
          const name = safeName(f.name || 'file');
          if (/\.(exe|apk|bat|cmd|msi|scr|com|dll|jar)$/i.test(name)) return null;
          const mime = f.mime || mimeFor(name);
          return { name, mime, blob: new Blob([f.data], { type: mime }) };
        })
        .filter(Boolean);
      let text = 'Eseguito in ' + (Date.now() - t0) + ' ms.' + (out ? '\n' + out : '') + (r.result !== undefined ? '\nValore restituito:\n' + r.result : '');
      if (!out && r.result === undefined && !files.length) text += '\n(nessun output: usa console.log o return per vedere un risultato)';
      return files.length ? fileResult('Codice eseguito, file creati', files, text) : text;
    }
  });

  // ─── Esecuzione di Python (Pyodide) in ambiente isolato ───
  const PY_BASE = (global.MIA_PYODIDE_BASE) || 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';

  function pyWorkerMain(base) {
    let py = null;
    async function init() {
      importScripts(base + 'pyodide.js');
      py = await loadPyodide({ indexURL: base });
      py.setStdout({ batched: (s) => postMessage({ t: 'log', line: s }) });
      py.setStderr({ batched: (s) => postMessage({ t: 'log', line: '[stderr] ' + s }) });
      py.runPython("import os\nos.environ['MPLBACKEND'] = 'AGG'\nos.makedirs('/out', exist_ok=True)");
    }
    self.onmessage = async (e) => {
      const id = e.data.id;
      try {
        if (!py) await init();
        await py.loadPackagesFromImports(e.data.code);
        py.runPython("import os, shutil\nshutil.rmtree('/out', ignore_errors=True)\nos.makedirs('/out', exist_ok=True)");
        const r = await py.runPythonAsync(e.data.code);
        let result;
        if (r !== undefined && r !== null) {
          result = String(r);
          if (r.destroy) r.destroy();
        }
        const files = [];
        for (const n of py.FS.readdir('/out')) {
          if (n === '.' || n === '..') continue;
          try {
            files.push({ name: n, data: py.FS.readFile('/out/' + n) });
          } catch (_) {}
        }
        postMessage({ t: 'done', id, ok: true, result, files });
      } catch (err) {
        let msg = String((err && err.message) || err);
        const at = msg.indexOf('File "<exec>"'); // mostra solo il codice dell'utente, non le righe interne di Pyodide
        if (at >= 0) msg = 'Traceback (most recent call last):\n  ' + msg.slice(at);
        postMessage({ t: 'done', id, ok: false, error: msg.slice(-2000), files: [] });
      }
    };
  }

  const PY_HTML = sandboxHtml(
    "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net; worker-src blob:; connect-src https://cdn.jsdelivr.net",
    '(' + pyWorkerMain.toString() + ')(' + JSON.stringify(PY_BASE) + ')'
  );

  let pySess = null; // sessione Python riutilizzata tra le esecuzioni (le variabili restano); si chiude dopo 5 min di inattività
  let pyNext = 1;

  function pyKill() {
    if (!pySess) return;
    clearTimeout(pySess.idle);
    pySess.frame.remove();
    pySess = null;
  }

  function pyRun(code, timeoutMs, signal) {
    if (!pySess) {
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.style.display = 'none';
      frame.srcdoc = PY_HTML;
      pySess = { frame, idle: null, ready: new Promise((res) => (frame.onload = res)) };
      document.body.appendChild(frame);
    }
    const s = pySess;
    clearTimeout(s.idle);
    return new Promise((resolve, reject) => {
      const id = pyNext++;
      const logs = [];
      let chars = 0;
      let done = false;
      let timer = null;
      const finish = (fn, v, kill) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        if (signal) signal.removeEventListener('abort', onAbort);
        if (kill) pyKill();
        else s.idle = setTimeout(pyKill, 5 * 60 * 1000);
        fn(v);
      };
      const onMsg = (e) => {
        if (e.source !== s.frame.contentWindow || !e.data) return;
        if (e.data.t === 'log') {
          if (chars < 30000) {
            logs.push(String(e.data.line));
            chars += String(e.data.line).length;
          }
        } else if (e.data.t === 'done' && e.data.id === id) finish(resolve, Object.assign({ logs }, e.data));
      };
      const onAbort = () => finish(reject, abortError(), true);
      timer = setTimeout(
        () => finish(resolve, { logs, ok: false, files: [], error: 'Tempo scaduto dopo ' + timeoutMs / 1000 + ' secondi: Python interrotto (le variabili sono andate perse).' }, true),
        timeoutMs
      );
      window.addEventListener('message', onMsg);
      if (signal) {
        if (signal.aborted) return onAbort();
        signal.addEventListener('abort', onAbort);
      }
      s.ready.then(() => s.frame.contentWindow && s.frame.contentWindow.postMessage({ id, code }, '*'));
    });
  }

  def('run_python', {
    description:
      'Esegue codice Python (Pyodide, Python 3 nel telefono) in un ambiente isolato, senza internet. Utile per analisi di dati, statistica, grafici, elaborazione di testi e file. ' +
      'Librerie come numpy, pandas, matplotlib, scipy si caricano da sole con import (la prima volta serve qualche decina di secondi e di MB). ' +
      'Stampa con print(); l\'ultima espressione viene restituita. Per creare file salvali nella cartella /out/ (es. plt.savefig("/out/grafico.png"), df.to_csv("/out/dati.csv")): ' +
      'compariranno in chat con Condividi/Salva. Le variabili restano tra un\'esecuzione e l\'altra finché la sessione è attiva.',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Codice Python da eseguire.' },
        timeout_seconds: { type: 'integer', description: 'Tempo massimo in secondi (5-180, predefinito 90; la prima esecuzione include il caricamento).' }
      },
      required: ['code']
    },
    title: (a) => 'Esegui codice Python (' + str(a.code).split('\n').length + ' righe)',
    async run(args, ctx) {
      const code = need(args, 'code');
      const secs = Math.min(180, Math.max(5, Math.floor(Number(args.timeout_seconds)) || 90));
      const t0 = Date.now();
      const r = await pyRun(code, secs * 1000, ctx.signal);
      const out = r.logs.length ? 'Output:\n' + r.logs.join('\n') : '';
      if (!r.ok) throw new Error((r.error || 'Errore') + (out ? '\n' + out : ''));
      const files = (r.files || [])
        .map((f) => {
          const name = safeName(f.name);
          if (/\.(exe|apk|bat|cmd|msi|scr|com|dll|jar)$/i.test(name)) return null;
          return { name, mime: mimeFor(name), blob: new Blob([f.data], { type: mimeFor(name) }) };
        })
        .filter(Boolean);
      let text = 'Eseguito in ' + Math.round((Date.now() - t0) / 100) / 10 + ' s.' + (out ? '\n' + out : '') + (r.result !== undefined ? '\nValore restituito:\n' + r.result : '');
      if (!out && r.result === undefined && !files.length) text += '\n(nessun output: usa print() oppure scrivi un\'espressione alla fine)';
      return files.length ? fileResult('Python eseguito, file creati', files, text) : text;
    }
  });
    return { runSandbox };
  };
})(window);
