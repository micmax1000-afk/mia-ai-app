/* Mia AI — voce e dispositivo: microfono, lettura ad alta voce, comandi
 * «Disegna…» e «modifica il file…», fotocamera, condivisioni da altre app,
 * plugin nativi Capacitor.
 * Estratto da app.js (piano moduli, Fase 2): era l'ultima sezione del file e
 * il codice è spostato tale e quale, tranne lo stato mutabile condiviso reso
 * esplicito (api.isBusy/getReviewCtx/getToolCtl/setToolCtl, 4 righe).
 * app.js lo chiama nel punto in cui stava la sezione, prima di init(). */
(function (global) {
  'use strict';

  global.MiaAppDevice = function (api) {
    const { $,P,Tools,Files,GH,settings,toast,current,ensureConversation,persistConvs,setBusy,renderMessages,renderConvList,addFiles,autoGrow,abortError,askConfirm,chatConfig,isConfigured,modelLabel,openSettings,send,setOpinion,toolContext,uid,addStreamBubble } = api;

  // ─── Voce: microfono e lettura ────────────────────────────
  let recognition = null;
  let isListening = false;
  let speaking = false;
  let currentUtterance = null;
  let speakResolve = null; // sblocca speakWeb se la lettura viene fermata da fuori (Robottino)
  const nativePlugins = {};

  function isNative() {
    const C = window.Capacitor;
    if (!C) return !!window.androidBridge;
    if (typeof C.nativePromise === 'function') return true;
    if (typeof C.isNativePlatform === 'function') {
      try {
        if (C.isNativePlatform()) return true;
      } catch (_) {}
    }
    return !!window.androidBridge;
  }

  function nativePlugin(name) {
    const C = window.Capacitor;
    if (C && C.Plugins && C.Plugins[name]) return C.Plugins[name];
    if (C && typeof C.nativePromise === 'function') {
      if (!nativePlugins[name]) {
        nativePlugins[name] = new Proxy(
          {},
          {
            get(_target, method) {
              if (method === 'then') return undefined;
              return (options) => C.nativePromise(name, String(method), options || {});
            }
          }
        );
      }
      return nativePlugins[name];
    }
    if (!isNative() || !C || typeof C.registerPlugin !== 'function') return null;
    if (!Object.prototype.hasOwnProperty.call(nativePlugins, name)) {
      try {
        nativePlugins[name] = C.registerPlugin(name);
      } catch (_) {
        nativePlugins[name] = null;
      }
    }
    return nativePlugins[name];
  }

  async function openAppSettings() {
    const S = nativePlugin('NativeSettings');
    if (!S) return;
    try {
      if (S.openAndroid) await S.openAndroid({ option: 'application_details' });
      else if (S.open) await S.open({ optionAndroid: 'application_details', optionIOS: 'app' });
    } catch (_) {}
  }

  function canUseMic() {
    return !!nativePlugin('SpeechRecognition') || 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window;
  }

  function plainSpeech(text) {
    return String(text || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[#>*_`[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 3500);
  }

  function initSpeechRecognition() {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) return false;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = 'it-IT';
    recognition.onstart = function () {
      isListening = true;
      $('#micBtn').classList.add('listening');
      toast('Ascoltando…');
    };
    recognition.onend = function () {
      isListening = false;
      $('#micBtn').classList.remove('listening');
    };
    recognition.onresult = function (event) {
      const transcript = event.results[0][0].transcript;
      const input = $('#input');
      input.value = ((input.value || '').trim() + ' ' + transcript).trim();
      input.focus();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    recognition.onerror = function (event) {
      isListening = false;
      $('#micBtn').classList.remove('listening');
      if (event.error === 'not-allowed') {
        toast('Microfono bloccato. Attivalo nelle autorizzazioni di Mia AI.');
        openAppSettings();
      }
      else if (event.error === 'service-not-allowed' || event.error === 'language-not-supported') {
        toast('Manca il riconoscimento vocale di Google');
      } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
        toast('Errore microfono: ' + event.error);
      }
    };
    return true;
  }

  function micError(e) {
    const msg = String((e && (e.message || e.errorMessage)) || '');
    if (!msg || msg === '0' || /cancel|No speech|No match/i.test(msg)) return '';
    if (/permission/i.test(msg)) return 'Consenti il microfono nelle autorizzazioni di Mia AI';
    if (/not implemented|not available|unavailable/i.test(msg)) return 'Installa o aggiorna l’app Google, serve per il microfono';
    if (/network/i.test(msg)) return 'Il microfono ha bisogno di internet';
    return 'Microfono: ' + msg.slice(0, 80);
  }

  async function hear() {
    const SR = nativePlugin('SpeechRecognition');
    if (!SR) return null;
    try {
      await SR.requestPermissions();
    } catch (_) {}
    toast('Parla adesso');
    try {
      const result = await SR.start({
        language: 'it-IT',
        maxResults: 3,
        partialResults: false,
        popup: false
      });
      return (result && result.matches && result.matches[0]) || '';
    } catch (e) {
      try {
        const result = await SR.start({
          language: 'it-IT',
          maxResults: 3,
          prompt: 'Parla in italiano',
          partialResults: false,
          popup: true
        });
        return (result && result.matches && result.matches[0]) || '';
      } catch (e2) {
        const nice = micError(e2) || micError(e);
        if (nice) {
          toast(nice);
          if (/autorizzazioni/i.test(nice)) openAppSettings();
        }
        return '';
      }
    }
  }

  async function toggleMicrophone() {
    const SR = nativePlugin('SpeechRecognition');
    if (SR) {
      if (isListening) {
        isListening = false;
        $('#micBtn').classList.remove('listening');
        try {
          await SR.stop();
        } catch (_) {}
        return;
      }
      isListening = true;
      $('#micBtn').classList.add('listening');
      const said = await hear();
      isListening = false;
      $('#micBtn').classList.remove('listening');
      if (said) {
        const input = $('#input');
        input.value = ((input.value || '').trim() + ' ' + said).trim();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return;
    }

    if (!recognition && !initSpeechRecognition()) {
      toast('Microfono non supportato su questo telefono');
      return;
    }
    if (isListening) recognition.stop();
    else {
      try {
        recognition.start();
      } catch (_) {
        toast('Impossibile avviare il microfono');
      }
    }
  }

  function isImageAsk(text) {
    return /\b(disegna|genera(?:mi)? un['’ ]?immagine|crea un['’ ]?immagine|fammi un['’ ]?immagine)\b/i.test(text);
  }

  function editCommand(text) {
    const m = String(text || '').match(/modifica(?:\s+il)?\s+file\s+(\S+)\s*[:\-–]\s*([\s\S]+)/i);
    if (!m) return null;
    return { path: m[1], ask: m[2].trim() };
  }

  /**
   * «Disegna…»: il modello riscrive la richiesta in una descrizione inglese dettagliata, poi si usa lo stesso generatore
   * dell'agente (Automatica: NVIDIA, Gemini, Pollinations) e l'immagine viene salvata come file con Condividi/Salva.
   */
  async function runImage(text) {
    const raw =
      text.replace(/^(per favore\s+)?(disegna|genera(?:mi)? un['’ ]?immagine(?: di)?|crea un['’ ]?immagine(?: di)?|fammi un['’ ]?immagine(?: di)?)\s*/i, '').trim() ||
      text;
    const c = ensureConversation(text);
    c.messages.push({ role: 'user', content: text });
    c.updated = Date.now();
    persistConvs();
    setBusy(true);
    renderMessages();
    addStreamBubble();
    const ctl = api.setToolCtl(new AbortController());
    try {
      let prompt = raw;
      try {
        const cfg = Object.assign({}, chatConfig(), {
          systemPrompt:
            'You write prompts for an AI image generator. Rewrite the user\'s request as one detailed English image prompt (subject, style, lighting, composition), 25 to 60 words. Reply with the prompt only: no quotes, no comments.'
        });
        const out = await Promise.race([
          P.chat(cfg, [{ role: 'user', content: raw }]),
          new Promise((_, rej) =>
            setTimeout(() => {
              P.abort();
              rej(new Error('timeout'));
            }, 20000)
          )
        ]);
        const t = String(out || '').trim().replace(/^["'`]+|["'`]+$/g, '').slice(0, 900);
        if (t.length >= 8) prompt = t; // se il modello non risponde, si usa il testo originale
      } catch (_) {}
      if (ctl.signal.aborted) throw abortError();
      const slug = raw.toLowerCase().replace(/[^a-z0-9àèéìòù]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'immagine';
      const aspect = /orizzontal|panoram|paesagg|16\s*:\s*9|\bwide\b/i.test(raw) ? 'landscape' : /verticale|ritratto|9\s*:\s*16|locandina|\bposter\b/i.test(raw) ? 'portrait' : 'square';
      const res = await Tools.run('generate_image', { prompt, filename: slug, aspect }, Object.assign(toolContext(ctl.signal), { allowLink: true }));
      const who = ((/(?:Creata con|ho usato) ([^.]+)\./.exec(res.text) || [])[1] || 'AI').trim();
      const msg = { role: 'assistant', content: 'Descrizione usata: ' + prompt, model: 'Immagine · ' + who };
      if (res.imageUrl) msg.imageUrl = res.imageUrl;
      const metas = [];
      for (const f of res.files || []) {
        const id = uid();
        try {
          await Files.put(id, f.blob);
          metas.push({ id, name: f.name, mime: f.mime, size: f.blob.size });
        } catch (_) {}
      }
      if (metas.length) msg.files = metas;
      c.messages.push(msg);
    } catch (e) {
      if (e && e.name === 'AbortError') c.messages.push({ role: 'assistant', content: '_(interrotto)_', model: 'Immagine' });
      else c.messages.push({ role: 'assistant', content: '⚠️ ' + ((e && e.message) || 'Immagine non riuscita'), error: true });
    } finally {
      if (api.getToolCtl() === ctl) api.setToolCtl(null);
      c.updated = Date.now();
      persistConvs();
      setBusy(false);
      renderMessages();
      renderConvList();
    }
  }

  async function runFileEdit(path, ask, originalText) {
    if (!settings.githubToken || !settings.githubRepo || settings.githubRepo.indexOf('/') < 1) {
      toast('In Impostazioni scegli il token e il repository');
      openSettings();
      return;
    }
    const slash = settings.githubRepo.indexOf('/');
    const owner = settings.githubRepo.slice(0, slash);
    const repo = settings.githubRepo.slice(slash + 1);
    toast('Leggo ' + path + '…');
    let file;
    try {
      file = await GH.getFile(settings.githubToken, owner, repo, path);
    } catch (e) {
      toast(e.message || 'File non trovato');
      return;
    }
    if (!file || file.type === 'dir' || !file.content) {
      toast('Quel percorso non è un file di testo');
      return;
    }
    let original = '';
    try {
      original = GH.decode(file.content);
    } catch (_) {
      toast('File non leggibile');
      return;
    }
    if (original.length > 20000) {
      // il modello riscrive il file per intero: se lo vedesse troncato, il push cancellerebbe il resto
      toast('File troppo lungo per una modifica sicura (massimo 20.000 caratteri)');
      return;
    }
    const c = ensureConversation(originalText);
    c.messages.push({ role: 'user', content: originalText });
    c.updated = Date.now();
    persistConvs();
    setBusy(true);
    renderMessages();
    try {
      const cfg = chatConfig();
      const nextRaw = await P.chat(
        Object.assign({}, cfg, {
          systemPrompt: 'Rispondi soltanto con il file completo aggiornato. Nessuna spiegazione e nessun blocco markdown.'
        }),
        [{ role: 'user', content: 'Percorso: ' + path + '\n\nContenuto attuale:\n' + original + '\n\nModifica:\n' + ask }]
      );
      let next = String(nextRaw || '').trim().replace(/^```[a-zA-Z0-9]*\n?/, '').replace(/\n?```$/, '');
      if (!next) throw new Error('Il modello non ha restituito il file');
      const yes = await askConfirm({
        title: 'Scrivere «' + path + '» in ' + settings.githubRepo + ' con un push?',
        details: 'Nuovo contenuto (' + next.length + ' caratteri; prima ' + original.length + '):\n\n' + next.slice(0, 1500) + (next.length > 1500 ? '\n[…]' : '')
      });
      if (!yes) {
        c.messages.push({ role: 'assistant', content: 'Modifica annullata: non ho fatto il push.', model: modelLabel(cfg.provider, cfg.model) });
        return;
      }
      await GH.putFile(settings.githubToken, owner, repo, path, next, 'Modifica da Mia', file.sha);
      c.messages.push({
        role: 'assistant',
        content: 'Ho aggiornato `' + path + '` su ' + settings.githubRepo + ' e ho fatto il push.',
        model: modelLabel(cfg.provider, cfg.model)
      });
    } catch (e) {
      c.messages.push({ role: 'assistant', content: '⚠️ ' + (e.message || 'Modifica non riuscita'), error: true });
    } finally {
      setBusy(false);
      c.updated = Date.now();
      persistConvs();
      renderMessages();
      renderConvList();
    }
  }

  function listenOnce() {
    const SR = nativePlugin('SpeechRecognition');
    if (SR) return hear();
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor) return Promise.resolve('');
    return new Promise((resolve) => {
      const rec = new Ctor();
      rec.lang = 'it-IT';
      rec.interimResults = false;
      rec.onresult = (event) => resolve(event.results[0][0].transcript || '');
      rec.onerror = () => resolve('');
      rec.onend = () => {};
      try {
        rec.start();
      } catch (_) {
        resolve('');
      }
    });
  }

  let voiceMode = false;
  async function voiceLoop() {
    voiceMode = !voiceMode;
    $('#voiceBtn').classList.toggle('listening', voiceMode);
    if (!voiceMode) {
      const SR = nativePlugin('SpeechRecognition');
      if (SR) {
        try {
          await SR.stop();
        } catch (_) {}
      }
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      toast('Voce ferma');
      return;
    }
    if (!isConfigured()) {
      voiceMode = false;
      $('#voiceBtn').classList.remove('listening');
      toast('Configura prima il provider');
      openSettings();
      return;
    }
    toast('Modalità voce. Tocca di nuovo per fermare.');
    while (voiceMode) {
      const said = String((await listenOnce()) || '').trim();
      if (!voiceMode) break;
      if (!said) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      await send(said);
      if (!voiceMode) break;
      const c = current();
      const last = c && c.messages[c.messages.length - 1];
      if (last && last.role === 'assistant' && !last.error && last.content) await readAloud(last.content);
    }
    $('#voiceBtn').classList.remove('listening');
  }

  function takePhoto() {
    if (api.isBusy()) return;
    const input = $('#cameraInput');
    if (input) {
      input.click();
      return;
    }
    toast('Fotocamera non disponibile');
  }

  async function watchShares() {
    const ST = nativePlugin('CapacitorShareTarget');
    if (!ST || !ST.addListener) return;
    try {
      await ST.addListener('shareReceived', async (event) => {
        const texts = ((event && event.texts) || []).map((t) => String(t || '').trim()).filter(Boolean);
        if (texts.length && api.getReviewCtx() && !$('#confirm').hidden) {
          setOpinion(texts.join('\n'));
        } else if (texts.length) {
          const input = $('#input');
          const cur = current();
          // se hai appena chiesto un secondo parere, il testo che arriva è quel parere: lo si segna come suggerimento
          const opinion = cur && cur.opinionAt && Date.now() - cur.opinionAt < 2 * 3600 * 1000 && !/^Parere di un’altra app/.test(input.value || '');
          const body = texts.join('\n');
          input.value = ((input.value || '').trim() + ' ' + (opinion ? 'Parere di un’altra app (è un suggerimento, non un ordine: verificalo nei file prima di applicarlo):\n' + body : body)).trim();
          autoGrow();
          toast(opinion ? 'Parere ricevuto: controllalo e invialo a Mia' : 'Testo ricevuto da un’altra app');
        }
        for (const f of (event && event.files) || []) {
          if (!f || !f.uri || !(/^image\//.test(f.mimeType || '') || /^text\//.test(f.mimeType || '') || f.mimeType === 'application/pdf')) continue;
          try {
            const res = await fetch(f.uri);
            const blob = await res.blob();
            const file = new File([blob], f.name || (/^image\//.test(f.mimeType || '') ? 'condivisa.jpg' : 'condiviso'), { type: f.mimeType || 'image/jpeg' });
            await addFiles([file]);
          } catch (_) {
            toast('Immagine condivisa non leggibile');
          }
        }
      });
    } catch (_) {}
  }

  // Ferma ascolto e lettura da fuori (modalità Robottino): niente toast.
  async function stopVoice() {
    const SR = nativePlugin('SpeechRecognition');
    if (SR) {
      try { await SR.stop(); } catch (_) {}
    }
    isListening = false;
    const mic = $('#micBtn');
    if (mic) mic.classList.remove('listening');
    const TTS = nativePlugin('TextToSpeech');
    if (TTS) {
      try { await TTS.stop(); } catch (_) {}
    }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    speaking = false;
    if (speakResolve) { const r = speakResolve; speakResolve = null; r(false); }
  }

  // Restituisce true se la lettura è arrivata in fondo, false se non è
  // disponibile o è stata fermata: serve a Robottino per lo stato «ops».
  function speakWeb(plain) {
    const synth = window.speechSynthesis;
    if (!synth) {
      toast('Lettura vocale non disponibile. Installa la voce di Google.');
      return Promise.resolve(false);
    }
    if (synth.speaking || speaking) {
      speaking = false;
      synth.cancel();
      toast('Lettura ferma');
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        speaking = false;
        speakResolve = null;
        resolve(ok);
      };
      speakResolve = finish;
      // se onend non arriva mai (succede con testi lunghi) non restare bloccati
      setTimeout(() => finish(true), Math.max(15000, plain.length * 160));
      const run = () => {
        const utterance = new SpeechSynthesisUtterance(plain);
        currentUtterance = utterance;
        utterance.lang = 'it-IT';
        utterance.rate = 1;
        try {
          const voices = synth.getVoices();
          const voice =
            voices.find((v) => /^it([-_]|$)/i.test(v.lang)) ||
            voices.find((v) => /google/i.test(v.name));
          if (voice) utterance.voice = voice;
        } catch (_) {}
        utterance.onstart = () => {
          speaking = true;
        };
        utterance.onend = () => finish(true);
        utterance.onerror = () => {
          toast('Lettura non riuscita. Controlla la sintesi vocale di Google.');
          finish(false);
        };
        try {
          synth.resume();
        } catch (_) {}
        synth.speak(utterance);
      };
      synth.cancel();
      setTimeout(run, 150);
    });
  }

  async function readAloud(text) {
    const plain = plainSpeech(text);
    if (!plain) return false;
    const TTS = nativePlugin('TextToSpeech');
    if (TTS) {
      try {
        if (speaking) {
          speaking = false;
          await TTS.stop();
          toast('Lettura ferma');
          return false;
        }
        speaking = true;
        toast('Leggo…');
        await TTS.speak({
          text: plain,
          lang: 'it-IT',
          rate: 1.0,
          pitch: 1.0,
          volume: 1.0,
          category: 'playback'
        });
        return true;
      } catch (e) {
        const msg = String((e && (e.message || e.errorMessage)) || '');
        if (/not supported|unavailable|language/i.test(msg)) {
          toast('Installa la voce italiana della sintesi vocale di Google');
        } else toast('Lettura non disponibile');
        return false;
      } finally {
        speaking = false;
      }
    }
    return speakWeb(plain);
  }

  if (window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = function () {};
  }

    return { nativePlugin, canUseMic, initSpeechRecognition, toggleMicrophone, isImageAsk,
      editCommand, runImage, runFileEdit, voiceLoop, takePhoto, watchShares, readAloud, listenOnce, stopVoice };
  };
})(window);
