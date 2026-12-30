# Test di Mia AI

Test end-to-end con [Playwright](https://playwright.dev) (Chromium): aprono l'app vera in un browser e verificano il comportamento.
**Nessun servizio esterno viene chiamato davvero**: Gemini, GitHub, NVIDIA, Pollinations, i server MCP, le ricerche web, ecc. sono simulati
(intercettazione delle richieste), quindi i test sono veloci (circa 1 minuto in tutto), gratuiti e non consumano crediti.

## Come eseguirli

```bash
cd tests
npm install                     # Playwright (+ Pyodide, facoltativo, per la prova di Python)
npx playwright install chromium # solo la prima volta (scarica il browser)
npm test                        # tutti i test
node run-all.js immagini        # solo quelli il cui nome contiene «immagini»
node run-all.js --list          # elenco
node run-all.js --verbose       # stampa anche l'output dei test riusciti
```

Serve Node 18 o più recente. Il runner prepara da solo la cartella `www/` (`scripts/stage-www.js`) usata dalle prove della versione web.

## Come funzionano

- `e2e/NN-nome.js`: ogni script stampa l'esito di ogni prova (`OK`, `ERR`, `true/false`…).
- `expectations.js`: per ogni script, le righe che l'output **deve** contenere. Il runner controlla anche che l'uscita sia 0, che non compaia `FAIL`
  e nessun `TypeError`/`ReferenceError`/`SyntaxError`.
- `lib/mock-mcp.js`: finto server MCP (Streamable HTTP, risposte JSON e SSE, sessione, token).
- `fixtures/office/`: file xlsx, docx, pptx, zip, e due non validi, per la prova degli allegati.
- File temporanei e schermate: in una cartella di sistema (`mia-test-…`), mai nel repository.

## Cosa copre

| Test | Argomento |
|--|--|
| 01 | ciclo agente: strumenti GitHub, conferme, rifiuto, note, firma di pensiero di Gemini |
| 02 | file creati (csv, zip, svg/png, pdf, xlsx, immagine) e schede in chat |
| 03 | JavaScript isolato (rete bloccata, ciclo infinito, dati dell'app), ricerca nel codice, PR, Actions |
| 04 | allegati xlsx/docx/pptx/zip e file non validi |
| 05 | client MCP: connessione, token, schemi, conferme, immagini, errori |
| 06 | Python (Pyodide): variabili, file, rete bloccata, ciclo infinito (richiede il pacchetto `pyodide`) |
| 07 | funzioni di `main`: modifica file con push (conferma, file lungo), contesto web, messaggi «progetto» |
| 08 | modifica precisa dei file, ricerca, piano, passaggi massimi, compattazione del contesto, Mia Bridge come connettore |
| 09–10, 12 | ricerca web: Google via Gemini, DuckDuckGo, Serper, Exa, Tavily |
| 11 | provider (NVIDIA, Mistral, …), elenco modelli, id degli strumenti con Mistral |
| 13 | messaggi di errore GitHub con diagnosi dei permessi |
| 14 | connettori che sostituiscono la ricerca/lettura web di Mia |
| 15–17 | versione web: sottocartella, service worker, offline, elenco chat su PC, nessun service worker nell'app Android |
| 18 | esporta/importa chat (unione, file ostili, Condividi su Android simulato) |
| 19–21 | immagini: NVIDIA FLUX, campi rifiutati dal servizio, Pollinations e «disegna…» |
| 22 | Mia Bridge: token, strumenti, percorsi fuori cartella, timeout, sola lettura |
| 23 | PDF: testo estratto per i modelli senza lettura nativa, Gemini/OpenRouter, scansioni, 120 pagine, file rotto |
| 24 | ricerca nelle chat e nelle note, Memoria (impostazioni e strumento) |
| 55 | lezioni approvate dal registro errori: salvate per repository, nel prompt agente, cancellabili |
| 56 | costo per compito: riga token/costo a fine lavoro con strumenti, assente nelle risposte semplici |
| 57 | ricerca nelle chat: titolo e testo, anteprima con parola evidenziata, tocco apre la chat |
| 58 | chat fissate (in alto) e archiviate (sezione separata), flag conservati in importazione |
| 68 | Tamagotchi di Robottino: selettore Normale/Gioco, barre, Dai da mangiare/Coccola, Acchiappa la stella, stato salvato e riletto, riposo/sveglia |
| 67 | modalità Robottino: saluto→pronto, ascolto/pensiero/parla con bocca che alterna, sottotitoli, domanda e risposta in chat, ops, riposo/risveglio, uscita alla chat (microfono, voce e modello simulati) |
| 71 | aggiornamenti automatici: voce in Impostazioni (plugin simulato), versione web disattivata, plugin locale/workflow/README |
| 66 | navigazione web guidata: segue solo collegamenti pertinenti, limite 5 pagine, estratti con URL citati, niente login |
| 65 | documenti interrogabili: aggiungi testo/file, pezzo pertinente con fonte citata, esportazione, cancellazione |
| 64 | checkpoint: piano approvato e scritture confermate salvati subito, ripresa automatica dal checkpoint |
| 63 | lavoro a ruoli: Pianificatore senza scritture (blocco dell'app), approvazione/rifiuto del piano, Esecutore, Revisore finale |
| 62 | personaggi/preset di chat: tre di partenza, crea/modifica/cancella, nuova chat con istruzioni, modello e strumenti |
| 61 | ricette di lavoro: scelta da nuova chat, prompt con piano/criteri/verifiche, preset strumenti per-chat |
| 60 | memoria personale a blocchi: aggiungi/modifica/cancella, nel prompt, proposta con conferma (rifiuto e approvazione), esportazione |
| 59 | regole anti-errore nel prompt, checklist Capacitor solo quando pertinente, file delicati (avviso e revisore), cancello sulle prove nella risposta finale |
| 44 | controlli (test, build) delle pull request: esito nella lettura, unione rifiutata se rossi, in corso, con conflitti o bozza |
| 43 | risposte tagliate per lunghezza che continuano da sole, file scritti a pezzi (github_append_file), piano obbligatorio nei lavori grandi, tempo di preparazione |
| 42 | parere di un'altra app sulla modifica (Condividi, ritorno nel riquadro o «Incolla»), rifiuto con il parere al modello, «Decido dopo» e «procedi» |
| 41 | conferma con differenze colorate e prova del codice, «Annulla modifiche», mappa del progetto, cambio di modello dopo 2 errori di fila |
| 40 | mappa del file (github_outline), modifica sulla struttura (github_edit_structure: togli/aggiungi elementi di array, proprietà, funzioni), controllo della sintassi con acorn (moduli, posizione dell'errore) |
| 39 | repository di ogni chat (le chat nuove partono senza), riquadro per sceglierlo, contatore dei token e del costo con prezzi modificabili |
| 38 | Impostazioni a sezioni (riassunti, stato ricordato), pausa dei modelli che hanno raggiunto il limite, elenco dei modelli provati, versione dell'app e passo del workflow, filtri di condivisione |
| 37 | tempo e velocità di ogni risposta, misure per modello, streaming su Android con il fetch del browser (con ripiego sul nativo) |
| 36 | «Stop» che funziona anche con richieste non interrompibili (come CapacitorHttp su Android), errori di Hugging Face spiegati |
| 35 | «Secondo parere» e «Riepilogo» (condivisione con altre app), parere che torna a Mia come suggerimento, file di testo condivisi |
| 34 | elenco «Modelli di ripiego» (ordine, aggiungi/togli), schermo acceso mentre Mia lavora, ripresa automatica dopo connessione caduta o app chiusa |
| 33 | istruzioni dell'agente, leggere prima di modificare, regole sul contenuto (must_count), github_compare, esito dei test del branch, file di regole del progetto |
| 32 | cancella righe da N a M (anteprima, righe attese, sintassi, branch di lavoro, conferma rossa) e passi massimi fino a 100 |
| 31 | «continua» dopo un lavoro lungo: la richiesta originale resta nel contesto, risultati lontani accorciati |
| 30 | branch di lavoro, controllo della sintassi prima di salvare, righe mostrate dopo la modifica, conferma rossa per molte righe cancellate |
| 29 | l'agente usa GitHub solo sul repository selezionato (lettura, scrittura, ricerca, elenco, creazione) |
| 28 | file lunghi su GitHub: lettura a blocchi, «find», avviso «FILE INCOMPLETO», seconda conferma se un file si riduce di molto |
| 27 | connessione caduta: nuovi tentativi, messaggio chiaro, ripiego su un altro modello, stop dell'utente |
| 26 | OCR NVIDIA delle scansioni (consenso, forme di risposta, limite di pagine, errori) e scelta FLUX.1 schnell/dev |
| 25 | sincronizzazione con repository privato simulato (due dispositivi, eliminazioni, conflitti, repository pubblico rifiutato) |

## Aggiungere o cambiare un test

1. Copia uno script esistente di argomento simile in `e2e/` con il numero successivo.
2. Simula i servizi con `ctx.route('https://…', …)` e le impostazioni con `localStorage` (`miaai_v1_settings`), come negli altri.
3. Stampa l'esito di ogni prova e aggiungi in `expectations.js` le righe che devono comparire.
4. `node run-all.js nome-del-test`.

Se un comportamento cambia di proposito, aggiorna le espressioni corrispondenti: un test che fallisce dopo una modifica è un'informazione, non solo un fastidio.

## Cosa questi test NON provano

Non girano su Android: il WebView, le richieste native di Capacitor, il pannello Condividi, microfono, fotocamera, voce, e la ricezione di testo da altre app
vanno verificati sul telefono (APK da GitHub Actions). Non provano i servizi veri (formati di risposta, limiti, crediti): solo ciò che l'app fa con le risposte simulate.

## Compiti di prova personali

`compiti-prova.json` contiene 20 compiti veri del proprietario (lettura, modifiche, file lunghi, controlli PR, calcoli, file creati…), ognuno con strumenti attesi, criterio di successo e tipo di verifica. Servono a misurare se un cambio di modello o di istruzioni migliora o peggiora Mia, invece di andare a sensazione.

```bash
node tests/valuta-compiti.js                                # valida ed elenca il set
node tests/valuta-compiti.js tests/compiti-prova-risultati.json  # punteggio dal file risultati
```

`compiti-prova-risultati.json` è già pronto da compilare: i 20 id con campi vuoti `data`/`modello`/`esito`/`note` (esito `ok` o `ko`; vuoto = non provato, contato come tale senza errori). Accettato anche il vecchio formato `{"id": {"ok": true, "nota": "..."}}`.

La scheda guidata `compiti-prova-scheda.md` li elenca uno per uno (cosa chiedere, cosa conta come riuscito, tabella per data/modello/esito). I compiti si eseguono a mano in app (o coperti dai test e2e simulati dove esistono); lo script non chiama servizi e non consuma crediti. Limite onesto: non è un benchmark automatico con modelli veri, perché consumerebbe crediti e i servizi gratuiti non sono stabili.
