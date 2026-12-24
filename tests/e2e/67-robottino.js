/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
/* Modalità Robottino: microfono, voce e modello simulati; la domanda e la
   risposta devono finire nella chat normale. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.jpg':'image/jpeg','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8167);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    await new Promise(r=>setTimeout(r,700)); // lascia vedere lo stato «pensiero»
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse([{text:'Ciao! Sono Robottino e ti rispondo a voce.'}])});
  });
  await page.addInitScript(() => {
    if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:false,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'Sei Mia.',temperature:0.7}));
    // riconoscimento vocale simulato: la frase da «sentire» sta in window.__said
    window.__said = 'che ore sono';
    class FakeRec {
      start() { setTimeout(()=>{ if (window.__said) this.onresult && this.onresult({results:[[{transcript:window.__said}]]}); else this.onerror && this.onerror({error:'no-speech'}); }, 450); }
      stop() {}
    }
    window.SpeechRecognition = FakeRec; window.webkitSpeechRecognition = FakeRec;
    // sintesi vocale simulata: parla per circa 1 secondo
    window.__spoken = [];
    const synth = { speaking:false,
      getVoices: () => [{lang:'it-IT',name:'Voce italiana simulata'}],
      resume: () => {},
      cancel: () => { synth.speaking=false; },
      speak: (u) => { window.__spoken.push(u.text); synth.speaking=true; setTimeout(()=>u.onstart && u.onstart(),30); setTimeout(()=>{ synth.speaking=false; u.onend && u.onend(); },1000); } };
    Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});
  });
  await page.goto('http://localhost:8167/'); await page.waitForSelector('#robottinoBtn');
  const state = () => page.evaluate(()=>document.querySelector('#robottino').dataset.state);
  const imgSrc = () => page.evaluate(()=>document.querySelector('#robottinoImg').getAttribute('src'));
  const sub = () => page.evaluate(()=>document.querySelector('#robottinoSub').textContent);

  // apertura: saluto, poi pronto a bocca chiusa
  await page.click('#robottinoBtn'); await page.waitForTimeout(250);
  console.log('apertura saluto =', await state(), await imgSrc());
  await page.waitForTimeout(2100);
  console.log('dopo il saluto pronto =', await state(), await imgSrc());

  // Parla: ascolto → pensiero → parla con bocca che alterna e sottotitoli
  await page.click('#robottinoParla'); await page.waitForTimeout(200);
  console.log('ascolto =', await state(), await imgSrc());
  await page.waitForFunction(()=>document.querySelector('#robottino').dataset.state==='pensiero',{timeout:5000});
  console.log('pensiero =', await state(), await imgSrc(), '| sottotitolo con la domanda =', (await sub()).includes('che ore sono'));
  await page.waitForFunction(()=>document.querySelector('#robottino').dataset.state==='parla',{timeout:8000});
  const bocca1 = await imgSrc(); await page.waitForTimeout(260); const bocca2 = await imgSrc();
  console.log('parla, bocca alterna =', bocca1 !== bocca2, bocca1, '→', bocca2);
  console.log('sottotitolo risposta =', (await sub()).includes('ti rispondo a voce'));
  await page.waitForFunction(()=>document.querySelector('#robottino').dataset.state==='pronto',{timeout:6000});
  console.log('fine lettura pronto =', await state(), '| voce letta =', await page.evaluate(()=>window.__spoken.join(' | ')));
  console.log('domanda e risposta in chat =', await page.evaluate(()=>{
    const c=JSON.parse(localStorage.getItem('miaai_v1_conversations'))[0];
    return c.messages.map(m=>m.role+':'+m.content).join(' || ');
  }));
  console.log('pulsante Ripeti visibile =', await page.evaluate(()=>!document.querySelector('#robottinoRipeti').hidden));

  // microfono che non capisce: stato ops, niente blocco
  await page.evaluate(()=>{ window.__said=''; });
  await page.click('#robottinoParla');
  await page.waitForFunction(()=>document.querySelector('#robottino').dataset.state==='ops',{timeout:6000});
  console.log('non capito ops =', await state(), await imgSrc(), '|', await sub());

  // riposo e risveglio al tocco
  await page.evaluate(()=>{ window.__said='che ore sono'; });
  await page.click('#robottinoParla');
  await page.waitForFunction(()=>document.querySelector('#robottino').dataset.state==='pronto',{timeout:12000});
  await page.click('#robottinoRiposa'); await page.waitForTimeout(200);
  console.log('riposo =', await state(), await imgSrc());
  await page.evaluate(()=>document.querySelector('#robottinoImg').click()); await page.waitForTimeout(250); // l'immagine galleggia: niente click «stabile»
  console.log('risveglio al tocco =', await state());

  // uscita alla chat: conversazione visibile, Robottino chiuso
  await page.click('#robottinoChat'); await page.waitForTimeout(300);
  console.log('uscita alla chat =', await page.evaluate(()=>document.querySelector('#robottino').hidden),
    '| bolla risposta visibile =', await page.locator('.bubble:has-text("ti rispondo a voce")').first().isVisible());
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
