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
      stopMouth();
      if (next === 'parla') {
        let aperta = true;
        img().src = POSE.boccaAperta;
        mouthTimer = setInterval(() => {
          aperta = !aperta;
          img().src = aperta ? POSE.boccaAperta : POSE.pronto;
        }, 180);
      } else {
        const pose = { saluto: 'saluta', ascolto: 'ascolta', pensiero: 'pensa' }[next] || next;
        img().src = POSE[pose] || POSE.pronto;
      }
      if (subtitle != null) sub().textContent = subtitle;
      $('#robottinoParla').hidden = !(next === 'pronto' || next === 'ops' || next === 'riposo');
      $('#robottinoFerma').hidden = !(next === 'ascolto' || next === 'pensiero' || next === 'parla');
      $('#robottinoRipeti').hidden = !(next === 'pronto' && lastAnswer);
      $('#robottinoRiposa').hidden = next !== 'pronto';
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

    async function speakAnswer(text, myRun) {
      lastAnswer = text;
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

    function stop() {
      run++;
      stopVoice();
      if (state === 'pensiero' && isBusy()) stopAll();
      if (open) setState('pronto', 'Fermato. Tocca Parla quando vuoi.');
    }

    function bind() {
      const openBtn = $('#robottinoBtn');
      if (!openBtn || !el()) return;
      openBtn.addEventListener('click', openMode);
      $('#robottinoChat').addEventListener('click', closeMode);
      $('#robottinoParla').addEventListener('click', talk);
      $('#robottinoFerma').addEventListener('click', stop);
      $('#robottinoRipeti').addEventListener('click', () => { if (lastAnswer) speakAnswer(lastAnswer, ++run); });
      $('#robottinoRiposa').addEventListener('click', () => setState('riposo', 'Riposo un po’. Tocca per svegliarmi.'));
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
