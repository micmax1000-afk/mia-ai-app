/* Mia AI — allegati nel composer: lettura file, immagini, PDF, anteprima.
 * Estratto da app.js (piano moduli, Fase 2): il codice è spostato tale e quale,
 * tranne l'elenco pending che resta in app.js (viene riassegnato all'invio) e
 * qui si legge con api.getPending(). Restituisce renderPending e addFiles. */
(function (global) {
  'use strict';

  global.MiaAppAttachments = function (api) {
    const { $, toast, attachmentsEl, ocrScan, TEXT_EXT, MAX_TEXT_FILE, MAX_BINARY, IMAGE_MAX_SIDE } = api;

  // ─── Allegati nel composer ────────────────────────────────

  function renderPending() {
    const box = $('#pendingAtt');
    box.innerHTML = '';
    box.hidden = !api.getPending().length;
    if (api.getPending().length) box.appendChild(attachmentsEl(api.getPending(), true));
  }

  function readAs(file, how) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error('Lettura file non riuscita'));
      if (how === 'text') r.readAsText(file);
      else r.readAsDataURL(file);
    });
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Immagine non leggibile'));
      img.src = src;
    });
  }

  function scaleToJpeg(img, maxSide, quality) {
    const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k));
    const h = Math.max(1, Math.round(img.naturalHeight * k));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; // sfondo bianco per PNG trasparenti
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return cv.toDataURL('image/jpeg', quality).split(',')[1];
  }

  async function fileToAttachment(file) {
    const name = file.name || 'file';
    if (/^image\//.test(file.type)) {
      const img = await loadImage(await readAs(file, 'dataurl'));
      return {
        kind: 'image',
        name,
        mime: 'image/jpeg',
        data: scaleToJpeg(img, IMAGE_MAX_SIDE, 0.85),
        thumb: scaleToJpeg(img, 240, 0.7)
      };
    }
    if (file.type === 'application/pdf' || /\.pdf$/i.test(name)) {
      if (file.size > MAX_BINARY) throw new Error('PDF troppo grande (max 8 MB): ' + name);
      const att = { kind: 'pdf', name, mime: 'application/pdf', data: (await readAs(file, 'dataurl')).split(',')[1] };
      // testo estratto sul dispositivo: serve ai modelli che non leggono i PDF da soli (se fallisce, resta il solo PDF per Gemini/OpenRouter)
      try {
        const r = await window.MiaDocs.pdfText(await file.arrayBuffer());
        att.pages = r.pages;
        if (r.text) att.text = r.text;
      } catch (_) {}
      // scansione (nessun testo): con una chiave NVIDIA si può riconoscere il testo con l'OCR, ma solo se l'utente accetta
      if (!att.text) await ocrScan(file, att);
      return att;
    }
    if (window.MiaDocs && window.MiaDocs.supports(name)) {
      const d = await window.MiaDocs.extract(file);
      return { kind: 'text', name, mime: file.type || 'application/octet-stream', text: '[Testo estratto da ' + name + ']\n' + d.text };
    }
    if (/^text\//.test(file.type) || /json|xml|javascript/.test(file.type) || TEXT_EXT.test(name)) {
      let text = await readAs(file, 'text');
      if (text.length > MAX_TEXT_FILE) text = text.slice(0, MAX_TEXT_FILE) + '\n[…file troncato…]';
      return { kind: 'text', name, mime: file.type || 'text/plain', text };
    }
    throw new Error('Tipo di file non supportato: ' + name + ' (usa immagini, PDF, Word, Excel, PowerPoint, zip o file di testo)');
  }

  async function addFiles(files) {
    for (const f of Array.from(files || [])) {
      if (api.getPending().length >= 6) {
        toast('Massimo 6 allegati per messaggio');
        break;
      }
      try {
        api.getPending().push(await fileToAttachment(f));
      } catch (e) {
        toast(e.message || 'File non leggibile');
      }
    }
    renderPending();
  }

    return { renderPending, addFiles };
  };
})(window);
