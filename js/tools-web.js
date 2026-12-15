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
  };
})(window);
