/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8161);
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
const sse = (parts) => 'data: ' + JSON.stringify({candidates:[{content:{parts}}]}) + '\n\n';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage(); const errs=[]; page.on('pageerror', e => errs.push(e.message));
  let script = []; const bodies = [];
  await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    bodies.push(route.request().postData() || '');
    await route.fulfill({status:200,headers:{...cors,'content-type':'text/event-stream'},body:sse(script.shift() || [{text:'Ok.'}])});
  });
  // preset globale «lettura»: la ricetta deve usare il suo (github) solo per questa chat
  await page.addInitScript(() => { if (!localStorage.getItem('miaai_v1_settings')) localStorage.setItem('miaai_v1_settings', JSON.stringify({provider:'gemini',profiles:{gemini:{apiKey:'k',model:'gemini-3.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta'}},agentEnabled:true,autoFallback:false,favorites:[],theme:'dark',systemPrompt:'Sei Mia.',temperature:0.7,toolPreset:'lettura'})); });
  await page.goto('http://localhost:8161/'); await page.waitForSelector('#recipeChips .chip');
  console.log('ricette offerte =', (await page.locator('#recipeChips .chip').allTextContents()).join(' | '));

  await page.click('[data-recipe="correggi-bug"]'); await page.waitForTimeout(200);
  const draft = await page.locator('#input').inputValue();
  console.log('prompt ricetta nel composer =', draft.includes('Ricetta di lavoro: Correggi un bug') && draft.includes('update_plan') && draft.includes('Criteri di fatto:') && draft.includes('Verifiche tipiche:'));

  script = [[{text:'Piano pronto.'}]];
  await page.fill('#input', draft.replace('[descrivi il bug: cosa succede, cosa dovrebbe succedere, come si riproduce]','il pulsante Salva non risponde'));
  await page.click('#sendBtn');
  await page.waitForSelector('.bubble:has-text("Piano pronto")',{timeout:10000});
  const body = bodies[bodies.length-1];
  console.log('ricetta e criteri nel prompt di sistema =', body.includes('RICETTA DI LAVORO') && body.includes('Causa del bug individuata'));
  const toolNames = (JSON.parse(body).tools[0].functionDeclarations||[]).map(t=>t.name);
  console.log('strumenti github offerti nonostante preset globale lettura =', toolNames.includes('github_write_file') && !toolNames.includes('create_file'));
  console.log('chat con ricetta e preset =', await page.evaluate(()=>{ const c=JSON.parse(localStorage.getItem('miaai_v1_conversations'))[0]; return c.recipe+'/'+c.toolPreset; }));
  console.log('preset globale invariato =', await page.evaluate(()=>JSON.parse(localStorage.getItem('miaai_v1_settings')).toolPreset));

  // altra ricetta da nuova chat: revisione in sola lettura
  await page.click('#newChatBtn'); await page.waitForSelector('#recipeChips .chip');
  await page.click('[data-recipe="revisiona-codice"]'); await page.waitForTimeout(200);
  const draft2 = await page.locator('#input').inputValue();
  console.log('ricetta revisione sola lettura =', draft2.includes('Solo lettura: non modificare nulla'));
  script = [[{text:'Revisione pronta.'}]];
  await page.fill('#input', draft2.replace('[file, branch o pull request da revisionare]','il file js/app.js'));
  await page.click('#sendBtn');
  await page.waitForSelector('.bubble:has-text("Revisione pronta")',{timeout:10000});
  const body2 = bodies[bodies.length-1];
  const toolNames2 = (JSON.parse(body2).tools[0].functionDeclarations||[]).map(t=>t.name);
  console.log('revisione senza strumenti di scrittura =', !toolNames2.includes('github_write_file') && toolNames2.includes('github_read_file'));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
