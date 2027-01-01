# Mia AI — guida per lavorare sul progetto

App di chat AI personale: **Android (Capacitor)** e **versione web/PC (GitHub Pages)**. HTML + CSS + JavaScript, senza bundler. Lingua: **italiano** (interfaccia, errori, commit, README, risposte al proprietario). App personale, non Play Store; repository pubblico per scelta del proprietario.

## Regole del proprietario (valgono sempre)
- **Solo servizi gratuiti.** Se un servizio non è gratuito non si aggiunge. Dire sempre quali limiti non sono verificati; mostrare costo/crediti prima di spenderli.
- **Nessuna PR, nessuna unione e nessun push senza richiesta esplicita.** Prima di unire: build verde sul commit di testa, PR `mergeable_state: clean`, unione con `merge_method: merge` e `expectedHeadSha`. Dopo un'unione verificare il contenuto su `origin/main`, non solo il successo del merge.
- Il push diretto su `main` è bloccato: si lavora su un branch e si passa dalla PR. Dopo un'unione il branch riparte da `origin/main`, ma prima si controlla che non ci siano commit solo sul remoto del branch.
- **Non dire «funziona» senza averlo provato.** Distinguere sempre: provato nei test (servizi simulati) / provato dal proprietario sul telefono / non verificato. CI verde non è prova sul telefono.
- Mai «già a posto / fatto / verificato» senza rilettura o esito di uno strumento; citare file/riga, elencare conseguenze nascoste e file inutilizzati. Nei lavori con scritture, risposta finale con sezione **Prove**.
- Segreti (token GitHub, chiavi API) mai in chat, screenshot o repository.
- Ogni funzione nuova: test e2e in `tests/e2e/` (numero libero successivo) e righe attese in `tests/expectations.js`. Singolo test: `cd tests && node run-all.js <filtro>`; non usare `--help`, avvia tutta la suite.
- File delicati da segnalare in conferma: workflow, `package.json`/lockfile, `capacitor.config.*`, manifest, icone/splash, firma. Il connettore GitHub scrive solo UTF-8: workflow e binari sono passi manuali del proprietario, da dichiarare prima.
- Versione solo in `package.json`; il workflow imposta `versionCode = GITHUB_RUN_NUMBER` e `versionName = versione.run`. Firma debug esplicita sul keystore del repo (`scripts/patch-android-manifest.py`), impronta certificato nei log CI.
- Modelli offline: download solo su tocco con dimensione mostrata, SHA-256 verificata, mai nell'APK; un solo tentativo, niente retry/ripiego cloud; risposta a pezzi in streaming Dust con AAR patchato UTF-8 vero (Dust detokenizza cumulativo, carattere spezzato = U+FFFD tolto dai pezzi intermedi, testo finale inferenceComplete autorevole, fallback risposta intera se streaming fallisce prima del testo visibile, anti-loop/Ferma; crash JNI 2026-12-30 era Modified UTF-8 non patchato); prompt sempre costruito in app per famiglia (il motore non legge i template GGUF: Gemma e Qwen3), Qwen3 con blocco think vuoto, batch grande quanto il contesto (batch piccolo = abort nativo); non aggiornare Dust Serve/LLM senza controllare che gli AAR esistano su Maven Central; foreground service `dataSync` dichiarato per WorkManager; «Avvia modello» usa loadModel/unloadModel/listLoadedModels Dust veri (nessun progresso percentuale nell'API: barra indeterminata + secondi, mai percentuali inventate), un solo modello in memoria, indicatore chat distingue «Carico» da «Genero»; salva/elimina/importa modelli dal gestore: copia verificata in Download/Mia AI modelli via MediaStore senza permessi, import GGUF da selettore file con magic GGUF/spazio/SHA facoltativa, elimina file/parziale/voce personalizzata fermando prima il modello avviato (test 77); Nascondi/Mostra schede persistente senza cancellare file, attivo fermato e selezione spostata a Gemma/cloud; LFM/MiniCPM rimossi dal catalogo su richiesta proprietario, file già scaricati rilevati via `REMOVED_MODELS` e puliti solo su conferma (test 78); modo leggero CPU: niente GPU/Vulkan (Redmi 2027-01-01: 80 s senza risposta, interruttore/badge/misure GPU rimossi, `nGpuLayers=0` sempre, AAR `GGML_VULKAN=OFF` senza header Khronos/glslc, APK atteso ~10 MB), contesto 1536 per tutti, batch=contesto, cronologia corta (ultimi 6), risposta massimo 256 token dichiarata, watchdog caricamento 90 s/inattività chat 120 s + Ferma caricamento/risposta, misure solo CPU in `miaai_offline_metrics`; catalogo leggero: Gemma consigliato visibile, Qwen nascosti di partenza solo senza uso offline precedente/scelta salvata (utente esistente rispettato), personalizzati/file intatti (test 79); velocità senza perdita di precisione: preload all'apertura (interruttore acceso di partenza, solo provider offline scelto+modello scaricato/visibile, niente duplicati, Ferma libera RAM), thread CPU Automatico/4/6/8 (Dust non espone nThreads: patch AAR LLMConfig/JNI context_params + plugin Capacitor legge config.nThreads via patch-android-manifest.py, default 0 automatico, cambio riavvia, misure token/s per thread in miaai_offline_metrics e consiglio dai dati), prompt offline snello solo ripetizioni tolte, render streaming throttle ~100 ms con finale autorevole/Ferma immediato, contesto1536/cronologia6/max256 invariati; temi Nero/Chiaro/Oceano/Fuoco/Aurora/Cyber persistenti con selettore a pallini in drawer e impostazioni, Robottino invariato (test 79). Branch `feat/dust-aar-patchato`: AAR `dust-llm-kotlin` compilato in CI a commit fissati con `parse_special=true` e UTF-8 vero (`scripts/build-dust-aar.sh`, build fallisce se la patch non si applica; sostituzione Maven via `scripts/dust-aar.init.gradle` con verifica nel log), marcatori speciali nei contenuti non fidati neutralizzati in `js/app-offline.js` (test 73), workflow da incollare a mano da `docs/workflow-build-apk.yml`.
- Aggiornamenti automatici: release solo da `main` (versioni deliberate), artefatto di prova sui branch; l'updater verifica la stessa firma.
- Risposte concise, in italiano semplice: risultato, verifiche fatte, cosa resta da provare sul telefono, una decisione chiara in chiusura.

