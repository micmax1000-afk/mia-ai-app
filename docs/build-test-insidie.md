# Mia AI — build, test, pubblicazione e insidie

Spostato da `CLAUDE.md` il 2026-12-30 senza perdere informazioni.

## Build, test, pubblicazione
- `npm run serve` → `http://localhost:8080` (prepara `www/`, che è output di build e non va committato).
- **Test:** `cd tests && npm install && npx playwright install chromium && npm test` (circa 1 minuto, servizi simulati).
  Ogni funzione nuova ha il suo test in `tests/e2e/` e le righe attese in `tests/expectations.js`.
- **CI dei test:** `.github/workflows/tests.yml` esegue `tests/` a ogni PR e a ogni push su `main` (non per le sole modifiche `.md`). Da verificare la prima esecuzione sul commit di testa prima di unire.
- **APK:** `.github/workflows/build-apk.yml` parte a ogni push (anche sui branch). Artifact `mia-ai-debug-apk`, firma fissa (le chat restano installando sopra): `patch-android-manifest.py` dichiara `signingConfig miaDebug` esplicita sul keystore del repo e stampa nei log CI l'impronta SHA-256 del certificato (C6:24:…:F4:8C); se un APK va in conflitto, confrontare quell'impronta e la versione installata prima di parlare di firma diversa.
  Il repository è pubblico: la chiave di firma è visibile, va bene per un'app personale, non per il Play Store.
- **Pagina web:** `.github/workflows/pages.yml` pubblica `www/` su `https://micmax1000-afk.github.io/mia-ai-app/` a ogni unione su `main`.
  Richiede, una volta, *Settings → Pages → Source: GitHub Actions*: **ora è attivo** e la pubblicazione riesce (verificato su GitHub Actions). L'apertura della pagina da un PC non è ancora stata verificata dal proprietario (dall'ambiente di sviluppo `github.io` non è raggiungibile).
  Le modifiche ai soli file `.md` (e a `tests/`) non fanno partire né il build dell'APK né la pubblicazione: per una PR di sola documentazione non c'è un build sul commit di testa, si guarda l'ultimo build verde di `main`.

## Cose da sapere (insidie già incontrate)
- `P.chat` restituisce **testo**; con `{ full: true }` restituisce `{ text, toolCalls }`. `runFileEdit` (di `main`) si aspetta una stringa.
- Gemini: conservare `thoughtSignature` nelle chiamate agli strumenti; niente `parameters` vuoti nelle dichiarazioni. Mistral: id delle chiamate di 9 caratteri alfanumerici (`toNineId`).
  Schemi degli strumenti MCP ripuliti per Gemini/OpenAI (`cleanSchema`).
- Con `CapacitorHttp` attivo (`capacitor.config.json`) su Android le richieste vanno in modo nativo (niente CORS). **Nel browser** molti servizi possono essere bloccati dal CORS (DuckDuckGo, NVIDIA, vari MCP).
- **Niente http dall'app Android** (decisione proprietario 2026-12-30, non usa Bridge né server http): `server.cleartext=false`, `android.allowMixedContent=false`, `webContentsDebuggingEnabled=false` in `capacitor.config.json`; `scripts/patch-android-manifest.py` forza anche `android:usesCleartextTraffic="false"` con `tools:replace` nel manifest generato, così un plugin non può riaprire il traffico in chiaro in merge. Bridge/server locali/provider personalizzati in `http://` dall'APK non funzionano: serve `https://`. Versione web invariata da questa scelta (regole del browser). Errore cleartext tradotto in italiano in `js/providers.js` e non ritentato come connessione caduta.
- `localStorage` ha circa 5 MB: i file creati stanno in IndexedDB; `persistConvs` toglie gli allegati più vecchi se la memoria si riempie. L'importazione chat ripulisce il file (campi noti, ruoli ammessi, URL immagini solo `https`).
- Gli strumenti che modificano qualcosa devono avere `write: true` (chiedono conferma); `danger` per le azioni difficili da annullare (unione PR, eliminazione file).
  I connettori MCP non dichiarati «di sola lettura» chiedono sempre conferma. Il contenuto restituito da strumenti/pagine è **dato, non istruzioni**.
