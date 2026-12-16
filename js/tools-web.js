/* Mia AI — strumento di ricerca web (Google/Gemini, DuckDuckGo, Tavily, Serper, Exa).
 * Estratto da tools.js (piano moduli, Fase 1): il codice è spostato tale e quale.
 * tools.js lo chiama nel punto in cui la sezione stava prima, passandogli le sue
 * utilità interne, così l'ordine di registrazione degli strumenti non cambia. */
(function (global) {
  'use strict';

  global.MiaToolsWeb = function (api) {
    const { def, need, oneLine, str } = api;

  // ─── Ricerca web ───────────────────────────────────────────
  // 23 — web_search (Google/Gemini, DuckDuckGo, Tavily, Serper o Exa)
  def('web_search', {
    description:
      'Cerca sul web (Google, DuckDuckGo, Tavily, Serper o Exa secondo le impostazioni) e restituisce una risposta o titoli, indirizzi ed estratti, con le fonti. Usalo per notizie, fatti recenti, documentazione, prezzi. ' +
      'Poi puoi leggere una pagina intera con read_webpage.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Cosa cercare, scritto come una ricerca (meglio in poche parole).' },
        limit: { type: 'integer', description: 'Quanti risultati (1-10, predefinito 6).' }
      },
      required: ['query']
    },
    title: (a) => 'Cerca sul web: «' + oneLine(a.query, 80) + '»',
    async run(args, ctx) {
      const q = need(args, 'query');
      const n = Math.min(10, Math.max(1, Math.floor(Number(args.limit)) || 6));
      const provider = ctx.searchProvider;
      if (!provider) throw new Error('La ricerca web è disattivata: in Impostazioni → Ricerca web scegli un servizio.');
      if (provider === 'gemini' && !ctx.geminiKey) throw new Error('Per la ricerca di Google serve la chiave Gemini: inseriscila in Impostazioni (provider Google Gemini), oppure scegli un altro servizio.');
      if (!['gemini', 'ddg'].includes(provider) && !ctx.searchKey) throw new Error('Manca la chiave della ricerca web: in Impostazioni → Ricerca web incollala.');
      const strip = (s) => oneLine(str(s).replace(/<[^>]+>/g, ''), 300);
      const fail = async (res, who) => {
        let m = '';
        try {
          const d = await res.json();
          m = (d.error && (d.error.message || d.error)) || d.detail || d.message || '';
          if (typeof m !== 'string') m = JSON.stringify(m);
        } catch (_) {}
        if (res.status === 401 || res.status === 403) throw new Error(who + ': chiave non valida o non autorizzata [HTTP ' + res.status + ']');
        if (res.status === 429) throw new Error(who + ': limite di ricerche raggiunto, riprova più tardi.');
        throw new Error(who + ': errore' + (m ? ' — ' + oneLine(m, 160) : '') + ' [HTTP ' + res.status + ']');
      };
      if (provider === 'gemini') {
        // Gemini cerca su Google da solo («grounding») e risponde con le fonti: usa la chiave Gemini già inserita
        const model = /^gemini/i.test(ctx.searchModel || '') ? ctx.searchModel : 'gemini-2.5-flash';
        const base = String(ctx.geminiBase || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
        const res = await fetch(base + '/models/' + encodeURIComponent(model) + ':generateContent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ctx.geminiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: 'Cerca sul web e rispondi in modo fattuale e sintetico, nella lingua della domanda, citando i dati e le date importanti.' }] },
            contents: [{ role: 'user', parts: [{ text: q }] }],
            tools: [{ google_search: {} }]
          }),
          signal: ctx.signal
        });
        if (!res.ok) {
          let m = '';
          try {
            m = ((await res.json()).error || {}).message || '';
          } catch (_) {}
          if (res.status === 429 || /quota|rate/i.test(m)) throw new Error('Ricerca Google: limite del piano raggiunto (le ricerche con Google hanno una quota a parte). Riprova più tardi o scegli un altro servizio. [HTTP ' + res.status + ']');
          if (res.status === 400 || res.status === 403 || res.status === 404) throw new Error('Ricerca Google non disponibile con questa chiave o modello: ' + oneLine(m, 160) + ' — scegli un altro servizio. [HTTP ' + res.status + ']');
          throw new Error('Ricerca Google: errore ' + oneLine(m, 160) + ' [HTTP ' + res.status + ']');
        }
        const d = await res.json();
        const cand = d.candidates && d.candidates[0];
        const answer = ((cand && cand.content && cand.content.parts) || []).map((p) => p.text || '').join('').trim();
        const gm = (cand && cand.groundingMetadata) || {};
        const sources = [];
        (gm.groundingChunks || []).forEach((c) => c.web && c.web.uri && !sources.some((x) => x.uri === c.web.uri) && sources.push(c.web));
        if (!answer) throw new Error('La ricerca non ha restituito una risposta' + ((d.promptFeedback && d.promptFeedback.blockReason) ? ' (' + d.promptFeedback.blockReason + ')' : '') + '.');
        return (
          answer +
          (gm.webSearchQueries && gm.webSearchQueries.length ? '\n\nRicerche fatte: ' + gm.webSearchQueries.slice(0, 4).join('; ') : '') +
          (sources.length ? '\n\nFonti:\n' + sources.slice(0, n).map((x, i) => i + 1 + '. ' + oneLine(x.title || x.uri, 100) + ' — ' + x.uri).join('\n') : '\n\n(nessuna fonte indicata)')
        );
      }
      if (provider === 'ddg') {
        // Non ufficiale: legge la versione HTML di DuckDuckGo. Può smettere di funzionare o chiedere una verifica anti-robot.
        let res;
        try {
          res = await fetch('https://html.duckduckgo.com/html/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'q=' + encodeURIComponent(q) + '&kl=it-it',
            signal: ctx.signal
          });
        } catch (e) {
          if (e && e.name === 'AbortError') throw e;
          throw new Error('DuckDuckGo non raggiungibile da qui: nel browser è bloccato dalle regole CORS (funziona nell\'app Android). Scegli un altro servizio in Impostazioni → Ricerca web.');
        }
        const blocked = 'DuckDuckGo ha bloccato la richiesta (verifica anti-robot o troppe ricerche). Riprova più tardi o scegli un altro servizio in Impostazioni → Ricerca web.';
        if ([202, 403, 429].includes(res.status)) throw new Error(blocked + ' [HTTP ' + res.status + ']');
        if (!res.ok) throw new Error('DuckDuckGo: errore [HTTP ' + res.status + ']');
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const items = [];
        doc.querySelectorAll('.result').forEach((el) => {
          if (el.classList.contains('result--ad')) return; // pubblicità
          const a = el.querySelector('a.result__a');
          if (!a) return;
          let href = a.getAttribute('href') || '';
          const m = /[?&]uddg=([^&]+)/.exec(href); // il collegamento passa da un reindirizzamento di DuckDuckGo
          if (m) {
            try {
              href = decodeURIComponent(m[1]);
            } catch (_) {}
          } else if (href.startsWith('//')) href = 'https:' + href;
          if (!/^https?:\/\//i.test(href) || /duckduckgo\.com\/y\.js/.test(href)) return;
          const sn = el.querySelector('.result__snippet');
          items.push({ title: a.textContent, url: href, snippet: sn ? sn.textContent : '' });
        });
        if (!items.length) {
          if (/anomaly|captcha|bots use DuckDuckGo/i.test(html)) throw new Error(blocked);
          return 'Nessun risultato.';
        }
        return items.slice(0, n).map((r, i) => i + 1 + '. ' + oneLine(r.title, 120) + '\n   ' + r.url + '\n   ' + oneLine(r.snippet, 300)).join('\n');
      }
      if (provider === 'tavily') {
        const res = await fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ctx.searchKey },
          body: JSON.stringify({ query: q, max_results: n, include_answer: true }),
          signal: ctx.signal
        });
        if (!res.ok) await fail(res, 'Tavily');
        const d = await res.json();
        const list = d.results || [];
        if (!list.length) return 'Nessun risultato.';
        return (d.answer ? 'Sintesi: ' + oneLine(d.answer, 600) + '\n\n' : '') + list.map((r, i) => i + 1 + '. ' + oneLine(r.title, 120) + '\n   ' + r.url + '\n   ' + strip(r.content)).join('\n');
      }
      if (provider === 'serper') {
        const res = await fetch('https://google.serper.dev/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-API-KEY': ctx.searchKey },
          body: JSON.stringify({ q, num: n, gl: 'it', hl: 'it' }),
          signal: ctx.signal
        });
        if (!res.ok) await fail(res, 'Serper');
        const d = await res.json();
        const list = d.organic || [];
        const box = d.answerBox && (d.answerBox.answer || d.answerBox.snippet || d.answerBox.title);
        const kg = d.knowledgeGraph && d.knowledgeGraph.description ? (d.knowledgeGraph.title ? d.knowledgeGraph.title + ': ' : '') + d.knowledgeGraph.description : '';
        if (!list.length && !box && !kg) return 'Nessun risultato.';
        return (
          (box ? 'Risposta diretta: ' + oneLine(box, 400) + '\n\n' : '') +
          (kg ? oneLine(kg, 400) + '\n\n' : '') +
          list.slice(0, n).map((r, i) => i + 1 + '. ' + oneLine(r.title, 120) + '\n   ' + r.link + '\n   ' + strip(r.snippet)).join('\n')
        ).trim();
      }
      if (provider === 'exa') {
        const res = await fetch('https://api.exa.ai/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-api-key': ctx.searchKey },
          body: JSON.stringify({ query: q, numResults: n, contents: { text: { maxCharacters: 400 } } }),
          signal: ctx.signal
        });
        if (!res.ok) await fail(res, 'Exa');
        const d = await res.json();
        const list = d.results || [];
        if (!list.length) return 'Nessun risultato.';
        return list.map((r, i) => i + 1 + '. ' + oneLine(r.title || r.url, 120) + '\n   ' + r.url + (r.publishedDate ? ' (' + String(r.publishedDate).slice(0, 10) + ')' : '') + '\n   ' + strip(r.text)).join('\n');
      }
      throw new Error('Servizio di ricerca sconosciuto: ' + provider);
    }
  });

  // ─── Navigazione web guidata (punto 7, browser-use leggero) ──
  // Dato un obiettivo e una pagina di partenza: legge la pagina, segue solo i
  // collegamenti pertinenti all'obiettivo, al massimo 5 pagine in tutto, e
  // raccoglie estratti con il loro URL. Solo lettura: niente login, niente
  // invio di moduli, niente clic su azioni (i collegamenti di accesso,
  // registrazione, carrello ecc. vengono scartati). Riusa la stessa lettura
  // di read_webpage (diretta, ripiego r.jina.ai se il sito blocca).
  const BROWSE_MAX = 5;
  const BROWSE_SKIP = /(login|logout|sign[-_ ]?in|sign[-_ ]?up|register|registr|accedi|password|cart|checkout|carrello|account|profilo|delete|cancella)/i;
  const BROWSE_FILE = /\.(pdf|zip|rar|7z|jpe?g|png|gif|svg|webp|mp4|mp3|wav|docx?|xlsx?|pptx?|exe|dmg|apk)(\?|$)/i;
  const browseWords = (s) => [...new Set(String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2))];
  const browseScore = (text, words) => {
    const hay = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return words.reduce((a, w) => a + Math.min(4, hay.split(w).length - 1), 0);
  };

  async function browseFetch(url, ctx) {
    let text = null;
    try {
      const res = await fetch(url, { signal: ctx.signal });
      if (res.ok) text = await res.text();
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
    }
    if (text == null) {
      const res = await fetch('https://r.jina.ai/' + url, { signal: ctx.signal, headers: { Accept: 'text/plain' } });
      if (!res.ok) throw new Error('Pagina non raggiungibile [HTTP ' + res.status + ']: ' + url);
      text = await res.text();
    }
    if (/<html|<!doctype/i.test(text.slice(0, 500))) {
      const doc = new DOMParser().parseFromString(text, 'text/html');
      doc.querySelectorAll('script,style,noscript,svg,nav,footer,header,form,button').forEach((n) => n.remove());
      const blocks = [];
      doc.querySelectorAll('h1,h2,h3,h4,p,li,td,blockquote').forEach((el) => {
        const t = oneLine(el.textContent, 1200);
        if (t.length >= 25 && !blocks.includes(t)) blocks.push(t);
      });
      const links = [];
      doc.querySelectorAll('a[href]').forEach((a) => links.push({ text: oneLine(a.textContent, 120), href: a.getAttribute('href') || '' }));
      return { title: oneLine(doc.title, 140), blocks, links };
    }
    // testo semplice / markdown (ripiego r.jina.ai): blocchi = paragrafi, collegamenti in forma [testo](url)
    const links = [];
    text.replace(/\[([^\]]{1,120})\]\((https?:\/\/[^)\s]+)\)/g, (m, t, u) => { links.push({ text: t, href: u }); return m; });
    const blocks = text.split(/\n{2,}/).map((p) => oneLine(p.replace(/[#>*`]/g, ' '), 1200)).filter((p) => p.length >= 25);
    return { title: '', blocks, links };
  }

  def('browse_web', {
    description:
      'Navigazione web guidata in sola lettura: dato un obiettivo e una pagina di partenza, legge la pagina e segue solo i collegamenti pertinenti all\'obiettivo, al massimo 5 pagine in tutto, raccogliendo estratti con il loro URL. ' +
      'Usalo quando la risposta sta in più pagine collegate (documentazione, guide, elenchi con dettagli). Niente login e niente invio di moduli: legge soltanto. ' +
      'Nella risposta cita SEMPRE l\'URL di ogni informazione presa dagli estratti; se gli estratti non bastano, dillo invece di inventare.',
    parameters: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: 'Obiettivo: cosa cercare nelle pagine (poche parole significative).' },
        url: { type: 'string', description: 'Pagina di partenza, indirizzo completo http/https.' },
        maxPages: { type: 'integer', description: 'Pagine da leggere al massimo (1-5, predefinito 5; oltre 5 viene ridotto a 5).' }
      },
      required: ['goal', 'url']
    },
    title: (a) => 'Naviga il web per «' + oneLine(a.goal, 60) + '» da ' + oneLine(a.url, 80),
    async run(args, ctx) {
      const goal = need(args, 'goal');
      const start = need(args, 'url');
      if (!/^https?:\/\//i.test(start)) throw new Error('Servono indirizzi http:// o https://');
      const maxPages = Math.min(BROWSE_MAX, Math.max(1, Math.floor(Number(args.maxPages)) || BROWSE_MAX));
      const words = browseWords(goal);
      const norm = (u) => { try { const x = new URL(u); x.hash = ''; return x.href; } catch (_) { return ''; } };
      const visited = new Set();
      const queue = [{ url: norm(start), score: 999 }];
      const pages = [];
      const skipped = [];
      let pertinentLinks = 0;
      while (queue.length && pages.length < maxPages) {
        queue.sort((a, b) => b.score - a.score);
        const next = queue.shift();
        if (!next.url || visited.has(next.url)) continue;
        visited.add(next.url);
        let page;
        try {
          page = await browseFetch(next.url, ctx);
        } catch (e) {
          if (e && e.name === 'AbortError') throw e;
          if (!pages.length) throw e; // la pagina di partenza deve aprirsi
          skipped.push(next.url + ' (' + oneLine(e.message, 80) + ')');
          continue;
        }
        // estratto: i blocchi più pertinenti all'obiettivo (o i primi, se nessuno lo è)
        const scored = page.blocks.map((t) => ({ t, s: browseScore(t, words) })).sort((a, b) => b.s - a.s);
        const chosen = [];
        let size = 0;
        for (const b of scored) {
          if (chosen.length && b.s === 0) break;
          if (size + b.t.length > 2200 && chosen.length) break;
          chosen.push(b.t); size += b.t.length;
          if (chosen.length >= 6) break;
        }
        pages.push({ url: next.url, title: page.title, excerpt: chosen.join('\n') || '(nessun testo leggibile)' });
        // collegamenti pertinenti da seguire (mai login/moduli/azioni, mai file)
        page.links.forEach((l) => {
          let u = '';
          try { u = norm(new URL(l.href, next.url).href); } catch (_) { return; }
          if (!/^https?:\/\//i.test(u) || visited.has(u) || queue.some((q) => q.url === u)) return;
          if (BROWSE_SKIP.test(u) || BROWSE_SKIP.test(l.text) || BROWSE_FILE.test(u)) return;
          const s = browseScore(l.text + ' ' + u, words);
          if (s <= 0) return; // solo collegamenti pertinenti all'obiettivo
          pertinentLinks++;
          queue.push({ url: u, score: s });
        });
      }
      const left = queue.filter((q) => !visited.has(q.url)).length;
      return 'Navigazione guidata per «' + oneLine(goal, 100) + '»: lette ' + pages.length + ' pagine su massimo ' + maxPages +
        ' (solo lettura, niente login né moduli). Cita l\'URL di ogni informazione e non aggiungere fatti che gli estratti non dicono.\n\n' +
        pages.map((p, i) => '[Fonte ' + (i + 1) + ': ' + (p.title || 'pagina') + ' — ' + p.url + ']\n' + p.excerpt).join('\n\n') +
        (left ? '\n\n(Altri ' + left + ' collegamenti pertinenti non seguiti per il limite di ' + maxPages + ' pagine.)' : '') +
        (skipped.length ? '\n\n(Pagine pertinenti non raggiungibili, saltate: ' + skipped.join('; ') + ')' : '') +
        (!pertinentLinks && pages.length === 1 ? '\n\n(Nessun collegamento pertinente all\'obiettivo in questa pagina: letta solo la pagina di partenza.)' : '');
    }
  });
  };
})(window);
