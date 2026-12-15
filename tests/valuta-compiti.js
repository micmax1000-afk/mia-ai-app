#!/usr/bin/env node
/* Set personale di compiti di prova (tests/compiti-prova.json): misura se Mia
 * migliora o peggiora nei compiti veri del proprietario.
 * Uso:
 *   node tests/valuta-compiti.js                → controlla che il set sia valido e lo elenca
 *   node tests/valuta-compiti.js risultati.json → punteggio da un file {"id": {"ok": true, "nota": "..."}}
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
let ok = 0, done = 0;
for (const t of tasks) {
  const r = results[t.id];
  if (!r) { console.log('  ·', t.id, 'non provato'); continue; }
  done++;
  if (r.ok) ok++;
  console.log(r.ok ? '  ✅' : '  ❌', t.id, r.nota ? '— ' + r.nota : '');
}
console.log('punteggio:', ok + '/' + done, 'compiti provati (' + tasks.length + ' nel set)');