## Struttura essenziale
| Zona | Ruolo |
|--|--|
| `index.html`, `css/` | interfaccia chat, drawer, impostazioni |
| `js/app.js` + `js/app-*.js` | assemblatore e moduli (stato, agente, render, impostazioni, allegati, sync, segreti, Robottino, offline) |
| `js/providers.js`, `js/tools*.js`, `js/mcp.js` | provider AI, 24 strumenti agente, connettori MCP |
| `js/markdown.js` | renderer Markdown sicuro (HTML sempre escapato) |
| `native/mia-download/`, `plugins/app-updater/` | downloader modelli con ripresa; aggiornamenti automatici |
| `scripts/` | `stage-www.js` (build `www/`), `patch-android-manifest.py` (SDK, firma, servizi) |
| `tests/e2e/` + `tests/expectations.js` | test con servizi simulati e righe attese |
| `bridge/mia-bridge.js` | server MCP locale per collegare il computer |

## Build e test in breve
- `npm run serve` → `http://localhost:8080` (prepara `www/`, output di build, non committato).
- Test: `cd tests && npm test`. CI test a ogni PR e push su `main`; CI APK a ogni push, artefatto `mia-ai-debug-apk`.
- Pagina web: GitHub Pages pubblica `www/` a ogni unione su `main`.

## Dettagli (spostati da qui il 2026-12-30, senza perdere informazioni)
- [Struttura dettagliata](docs/struttura.md) — ogni file e modulo, ruolo e insidie locali.
- [Build, test, pubblicazione e insidie](docs/build-test-insidie.md) — CI, firma, provider, limiti noti.
- [Ambiente cloud, stato e idee aperte](docs/stato-e-ambiente.md) — ambiente di sviluppo, stato lavori, grafica e modelli offline.
- [Proposta chiave di firma nei GitHub Secrets](docs/chiave-firma-secrets.md) — in attesa di OK del proprietario.
- `docs/workflow-build-apk.yml` — workflow preparato da incollare a mano in `.github/workflows/` (il connettore non scrive workflow).
