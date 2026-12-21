/* Test end-to-end di Mia AI. Tutti i servizi esterni sono simulati: nessuna chiamata reale. Vedi tests/README.md
 * Aggiornamenti automatici (0.6.0): voce in Impostazioni con plugin simulato,
 * versione web disattivata, e controlli statici su plugin locale, workflow
 * da incollare e README. La logica Java è provata dai test unitari Android
 * (plugins/app-updater, :app-updater:testDebugUnitTest in CI). */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; const f=path.join(root,p); fs.readFile(f,(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(f)]||'application/octet-stream'}); r.end(d);});}).listen(8090);
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
(async () => {
  console.log('— plugin locale e versione');
  const pkg = JSON.parse(read('package.json'));
  console.log('   versione 0.6.0 e dipendenza file: =', pkg.version === '0.6.0' && pkg.dependencies['app-updater'] === 'file:plugins/app-updater');
  const plugPkg = JSON.parse(read('plugins/app-updater/package.json'));
  console.log('   plugin Capacitor con sorgente android =', plugPkg.name === 'app-updater' && plugPkg.capacitor.android.src === 'android' && /^\/android\/$/m.test(read('.gitignore')));
  const man = read('plugins/app-updater/android/src/main/AndroidManifest.xml');
  const paths = read('resources/android-res/xml/file_paths.xml');
  const updater0 = read('plugins/app-updater/android/src/main/java/it/privato/miaai/updater/Updater.java');
  console.log('   manifest plugin: permessi installa/notifiche =', /REQUEST_INSTALL_PACKAGES/.test(man) && /POST_NOTIFICATIONS/.test(man),
    '| nessun secondo FileProvider nel plugin =', !/<provider/.test(man) && /\.fileprovider"/.test(updater0), '| cache-path update/ =', /cache-path name="update" path="update\/"/.test(paths));
  const java = (n) => read('plugins/app-updater/android/src/main/java/it/privato/miaai/updater/' + n);
  const updater = java('Updater.java'), logic = java('UpdateLogic.java'), plugin = java('MiaUpdaterPlugin.java'), dialogs = java('UpdateDialogs.java');
  console.log('   repository release =', /micmax1000-afk\/mia-ai-app/.test(updater),
    '| controllo ogni 12 ore =', /12, TimeUnit\.HOURS/.test(updater),
    '| notifica una volta per build =', /"notified"/.test(updater),
    '| verifica stessa firma =', /sameSignature/.test(updater) && /sameSignature/.test(dialogs),
    '| permesso installa app sconosciute =', /canRequestPackageInstalls/.test(updater));
  console.log('   escluse bozze/prerelease/prova =', /"draft"/.test(logic) && /"prerelease"/.test(logic) && /-prova/.test(logic),
    '| dialogo Aggiorna/Più tardi =', /"Aggiorna"/.test(dialogs) && /"Più tardi"/.test(dialogs),
    '| Novità dopo aggiornamento =', /showNewsAfterUpdate/.test(plugin) && /pendingNews/.test(updater),
    '| tocco notifica apre il controllo =', /handleOnNewIntent/.test(plugin));
  console.log('   non tocca dati dell\'app (preferenze proprie) =', /"miaai_update"/.test(updater) && !/localStorage|miaai_v1/.test(updater + logic + plugin));

  console.log('— workflow da incollare (docs/)');
  const wf = read('docs/workflow-build-apk.yml'), cur = read('.github/workflows/build-apk.yml');
  const steps = [...cur.matchAll(/- name: (.+)/g)].map((m) => m[1].trim());
  console.log('   tutti gli step attuali presenti =', steps.every((s) => wf.includes('- name: ' + s)), '(' + steps.length + ' step)');
  console.log('   trigger pull_request =', /pull_request:/.test(wf),
    '| permessi contents write =', /permissions:\s*\n\s*contents: write/.test(wf),
    '| test unitari plugin =', /:app-updater:testDebugUnitTest/.test(wf));
  console.log('   release solo push su main =', /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/.test(wf),
    '| tag v<versione>-b<run_number> =', /TAG="v\$\{VERSION\}-b\$\{GITHUB_RUN_NUMBER\}"/.test(wf),
    '| APK mia-ai.apk =', /mia-ai\.apk/.test(wf),
    '| note dal commit =', /git log -1 --pretty=%B/.test(wf),
    '| firma fissa mantenuta =', /cp resources\/signing\/miaai-debug\.keystore/.test(wf));
  const readme = read('README.md');
  console.log('   README: passo manuale unico =', /docs\/workflow-build-apk\.yml/.test(readme) && /una volta sola/.test(readme),
    '| prima installazione sopra la 0.5.0 =', /0\.6\.0 sopra la 0\.5\.0/.test(readme) && /senza disinstallare/.test(readme));

  console.log('— voce nelle Impostazioni (plugin simulato)');
  const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:390,height:844}}); const errs=[];
  const S = {provider:'nvidia',profiles:{nvidia:{apiKey:'n',model:'nvidia/uno',baseUrl:'https://integrate.api.nvidia.com/v1'}},theme:'dark',autoFallback:true,autoResume:false,keepAwake:false,agentEnabled:false,systemPrompt:'x',temperature:0.7,fallbacks:[]};
  const open = async (init) => { const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message)); await page.addInitScript(([s,i])=>{ if(!sessionStorage.getItem('init')){ sessionStorage.setItem('init','1'); localStorage.clear(); localStorage.setItem('miaai_v1_settings',JSON.stringify(s)); } if(i) eval(i); }, [S, init||null]); await page.goto('http://localhost:8090/'); await page.waitForSelector('#input'); return page; };
  const openSync = async (page) => { await page.click('#menuBtn'); await page.click('.drawer [data-open-settings]'); await page.waitForSelector('#sec-sync',{state:'attached'}); await page.click('#sec-sync > summary'); await page.waitForTimeout(300); };
  let page = await open("window.Capacitor={isNativePlatform:()=>false,Plugins:{App:{getInfo:async()=>({version:'0.6.0.57',build:'57'})},MiaUpdater:{getState:async()=>({versionName:'0.6.0.57',versionCode:57,autoCheck:true}),checkNow:async()=>{(window.__upd=window.__upd||[]).push('check')},setAutoCheck:async(o)=>{window.__upd.push('auto:'+o.enabled);return{autoCheck:o.enabled}}}}};");
  await openSync(page);
  console.log('   pulsante e interruttore presenti e accesi =', await page.locator('#checkUpdates').isVisible(), await page.locator('#checkUpdates').isEnabled(), await page.locator('#updateAutoCheck').isChecked());
  console.log('   riga con versione/build installata =', (await page.locator('#updateHint').textContent()).trim());
  await page.click('#checkUpdates'); await page.waitForTimeout(150);
  console.log('   «Controlla aggiornamenti» chiama il plugin =', await page.evaluate(() => (window.__upd || []).join(',')));
  await page.click('#updateAutoCheck'); await page.waitForTimeout(150);
  console.log('   interruttore spento chiama setAutoCheck =', await page.evaluate(() => (window.__upd || []).join(',')),
    '| avviso =', (await page.locator('#toast').textContent()).trim());
  await page.close();

  console.log('— versione web: voce disattivata con spiegazione');
  page = await open(null); await openSync(page);
  console.log('   pulsante disattivato =', !(await page.locator('#checkUpdates').isEnabled()),
    '| interruttore disattivato =', !(await page.locator('#updateAutoCheck').isEnabled()),
    '| spiegazione =', /solo nell'app Android/.test(await page.locator('#updateHint').textContent()));
  await page.close();
  console.log('ERRORS', errs);
  await b.close(); web.close();
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
