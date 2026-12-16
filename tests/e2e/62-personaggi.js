/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8162);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  let script = []; const bodies = [], urls = [];
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    bodies.push(route.request().postData() || ''); urls.push(route.request().url());
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse(script.shift() || [{text:'Ok.'}])});
  });
  await page.addInitScript(() => { if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:true,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'Sei Mia.',temperature:0.7,toolPreset:'tutti'})); });
  await page.goto('http://localhost:8162/'); await page.waitForSelector('#presetChips .chip');
  console.log('personaggi di partenza =', (await page.locator('#presetChips .chip').allTextContents()).join(' | '));

  // crea un personaggio nelle Impostazioni: nome, istruzioni, provider, modello, strumenti
  await page.evaluate(()=>document.querySelector('[data-open-settings]').click());
  await page.evaluate(()=>document.querySelectorAll('details.set-sec,details.set-sub').forEach(d=>d.open=true));
  await page.waitForSelector('#presetAdd',{state:'visible'});
  await page.click('#presetAdd'); await page.waitForTimeout(200);
  const i = 3; // quarto: dopo i tre di partenza
  await page.fill('[data-preset-name="'+i+'"]','Poeta'); await page.locator('[data-preset-name="'+i+'"]').dispatchEvent('change'); await page.waitForTimeout(200);
  await page.fill('[data-preset-instr="'+i+'"]','Rispondi sempre in rima baciata.'); await page.locator('[data-preset-instr="'+i+'"]').dispatchEvent('change'); await page.waitForTimeout(200);
  await page.selectOption('[data-preset-provider="'+i+'"]','gemini'); await page.waitForTimeout(200);
  await page.fill('[data-preset-model="'+i+'"]','modello-poeta'); await page.locator('[data-preset-model="'+i+'"]').dispatchEvent('change'); await page.waitForTimeout(200);
  await page.selectOption('[data-preset-tools="'+i+'"]','file'); await page.waitForTimeout(200);
  console.log('personaggio salvato =', await page.evaluate(()=>{ const p=JSON.parse(localStorage.getItem('miaai_v1_settings')).chatPresets.find(x=>x.name==='Poeta'); return p && p.instructions+'/'+p.provider+'/'+p.model+'/'+p.toolPreset; }));

  // nuova chat dal personaggio: istruzioni nel prompt, modello applicato, strumenti file
  await page.click('[data-preset-start="'+i+'"]'); await page.waitForTimeout(300);
  console.log('impostazioni chiuse =', await page.evaluate(()=>document.querySelector('#settings').hidden));
  script = [[{text:'In rima rispondo.'}]];
  await page.fill('#input','dimmi una cosa bella'); await page.click('#sendBtn');
  await page.waitForSelector('.bubble:has-text("In rima rispondo")',{timeout:10000});
  const body = bodies[bodies.length-1];
  console.log('istruzioni personaggio nel prompt =', body.includes('PERSONAGGIO di questa chat') && body.includes('Poeta') && body.includes('rima baciata'));
  console.log('modello del personaggio usato =', urls[urls.length-1].includes('modello-poeta'));
  const toolNames = (JSON.parse(body).tools[0].functionDeclarations||[]).map(t=>t.name);
  console.log('strumenti file per questa chat =', toolNames.includes('create_file') && !toolNames.includes('github_write_file'));
  console.log('snapshot sulla chat =', await page.evaluate(()=>{ const c=JSON.parse(localStorage.getItem('miaai_v1_conversations'))[0]; return c.preset.name+'/'+c.toolPreset; }));
  console.log('preset strumenti globale invariato =', await page.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_settings')).toolPreset));

  // personaggio di partenza dalla nuova chat, poi cancellazione dalle Impostazioni
  await page.click('#newChatBtn'); await page.waitForSelector('#presetChips .chip');
  await page.click('[data-preset="traduttore"]'); await page.waitForTimeout(200);
  script = [[{text:'Tradotto.'}]];
  await page.fill('#input','traduci: buongiorno a tutti'); await page.click('#sendBtn');
  await page.waitForSelector('.bubble:has-text("Tradotto")',{timeout:10000});
  console.log('traduttore nel prompt =', bodies[bodies.length-1].includes('Traduttore') && bodies[bodies.length-1].includes('Traduci fedelmente'));

  await page.evaluate(()=>document.querySelector('[data-open-settings]').click());
  await page.evaluate(()=>document.querySelectorAll('details.set-sec,details.set-sub').forEach(d=>d.open=true));
  await page.waitForSelector('[data-preset-del="3"]',{state:'visible'});
  await page.click('[data-preset-del="3"]'); await page.waitForTimeout(200);
  console.log('personaggio cancellato =', await page.evaluate(()=>!JSON.parse(localStorage.getItem('miaai_v1_settings')).chatPresets.some(x=>x.name==='Poeta')));
  await page.click('#closeSettings'); await page.waitForTimeout(200);
  await page.click('#newChatBtn'); await page.waitForTimeout(200);
  console.log('chip aggiornati =', (await page.locator('#presetChips .chip').allTextContents()).join(' | '));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
