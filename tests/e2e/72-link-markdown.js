/* Test end-to-end di Mia AI. Bug: la formattazione inline modificava gli URL dei link. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mime = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/json' };
const web = http.createServer((q,r)=>{ let p=q.url.split('?')[0]; if(p==='/')p='/index.html'; fs.readFile(path.join(root,p),(e,d)=>{ if(e){r.writeHead(404);r.end();return;} r.writeHead(200,{'content-type':mime[path.extname(p)]||'application/octet-stream'}); r.end(d);});}).listen(8172);
(async () => {
  const b = await chromium.launch(); const page = await (await b.newContext()).newPage();
  const errs=[]; page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://localhost:8172/'); await page.waitForTimeout(500);
  const out = await page.evaluate(() => {
    const r = (s) => window.MiaMarkdown.render(s);
    return {
      init: r('[x](https://github.com/a/b/blob/main/__init__.py)'),
      query: r('[y](https://example.com/p?a=__b__&c=**d**&e=~~f~~&g=*h*)'),
      label: r('[**grassetto** e *corsivo*](https://example.com/__x__)'),
      html: r('[<script>alert(1)</script>](https://example.com/?q="onmouseover="x)'),
      normal: r('Testo **forte** e [link](https://example.com/pagina) fine.'),
      code: r('`__init__` e [z](https://example.com/__init__)'),
    };
  });
  console.log('href __init__ intatto =', out.init.includes('href="https://github.com/a/b/blob/main/__init__.py"') && !out.init.includes('<strong>'));
  console.log('query con __ ** ~~ * intatta =', out.query.includes('href="https://example.com/p?a=__b__&amp;c=**d**&amp;e=~~f~~&amp;g=*h*"') && !/<strong>|<del>|<em>/.test(out.query));
  console.log('testo link formattato, href intatto =', out.label.includes('<strong>grassetto</strong>') && out.label.includes('<em>corsivo</em>') && out.label.includes('href="https://example.com/__x__"'));
  console.log('HTML escapato nel testo e nell href =', !out.html.includes('<script>') && out.html.includes('&lt;script&gt;') && out.html.includes('&quot;onmouseover=&quot;x'));
  console.log('link normale e grassetto invariati =', out.normal.includes('<strong>forte</strong>') && out.normal.includes('<a href="https://example.com/pagina" target="_blank" rel="noopener noreferrer">link</a>'));
  console.log('codice inline invariato =', out.code.includes('<code>__init__</code>') && out.code.includes('href="https://example.com/__init__"'));
  console.log('ERRORS', JSON.stringify(errs));
  await b.close(); web.close();
})().catch(e=>{ console.log('FAIL', e.message); process.exit(1); });
