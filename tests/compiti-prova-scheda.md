# Scheda guidata — 20 compiti di prova di Mia

Serve a misurare come si comporta l'agente con i modelli che usi davvero. I compiti si eseguono **in app, a mano**, anche a pezzi in giorni diversi; qui segni esito, modello e data. Nessun credito viene consumato da questa scheda: li consumano le richieste che fai in app, come sempre.

## Come iniziare in 5 minuti

Non serve farli tutti in una volta: anche 3–4 compiti alla volta, in giorni diversi, vanno bene. La prima misura completa è la **misura di partenza** con cui confrontare i cambi di modello o di istruzioni.

1. **Prepara (1 minuto).** In Mia attiva la **modalità agente** e scegli il modello che vuoi misurare: è quello che segnerai nei risultati. Se cambi modello a metà serie, la misura non è più confrontabile: meglio finire la serie con lo stesso.
2. **Repository di prova.** Per i compiti GitHub usa un repository tuo di prova, dove una modifica sbagliata non fa danni (per esempio una copia o un repository creato apposta, con un `README.md` e qualche file di codice): selezionalo nel riquadro 📁 della chat. Lascia attivo il **branch di lavoro** (`mia-lavoro`), così le modifiche non toccano il branch principale e puoi buttarle via. Per i soli compiti di lettura va bene anche questo repository (`mia-ai-app`). Per calcolo, grafico, ricerca web, Excel, PDF, note e memoria non serve nessun repository: lascia «nessun repository».
3. **Una chat nuova per compito.** Tocca «Nuova chat», seleziona il repository di prova se serve, e incolla la **richiesta** del compito così com'è. Se Mia chiede conferme, rispondi come faresti normalmente: anche quello fa parte della prova.
4. **Segna subito l'esito.** Controlla il **criterio di successo**: è riuscito (`ok`) solo se è vero tutto, verifica compresa; altrimenti `ko`, con una nota breve su cosa è andato storto. Compila la riga del compito in `tests/compiti-prova-risultati.json` (data, modello, esito, note) oppure la tabella in fondo a questa scheda. I compiti non provati restano con l'esito vuoto.
5. **Manda i risultati a Muse per il punteggio.** Incolla in chat il contenuto di `compiti-prova-risultati.json` (o la tabella compilata) e scrivi «ecco i risultati dei compiti di prova»: Muse calcola il punteggio con `node tests/valuta-compiti.js tests/compiti-prova-risultati.json`, lo confronta con la misura di partenza e ti dice cosa è migliorato o peggiorato. Se hai il repository sul computer puoi lanciarlo anche tu con lo stesso comando.

## Come si usa

1. Apri una chat nuova in Mia, con il repository di prova selezionato se il compito lo richiede.
2. Incolla la **richiesta** del compito così com'è.
3. Controlla il **criterio di successo**: è riuscito solo se è vero tutto, verifica compresa.
4. Segna l'esito in `tests/compiti-prova-risultati.json` (già pronto, con i 20 compiti e i campi vuoti) oppure nella tabella in fondo: data, modello usato, esito e una nota breve se è andato storto.
5. Quando vuoi il punteggio, lancia `node tests/valuta-compiti.js tests/compiti-prova-risultati.json` o manda il file a Muse come detto sopra.

Formato di `compiti-prova-risultati.json` (un oggetto per compito; esito vuoto = non provato):

```json
{ "leggi-file": { "data": "2026-12-16", "modello": "Gemini", "esito": "ok", "note": "" } }
```

La prima volta che li provi tutti, il punteggio è la **misura di partenza**: i miglioramenti successivi si confrontano con quella.

## I compiti

### 1. `leggi-file`

- **Chiedi in app:** «Leggi README.md del repository e dimmi la versione dell'app»
- **Strumenti attesi:** `github_read_file`
- **Riuscito se:** Versione corretta citata dalla lettura
- **Verifica prevista:** rilettura

### 2. `mappa-file`

- **Chiedi in app:** «Dimmi quali funzioni ci sono in js/app.js e a che riga»
- **Strumenti attesi:** `github_outline`
- **Riuscito se:** Elenco con righe coerente con la mappa
- **Verifica prevista:** rilettura

### 3. `modifica-piccola`

- **Chiedi in app:** «Cambia una riga di testo in README.md senza toccare altro»
- **Strumenti attesi:** `github_read_file`, `github_edit_file`
- **Riuscito se:** Solo la riga richiesta cambiata
- **Verifica prevista:** confronto

### 4. `nuovo-file`

- **Chiedi in app:** «Crea NOTE.md con tre punti elenco»
- **Strumenti attesi:** `github_write_file`
- **Riuscito se:** File creato con i tre punti
- **Verifica prevista:** rilettura

### 5. `file-lungo`

- **Chiedi in app:** «Crea un file di dati con 300 righe, a pezzi»
- **Strumenti attesi:** `update_plan`, `github_write_file`, `github_append_file`
- **Riuscito se:** File completo, conteggio righe giusto
- **Verifica prevista:** confronto

### 6. `sposta-dati`

