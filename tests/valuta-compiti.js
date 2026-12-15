#!/usr/bin/env node
/* Set personale di compiti di prova (tests/compiti-prova.json): misura se Mia
 * migliora o peggiora nei compiti veri del proprietario.
 * Uso:
 *   node tests/valuta-compiti.js                → controlla che il set sia valido e lo elenca
 *   node tests/valuta-compiti.js tests/compiti-prova-risultati.json
 *       → punteggio dal file risultati {"id": {"data": "", "modello": "", "esito": "ok|ko", "note": ""}}
 *         (esito vuoto = non provato; accettato anche il vecchio formato {"ok": true, "nota": "..."})
 * I compiti si eseguono a mano in app (o con i test e2e simulati); questo
 * script non chiama nessun servizio e non consuma crediti. */
'use strict';
const fs = require('fs');
const path = require('path');
const tasks = JSON.parse(fs.readFileSync(path.join(__dirname, 'compiti-prova.json'), 'utf8'));
const VERIFY = ['rilettura', 'confronto', 'controlli', 'prova_codice', 'altro'];
const ids = new Set();
for (const t of tasks) {
  if (!t.id || ids.has(t.id)) throw new Error('id mancante o duplicato: ' + t.id);
  ids.add(t.id);
  if (!t.richiesta || !t.successo || !Array.isArray(t.strumenti_attesi) || !t.strumenti_attesi.length)
    throw new Error('compito incompleto: ' + t.id);
  if (!VERIFY.includes(t.verifica)) throw new Error('verifica non valida in ' + t.id + ': ' + t.verifica);
}
console.log('compiti di prova validi:', tasks.length);
const file = process.argv[2];
if (!file) {
  tasks.forEach((t, i) => console.log(String(i + 1).padStart(2), t.id, '—', t.richiesta));
  process.exit(0);
}
const results = JSON.parse(fs.readFileSync(file, 'utf8'));
Object.keys(results).forEach((id) => {
  if (!id.startsWith('_') && !ids.has(id)) console.log('  ⚠️ id sconosciuto nei risultati (ignorato):', id);
});
/** Esito di un compito: true riuscito, false fallito, null non provato (esito vuoto o assente). */
function esito(r) {
  if (!r || typeof r !== 'object') return null;
  if (typeof r.ok === 'boolean') return r.ok; // vecchio formato
  const e = String(r.esito == null ? '' : r.esito).trim().toLowerCase();
  if (!e) return null;
  if (['ok', '✅', 'riuscito', 'si', 'sì', 'true'].includes(e)) return true;
  if (['ko', '❌', 'fallito', 'no', 'false'].includes(e)) return false;
  throw new Error('esito non capito «' + r.esito + '»: scrivi ok oppure ko (vuoto = non provato)');
}
let ok = 0, done = 0;
for (const t of tasks) {
  const r = results[t.id];
  const e = esito(r);
  if (e === null) { console.log('  ·', t.id, 'non provato'); continue; }
  done++;
  if (e) ok++;
  const extra = [r.data, r.modello, r.note || r.nota].filter(Boolean).join(' · ');
  console.log(e ? '  ✅' : '  ❌', t.id, extra ? '— ' + extra : '');
}
console.log('punteggio:', ok + '/' + done, 'compiti provati (' + tasks.length + ' nel set)');