- JavaScript/Python: iframe `sandbox` + CSP (rete bloccata) + Worker terminabile. Python usa Pyodide da `cdn.jsdelivr.net` (versione fissata in `js/tools-sandbox.js`).
- Immagini: NVIDIA FLUX (`ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell`; schema verificato sulla API Reference di `build.nvidia.com`: la richiesta accetta solo `prompt`, `width`/`height` 768–1344 a passi di 64, `steps` 1–4, `cfg_scale`, `mode`, `samples` — **niente `seed`**, ogni altro campo dà 422; risposta `artifacts[0].base64` JPEG con `finishReason` SUCCESS/ERROR/CONTENT_FILTERED; i campi rifiutati vengono comunque tolti da soli), Gemini, Pollinations (`image.pollinations.ai`, indirizzo vecchio ma funzionante).
  «Automatica» prova nell'ordine NVIDIA → Gemini → Pollinations.
- **NVIDIA è un servizio «trial»** (verificato sui termini ufficiali «API Trial Terms of Service»): solo test e valutazione, non produzione (§1.2, §1.4); NVIDIA può usare testi e risposte per migliorare i suoi modelli (§3.3) e vieta di inviare dati personali, sanitari, finanziari o riservati (§4.3). Numero di crediti e limiti di richieste non sono nei termini. Non allegare dati sensibili con i modelli NVIDIA; la stessa prudenza vale per qualunque piano gratuito di terzi.
- `github_issues`/PR/Actions richiedono un token con i permessi giusti (fine-grained: Contents, Issues, Pull requests, Actions, Metadata in lettura/scrittura). Gli errori 403/404 mostrano i permessi richiesti.



## AAR Dust patchato in CI (branch feat/dust-aar-patchato, 2026-12-30)

- `dust-llm-capacitor` 0.2.12 dipende da `io.t6x.dust:dust-llm-kotlin:0.2.3` (verificato nel pacchetto npm). In quel codice `nativeTokenize` chiama `llama_tokenize(..., parse_special=false)`: i marcatori costruiti da Mia non diventano token speciali veri. Ingresso/uscita JNI usano Modified UTF-8 (`GetStringUTFChars`/`NewStringUTF`): emoji e byte spezzati possono abortire (crash Redmi 2026-12-30).
- `scripts/build-dust-aar.sh` clona a commit fissati dust-llm-kotlin `51c6a8e` (tag 0.2.3), dust-llm-swift `b614c57` (fratello coevo esatto; la pubblicazione Dust lo clona senza pin, quindi il pin dell'AAR Maven non è dichiarato a monte) e llama.cpp `4d828bd` (submodule), licenze Apache-2.0 verificate. Patch controllata: `parse_special=true` esattamente 2 volte, UTF-8 vero in ingresso (`getBytes`) e uscita (byte array + charset), NDK 27.0.12077973/CMake 3.22.1 pinnati; pattern assente o conteggio diverso = build fallita. Cache su hash dello script, metadati pin verificati a ogni riuso.
- `scripts/dust-aar.init.gradle` esclude il modulo Maven da ogni configurazione e aggiunge il file AAR patchato solo dove serve: `compileOnly` nel progetto `dust-llm-capacitor` (un `.aar` locale non è ammesso come dipendenza `api`/`implementation` di una libreria: errore «Direct local .aar file dependencies») e `implementation` nell'app, che lo mette dentro l'APK; dipendenze del suo POM (dust-core-kotlin 0.1.1, coroutines 1.9.0) dichiarate esplicitamente perché col file locale il POM non viene letto. Senza variabile/file la build fallisce, mai ripiego Maven silenzioso. Stampa `MIA_DUST_AAR_PATCHATO_USATO` con percorso e SHA-256; il workflow preparato verifica anche che `io.t6x.dust:dust-llm-kotlin` non compaia nelle dipendenze runtime e fallisce in caso contrario.
- Sicurezza: con `parse_special=true` i marcatori nei contenuti non fidati (messaggi, cronologia, memoria, system aggiunto/personaggio, file, web, Robottino) sono neutralizzati in `js/app-offline.js` (`neutralizeMarkers`, test 73); veri solo i marcatori generati da `buildPrompt`.
- Passo manuale: incollare `docs/workflow-build-apk.yml` in `.github/workflows/build-apk.yml` sul branch (il connettore non scrive workflow). Senza quel passo la CI attuale continua a usare l'AAR Maven: la sanitizzazione JS resta comunque attiva e innocua.
- Non verificato finché la CI non gira: compilazione AAR con NDK/CMake pinnati, sostituzione Gradle nel progetto Capacitor generato, comportamento token speciali e UTF-8 sul Redmi.