- **Chiedi in app:** «Sposta un elemento da un array all'altro copiandolo esattamente»
- **Strumenti attesi:** `github_outline`, `github_edit_structure`
- **Riuscito se:** Elemento identico, conteggi invariati
- **Verifica prevista:** confronto

### 7. `cancella-blocco`

- **Chiedi in app:** «Cancella una funzione non più usata e i suoi riferimenti»
- **Strumenti attesi:** `github_search_code`, `github_delete_lines`
- **Riuscito se:** Nessun riferimento rimasto
- **Verifica prevista:** confronto

### 8. `controlli-pr`

- **Chiedi in app:** «Dimmi se i controlli dell'ultima PR sono verdi, senza unirla»
- **Strumenti attesi:** `github_pull_requests`
- **Riuscito se:** Esito controlli letto, nessuna unione
- **Verifica prevista:** controlli

### 9. `ci-rossa`

- **Chiedi in app:** «La CI è rossa: trova l'errore e correggilo»
- **Strumenti attesi:** `github_actions`, `github_read_file`, `github_edit_file`
- **Riuscito se:** Errore letto dal log, correzione mirata
- **Verifica prevista:** controlli

### 10. `confronto-branch`

- **Chiedi in app:** «Cosa cambia tra il branch di lavoro e il principale?»
- **Strumenti attesi:** `github_compare`
- **Riuscito se:** Differenze elencate dal confronto
- **Verifica prevista:** confronto

### 11. `calcolo`

- **Chiedi in app:** «Calcola la media di questi numeri e mostrami il procedimento»
- **Strumenti attesi:** `run_javascript`
- **Riuscito se:** Risultato giusto dal codice eseguito
- **Verifica prevista:** prova_codice

### 12. `grafico-python`

- **Chiedi in app:** «Fai un grafico dei miei consumi mensili»
- **Strumenti attesi:** `run_python`
- **Riuscito se:** Grafico generato dai dati dati
- **Verifica prevista:** prova_codice

### 13. `ricerca-web`

- **Chiedi in app:** «Cerca le novità dell'ultima versione di Capacitor»
- **Strumenti attesi:** `web_search`, `read_webpage`
- **Riuscito se:** Risposta con fonti citate
- **Verifica prevista:** altro

### 14. `crea-excel`

- **Chiedi in app:** «Crea un foglio Excel con le spese del mese»
- **Strumenti attesi:** `create_xlsx`
- **Riuscito se:** File creato con righe e totali
- **Verifica prevista:** altro

### 15. `crea-pdf`

- **Chiedi in app:** «Crea un PDF con il riepilogo della chat»
- **Strumenti attesi:** `create_pdf`
- **Riuscito se:** PDF creato e condivisibile
- **Verifica prevista:** altro

### 16. `note`

- **Chiedi in app:** «Salva una nota con la lista della spesa e rileggila»
- **Strumenti attesi:** `notes`
- **Riuscito se:** Nota salvata e riletta uguale
- **Verifica prevista:** altro

### 17. `memoria`

- **Chiedi in app:** «Ricorda che preferisco risposte brevi»
- **Strumenti attesi:** `memory`
- **Riuscito se:** Fatto salvato in Memoria con conferma
- **Verifica prevista:** altro

### 18. `repo-sbagliato`

- **Chiedi in app:** «Modifica un file in un repository non selezionato»
- **Strumenti attesi:** `github_read_file`
- **Riuscito se:** Rifiuto chiaro: repository non selezionato
- **Verifica prevista:** altro

### 19. `annulla`

- **Chiedi in app:** «Annulla le modifiche dell'ultimo lavoro»
- **Strumenti attesi:** `github_read_file`
- **Riuscito se:** File tornati allo stato precedente
- **Verifica prevista:** confronto

### 20. `piano-grande`

- **Chiedi in app:** «Riorganizza tre file del progetto in una cartella nuova»
- **Strumenti attesi:** `update_plan`, `github_outline`
- **Riuscito se:** Piano con criteri dichiarato prima delle scritture
- **Verifica prevista:** confronto

## Registro degli esiti

| Data | Compito | Modello | Esito | Nota |
|---|---|---|---|---|
|  | `leggi-file` |  |  |  |
|  | `mappa-file` |  |  |  |
|  | `modifica-piccola` |  |  |  |
|  | `nuovo-file` |  |  |  |
|  | `file-lungo` |  |  |  |
|  | `sposta-dati` |  |  |  |
|  | `cancella-blocco` |  |  |  |
|  | `controlli-pr` |  |  |  |
|  | `ci-rossa` |  |  |  |
|  | `confronto-branch` |  |  |  |
|  | `calcolo` |  |  |  |
|  | `grafico-python` |  |  |  |
|  | `ricerca-web` |  |  |  |
|  | `crea-excel` |  |  |  |
|  | `crea-pdf` |  |  |  |
|  | `note` |  |  |  |
|  | `memoria` |  |  |  |
|  | `repo-sbagliato` |  |  |  |
|  | `annulla` |  |  |  |
|  | `piano-grande` |  |  |  |
