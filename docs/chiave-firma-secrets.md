# Proposta: chiave di firma nuova nei GitHub Secrets

Stato: **proposta, niente è stato cambiato.** La firma attuale resta
`resources/signing/miaai-debug.keystore` finché il proprietario non dà l'OK.

## Perché

Il repository è pubblico e il keystore attuale è dentro il repo, con password
nota (`android`, scritta nel README). Chiunque può scaricarlo e firmare un APK
con la stessa firma di Mia: Android lo accetterebbe come aggiornamento
dell'app installata. La vecchia chiave resta comunque nella cronologia git
anche rimuovendo il file: va considerata compromessa per sempre, quindi
l'unica correzione vera è una chiave nuova mai pubblicata.

## Piano (solo dopo OK esplicito)

1. **Backup prima di tutto.** In Mia: backup completo cifrato (chat,
   impostazioni, chiavi API e token). I modelli offline scaricati e lo stato
   Tamagotchi non sono nel backup: andranno riscaricati / ripartono da zero.
2. **Generare la chiave nuova fuori dal repo** (sul computer del proprietario
   o in un ambiente fidato), con password forte e alias dedicato, validità
   lunga (es. 30 anni). Mai committarla, mai incollarla in chat.
3. **Metterla nei GitHub Secrets** del repository:
   - `MIA_KEYSTORE_BASE64`: il file keystore codificato in base64;
   - `MIA_KEYSTORE_PASSWORD`, `MIA_KEY_ALIAS`, `MIA_KEY_PASSWORD`.
   I secret non sono leggibili dai log e non finiscono nel repo. Nota: chi ha
   accesso in scrittura al repo può far eseguire workflow che usano i secret,
   quindi l'account GitHub va protetto (password forte + 2FA).
4. **Workflow**: sostituire la copia del keystore del repo con la decodifica
   del secret in un file temporaneo del runner, e far puntare la
   `signingConfig` esplicita (oggi in `scripts/patch-android-manifest.py`) a
   quel file tramite variabile d'ambiente. Stampare nei log solo l'impronta
   pubblica SHA-256 del certificato, per verificare che la firma è quella
   attesa a ogni build.
5. **Prima build con la nuova chiave**: annotare la nuova impronta SHA-256
   del certificato in README/CLAUDE (l'impronta è pubblica, non è un segreto).
6. **Reinstallazione una volta sola sul telefono**: con firma diversa Android
   rifiuta l'aggiornamento sopra («pacchetto in conflitto»). Quindi:
   disinstallare Mia, installare l'APK con la nuova firma, ripristinare il
   backup cifrato, riscaricare i modelli offline. Da quel momento gli
   aggiornamenti automatici riprendono, perché l'updater verifica che la
   firma della nuova versione sia la stessa di quella installata: release
   firmate con la vecchia chiave verranno rifiutate dall'updater, com'è giusto.
7. **Pulizia**: rimuovere `resources/signing/miaai-debug.keystore` dal repo e
   aggiornare README/CLAUDE. La cronologia git continua a contenere la vecchia
   chiave: non serve riscrivere la storia (romperebbe branch e riferimenti),
   perché dopo il cambio quella chiave non firma più nulla di installato.
8. **Copia di sicurezza della nuova chiave**: conservare keystore e password
   in un posto sicuro fuori da GitHub (gestore password / disco cifrato).
   Se si perde, si ripete la reinstallazione con un'altra chiave nuova.

## Cosa non cambia

- Nome interno dell'app (`it.privato.miaai`), versione e updater restano.
- Nessun costo: GitHub Secrets è gratuito.
- Fino all'OK del proprietario, build e aggiornamenti continuano con la
  chiave attuale.
