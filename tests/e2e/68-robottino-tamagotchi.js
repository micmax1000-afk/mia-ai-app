/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
/* Tamagotchi di Robottino: pannello, barre, azioni, mini-gioco, salvataggio. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.jpg':'image/jpeg','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8168);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  await page.addInitScript(() => {
    if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:false,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'Sei Mia.',temperature:0.7}));
    // stato Tamagotchi noto: fame e felicità basse, aggiornato adesso (niente calo)
    if (!localStorage.getItem('mia-robottino-tamagotchi')) localStorage.setItem('mia-robottino-tamagotchi', JSON.stringify({fame:40,felicita:50,energia:80,livello:1,xp:0,stelle:0,aggiornato:Date.now()}));
  });
  await page.goto('http://localhost:8168/'); await page.waitForSelector('#robottinoBtn');
  const num = (id) => page.evaluate((i)=>Number(document.querySelector(i).textContent), id);
  const saved = () => page.evaluate(()=>JSON.parse(localStorage.getItem('mia-robottino-tamagotchi')));

  // apertura Robottino → Gioca → pannello con barre e livello
  await page.click('#robottinoBtn'); await page.waitForTimeout(250);
  console.log('modalità iniziale Normale attiva =', await page.evaluate(()=>document.querySelector('#robottinoModeNormale').classList.contains('robottino-mode-active')));
  await page.click('#robottinoModeGioco'); await page.waitForTimeout(300);
  console.log('selettore Gioco attivo =', await page.evaluate(()=>document.querySelector('#tamaModeGioco').classList.contains('robottino-mode-active')));
  console.log('pannello aperto =', await page.evaluate(()=>!document.querySelector('#tamaPanel').hidden),
    '| barre =', await num('#tamaFameNum'), await num('#tamaFelicitaNum'), await num('#tamaEnergiaNum'),
    '| livello =', await page.evaluate(()=>document.querySelector('#tamaLevel').textContent),
    '| frase =', (await page.evaluate(()=>document.querySelector('#tamaPhrase').textContent)).length > 0);

  // Dai da mangiare alza la fame e salva
  await page.click('#tamaFeed'); await page.waitForTimeout(200);
  console.log('dopo mangiare fame =', await num('#tamaFameNum'), '| salvata =', (await saved()).fame,
    '| posa =', await page.evaluate(()=>document.querySelector('#tamaImg').getAttribute('src')));

  // Coccola alza la felicità
  const felPrima = await num('#tamaFelicitaNum');
  await page.click('#tamaCuddle'); await page.waitForTimeout(200);
  console.log('coccola felicità =', felPrima, '→', await num('#tamaFelicitaNum'));

  // mini-gioco: parte, un tocco sulla stella segna un punto
  await page.click('#tamaPlay'); await page.waitForTimeout(300);
  console.log('gioco partito =', await page.evaluate(()=>!document.querySelector('#tamaGame').hidden && !document.querySelector('#tamaStar').hidden),
    '| tempo =', await page.evaluate(()=>document.querySelector('#tamaTime').textContent));
  await page.evaluate(()=>document.querySelector('#tamaStar').click()); await page.waitForTimeout(150);
  console.log('stella presa, punteggio =', await page.evaluate(()=>document.querySelector('#tamaScore').textContent));

  // ritorno alla modalità Normale dal selettore, a gioco in corso
  await page.click('#tamaModeNormale'); await page.waitForTimeout(200);
  console.log('pannello chiuso =', await page.evaluate(()=>document.querySelector('#tamaPanel').hidden),
    '| Normale attiva =', await page.evaluate(()=>document.querySelector('#robottinoModeNormale').classList.contains('robottino-mode-active')),
    '| Parla visibile =', await page.evaluate(()=>!document.querySelector('#robottinoParla').hidden));
  await page.reload(); await page.waitForSelector('#robottinoBtn');
  await page.click('#robottinoBtn'); await page.waitForTimeout(250);
  await page.click('#robottinoModeGioco'); await page.waitForTimeout(300);
  console.log('dopo ricarica fame riletta =', await num('#tamaFameNum'), '| felicità riletta =', await num('#tamaFelicitaNum'));

  // riposo e sveglia
  await page.click('#tamaSleep'); await page.waitForTimeout(200);
  console.log('riposo =', await page.evaluate(()=>document.querySelector('#tamaImg').getAttribute('src')),
    '| pulsante =', await page.evaluate(()=>document.querySelector('#tamaSleepLabel').textContent),
    '| zzZ =', await page.evaluate(()=>!document.querySelector('#tamaZzz').hidden));
  await page.click('#tamaSleep'); await page.waitForTimeout(200);
  console.log('sveglia =', await page.evaluate(()=>document.querySelector('#tamaSleepLabel').textContent));

  // niente overflow a misura di telefono
  console.log('overflow =', await page.evaluate(()=>document.documentElement.scrollWidth > 390 || document.documentElement.scrollHeight > 844));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
