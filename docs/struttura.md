# Mia AI — struttura dettagliata

Spostato da `CLAUDE.md` il 2026-12-30 senza perdere informazioni.

## Struttura
| File | Ruolo |
|--|--|
| `index.html`, `css/` | interfaccia (stile chat, barra laterale su schermi ≥960px) |
| `js/app-secrets.js` | segreti nell'archivio sicuro Android (Keystore): estratto da `app.js`, `settings` via getter, `secureReady` letto con `isReady()` |
| `js/app-personal.js` | memoria personale a blocchi, ricette di lavoro, personaggi/preset di chat, documenti interrogabili (dati puri `MiaPersonal` + interfaccia): idea reimplementata in piccolo, tutto facoltativo |
| `js/app-state.js` | helper di stato (profilo, configurazione, chat corrente, salvataggio): estratto da `app.js` |
| `js/app-resume.js` | schermo acceso, notifiche, ripresa automatica, note dal web: estratto da `app.js` |
| `js/app-undo.js` | secondo parere, riepilogo, annulla modifiche, push risposta: estratto da `app.js` |
| `js/app-sync.js` | sincronizzazione chat col repository privato: estratto da `app.js`, stato mutabile via getter/setter |
| `js/app-agent.js` | giro agente (conferme, piano, strumenti, pausa modelli, runAssistant): estratto da `app.js`, toolCtl/reviewCtx via getter/setter |
| `js/app-render.js` | rendering (helper UI, messaggi, lista chat): estratto da `app.js`, stato mutabile via getter, inoltri per stats/device/hasWork |
| `js/app-settings.js` | impostazioni (tendine, ripieghi, cambio rapido, drawer, MCP, esporta/importa, backup completo cifrato AES-GCM/PBKDF2): estratto da `app.js`, stato mutabile via getter/setter |
| `js/app-attachments.js` | allegati nel composer (lettura file/immagini/PDF, anteprima): estratto da `app.js`, `pending` resta in `app.js` via getter |
| `js/app-device.js` | voce e dispositivo (microfono, lettura, comandi «Disegna…»/«modifica il file…», foto, condivisioni, plugin nativi): estratto da `app.js`, stato mutabile via getter/setter |
| `js/app-offline.js` | modelli offline sul telefono (gestore modelli offline a tutto schermo dal selettore (categorie Consigliati/Leggeri/Più bravi/Da provare in italiano/Personalizzati, schede grandi, info fonte/licenza/RAM/contesto; catalogo 8 modelli con revisione/SHA-256 verificati: Qwen3 1.7B/0.6B, Gemma 3 1B (consigliato pratico), Qwen2.5 1.5B, LFM2.5 1.2B Instruct 730.895.168 byte/LFM2.5 350M 229.312.224 byte (LiquidAI ufficiale, LFM Open License v1.0, arch `lfm2`), MiniCPM5 1B 688.065.920 byte (OpenBMB ufficiale, Apache 2.0, arch `llama`, think vuoto/no-think) e MiniCPM4 0.5B QAT Int4 Q4_0 265 MB (OpenBMB ufficiale, Apache 2.0, arch `minicpm`; byte esatti non leggibili dalla scheda ufficiale, non inventati: totale reale dal download, SHA-256 verificata); LFM/MiniCPM con avviso «motore da verificare» ed errore architettura semplice; personalizzati GGUF via link HTTPS validato — niente credenziali nell'URL, SHA-256 facoltativa, dimensione sconosciuta da Content-Length/Content-Range nel downloader nativo, avviso sopra ~2,5 GB, salvati in `miaai_offline_custom_models`); template ChatML/Gemma/Llama/generico/LFM ChatML con `<|startoftext|>`/MiniCPM ChatML, marcatori tool neutralizzati, sampling per modello LFM/MiniCPM, `/no_think` solo Qwen3 (MiniCPM5 solo blocco think vuoto); provider `offline`, strumenti spenti; **download con ripresa dal downloader locale `native/mia-download/` (Range ripresentato dopo i redirect HF, riprove con attesa crescente, .part conservato anche chiudendo l'app, checksum streaming) copiato/registrato da `patch-android-manifest.py`; Dust Serve resta per registro/elimina, LLM per llama.cpp. Insidie reali 2026-12-30: Dust `listModels` dichiara ready SENZA percorso (serve `getModelStatus`, altrimenti chat rotta dopo riapertura), Dust cancella i .part all'avvio e il redirect HF fa cadere Range (download ripartiva da capo), foreground service dataSync da dichiarare o crash al tap Scarica; Qwen3 0.6B ripeteva il system in loop con `|im_end|` visibile: prompt costruito in app per famiglia (niente applyTemplate Dust), system una sola volta, stop token + filtro output, sampling temp 0,55–0,85/topP 0,9/topK 40/repeatPenalty 1,15, max 384 token, anti-loop che ferma e dichiara; 1.7B/Qwen2.5 contesto 1536, indicatore «Carico il modello… N s» e timeout con errore italiano (niente attese silenziose infinite); **crash JNI reale 2026-12-30 con streaming Dust (Modified UTF-8 invalido su pezzi token, abort ART): generazione NON-streaming `generate` con prompt costruito in app per tutti i modelli (il motore non legge i template Jinja dei GGUF: Gemma «Expected 'defined' after 'is'», Qwen3 «Expected ','»; Qwen3 con blocco `<think>` vuoto per niente thinking), niente stopSequences speciali, risposta intera con indicatore e timeout 300 s; Dust npm >0.2.12 richiede AAR 0.2.5 mai pubblicato, non aggiornare; **errore offline marcato `offlineError`: mai retry connessione/ripresa automatica/ripiego cloud (la parola «offline» nel messaggio lo faceva scambiare per connessione caduta: indicatore «Carico…» salvato 3 volte + errore rete/server, screenshot 2026-12-30), indicatore transitorio mai salvato in chat/cronologia/backup/sync e vecchi indicatori rimossi al caricamento; **Gemma 3: template GGUF con test Jinja «is string» non letto dal motore Dust («Expected 'defined' after 'is'», screenshot 2026-12-30): tutti i modelli usano `generate` con prompt costruito in app, niente `generateChat`** |
| `js/app-robottino.js`, `assets/robottino/` | modalità Robottino a tutto schermo (7 pose fornite dal proprietario, 720px, ~448 KB totali in SVG con JPEG incorporato (il connettore GitHub scrive solo UTF-8); `stage-www.js` copia anche `assets/`): riusa `listenOnce`/`readAloud`/`stopVoice` di app-device e `send()` normale, overlay z-index 15 sotto i riquadri di conferma (20) |
| `js/app-stats.js` | statistiche velocità modelli e consumo token/costo: estratto da `app.js`, che gli passa stato e funzioni condivise |
| `js/app.js` | stato, impostazioni, chat, **ciclo agente** (`runAssistant` → `P.chat(..., {full:true})` → `executeToolCalls` → …), «disegna…», importa/esporta chat, voce |
| `js/providers.js` | provider (Gemini + API compatibili OpenAI), streaming, chiamate a funzioni, elenco modelli |
| `js/tools.js` | **gli strumenti dell'agente** (`def('nome', {...})`): GitHub, file, ricerca web, immagini, note, piano; registrazione dinamica degli strumenti MCP |
| `js/tools-core.js` | definizioni strumenti base (GitHub, `read_webpage`, note, ricerca chat, Memoria) e registro `TOOLS`/`def`: estratto da `tools.js` |
| `js/tools-preview.js` | anteprima delle modifiche (differenze, prova del codice), mappa del progetto, annulla: estratto da `tools.js`, restituisce le funzioni dell’API `MiaTools` |
| `js/tools-edit.js` | modifica precisa (`github_compare`, `github_delete_lines`, `github_outline`, `github_edit_structure`, `github_edit_file`) e struttura con acorn: estratto da `tools.js`, restituisce `parseStruct`/`topStatements` |
| `js/tools-github.js` | GitHub avanzato (`github_search_code`, `github_pull_requests`, `github_actions`) e controlli sul commit di testa di una PR: estratto da `tools.js` |
| `js/tools-files.js` | file creati (`create_file`, `create_zip`, `create_svg`, `generate_image`, `create_pdf`, `create_xlsx`) e utilità condivise (mimeFor, safeName, fileResult, needZip, warmAcorn, ocrImages): estratto da `tools.js` |
| `js/tools-web.js` | ricerca web (`web_search`: Google/Gemini, DuckDuckGo, Tavily, Serper, Exa): estratto da `tools.js`, che lo chiama passandogli le sue utilità interne |
| `js/tools-sandbox.js` | esecuzione JS/Python isolati (`run_javascript`, `run_python`): estratto da `tools.js`, che lo chiama passandogli le sue utilità interne |
| `js/mcp.js` | client MCP (Streamable HTTP; richieste native su Android) |
| `js/files.js` | file creati (IndexedDB `miaai_files`), Condividi/Salva (`shareBlob`) |
| `js/docs.js` | testo da xlsx/docx/pptx/zip e **PDF** (`pdfText`, pdf.js caricato solo quando serve) |
| `js/sync.js` | sincronizzazione chat con un repository GitHub **privato** (`mia-chats.json`, unione per `updated`, lapidi 90 giorni, rifiuta repository pubblici) |
| `js/github.js`, `js/github-ui.js` | integrazione GitHub del pannello Impostazioni (token, repository, «Modifica e push», esporta chat in Markdown) |
| `js/markdown.js` | Markdown sicuro (tutto l'HTML è escapato) |
| `js/pwa.js`, `sw.js` | service worker della versione web (mai nell'app Android) |
| `js/app-fix.js`, `css/app-fix.css` | correzioni dei pannelli su schermi stretti |
| `js/vendor/` | JSZip, jsPDF, pdf.js (build «legacy», `.mjs`) e acorn 8.19.0 (analizzatore JavaScript, MIT), con licenze, caricati solo quando servono |
| `bridge/mia-bridge.js` | server MCP da eseguire sul PC (file + `run_command`), token obbligatorio |
| `scripts/` | `stage-www.js` (copia i file web in `www/`), `patch-android-manifest.py` |
| `tests/` | test end-to-end (vedi `tests/README.md`) |

Dati nel dispositivo: `localStorage` → `miaai_v1_settings`, `miaai_v1_conversations`, `miaai_v1_current`, `miaai_v1_notes`; file creati in IndexedDB. Su Android i segreti (chiavi API, token GitHub, chiave di ricerca, token MCP) stanno nell'archivio sicuro del Keystore (`@aparajita/capacitor-secure-storage` 7.1.6, `initSecrets`/`stripSecrets` in `js/app-secrets.js`): `localStorage` ne resta senza, migrazione automatica, web invariato. **Non ancora verificato sul telefono.**

