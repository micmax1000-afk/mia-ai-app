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
