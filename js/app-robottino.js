/* Modalità Robottino: personaggio a tutto schermo che ascolta, pensa e parla.
   Riusa i flussi esistenti senza duplicarli: listenOnce/readAloud/stopVoice da
   app-device.js e send() normale della chat corrente (domanda e risposta
   finiscono in chat come messaggi normali, con modello e chiavi già scelti).
   Le conferme degli strumenti restano quelle normali: il riquadro di conferma
   (z-index 20) compare sopra Robottino (z-index 15), così si risponde lì. */
(function (global) {
  'use strict';

  const POSE = {
    saluta: 'assets/robottino/saluta.svg',
    pronto: 'assets/robottino/bocca-chiusa.svg',
    boccaAperta: 'assets/robottino/bocca-aperta.svg',
    ascolta: 'assets/robottino/ascolta.svg',
    pensa: 'assets/robottino/pensa.svg',
    ops: 'assets/robottino/ops.svg',
    riposo: 'assets/robottino/riposo.svg'
  };
  const RIPOSO_MS = 90000; // inattività prima del riposo
  const STATUS = {
    saluto: 'Ciao!', pronto: 'Pronto', ascolto: 'Ti ascolto', pensiero: 'Sto pensando',
    parla: 'Sto parlando', ops: 'Ops', riposo: 'Riposo', chiuso: 'Pronto'
  };

  global.MiaAppRobottino = function (api) {
    const { $, toast, send, current, isBusy, isConfigured, listenOnce, readAloud, stopVoice, canUseMic, stopAll } = api;

    let open = false;
    let state = 'chiuso';
    let run = 0; // cresce a ogni Ferma/chiusura: i flussi vecchi si fermano da soli
    let mouthTimer = null;
    let greetTimer = null;
    let idleTimer = null;
    let lastAnswer = '';

    const el = () => $('#robottino');
    const img = () => $('#robottinoImg');
    const sub = () => $('#robottinoSub');

    function short(text, max) {
      const t = String(text || '').replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`[\]]/g, ' ').replace(/\s+/g, ' ').trim();
      return t.length > max ? t.slice(0, max - 1).trim() + '…' : t;
    }

    function stopMouth() {
      if (mouthTimer) clearInterval(mouthTimer);
      mouthTimer = null;
    }

    function armIdle() {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = null;
      if (!open) return;
      if (state === 'pronto' || state === 'ops') {
        idleTimer = setTimeout(() => { if (open && (state === 'pronto' || state === 'ops')) setState('riposo', 'Riposo un po’. Tocca per svegliarmi.'); }, RIPOSO_MS);
      }
    }

    function setState(next, subtitle) {
      state = next;
      const box = el();
      if (!box) return;
      box.dataset.state = next;
      const statusText = $('#robottinoStatusText');
      if (statusText) statusText.textContent = STATUS[next] || 'Pronto';
      stopMouth();
      if (next === 'parla') {
        let aperta = true;
        img().src = POSE.boccaAperta;
        img().dataset.pose = 'bocca-aperta';
        mouthTimer = setInterval(() => {
          aperta = !aperta;
          img().src = aperta ? POSE.boccaAperta : POSE.pronto;
          img().dataset.pose = aperta ? 'bocca-aperta' : 'pronto';
        }, 180);
      } else {
        const pose = { saluto: 'saluta', ascolto: 'ascolta', pensiero: 'pensa' }[next] || next;
        img().src = POSE[pose] || POSE.pronto;
        img().dataset.pose = pose;
      }
      if (subtitle != null) sub().textContent = subtitle;
      // Controlli come nell'anteprima: Ferma prende il posto di Parla durante
      // ascolto/pensiero/parla; gli altri restano visibili ma disattivati
      // mentre Robottino è occupato. Ripeti solo con una risposta da riascoltare.
      const busy = next === 'ascolto' || next === 'pensiero' || next === 'parla';
      $('#robottinoParla').hidden = busy;
      $('#robottinoFerma').hidden = !busy;
      $('#robottinoRipeti').hidden = !(next === 'pronto' && lastAnswer);
      const idle = next === 'pronto' || next === 'ops';
      $('#robottinoProvaVoce').disabled = !idle;
      $('#robottinoModeGioco').disabled = busy;
      $('#robottinoPensa').disabled = !idle;
      $('#robottinoSaluta').disabled = busy || next === 'saluto';
      $('#robottinoOps').disabled = busy;
      $('#robottinoRiposa').disabled = busy || next === 'riposo';
      $('#robottinoSaluta').classList.toggle('robottino-active', next === 'saluto');
      $('#robottinoOps').classList.toggle('robottino-active', next === 'ops');
      $('#robottinoRiposa').classList.toggle('robottino-active', next === 'riposo');
      armIdle();
    }

    function openMode() {
      if (open) return;
      open = true;
      Object.values(POSE).forEach((src) => { const i = new Image(); i.src = src; });
      el().hidden = false;
      setState('saluto', 'Ciao! Sono Robottino. Tocca Parla e chiedimi qualcosa.');
      greetTimer = setTimeout(() => {
        if (open && state === 'saluto') setState('pronto', 'Pronto. Tocca Parla e chiedimi qualcosa.');
      }, 2000);
    }

    function closeMode() {
      if (!open) return;
      closeTama();
      open = false;
      run++;
      stopMouth();
      if (greetTimer) clearTimeout(greetTimer);
      if (idleTimer) clearTimeout(idleTimer);
      stopVoice();
      el().hidden = true;
      state = 'chiuso';
      el().dataset.state = 'chiuso';
    }

    async function speakAnswer(text, myRun, remember = true) {
      if (remember) lastAnswer = text;
      setState('parla', short(text, 220));
      const ok = await readAloud(text);
      if (!open || myRun !== run) return;
      if (ok === false) {
        setState('ops', 'La voce non è disponibile su questo telefono. La risposta completa è nella chat.');
      } else {
        setState('pronto', 'Tocca Parla per chiedermi altro, o Chat per tornare alla conversazione.');
      }
    }

    async function talk() {
      if (!open || state === 'ascolto' || state === 'pensiero' || state === 'parla') return;
      if (isBusy()) {
        setState('ops', 'Sto già lavorando nella chat. Aspetta che finisca, poi riprova.');
        return;
      }
      if (!isConfigured()) {
        setState('ops', 'Prima configura il provider e il modello nelle Impostazioni della chat.');
        return;
      }
      if (!canUseMic()) {
        setState('ops', 'Il microfono non è disponibile su questo telefono. Puoi scrivermi nella chat.');
        return;
      }
      const myRun = ++run;
      setState('ascolto', 'Ti ascolto… parla pure.');
      let said = '';
      try {
        said = String((await listenOnce()) || '').trim();
      } catch (_) {
        said = '';
      }
      if (!open || myRun !== run) return;
      if (!said) {
        setState('ops', 'Non ho capito. Tocca Parla e riprova, oppure scrivimi nella chat.');
        return;
      }
      setState('pensiero', 'Hai detto: «' + short(said, 140) + '» — ci penso…');
      await send(said);
      if (!open || myRun !== run) return;
      const c = current();
      const last = c && c.messages[c.messages.length - 1];
      if (last && last.role === 'assistant' && last.content && !last.error) {
        await speakAnswer(last.content, myRun);
      } else if (last && last.error) {
        setState('ops', 'Ops, qualcosa è andato storto: ' + short(last.content || 'errore del modello', 160) + ' La chat ha i dettagli.');
      } else {
        setState('ops', 'Ops, non ho una risposta da leggere. Guarda la chat e riprova.');
      }
    }

    // Pulsanti come nell'anteprima approvata: prova voce, pensiero, saluto, ops.
    function provaVoce() {
      if (!open || state === 'parla') return;
      speakAnswer('Ciao! Sono Robottino, il personaggio di Mia. Tocca Parla e chiedimi qualcosa: ti ascolto, ci penso e ti rispondo a voce.', ++run, false);
    }

    function pensaDemo() {
      if (!open || state === 'pensiero') return;
      const myRun = ++run;
      setState('pensiero', 'Sto pensando…');
      setTimeout(() => {
        if (open && myRun === run && state === 'pensiero') {
          setState('pronto', 'Ecco fatto. Tocca Parla e chiedimi qualcosa di vero.');
        }
      }, 1800);
    }

    function salutaDemo() {
      if (!open) return;
      run++;
      setState('saluto', 'Ciao! Sono Robottino.');
      if (greetTimer) clearTimeout(greetTimer);
      greetTimer = setTimeout(() => {
        if (open && state === 'saluto') setState('pronto', 'Pronto. Tocca Parla e chiedimi qualcosa.');
      }, 2000);
    }

    function stop() {
      run++;
      stopVoice();
      if (state === 'pensiero' && isBusy()) stopAll();
      if (open) setState('pronto', 'Fermato. Tocca Parla quando vuoi.');
    }

    function makeStars() {
      const box = $('#robottinoStars');
      if (!box || box.childElementCount) return;
      let seed = 42;
      const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
      for (let i = 0; i < 36; i++) {
        const star = document.createElement('span');
        const size = 3 + Math.round(rnd() * 4);
        star.style.left = (rnd() * 98) + '%';
        star.style.top = (rnd() * 72) + '%';
        star.style.width = size + 'px';
        star.style.height = size + 'px';
        star.style.background = i % 2 ? '#e07b2a' : '#149aa6';
        star.style.animationDelay = (rnd() * 3.4) + 's';
        star.style.animationDuration = (2.6 + rnd() * 2.2) + 's';
        box.appendChild(star);
      }
    }

    /* ── Tamagotchi di Robottino ──────────────────────────────────────────
       Gioco gentile dentro la schermata Robottino: fame/felicità/energia,
       livello e stelle salvati in localStorage. Robottino non muore mai e
       le barre non scendono sotto 10; al rientro calano piano col tempo.
       Solo testo, nessuna voce e nessun modello: non disturba la chat. */
    const TAMA_KEY = 'mia-robottino-tamagotchi';
    const TAMA_MIN = 10;
    const TAMA_PHRASES = {
      benvenuto: ['Eccomi! Giochiamo un po’?', 'Ciao! Mi sei mancato.', 'Pronto a giocare con te!', 'Che bello vederti!'],
      fameBassa: ['Ho un po’ di fame… mi dai qualcosa?', 'La pancia fa rumore: bip bip!', 'Uno spuntino ci starebbe bene.'],
      stanco: ['Sono un po’ stanco… riposiamo?', 'Gli occhi mi si chiudono un po’.', 'Una pennichella e torno carico!'],
      triste: ['Mi fai una coccola?', 'Oggi ho bisogno di un abbraccio.', 'Giochiamo? Mi torna il sorriso.'],
      mangia: ['Gnam! Che buono, grazie!', 'Mmm… energia in arrivo!', 'Delizioso! Sei il migliore.', 'Bip! Pancia felice.'],
      sazio: ['Sono sazio, grazie! Non entra più niente.', 'Pancia piena: così sto benissimo.', 'Basta così, sono a posto!'],
      coccola: ['Eheh, che bello!', 'Mi piace tantissimo!', 'Cuore pieno di stelle!', 'Ancora una? Mi rende felice.'],
      dormi: ['Buonanotte… svegliami quando vuoi.', 'Zzz… ricarico le batterie.', 'Dormo un po’, resto qui con te.'],
      sveglia: ['Eccomi, ricaricato!', 'Che bella dormita!', 'Pronto a giocare di nuovo!'],
      gioco: ['Acchiappa le stelle! Toccale tutte!', 'Via! Quante stelle riesci a prendere?', 'Pronto? Le stelle scappano veloci!'],
      livello: ['Livello nuovo! Grazie a te cresco!', 'Urrà! Sono salito di livello!', 'Guarda come cresco con le tue cure!']
    };
    let tama = null; // stato caricato alla prima apertura
    let tamaSleeping = false;
    let tamaSleepTimer = null;
    let tamaGameTimer = null;
    let tamaStarTimer = null;
    let tamaPlaying = false;
    let tamaScore = 0;
    let tamaTimeLeft = 0;
    const tamaLastPhrase = {};

    function tamaClamp(v) { return Math.max(TAMA_MIN, Math.min(100, Math.round(v))); }
    function tamaXpNeed(level) { return 40 + level * 20; }

    function tamaLoad() {
      let s = null;
      try { s = JSON.parse(localStorage.getItem(TAMA_KEY) || 'null'); } catch (_) { s = null; }
      if (!s || typeof s !== 'object') {
        s = { fame: 75, felicita: 75, energia: 80, livello: 1, xp: 0, stelle: 0, aggiornato: Date.now() };
      }
      s.fame = tamaClamp(Number(s.fame) || 75);
      s.felicita = tamaClamp(Number(s.felicita) || 75);
      s.energia = tamaClamp(Number(s.energia) || 80);
      s.livello = Math.max(1, Math.floor(Number(s.livello) || 1));
      s.xp = Math.max(0, Math.floor(Number(s.xp) || 0));
      s.stelle = Math.max(0, Math.floor(Number(s.stelle) || 0));
      // Calo gentile col tempo trascorso: poche unità l'ora, tetto massimo,
      // mai sotto il minimo. Niente punizioni se si torna dopo giorni.
      const ore = Math.max(0, (Date.now() - (Number(s.aggiornato) || Date.now())) / 3600000);
      if (ore > 0.05) {
        s.fame = tamaClamp(s.fame - Math.min(35, ore * 4));
        s.felicita = tamaClamp(s.felicita - Math.min(30, ore * 3));
        s.energia = tamaClamp(s.energia - Math.min(25, ore * 2));
      }
      tama = s;
      tamaSave();
      return tama;
    }

    function tamaSave() {
      if (!tama) return;
      tama.aggiornato = Date.now();
      try { localStorage.setItem(TAMA_KEY, JSON.stringify(tama)); } catch (_) { /* memoria piena: il gioco continua senza salvare */ }
    }

    function tamaPhrase(kind) {
      const list = TAMA_PHRASES[kind] || TAMA_PHRASES.benvenuto;
      let i = Math.floor(Math.random() * list.length);
      if (list.length > 1 && list[i] === tamaLastPhrase[kind]) i = (i + 1) % list.length;
      tamaLastPhrase[kind] = list[i];
      return list[i];
    }

    function tamaRender(phrase, pose) {
      if (!tama) return;
      $('#tamaFame').style.width = tama.fame + '%';
      $('#tamaFelicita').style.width = tama.felicita + '%';
      $('#tamaEnergia').style.width = tama.energia + '%';
      $('#tamaFameNum').textContent = tama.fame;
      $('#tamaFelicitaNum').textContent = tama.felicita;
      $('#tamaEnergiaNum').textContent = tama.energia;
      $('#tamaLevel').textContent = 'Livello ' + tama.livello + ' · ★ ' + tama.stelle;
      const need = tamaXpNeed(tama.livello);
      $('#tamaXp').style.width = Math.min(100, Math.round(tama.xp / need * 100)) + '%';
      $('#tamaXpText').textContent = 'Esperienza ' + tama.xp + '/' + need;
      if (phrase != null) $('#tamaPhrase').textContent = phrase;
      if (pose) {
        const im = $('#tamaImg');
        im.src = POSE[pose] || POSE.pronto;
        im.dataset.pose = pose;
      }
      $('#tamaZzz').hidden = !tamaSleeping;
      $('#tamaSleepLabel').textContent = tamaSleeping ? 'Sveglia' : 'Riposa';
      const locked = tamaSleeping || tamaPlaying;
      $('#tamaFeed').disabled = locked;
      $('#tamaCuddle').disabled = locked;
      $('#tamaPlay').disabled = locked;
      $('#tamaSleep').disabled = tamaPlaying;
    }

    function tamaBounce() {
      const im = $('#tamaImg');
      im.classList.remove('tama-bounce');
      void im.offsetWidth; // riavvia l'animazione
      im.classList.add('tama-bounce');
    }

    function tamaBurst(symbol, color) {
      const box = $('#tamaBurst');
      for (let i = 0; i < 7; i++) {
        const s = document.createElement('span');
        s.textContent = symbol;
        s.style.left = (28 + Math.random() * 44) + '%';
        s.style.top = (38 + Math.random() * 22) + '%';
        s.style.fontSize = (18 + Math.random() * 16) + 'px';
        s.style.color = color;
        s.style.animationDelay = (Math.random() * 0.25) + 's';
        box.appendChild(s);
        setTimeout(() => s.remove(), 1500);
      }
    }

    // Esperienza e livello: al passaggio, festa con posa saluta.
    function tamaGainXp(amount) {
      tama.xp += amount;
      let leveled = false;
      while (tama.xp >= tamaXpNeed(tama.livello)) {
        tama.xp -= tamaXpNeed(tama.livello);
        tama.livello++;
        leveled = true;
      }
      return leveled;
    }

    function tamaReact(phrase, pose, symbol, color) {
      tamaSave();
      tamaRender(phrase, pose);
      tamaBounce();
      if (symbol) tamaBurst(symbol, color);
    }

    function tamaFeed() {
      if (!tama || tamaSleeping || tamaPlaying) return;
      if (tama.fame >= 95) { tamaReact(tamaPhrase('sazio'), 'pronto'); return; }
      tama.fame = tamaClamp(tama.fame + 25);
      tama.felicita = tamaClamp(tama.felicita + 5);
      const leveled = tamaGainXp(4);
      tamaReact(leveled ? tamaPhrase('livello') : tamaPhrase('mangia'), leveled ? 'saluta' : 'boccaAperta', '★', '#e07b2a');
    }

    function tamaCuddle() {
      if (!tama || tamaSleeping || tamaPlaying) return;
      tama.felicita = tamaClamp(tama.felicita + 12);
      const leveled = tamaGainXp(3);
      tamaReact(leveled ? tamaPhrase('livello') : tamaPhrase('coccola'), 'saluta', '♥', '#d9536f');
    }

    function tamaToggleSleep() {
      if (!tama || tamaPlaying) return;
      if (tamaSleeping) {
        tamaSleeping = false;
        if (tamaSleepTimer) clearInterval(tamaSleepTimer);
        tamaSleepTimer = null;
        tamaReact(tamaPhrase('sveglia'), 'saluta', '★', '#149aa6');
        return;
      }
      tamaSleeping = true;
      tamaReact(tamaPhrase('dormi'), 'riposo');
      // L'energia sale piano mentre dorme; si sveglia col pulsante.
      tamaSleepTimer = setInterval(() => {
        if (!tamaSleeping) return;
        tama.energia = tamaClamp(tama.energia + 2);
        tamaSave();
        tamaRender();
      }, 2000);
    }

    function tamaPlaceStar() {
      const star = $('#tamaStar');
      const arena = $('#tamaGame');
      const maxX = Math.max(0, arena.clientWidth - 76);
      const maxY = Math.max(56, arena.clientHeight - 84);
      star.style.left = Math.round(4 + Math.random() * maxX) + 'px';
      star.style.top = Math.round(52 + Math.random() * Math.max(0, maxY - 52)) + 'px';
      // Riavvia l'animazione di comparsa a ogni nuova posizione.
      star.style.animation = 'none';
      void star.offsetWidth;
      star.style.animation = '';
      if (tamaStarTimer) clearTimeout(tamaStarTimer);
      tamaStarTimer = setTimeout(() => { if (tamaPlaying) tamaPlaceStar(); }, 1100);
    }

    function tamaStartGame() {
      if (!tama || tamaSleeping || tamaPlaying) return;
      tamaPlaying = true;
      tamaScore = 0;
      tamaTimeLeft = 20;
      $('#tamaGame').hidden = false;
      $('#tamaGameEnd').hidden = true;
      $('#tamaStar').hidden = false;
      $('#tamaScore').textContent = '★ 0';
      $('#tamaTime').textContent = tamaTimeLeft + ' s';
      tamaRender(tamaPhrase('gioco'), 'pensa');
      tamaPlaceStar();
      tamaGameTimer = setInterval(() => {
        tamaTimeLeft--;
        $('#tamaTime').textContent = Math.max(0, tamaTimeLeft) + ' s';
        if (tamaTimeLeft <= 0) tamaEndGame();
      }, 1000);
    }

    function tamaCatchStar() {
      if (!tamaPlaying) return;
      tamaScore++;
      $('#tamaScore').textContent = '★ ' + tamaScore;
      tamaPlaceStar();
    }

    function tamaStopGameTimers() {
      if (tamaGameTimer) clearInterval(tamaGameTimer);
      if (tamaStarTimer) clearTimeout(tamaStarTimer);
      tamaGameTimer = null;
      tamaStarTimer = null;
    }

    function tamaEndGame() {
      if (!tamaPlaying) return;
      tamaPlaying = false;
      tamaStopGameTimers();
      $('#tamaStar').hidden = true;
      tama.stelle += tamaScore;
      tama.felicita = tamaClamp(tama.felicita + Math.min(20, 5 + tamaScore));
      tama.energia = tamaClamp(tama.energia - 8);
      const leveled = tamaGainXp(tamaScore * 2 + 2);
      tamaSave();
      $('#tamaGameResult').textContent = tamaScore > 0
        ? 'Hai preso ' + tamaScore + (tamaScore === 1 ? ' stella' : ' stelle') + '! Robottino è felicissimo.'
        : 'Nessuna stella stavolta: riprova, ce la fai!';
      $('#tamaGameEnd').hidden = false;
      tamaRender(leveled ? tamaPhrase('livello') : 'Che bel gioco! Giochiamo ancora?', leveled ? 'saluta' : 'saluta');
      tamaBounce();
      if (tamaScore > 0) tamaBurst('★', '#e0a02a');
    }

    function tamaCloseGame() {
      tamaStopGameTimers();
      tamaPlaying = false;
      $('#tamaGame').hidden = true;
      tamaRender();
    }

    function openTama() {
      if (!open || state === 'ascolto' || state === 'pensiero' || state === 'parla') return;
      tamaLoad();
      $('#tamaPanel').hidden = false;
      tamaModeUi(true);
      let phrase = tamaPhrase('benvenuto');
      let pose = 'saluta';
      if (tama.fame <= 30) { phrase = tamaPhrase('fameBassa'); pose = 'pronto'; }
      else if (tama.energia <= 30) { phrase = tamaPhrase('stanco'); pose = 'riposo'; }
      else if (tama.felicita <= 30) { phrase = tamaPhrase('triste'); pose = 'pronto'; }
      tamaRender(phrase, pose);
      tamaBounce();
      $('#tamaClose').focus();
    }

    function closeTama() {
      const panel = $('#tamaPanel');
      if (!panel || panel.hidden) return;
      tamaCloseGame();
      if (tamaSleepTimer) clearInterval(tamaSleepTimer);
      tamaSleepTimer = null;
      tamaSleeping = false;
      tamaSave();
      panel.hidden = true;
      tamaModeUi(false);
    }

    // Selettore Normale/Gioco: la pillola attiva segue la modalità aperta,
    // in entrambe le schermate. Passare di modalità non tocca né lo stato
    // Tamagotchi salvato né la conversazione.
    function tamaModeUi(gioco) {
      document.querySelectorAll('[data-tama-mode]').forEach((btn) => {
        const active = (btn.dataset.tamaMode === 'gioco') === gioco;
        btn.classList.toggle('robottino-mode-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }

    function bind() {
      const openBtn = $('#robottinoBtn');
      if (!openBtn || !el()) return;
      makeStars();
      openBtn.addEventListener('click', openMode);
      $('#robottinoChat').addEventListener('click', closeMode);
      $('#robottinoParla').addEventListener('click', talk);
      $('#robottinoFerma').addEventListener('click', stop);
      $('#robottinoRipeti').addEventListener('click', () => { if (lastAnswer) speakAnswer(lastAnswer, ++run); });
      $('#robottinoRiposa').addEventListener('click', () => setState('riposo', 'Riposo un po’. Tocca per svegliarmi.'));
      $('#robottinoProvaVoce').addEventListener('click', provaVoce);
      $('#robottinoPensa').addEventListener('click', pensaDemo);
      $('#robottinoSaluta').addEventListener('click', salutaDemo);
      $('#robottinoOps').addEventListener('click', () => setState('ops', 'Ops! Qualcosa è andato storto… ma è solo una prova. Tocca Parla per riprovare.'));
      document.querySelectorAll('[data-tama-mode]').forEach((btn) => {
        btn.addEventListener('click', () => { if (btn.dataset.tamaMode === 'gioco') openTama(); else closeTama(); });
      });
      $('#tamaClose').addEventListener('click', closeTama);
      $('#tamaFeed').addEventListener('click', tamaFeed);
      $('#tamaCuddle').addEventListener('click', tamaCuddle);
      $('#tamaPlay').addEventListener('click', tamaStartGame);
      $('#tamaSleep').addEventListener('click', tamaToggleSleep);
      $('#tamaStar').addEventListener('click', tamaCatchStar);
      $('#tamaReplay').addEventListener('click', () => { $('#tamaGame').hidden = true; tamaStartGame(); });
      $('#tamaGameClose').addEventListener('click', tamaCloseGame);
      $('#tamaImg').addEventListener('click', () => { if (tamaSleeping) tamaToggleSleep(); });
      el().addEventListener('click', (e) => {
        if (state === 'riposo' && !e.target.closest('button')) {
          setState('saluto', 'Eccomi! Tocca Parla e chiedimi qualcosa.');
          greetTimer = setTimeout(() => { if (open && state === 'saluto') setState('pronto', 'Pronto. Tocca Parla e chiedimi qualcosa.'); }, 1500);
        }
      });
    }

    bind();
    return { open: openMode, close: closeMode, isOpen: () => open };
  };
})(window);
