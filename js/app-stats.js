/* Mia AI — statistiche: velocità dei modelli e consumo di token/costo.
 * Estratto da app.js (piano moduli, Fase 2): il codice è spostato tale e quale.
 * app.js lo chiama nel punto in cui stava la sezione velocità, passandogli lo
 * stato e le funzioni condivise (settings non viene mai riassegnato, solo
 * modificato); restituisce le funzioni che app.js usa altrove. */
(function (global) {
  'use strict';

  global.MiaAppStats = function (api) {
    const { $, settings, save, toast, current, chatRepo, setChatRepo, openRepoSheet, loadRepoList, REPO_RE, LS_SETTINGS } = api;

  // ─── Velocità dei modelli ─────────────────────────────────
  const fmtSec = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
  /** Risposta arrivata «a poco a poco»? (più pezzi e il primo testo ben prima della fine) */
  const wasStreamed = (sp) => sp && sp.chunks >= 3 && sp.first > 0 && sp.first < sp.ms * 0.8;
  /** Parole al secondo del solo testo (senza l'attesa iniziale se la risposta è in streaming). */
  function wordsPerSec(sp) {
    if (!sp || sp.words < 15) return 0;
    const secs = (wasStreamed(sp) ? sp.ms - sp.first : sp.ms) / 1000;
    return secs > 0.2 ? sp.words / secs : 0;
  }
  function speedText(sp) {
    if (!sp) return '';
    const pre = (sp.prep >= 300 ? 'preparazione ' + fmtSec(sp.prep) + ' · ' : '') + (sp.conts ? '↻' + sp.conts + ' · ' : '');
    return pre + speedCore(sp);
  }
  function speedCore(sp) {
    const w = wordsPerSec(sp);
    return fmtSec(sp.ms) + (wasStreamed(sp) ? ' · 1° testo ' + fmtSec(sp.first) : '') + (w ? ' · ~' + Math.round(w) + ' parole/s' : '');
  }
  function recordSpeed(tag, sp) {
    const key = tag.replace(/^↪ /, '');
    const st = (settings.speedStats[key] = settings.speedStats[key] || { n: 0, ms: 0, words: 0, first: 0, sn: 0, wsecs: 0 });
    st.n++;
    st.ms += sp.ms;
    st.words += sp.words;
    if (wasStreamed(sp)) {
      st.sn++;
      st.first += sp.first;
    }
    if (sp.words >= 15) st.wsecs += (wasStreamed(sp) ? sp.ms - sp.first : sp.ms) / 1000;
    if (st.n > 40) {
      const k = 30 / st.n; // media mobile: contano di più le risposte recenti
      ['n', 'ms', 'words', 'first', 'sn', 'wsecs'].forEach((f) => (st[f] *= k));
    }
  }
  function renderSpeedStats() {
    const ul = $('#speedList');
    if (!ul) return;
    ul.innerHTML = '';
    const rows = Object.entries(settings.speedStats || {})
      .filter(([, st]) => st.n >= 1)
      .map(([k, st]) => ({ k, st, w: st.wsecs > 0 ? st.words / st.wsecs : 0 }))
      .sort((a, b) => b.w - a.w);
    if (!rows.length) {
      const li = document.createElement('li');
      li.className = 'hint';
      li.textContent = 'Ancora nessuna misura: compaiono dopo le prime risposte.';
      ul.appendChild(li);
    }
    rows.forEach(({ k, st, w }) => {
      const li = document.createElement('li');
      li.textContent =
        k + ' — ' + (w ? '~' + Math.round(w) + ' parole/s' : 'velocità n.d.') + ' · ' + fmtSec(st.ms / st.n) + ' a risposta' +
        (st.sn ? ' · 1° testo dopo ' + fmtSec(st.first / st.sn) : ' · senza streaming') + ' (' + Math.round(st.n) + ' risposte)';
      ul.appendChild(li);
    });
  }

  // ─── Consumo di token e costo ─────────────────────────────
  const fmtTok = (n) => {
    n = Math.round(Number(n) || 0);
    if (n < 1000) return String(n);
    if (n < 1e6) return (n / 1000).toFixed(n < 10000 ? 1 : 0).replace('.', ',') + 'k';
    return (n / 1e6).toFixed(2).replace('.', ',') + 'M';
  };
  const fmtUsd = (x) => '$' + (x < 0.01 ? x.toFixed(4) : x.toFixed(2)).replace('.', ',');
  const monthKey = () => new Date().toISOString().slice(0, 7);
  function costOf(key, inT, outT) {
    const p = settings.prices[key];
    return p ? ((inT * (Number(p.in) || 0)) + (outT * (Number(p.out) || 0))) / 1e6 : 0;
  }
  function recordUsage(key, u) {
    if (!key || !u) return;
    const m = (settings.usageStats[monthKey()] = settings.usageStats[monthKey()] || {});
    const st = (m[key] = m[key] || { n: 0, in: 0, out: 0, est: 0 });
    st.n++;
    st.in += u.in || 0;
    st.out += u.out || 0;
    if (u.est) st.est++;
    Object.keys(settings.usageStats).sort().slice(0, -3).forEach((k) => delete settings.usageStats[k]); // si tengono gli ultimi 3 mesi
  }
  /** Totali per modello di una chat: { chiave: { in, out, est, n } }. */
  function chatUsageByModel(c) {
    const out = {};
    ((c && c.messages) || []).forEach((m) => {
      if (!m.usage) return;
      const k = m.usage.key || '?';
      const t = (out[k] = out[k] || { in: 0, out: 0, est: 0, n: 0 });
      t.in += m.usage.in || 0;
      t.out += m.usage.out || 0;
      if (m.usage.est) t.est++;
      t.n++;
    });
    return out;
  }
  function totalsOf(byModel) {
    let i = 0;
    let o = 0;
    let cost = 0;
    let est = 0;
    Object.entries(byModel).forEach(([k, t]) => {
      i += t.in;
      o += t.out;
      cost += costOf(k, t.in, t.out);
      est += t.est || 0;
    });
    return { in: i, out: o, cost, est };
  }
  /** Riga discreta di fine compito: token usati (somma dei passi) e costo stimato se il prezzo è noto. */
  function taskCostText(messages) {
    const byModel = chatUsageByModel({ messages: messages || [] });
    const t = totalsOf(byModel);
    if (!t.in && !t.out) return '';
    const priced = Object.keys(byModel).filter((k) => settings.prices[k]);
    const allPriced = priced.length === Object.keys(byModel).length;
    return 'Compito: ' + (t.est ? '≈' : '') + fmtTok(t.in + t.out) + ' token (' + fmtTok(t.in) + '→' + fmtTok(t.out) + ')' +
      (priced.length ? ' · costo stimato ' + fmtUsd(t.cost) + (allPriced ? '' : ' (solo modelli con prezzo)') : '');
  }
  function updateChatBar() {
    const rb = $('#repoBtn');
    const ub = $('#usageBtn');
    if (!rb || !ub) return;
    rb.hidden = !settings.githubToken;
    const repo = chatRepo();
    rb.textContent = '📁 ' + (repo || 'nessun repository');
    rb.classList.toggle('empty', !repo);
    const t = totalsOf(chatUsageByModel(current()));
    ub.textContent = (t.est ? '≈ ' : '') + fmtTok(t.in + t.out) + ' token' + (t.cost > 0 ? ' · ' + fmtUsd(t.cost) : '');
    ub.title = 'Entrata ' + fmtTok(t.in) + ' · uscita ' + fmtTok(t.out) + ' token in questa chat';
  }
  function openUsageSheet() {
    const body = $('#usageBody');
    body.innerHTML = '';
    const month = settings.usageStats[monthKey()] || {};
    const chat = chatUsageByModel(current());
    const keys = [...new Set([...Object.keys(chat), ...Object.keys(month)])];
    const table = (title, byModel) => {
      const h = document.createElement('strong');
      h.textContent = title;
      body.appendChild(h);
      const tb = document.createElement('table');
      tb.className = 'usage-table';
      const rows = Object.keys(byModel);
      if (!rows.length) {
        const p = document.createElement('p');
        p.className = 'hint';
        p.textContent = 'Ancora niente.';
        body.appendChild(p);
        return;
      }
      rows.forEach((k) => {
        const t = byModel[k];
        const tr = document.createElement('tr');
        const c = costOf(k, t.in, t.out);
        [k.replace('|', ' · '), (t.est ? '≈' : '') + fmtTok(t.in) + ' → ' + fmtTok(t.out), settings.prices[k] ? fmtUsd(c) : 'senza prezzo'].forEach((x, i) => {
          const td = document.createElement('td');
          td.textContent = x;
          if (i) td.className = 'num';
          tr.appendChild(td);
        });
        tb.appendChild(tr);
      });
      const tot = totalsOf(byModel);
      const tr = document.createElement('tr');
      tr.className = 'tot';
      ['Totale', fmtTok(tot.in) + ' → ' + fmtTok(tot.out), tot.cost > 0 ? fmtUsd(tot.cost) : '—'].forEach((x, i) => {
        const td = document.createElement('td');
        td.textContent = x;
        if (i) td.className = 'num';
        tr.appendChild(td);
      });
      tb.appendChild(tr);
      body.appendChild(tb);
    };
    table('Questa chat (entrata → uscita)', chat);
    table('Questo mese', month);
    const h = document.createElement('strong');
    h.textContent = 'Prezzi (dollari per milione di token)';
    body.appendChild(h);
    if (!keys.length) {
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = 'Compaiono i modelli che hai usato.';
      body.appendChild(p);
    }
    keys.forEach((k) => {
      const row = document.createElement('div');
      row.className = 'price-row';
      const name = document.createElement('span');
      name.textContent = k.replace('|', ' · ');
      row.appendChild(name);
      [['in', 'entrata'], ['out', 'uscita']].forEach(([f, label]) => {
        const i = document.createElement('input');
        i.type = 'number';
        i.min = '0';
        i.step = '0.01';
        i.inputMode = 'decimal';
        i.placeholder = label;
        i.setAttribute('aria-label', 'Prezzo ' + label + ' di ' + k);
        i.dataset.price = k;
        i.dataset.field = f;
        const p = settings.prices[k];
        if (p && p[f] != null) i.value = p[f];
        row.appendChild(i);
      });
      body.appendChild(row);
    });
    $('#usageSheet').hidden = false;
  }
  function bindRepoUsage() {
    $('#repoBtn').addEventListener('click', openRepoSheet);
    $('#usageBtn').addEventListener('click', openUsageSheet);
    $('#closeRepo').addEventListener('click', () => ($('#repoSheet').hidden = true));
    $('#closeUsage').addEventListener('click', () => ($('#usageSheet').hidden = true));
    $('#repoSheet').addEventListener('click', (e) => {
      if (e.target.id === 'repoSheet') return ($('#repoSheet').hidden = true);
      const b = e.target.closest('[data-repo]');
      if (!b) return;
      setChatRepo(b.dataset.repo);
      $('#repoSheet').hidden = true;
      toast(b.dataset.repo ? 'Repository di questa chat: ' + b.dataset.repo : 'Nessun repository in questa chat');
    });
    $('#repoUse').addEventListener('click', () => {
      const v = $('#repoInput').value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/$/, '');
      if (!REPO_RE.test(v)) return toast('Scrivi il repository come nome-utente/repository');
      setChatRepo(v);
      $('#repoSheet').hidden = true;
      toast('Repository di questa chat: ' + v);
    });
    $('#repoLoad').addEventListener('click', loadRepoList);
    $('#usageSheet').addEventListener('click', (e) => {
      if (e.target.id === 'usageSheet') $('#usageSheet').hidden = true;
    });
    $('#usageSheet').addEventListener('change', (e) => {
      const i = e.target.closest('[data-price]');
      if (!i) return;
      const k = i.dataset.price;
      const v = i.value === '' ? null : Math.max(0, Number(i.value) || 0);
      const p = (settings.prices[k] = settings.prices[k] || {});
      if (v == null) delete p[i.dataset.field];
      else p[i.dataset.field] = v;
      if (p.in == null && p.out == null) delete settings.prices[k];
      save(LS_SETTINGS, settings);
      openUsageSheet();
      updateChatBar();
    });
    $('#usageReset').addEventListener('click', () => {
      delete settings.usageStats[monthKey()];
      save(LS_SETTINGS, settings);
      openUsageSheet();
    });
  }

    return { speedText, recordSpeed, renderSpeedStats, fmtTok, recordUsage, taskCostText, updateChatBar, bindRepoUsage };
  };
})(window);
