# Mia AI

App di chat AI personale per Android (Capacitor), senza bundler: HTML + CSS + JavaScript.

## Funzioni

- Chat con risposte in streaming, pulsante ■ per fermare
- **Modelli offline** (solo app Android): dal selettore modello apri il **gestore modelli offline** (categorie Consigliati/Più bravi/Personalizzati, schede con dimensione, licenza e dettagli) e puoi scaricare Qwen3 1.7B (1,28 GB, almeno 6 GB di RAM), Qwen3 0.6B (397 MB), Gemma 3 1B (806 MB, termini Gemma di Google, consigliato pratico già provato sul Redmi e unico visibile di partenza per chi inizia: i Qwen stanno in **Modelli nascosti** e tornano con **Mostra**; chi già usava i modelli offline conserva la sua lista), Qwen2.5 1.5B (1,12 GB). Il download parte solo se tocchi Scarica (meglio in Wi-Fi), si può annullare e **riprendere dai byte già scaricati** anche chiudendo l'app, e riprova da solo se la rete cade. I modelli restano nello storage dell'app: non sono nell'APK, non entrano nel backup cifrato né nella sincronizzazione, e puoi eliminarli per liberare spazio. **Salva in Download** copia un modello scaricato in `Download/Mia AI modelli` con verifica byte/SHA-256, così resta anche disinstallando Mia; **Importa modello da file** rimette in Mia un GGUF salvato (nome/formato chat, controllo formato GGUF/spazio, SHA-256 facoltativa). Eliminare distingue file, download parziale e, per i personalizzati, voce del catalogo; se il modello è avviato Mia lo ferma prima. **Nascondi** toglie una scheda dal catalogo senza cancellare il file: la ritrovi in fondo in **Modelli nascosti** e con **Mostra** torna visibile; nascondere il modello scelto/avviato lo ferma e passa a Gemma o al modello cloud configurato. LFM e MiniCPM sono stati rimossi dal catalogo su richiesta del proprietario: se i loro file sono ancora sul telefono, il gestore mostra una scheda di pulizia con i MB occupati e li elimina solo su conferma. Un modello scaricato si carica in memoria con **Avvia modello** (caricamento visibile con secondi trascorsi; il motore non fornisce percentuale né annulla-caricamento), poi **Usa in chat** o **Ferma modello** per liberare la memoria; avviarne un altro scarica il precedente. Offline funzionano chat e Robottino Normale senza internet; strumenti GitHub/web/MCP restano spenti e gli allegati binari non sono supportati (solo testo). Nella versione web non sono disponibili. Puoi anche aggiungere un **modello personalizzato**: link HTTPS diretto a un file `.gguf` (per esempio Hugging Face), nome e formato chat (ChatML/Gemma/Llama/generico), SHA-256 facoltativa; fonte e licenza sono a carico tuo, senza SHA-256 l'impronta non è controllata e sopra circa 2,5 GB il Redmi può non reggerlo. **Modo leggero CPU**: niente GPU/Vulkan (sul Redmi bloccava la risposta), contesto 1536 token, cronologia corta, risposta massimo 256 token con testo a pezzi mentre scrive e misure CPU salvate nelle schede; **Prepara modello all’apertura** (acceso di partenza, solo se il modello offline è già scelto e scaricato) tiene il modello caldo per la prima risposta, e **Thread CPU** Automatico/4/6/8 si prova con la stessa domanda: Mia salva i token/s per thread e consiglia dai dati, senza ridurre contesto o precisione; se caricamento o risposta restano appesi, watchdog e pulsante Ferma danno una via d’uscita. Motore: llama.cpp via plugin Dust (Apache-2.0) e downloader locale con ripresa.
- Più conversazioni salvate sul dispositivo (menu ☰, con ricerca in titolo e messaggi: anteprima del messaggio trovato con la parola evidenziata, tocco per aprire; 📌 fissa una chat in alto, 🗄 la archivia in una sezione separata senza cancellarla), modifica messaggio, rigenera, copia
- Markdown nelle risposte (codice con pulsante «Copia»)
- Istruzioni di sistema (personalità) e creatività regolabili
- Temi Nero Mia, Chiaro, Oceano, Fuoco, Aurora e Cyber (selettore a pallini nel menu e in Impostazioni, scelta salvata; Robottino non cambia), esportazione delle chat in JSON
- Microfono (riconoscimento vocale) e lettura ad alta voce (TTS)
- **Modalità Robottino** (pulsante 🤖 in alto): personaggio a tutto schermo che saluta, ascolta la domanda a voce, pensa e risponde parlando con la bocca che si muove e i sottotitoli; usa il microfono, la voce e il modello già configurati, e domanda e risposta finiscono nella chat normale (pulsante Chat per tornare). Se una conferma strumento serve mentre Robottino pensa, il riquadro di conferma compare sopra di lui come sempre. In alto un selettore **Normale / Gioco**: Normale è la modalità parlante, Gioco è il **Tamagotchi** di Robottino (barre fame/felicità/energia salvate sul telefono, Dai da mangiare, Coccola, Riposa e il mini-gioco «Acchiappa la stella», livelli e stelle; non muore mai e cala piano col tempo)
- Più provider AI, scelti in **Impostazioni**:

| Provider | Cosa serve |
|--|--|
| Google Gemini | chiave da [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| OpenRouter | chiave da [openrouter.ai/keys](https://openrouter.ai/keys) (modelli `:free`) |
| Groq | chiave da [console.groq.com/keys](https://console.groq.com/keys) |
| NVIDIA | chiave `nvapi-…` da [build.nvidia.com](https://build.nvidia.com/settings/api-keys): servizio di **prova** (crediti gratuiti che si esauriscono, solo test e valutazione, non produzione). Dai [termini «API Trial»](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf): NVIDIA può usare testi e risposte per migliorare i suoi modelli e **vieta di inviare dati personali, sanitari, finanziari o riservati**. Il numero di crediti e il limite di richieste non sono nei termini: li mostra il tuo profilo |
| Mistral AI | chiave da [console.mistral.ai](https://console.mistral.ai/api-keys) (piano gratuito «Experiment», se disponibile) |
| SambaNova | chiave da [cloud.sambanova.ai](https://cloud.sambanova.ai/apis) (piano gratuito con limiti) |
| Hugging Face | token da [huggingface.co/settings/tokens](https://huggingface.co/settings/tokens) con il permesso «Make calls to Inference Providers» (crediti mensili limitati) |
| Personalizzato | qualsiasi server con API `/v1/chat/completions` (es. LM Studio, vLLM, un tuo proxy) |

Dopo aver inserito la chiave, premi **Carica modelli** e scegli il modello.

I limiti dei piani gratuiti cambiano nel tempo: controllali sul sito di ogni servizio. Per la ricerca web i piani gratuiti sono quelli indicati da ciascun servizio (Tavily e Serper senza carta secondo le loro pagine; per Exa la quota gratuita non è confermata dalla documentazione). Dal browser alcuni servizi possono bloccare le richieste (CORS); nell'app Android dovrebbero funzionare, ma non l'ho potuto verificare con i servizi veri. Con Mistral l'app adatta da sola gli id delle chiamate agli strumenti (9 caratteri alfanumerici), che il servizio richiede.

### Integrazione GitHub

In Impostazioni puoi inserire un **Personal Access Token** (con permesso `repo`).
Il modulo `js/github.js` espone:

- `MiaGitHub.me(token)` — verifica il token
- `MiaGitHub.listRepos(token)` — elenco repository
- `MiaGitHub.getFile(token, owner, repo, path)` — leggi un file
- `MiaGitHub.putFile(token, owner, repo, path, content, message, sha?, branch?)` — crea o aggiorna un file (commit)

Il token resta solo nel `localStorage` del dispositivo.

### Modelli gratuiti

- **Gemini**: la chiave di Google AI Studio è gratuita, con un limite di richieste al giorno.
- **OpenRouter**: chiave gratuita; i modelli che finiscono con `:free` non costano nulla
  (limite giornaliero di richieste). «Carica modelli» li mette in cima all'elenco con l'etichetta «gratis».
- **Groq**: chiave gratuita con limiti di richieste al minuto/giorno.

### Allegati (📎)

- **Immagini** (ridimensionate a 1280 px): Gemini e i modelli «vision» di OpenRouter/Groq.
- **PDF** (max 8 MB): Gemini e OpenRouter li leggono da soli (anche le scansioni). Con tutti gli altri modelli Mia estrae il **testo** del PDF sul dispositivo (pdf.js, fino a 100 pagine) e lo allega al messaggio. Se il PDF è una scansione (solo immagini) i modelli senza lettura nativa non possono leggerlo: l'app lo dice e suggerisce Gemini o OpenRouter. Se hai una chiave NVIDIA, Mia ti propone di **riconoscere il testo con l'OCR di NVIDIA** (prime 10 pagine): le pagine vanno a NVIDIA, servizio di prova, quindi la domanda compare ogni volta e non va usato con documenti personali o riservati.
- **File di testo/codice** (txt, md, csv, json, py, js…): funzionano con tutti i modelli,
  perché il contenuto viene inserito nel messaggio.
- Se il modello non accetta l'allegato, compare un avviso: usa **Prova con…** per passare a un altro modello.
- Se la memoria del telefono si riempie, gli allegati più vecchi vengono rimossi (resta il nome).

### Modalità agente (strumenti)

In **Impostazioni → Modalità agente** Mia può usare 24 strumenti (più quelli dei connettori), non solo rispondere a parole:

| Strumento | Cosa fa | Conferma |
|--|--|--|
| `github_list_repos` | elenca i tuoi repository | no |
| `github_create_repo` | crea un repository (privato di default) | **sì** |
| `github_read_file` | legge un file o elenca una cartella | no |
| `github_write_file` | crea/sostituisce un file con un commit | **sì** |
| `github_delete_file` | elimina un file con un commit | **sì** |
| `github_create_branch` | crea un branch | **sì** |
| `github_list_branches_commits` | elenca branch o ultimi commit | no |
| `github_issues` | elenca/legge issue; crea issue o commenta | solo crea/commenta |
| `read_webpage` | legge il testo di una pagina web | no |
| `notes` | note salvate sul telefono (salva, elenca, leggi, elimina, **cerca**) | solo elimina |
| *(limite)* | Con «L'agente usa GitHub solo sul repository selezionato» (attivo di serie) tutti gli strumenti GitHub lavorano **solo** sul repository scelto in Impostazioni → GitHub: gli altri sono rifiutati, non si possono creare repository e senza repository selezionato GitHub resta bloccato. Non vale per i connettori MCP | — |
| *(sicurezza)* | **Leggere prima di modificare** (attivo di serie): Mia può modificare o cancellare righe solo di file che ha letto in quella chat, e sostituire un file intero solo se l'ha letto per intero. **Regole sul contenuto** (`must_count`): per esempio «dopo la modifica `front:` deve comparire 4012 volte», altrimenti non si salva. |  — |
| *(sicurezza)* | **Branch di lavoro** (attivo di serie, `mia-lavoro`): l'agente scrive solo lì, mai sul branch principale; tu controlli e unisci con una PR. **Controllo della sintassi** dei file `.js`/`.json` prima di salvare: se la modifica romperebbe un file valido non viene salvata. Dopo ogni modifica il modello riceve le righe cambiate per controllarle. La conferma mostra quante righe si tolgono e diventa rossa se se ne cancellano 20 o più | — |
| (conferma) | per le modifiche ai file la conferma mostra le differenze colorate, una prova del codice (si esegue prima e dopo, conteggi) e il pulsante «Chiedi a un'altra app» (il parere torna nel riquadro, oppure «Decido dopo» e poi «procedi»); «Annulla modifiche» riporta i file a com'erano | — |
| `github_append_file` | aggiunge una parte in fondo a un file, per scrivere file lunghi a pezzi (con `github_write_file` `partial`); sull'ultima parte controlla la sintassi | sì |
| `github_outline` | mappa di un file (funzioni, classi, array con `id` e righe, chiavi; titoli nei `.md`) senza leggerlo tutto | no |
| `github_edit_structure` | toglie o aggiunge un elemento di un array, una proprietà o una funzione in file `.js`/`.json` (per `id`, non per righe): anteprima, sintassi con acorn, `must_count`, conferma | sì |
| `github_delete_lines` | cancella un intervallo di righe di un file GitHub (da N a M) per togliere blocchi lunghi: prima anteprima (`dry_run`), il testo della prima e dell'ultima riga deve corrispondere, controllo della sintassi, conferma rossa da 20 righe | sì |
| `github_compare` | confronta il branch di lavoro con il principale: file cambiati, righe, e quante volte compare un testo (per contare le carte) | no |
| `github_actions` · `branch_status` | esito dei test e dei build sull'ultimo commit del branch di lavoro (nessun workflow, in corso, falliti, passati) | no |
| `search_chats` | cerca nelle conversazioni salvate (titoli, messaggi, nomi degli allegati) | no |
| `memory` | Memoria personale (libera o a blocchi fatti/preferenze/progetti): propone di salvare, elenca, toglie voci | aggiungi e togli |
| `github_edit_file` | modifica un file con «trova e sostituisci» esatto (non lo riscrive per intero), con commit | **sì** |
| `web_search` | ricerca web con fonti: Google tramite Gemini (predefinita, usa la chiave Gemini), DuckDuckGo (non ufficiale, senza chiave), Tavily, Serper o Exa (piani gratuiti con chiave) | no |
| `update_plan` | scrive e aggiorna l'elenco dei passi di un lavoro lungo, visibile in chat | no |
| `github_search_code` | cerca testo/codice nei repository | no |
| `github_pull_requests` | elenca/legge PR (con diff); crea, commenta, unisce | solo crea/commenta/**unisce** |
| `github_actions` | esecuzioni di test e build, log degli errori; avvia o rilancia workflow | solo avvia/rilancia |
| `run_javascript` | esegue JavaScript in ambiente isolato (niente rete), può creare file | no |
| `run_python` | esegue Python (Pyodide: numpy, pandas, matplotlib…) in ambiente isolato; i file vanno in `/out/` | no |
| `create_file` | file di testo: txt, md, csv, json, html, codice… | no |
| `create_zip` | archivio .zip con più file | no |
| `create_svg` | immagine disegnata in SVG, salvata anche come PNG | no |
| `generate_image` | immagine generata dall'AI: NVIDIA FLUX.1 schnell (chiave NVIDIA, crediti gratuiti), Gemini o Pollinations (gratuito, senza chiave); «Automatica» prova nell'ordine NVIDIA, Gemini, Pollinations | no |
| `create_pdf` | PDF A4 con titoli, elenchi, tabelle (caratteri latini, niente emoji) | no |
| `create_xlsx` | foglio Excel con più fogli, numeri e formule | no |

- **File creati:** compaiono nella chat con il pulsante **Condividi / Salva** (pannello di Android: Drive, File, WhatsApp…);
  nel browser vengono scaricati. Sono tenuti sul dispositivo (IndexedDB) finché non elimini la chat.
- `run_python` usa Pyodide, scaricato da cdn.jsdelivr.net alla prima esecuzione (circa 10 MB, più i pacchetti usati): serve internet quella volta.
  Stesso isolamento di `run_javascript` (nessuna rete oltre alla CDN, nessun accesso ai dati dell'app); la sessione resta viva 5 minuti
  (le variabili persistono) e viene chiusa se il codice supera il tempo (90 s di default, max 180).
- `run_javascript` gira in un iframe «sandbox» con CSP che blocca la rete, dentro un Worker che viene terminato allo scadere
  del tempo (10 s di default, max 30). Non ha accesso a chiavi, chat o file dell'app. Python non è disponibile.
- `generate_image` usa le chiavi NVIDIA e/o Gemini già inserite (Impostazioni → Creazione di immagini); Pollinations non richiede chiave. Anche «disegna…» nella chat passa da qui: il modello riscrive la richiesta in una descrizione inglese, l'immagine viene salvata come file con Condividi/Salva, e parole come «orizzontale», «panoramico» o «verticale» scelgono il formato (1344x768, 768x1344; altrimenti 1024x1024). Il servizio FLUX di NVIDIA è descritto nella sua API Reference (richiesta: `prompt`, `width`, `height`, `steps`; risposta: `artifacts[0].base64` in JPEG): consuma crediti gratuiti da sviluppatore che si esauriscono, ed è un servizio «trial» (il modello è usabile commercialmente, il servizio ospitato è soggetto ai termini di prova di NVIDIA). Il piano gratuito di Gemini può non includere le immagini.
- Serve un **token GitHub** (resta solo sul dispositivo). Consigliato un token *fine-grained* limitato ai repository che vuoi
  far gestire, con permessi **Contents**, **Issues**, **Pull requests**, **Actions**, **Metadata** in lettura/scrittura. Per creare nuovi repository serve un
  token *classic* con permesso `repo`.
- Ogni azione che modifica qualcosa mostra una finestra «Consenti / Rifiuta». Non esiste uno strumento per eliminare repository.
- Il modello deve supportare le chiamate a funzioni: Gemini sì; sui modelli gratuiti di OpenRouter/Groq dipende dal modello.
- `read_webpage` prova l'indirizzo direttamente; se il sito blocca la richiesta usa il servizio r.jina.ai.
- Ogni richiesta può fare al massimo 15 giri di strumenti (regolabile da 3 a 40 in Impostazioni); il pulsante ■ ferma tutto.
- Nei lavori lunghi i risultati più vecchi degli strumenti vengono accorciati nel contesto, e l'ultima richiesta dell'utente resta sempre inclusa.
- La ricerca web invia la domanda al servizio scelto (Google/Gemini, DuckDuckGo, Tavily, Serper o Exa). **DuckDuckGo non ha un'API ufficiale**: Mia legge la sua pagina HTML, cosa che va contro i suoi termini d'uso, può rompersi senza preavviso e può essere bloccata con una verifica anti-robot; nel browser è bloccata dalle regole CORS (nell'app Android dovrebbe funzionare, ma non è verificato). Con Google usa il «grounding» di Gemini: la quota gratuita delle ricerche dipende dal tuo piano.

### Connettori (MCP)

In **Impostazioni → Modalità agente → Connettori (MCP)** puoi collegare servizi esterni che offrono un server
[MCP](https://modelcontextprotocol.io) con trasporto «Streamable HTTP» (indirizzo `https://…`, token facoltativo).
Premi **Prova**: Mia legge gli strumenti del server e puoi disattivare quelli che non servono (troppi strumenti confondono i modelli).

> **Attenzione — niente http dall'app Android:** i collegamenti `http://` dall'app Android **non funzionano più** (traffico in chiaro e contenuti misti disattivati). Usa indirizzi `https://` per connettori MCP, provider personalizzati e qualsiasi server. Bridge e server locali in http non sono supportati dall'app Android. La versione web non cambia per questa scelta (resta soggetta alle regole del browser).

- Gli strumenti compaiono al modello come `mcp_<connettore>_<strumento>`.
- Se un connettore offre `web_search` o `web_fetch` (per esempio Parallel), Mia nasconde la propria ricerca/lettura web e dice al modello di usare quella del connettore, così non serve nominarlo. Si disattiva con la casella in Impostazioni.
- Quelli che il server non dichiara «di sola lettura» chiedono sempre conferma. I contenuti restituiti sono trattati come dati, non come istruzioni.
- Nel browser il server deve accettare richieste CORS; nell'APK Android le richieste passano dal plugin HTTP nativo di Capacitor.
- Non sono supportati i server MCP con solo il vecchio trasporto «SSE» né i login OAuth: serve un token che incolli tu.

### Collegare il tuo computer (Mia Bridge)

`bridge/mia-bridge.js` è un piccolo server MCP, senza dipendenze (serve Node 18+), da eseguire sul **tuo computer**. Dà a Mia gli strumenti
`list_dir`, `read_file`, `write_file`, `edit_file` e `run_command` su una cartella di lavoro: così può eseguire test, usare git, compilare.

```bash
node bridge/mia-bridge.js --root ~/progetti/mio-progetto
# opzioni: --token <testo>  --port 8787  --host 0.0.0.0  --readonly
```

Il programma stampa token e indirizzo. **Dall'app Android questo collegamento `http://…:8787/mcp` non funziona più**: l'app accetta solo `https://`, quindi il Bridge in http locale non è supportato sul telefono (serve un tunnel https, per esempio Tailscale, oppure usare la versione web dove il browser lo permette).

- **Raggiungibilità:** di base ascolta solo su `localhost`. L'indirizzo IP del computer sulla stessa Wi-Fi è `http://` e dall'app Android viene bloccato; da fuori casa (e per il telefono in generale) serve un tunnel https con accesso protetto (per esempio Tailscale). Non esporre la porta a internet.
- **Sicurezza:** il token è obbligatorio e confrontato in tempo costante; con `--host` di rete deve avere almeno 16 caratteri. `read_file`, `write_file`, `edit_file` e `list_dir` non escono dalla cartella di lavoro (nemmeno con `..` o collegamenti simbolici).
  **`run_command` invece è una shell vera, con i tuoi permessi, e non è confinata nella cartella**: l'app chiede conferma a ogni comando, ma chi ha il token può eseguirne quanti vuole. Usa `--readonly` per disattivare comandi, scritture e modifiche.
- Ogni chiamata viene scritta nel terminale del server.

### Allegati Office e zip

Oltre a immagini, PDF e testo, nel 📎 puoi allegare **.xlsx, .docx, .pptx e .zip**: l'app ne estrae il testo (fogli come CSV, titoli e tabelle di Word,
diapositive e note di PowerPoint, elenco e contenuto dei file di testo di uno zip) e lo passa a qualsiasi modello. I formati vecchi (.xls, .doc, .ppt) non sono supportati.

### Più modelli nella stessa app

- Tocca il nome del modello in alto (▾) per passare al volo da un modello all'altro,
  anche tra provider diversi. Ogni modello usato viene aggiunto all'elenco.
- Sotto ogni risposta c'è il modello che l'ha scritta.
- **Prova con…** rigenera l'ultima risposta con un altro modello, senza cambiare quello attivo.

Chiavi e conversazioni restano solo nel `localStorage` del dispositivo.

## Versione web (PC e tablet)

La stessa app gira in un browser (Chrome, Edge, Firefox) su Windows, Ubuntu e tablet. Indirizzo: **https://micmax1000-afk.github.io/mia-ai-app/**

**Attivazione (una volta sola):** su GitHub, nel repository → *Settings* → *Pages* → *Build and deployment* → **Source: GitHub Actions**.
Poi, a ogni unione su `main`, il workflow «Pagina web (GitHub Pages)» ripubblica la pagina da solo. Se il primo tentativo era fallito perché Pages non era ancora attivo,
vai su *Actions* → «Pagina web (GitHub Pages)» → *Run workflow*.

**In locale:** `npm install && npm run serve` e apri `http://localhost:8080`.

**Installarla come app:** Chrome/Edge → menu → «Installa Mia». Funziona anche senza rete per aprire l'app e leggere le chat già salvate (le risposte dei modelli richiedono internet).

**Sincronizzare le chat tra dispositivi (repository GitHub privato)**
1. Crea su GitHub un repository **privato** vuoto (per esempio `mia-dati`).
2. Il token GitHub di «Modalità agente» deve avere accesso a *quel* repository con **Contents** in lettura e scrittura (fine-grained: *Repository access → Only select repositories*).
3. Impostazioni → **Sincronizzazione tra dispositivi**: scrivi `nome-utente/mia-dati` e premi **Sincronizza ora**. Con «Sincronizza da sola» l'app sincronizza all'apertura e quando esci.
4. Sugli altri dispositivi fai lo stesso con lo stesso repository. Per ogni chat vince la versione più recente; le chat eliminate restano segnate per 90 giorni, così non ricompaiono.

Nel repository c'è un solo file, `mia-chats.json`, con chat, testo dei PDF allegati e Memoria. **Non** vengono inviati chiavi API, token, immagini e file allegati o creati (restano sul dispositivo d'origine). Se il repository risulta pubblico Mia **rifiuta** di inviare. Se un altro dispositivo scrive nello stesso momento l'app riprova da sola. Il file nel repository è in chiaro per chi ha accesso al repository: non scrivere in chat dati che non vuoi lì.

**Portare le chat su un altro dispositivo (con Drive)**
1. Sul dispositivo di partenza: Impostazioni → **Esporta chat**. Su Android si apre il pannello «Condividi»: scegli **Drive** (Salva su Drive). Nel browser il file viene scaricato: caricalo tu su Drive.
2. Sull'altro dispositivo: Impostazioni → **Importa chat** e scegli il file da Drive.
3. Le chat nuove vengono aggiunte; se una chat esiste già, vince la versione più recente (nessuna chat viene cancellata). Un messaggio riassume quante chat sono state aggiunte e aggiornate.

Il file contiene solo le conversazioni, **non** chiavi, token o impostazioni (vanno reinseriti).

**Backup completo cifrato**: in Impostazioni, sotto Esporta/Importa, scegli una password (almeno 8 caratteri) e tocca **Backup completo cifrato**: un unico file con chat, impostazioni, chiavi, token, connettori e registro errori, cifrato con AES-GCM e chiave derivata dalla password (PBKDF2). Senza password non si apre e la password **non si può recuperare**: conservala a parte. **Ripristina backup** chiede se sostituire tutto oppure unire solo le chat lasciando impostazioni e chiavi attuali. I file creati dagli strumenti (PDF, Excel, immagini…) restano sul dispositivo d'origine. Il file viene ripulito in lettura: si tengono solo i campi noti, e il contenuto si mostra sempre come testo.

**Cosa cambia rispetto all'app Android**
- Il browser applica le regole **CORS**: alcune richieste a servizi esterni possono essere bloccate (di norma vanno Gemini, OpenRouter, Groq e GitHub; possono non andare altri provider, la ricerca DuckDuckGo e vari connettori MCP).
- Non ci sono fotocamera, condivisione da altre app e microfono/lettura vocale nativi (il microfono del browser funziona con Chrome ed Edge).
- Chat, chiavi e impostazioni stanno nel browser di quel dispositivo. **Su Android** chiavi API, token GitHub, chiave di ricerca e token MCP stanno invece nell'archivio sicuro del sistema (cifrati con chiave del Keystore, plugin `@aparajita/capacitor-secure-storage`): la migrazione da `localStorage` avviene da sola al primo avvio e nell'uso non cambia nulla. Per averle su più dispositivi usa la **sincronizzazione con un repository privato** o Esporta/Importa (vedi sopra); le chiavi vanno inserite su ogni dispositivo.
- I dati stanno nel `localStorage` dell'indirizzo `micmax1000-afk.github.io`: altri siti ospitati su GitHub Pages con lo stesso account condividono quello spazio. Usa un browser o un profilo dedicato se ne hai.

## APK con GitHub Actions e aggiornamenti automatici

1. Ogni push (branch inclusi) e ogni pull request compila l'APK di prova
   (artefatto `mia-ai-debug-apk`). Solo il push su `main` pubblica anche una
   **GitHub Release** `v<versione>-b<run_number>` con `mia-ai.apk`: sul
   telefono arrivano solo versioni deliberate, non le build di prova.
2. L'app Android controlla le release **ogni 12 ore** (plugin locale
   `plugins/app-updater`): se c'è una build più nuova avvisa **una volta** con
   una notifica; toccandola (o da **Impostazioni → Sincronizzazione e dati →
   «Controlla aggiornamenti»**) vedi le note e decidi tu con «Aggiorna» /
   «Più tardi». Lì c'è anche l'interruttore degli avvisi. Prima di installare
   l'app verifica che la firma sia la stessa; dopo l'aggiornamento mostra le
   «Novità» una volta sola. Chat, chiavi, backup, modelli offline scaricati e uso quotidiano
   non vengono toccati. Android chiede il permesso «installa app
   sconosciute» per Mia una volta sola e la conferma **Installa** a ogni
   aggiornamento: è una regola di Android fuori dal Play Store: l'unica voce nuova sta nelle Impostazioni.

La firma usa la chiave fissa `resources/signing/miaai-debug.keystore` (password `android`),
così ogni nuovo APK si installa sopra il precedente senza perdere le chat.

**Passo manuale (una volta sola):** il workflow aggiornato è pronto in
[`docs/workflow-build-apk.yml`](docs/workflow-build-apk.yml): copialo in
`.github/workflows/build-apk.yml` sostituendo il contenuto attuale (il
connettore GitHub non può scrivere in `.github/workflows`). Fallo sul branch
della pull request prima di unirla, oppure su `main` subito dopo l'unione:
nel secondo caso quel push crea già la prima release.

**Prima installazione (0.6.0 sopra la 0.5.0):** scarica `mia-ai.apk` dalla
prima release e installalo **sopra** l'app attuale, senza disinstallare
(stessa firma): chat, chiavi e dati restano. Da lì in poi gli aggiornamenti
arrivano da soli con l'avviso. Per sicurezza, prima fai un backup completo
cifrato da Impostazioni → Sincronizzazione e dati.

## Icona

Sorgenti in `resources/icon-background.svg` e `resources/icon-foreground.svg` (icona adattiva Android).
Le PNG già generate sono in `resources/android-res/` e la Action le copia nel progetto Android.

## Sviluppo in locale

```bash
npm install
npm run serve          # apre su http://localhost:8080
npm run build:apk      # serve JDK 21 + Android SDK
```

## Test

```bash
cd tests && npm install && npx playwright install chromium && npm test
```

Test end-to-end con Playwright, servizi esterni simulati (circa 1 minuto). Dettagli in [`tests/README.md`](tests/README.md); note per chi lavora sul progetto in [`CLAUDE.md`](CLAUDE.md).

## Struttura

- `index.html`, `css/app.css`, `css/app-fix.css` — interfaccia (app-fix.css corregge le sheet su mobile)
- `js/providers.js` — chiamate a Gemini e alle API compatibili OpenAI (streaming SSE)
- `js/github.js` — integrazione GitHub (token + commit file)
- `js/tools.js` — strumenti della modalità agente (GitHub, web, note, file)
- `js/tools-core.js` — definizioni degli strumenti base e registro
- `js/tools-preview.js` — anteprima delle modifiche, mappa del progetto, annulla
- `js/tools-edit.js` — modifica precisa e struttura dei file GitHub (acorn)
- `js/tools-github.js` — GitHub avanzato (ricerca nel codice, pull request, workflow)
- `js/tools-files.js` — file creati (testo, zip, svg, immagini, pdf, xlsx)
- `js/tools-web.js` — ricerca web (Google/Gemini, DuckDuckGo, Tavily, Serper, Exa)
- `js/tools-sandbox.js` — esecuzione JavaScript e Python in ambiente isolato
- `bridge/mia-bridge.js` — server MCP per collegare il computer
- `js/mcp.js` — client MCP; `js/docs.js` — testo da xlsx/docx/pptx/zip
- `sw.js`, `js/pwa.js` — service worker della versione web (non attivo nell'app Android)
- `js/files.js` — archivio dei file creati e condivisione
- `js/vendor/` — librerie incluse: JSZip (zip/xlsx), jsPDF (crea pdf) e pdf.js (legge pdf), caricate solo quando servono
- `js/sync.js` — sincronizzazione delle chat con un repository GitHub privato
- `js/markdown.js` — renderer Markdown sicuro (tutto l'HTML viene escapato)
- `js/app-secrets.js` — segreti nell'archivio sicuro Android (Keystore)
- `js/app-personal.js` — memoria personale a blocchi, ricette di lavoro, personaggi (preset di chat), documenti interrogabili
- `js/app-state.js` — helper di stato e salvataggio chat
- `js/app-resume.js` — schermo acceso, notifiche, ripresa automatica
- `js/app-undo.js` — secondo parere, riepilogo, annulla modifiche
- `js/app-sync.js` — sincronizzazione chat col repository privato
- `js/app-agent.js` — giro agente: conferme, piano, strumenti, ripieghi
- `js/app-render.js` — rendering messaggi e lista chat, helper UI
- `js/app-settings.js` — impostazioni, modelli di ripiego, connettori MCP, esporta/importa
- `js/app-attachments.js` — allegati nel composer
- `js/app-device.js` — voce, comandi immagine/file, foto, condivisioni, plugin nativi
- `js/app-robottino.js` + `assets/robottino/` — modalità Robottino a tutto schermo (pose, stati, sottotitoli; riusa microfono/TTS e l'invio normale della chat)
- `js/app-stats.js` — statistiche di velocità e consumo token/costo
- `js/app.js` — conversazioni, impostazioni, UI
- `js/app-fix.js` — gestione classe `sheet-open` per bloccare lo scroll dello sfondo
- `plugins/app-updater/` — plugin Capacitor locale (solo Android): controllo aggiornamenti da GitHub Releases ogni 12 ore, notifica, download e installazione con verifica della firma; `docs/workflow-build-apk.yml` è il workflow da incollare una volta sola


## Repository di ogni chat e consumo di token
- **Ogni chat ha il suo repository GitHub**: sopra la casella di scrittura c'è il riquadro «📁 nome/repository» (compare se hai inserito il token GitHub). **Una chat nuova parte senza repository**: lo scegli toccando il riquadro (elenco dei recenti, «Carica i miei repository», oppure incolla `nome-utente/repository` o l'indirizzo di GitHub). In modalità agente Mia usa GitHub solo su quel repository (e sul suo branch di lavoro); senza repository gli strumenti GitHub restano bloccati finché non lo scegli. Le chat che c'erano prima restano sul repository di prima.
- In Impostazioni → GitHub la casella «Le chat nuove partono dal repository scelto qui sotto» ripristina il vecchio comportamento (di serie è spenta). Il repository scelto in quella sezione resta il «predefinito».
- **Contatore dei token**: accanto al riquadro del repository c'è «≈ 12k token · $0,03». Sotto ogni risposta compare anche «1,2k→400 tk» (entrata→uscita). I token sono quelli dichiarati dal servizio (Gemini sempre; gli altri di solito); dove non li dà sono una **stima** (≈, circa 3,6 caratteri per token, le immagini ~800) e il numero è preceduto da «≈». Toccando il contatore vedi il consumo di questa chat e del mese, per modello, e puoi scrivere i **prezzi** (dollari per milione di token, entrata e uscita) dei modelli che paghi: il costo si calcola solo per quelli. L'IVA non è inclusa e i prezzi non sono precompilati (non li conosco con certezza: controlla il listino). Il consumo del mese si può azzerare. A fine di un lavoro con strumenti, sotto la risposta finale compare anche una riga discreta con i token usati nel compito e, se hai scritto il prezzo del modello, il costo stimato (senza prezzo vedi solo i token); nelle risposte semplici senza strumenti non compare.

## Personaggi (preset di chat)
Nella schermata di nuova chat e in Impostazioni → *Istruzioni, memoria e aspetto* ci sono i **personaggi**: nome, istruzioni/ruolo, provider e modello facoltativi, preset di strumenti facoltativo. Tre sono già pronti e modificabili — *Programmatore*, *Traduttore*, *Idee social* — e puoi aggiungerne, modificarli o cancellarli. Con «Nuova chat» le istruzioni e gli strumenti valgono solo per quella chat; provider e modello, se li hai scelti nel personaggio, diventano quelli attivi.

## Documenti interrogabili (libreria locale)
In Impostazioni → *Istruzioni, memoria e aspetto* → **Documenti interrogabili** puoi salvare documenti sul dispositivo: testo incollato oppure file di testo, PDF (stesso lettore degli allegati, max 8 MB; le scansioni senza testo non entrano), Word, Excel, PowerPoint o zip. Restano in locale, divisi in pezzi e cercati per parole chiave — nessun server e nessun servizio esterno. In modalità agente Mia li interroga con lo strumento `search_documents` e deve citare la fonte (titolo e numero del pezzo) nella risposta; se i pezzi trovati non bastano deve dirlo. Limiti dichiarati per la memoria locale: massimo 20 documenti, 60000 caratteri ciascuno, 400000 in tutto (oltre, il testo viene troncato e l'app te lo dice). La libreria sta nel backup cifrato e nell'esportazione chat, si cancella documento per documento e non viene sincronizzata tra dispositivi.

## Navigazione web guidata (sola lettura)
In modalità agente Mia ha anche lo strumento `browse_web`: dato un obiettivo e una pagina di partenza, legge la pagina e segue solo i collegamenti pertinenti all'obiettivo, **al massimo 5 pagine in tutto**, raccogliendo estratti con il loro URL; nella risposta deve citare l'URL di ogni informazione. È solo lettura: niente login, niente invio di moduli, i collegamenti di accesso/registrazione/carrello vengono scartati; se una pagina pertinente non si apre viene saltata e dichiarata. Rispetta i preset strumenti (in «solo lettura» e «file» c'è, in «GitHub» no) e, come `read_webpage`, prova prima l'indirizzo diretto e poi il servizio r.jina.ai se il sito blocca. Nel browser alcuni siti restano bloccati dalle regole CORS: nell'app Android la lettura è più affidabile.

## Lavoro a ruoli (facoltativo)
In Impostazioni → *Modalità agente e strumenti* la casella **Lavoro a ruoli** (spenta di serie) divide ogni compito agente in tre fasi. Prima Mia è il **Pianificatore**: può leggere e cercare, ma non scrivere — l'app stessa rifiuta le scritture finché il piano (passi e criteri di «fatto», con `update_plan`) non è approvato da te in un riquadro di conferma. Con «Consenti» diventa l'**Esecutore** e realizza il piano approvato (le singole modifiche chiedono comunque conferma); con «Rifiuta» non viene scritto nulla e puoi dirle cosa cambiare. A fine lavoro, se ci sono state scritture, un secondo modello di ripiego fa il **Revisore**: controlla criteri, file toccati e prove e risponde «OK» oppure «ATTENZIONE» (in quel caso Mia corregge una volta e si rivede); sulle modifiche rischiose o a file delicati il Revisore guarda anche dentro la conferma, come il revisore automatico. Senza un secondo modello di ripiego configurato la revisione finale non viene fatta e Mia lo dichiara. La fase corrente si vede in Impostazioni → *Stato*; una nuova richiesta lunga ricomincia dal piano, i messaggi brevi («continua») no. Consuma qualche richiesta in più: se la casella è spenta, l'uso è quello di sempre.

**Checkpoint del lavoro**: durante un compito agente Mia salva nella chat una fotografia strutturata (ultimi 30) dopo il piano approvato o rifiutato (con i ruoli attivi), dopo ogni scrittura che hai confermato e dopo ogni altra tua conferma, rifiuto o «decido dopo»: passo, file già toccati nel compito, stato dei criteri di «fatto» e memoria di lavoro. Il salvataggio è immediato, così se l'app viene chiusa o la connessione cade la ripresa automatica dichiara da dove riparte («Riprendo dal checkpoint: …») e Mia riceve l'ultimo checkpoint nelle istruzioni, senza rifare le scritture già fatte. L'ultimo checkpoint della chat corrente si vede in Impostazioni → *Stato*. Le scritture che non chiedono conferma (per esempio creare un file da scaricare) non creano un checkpoint da sole, ma compaiono nei file toccati del successivo.

## Ricette di lavoro
Nella schermata di nuova chat ci sono cinque **ricette** pronte — *Correggi un bug*, *Aggiungi una funzione con test*, *Prepara una release*, *Revisiona codice*, *Scrivi documentazione*. Toccandone una, Mia prepara una nuova chat con il prompt già scritto (completi solo l'obiettivo e invii): piano obbligatorio prima di agire, criteri di «fatto» e verifiche tipiche già elencati, e il preset di strumenti consigliato applicato **solo a quella chat** (per esempio «Revisiona codice» è in sola lettura; il preset globale nelle Impostazioni non cambia).

## Memoria personale a blocchi
In Impostazioni → *Istruzioni, memoria e aspetto* la memoria può stare in tre blocchi — **Fatti**, **Preferenze**, **Progetti** — una voce breve per riga: si aggiungono, si modificano scrivendoci sopra e si cancellano una a una. Vanno in ogni conversazione (anche in modalità agente) in forma concisa, come dati e non come istruzioni, insieme alla vecchia Memoria libera che resta com'è. In modalità agente Mia può **proporre** di salvare una voce: l'app chiede sempre la tua conferma, mai salvataggi silenziosi. I blocchi stanno nel backup cifrato e nell'esportazione chat (importandola si uniscono senza doppioni); non vengono sincronizzati tra dispositivi. Non scriverci password o dati sensibili.

## Impostazioni a sezioni e versione dell'app
- Le Impostazioni sono divise in **sezioni a tendina** (di serie solo «Modello e chiave» è aperta): *Istruzioni, memoria e aspetto*, *Ripiego, velocità e lavoro in background*, *GitHub*, *Modalità agente e strumenti* (con immagini, ricerca web e connettori in sotto-tendine), *Sincronizzazione e dati*. Accanto a ogni titolo c'è una riga di riassunto (per esempio «2 modelli di ripiego · ripresa automatica sì»). L'app ricorda quali sezioni hai aperto. I campi nelle sezioni chiuse vengono salvati lo stesso.
- **Notifiche** (Impostazioni → Notifiche): permesso Android/browser, pulsante «Prova notifica» e interruttori separati per lavoro finito/errore, conferma in attesa e aggiornamenti disponibili. L'interruttore aggiornamenti è lo stesso dell'updater, non una seconda preferenza. La notifica di avanzamento del download modelli è di Android e non si spegne da Mia.
- **Modelli offline**: senza internet funzionano chat, Robottino Normale/Gioco, memoria, personaggi, istruzioni ricetta, documenti locali pertinenti con fonte, allegati di testo/PDF con testo estratto, backup/esportazione e chat salvate. Servono internet per strumenti GitHub/web/MCP/Bridge, ricerca e dati aggiornati, modelli cloud/ripiego/secondo parere cloud, download modelli/aggiornamenti, sincronizzazione, foto/scansioni e creazione immagini. Microfono e voce dipendono da Android.
- In fondo, nella sezione dei dati, c'è la **versione** («Mia AI · versione 0.6.0.160 (build 160)») e, sotto, **«Controlla aggiornamenti»** con l'interruttore degli avvisi (solo app Android; vedi «APK con GitHub Actions e aggiornamenti automatici»). A ogni build dell'APK il numero di build aumenta da solo (`versionCode` = numero dell'esecuzione del workflow), così l'APK nuovo si installa **sopra** quello vecchio senza perdere le chat.
- **Modelli di ripiego**: fino a **8**. Un modello che risponde «limite raggiunto / occupato» viene saltato per 2 minuti (1 ora se il limite è giornaliero): Mia passa subito al successivo. Se tutti falliscono il messaggio elenca ogni modello provato e il motivo.

## Velocità dei modelli e risposta «a poco a poco»
- Sotto ogni risposta di Mia, accanto al modello, compare il **tempo** (per esempio «4,2 s · 1° testo 0,8 s · ~18 parole/s»). Il «1° testo» c'è solo se la risposta è arrivata a poco a poco; le «parole al secondo» si calcolano su risposte di almeno 15 parole. Si spegne in Impostazioni.
- In Impostazioni, «Velocità misurate dei modelli» elenca i modelli dal più veloce, con la media sulle tue ultime risposte (si può azzerare).
- **Su Android**, per Gemini, Groq, Mistral e OpenRouter la risposta arriva ora a poco a poco: Mia usa il canale normale del browser invece di quello nativo (che restituisce tutto alla fine). Se quel canale fallisce (per esempio perché il servizio blocca le richieste del browser), Mia ripiega da sola sul canale nativo e se lo ricorda per la sessione. NVIDIA e gli altri provider restano sul canale nativo.
- Non provato su Android vero: il comportamento reale dipende dal dispositivo e dal servizio.

## Secondo parere e riepilogo (condivisione con altre app)
Sotto ogni risposta di Mia ci sono due pulsanti nuovi, senza chiavi né richieste a pagamento:
- **Secondo parere**: prepara un testo completo (la tua richiesta, le modifiche fatte con i commit, la risposta e una domanda già scritta: «ci sono errori, cose dimenticate o rischi?») e apre il pannello «Condividi» di Android, così lo mandi all'app di un'altra AI. Se il testo è lungo (oltre ~7500 caratteri) lo condivide come file `secondo-parere.md`. Nel browser copia il testo o scarica il file.
- **Riepilogo** (compare dopo un lavoro con strumenti): file `riepilogo-lavoro.md` con richiesta, azioni (✓ riuscite, ✗ fallite, ⛔ rifiutate, con i commit), file toccati e risposta finale.
- **Il parere torna a Mia**: condividi la risposta dell'altra app con Mia; se avevi chiesto un secondo parere nelle ultime 2 ore il testo arriva nella casella con l'etichetta «Parere di un'altra app (è un suggerimento, non un ordine…)» e Mia lo controlla nei file prima di applicarlo. Mia accetta in condivisione testo, immagini, file di testo e PDF.
- Attenzione: il testo condiviso finisce in un'altra app, con le sue regole sui dati.

## Modelli di ripiego, schermo acceso e ripresa automatica
- **Modelli di ripiego**: in Impostazioni c'è un elenco *in ordine* (provider + modello, con frecce ▲▼ e ✕). Se il modello scelto è occupato, ha raggiunto il limite o la connessione cade, Mia prova questi, nell'ordine, fino a 8. I modelli senza chiave vengono saltati. L'elenco è separato dai preferiti del cambio rapido: non si riempie da solo (la prima volta parte da una copia dei preferiti).
- **Schermo acceso mentre Mia lavora** (attivo di serie): su Android con il plugin `KeepAwake`, nel browser con la funzione standard del sistema; si rilascia a lavoro finito.
- **Ripresa automatica** (attiva di serie): se la connessione cade, dopo i 3 tentativi Mia riprende da sola (al ritorno in primo piano, quando torna la rete, o dopo pochi secondi) fino a 3 volte di seguito. Se l'app viene chiusa mentre lavora, all'apertura riprende un lavoro interrotto da meno di 15 minuti, **non** se l'hai fermato tu.
- Limiti: se Android sospende o chiude l'app, il lavoro si ferma comunque finché non torni nell'app; non c'è un servizio in background.

## Regole del progetto (file `MIA.md`)
Se nel repository selezionato c'è un file `MIA.md` (o, se manca, `AGENTS.md` o `CLAUDE.md`), Mia lo legge all'inizio del lavoro (prime 4000 caratteri) e lo aggiunge alle sue istruzioni. Serve per le regole di quel progetto, per esempio:

```
# Regole del progetto
- I mazzi sono 4 (en, es, fr, de), 1003 carte ciascuno: non cambiare i numeri.
- Quando sposti i dati copiali esattamente, senza correggere le traduzioni.
- Se cambi i file in data/ aggiorna anche sw.js.
- Test: il workflow «Test» deve passare prima della pull request.
```
Le regole del progetto non cambiano le protezioni dell'app (repository selezionato, branch di lavoro, conferme). Si legge il file dal branch principale; serve il token con accesso al repository.

**Lezioni approvate**: in Impostazioni → Modalità agente, il registro errori elenca gli errori degli strumenti. Su un errore ripetuto, «Approva lezione» salva la regola per il repository della chat corrente (o per tutti, se la chat non ha un repository): da quel momento Mia la segue nelle istruzioni dell'agente di quel repository. Succede solo se la approvi tu, mai da sola; le lezioni approvate si vedono e si cancellano nella stessa sezione. Il backup cifrato le conserva; la sincronizzazione delle chat no.

**Protezioni anti-errore**: le istruzioni dell'agente vietano di dichiarare «già a posto» senza aver riletto dopo la modifica, chiedono di elencare le conseguenze nascoste (permessi, icone, build, file generati) e di chiudere i lavori con le prove (file toccati, verifiche con esito, cosa resta non verificato). Se il repository usa Capacitor, nel prompt entra anche una checklist Android (permessi nel manifest anche con `android/` generato in build, icone/splash e template, niente chiavi di configurazione inventate). Workflow, `package.json`/lockfile, `capacitor.config.*`, manifest, icone/splash e file di firma sono «file delicati»: la conferma mostra un avviso con il motivo e, se il revisore automatico è attivo, la revisione parte sempre. A fine lavoro l'app controlla che ci sia stata una verifica dopo l'ultima modifica e che la risposta finale contenga le prove: se mancano, rimanda Mia a farle una volta e poi te lo segnala.
