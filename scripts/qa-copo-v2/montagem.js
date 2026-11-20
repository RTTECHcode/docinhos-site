// Junta PNGs lado a lado (com legenda) num PNG so. Uso: node montagem.js saida.png larguraCadaPx arq1 arq2 ...
// (arquivos relativos a %LOCALAPPDATA%\gigi-tools\copo-v2\c3\)
const L = require('./lib');
const path = require('node:path'), fs = require('node:fs');
(async () => {
  const [saida, larg, ...arqs] = process.argv.slice(2);
  const w = Number(larg) || 300;
  const html = '<body style="margin:0;background:#fff;font:12px sans-serif"><div style="display:flex;gap:6px;padding:6px;align-items:flex-start">' +
    arqs.map(a => {
      const f = path.isAbsolute(a) ? a : path.join(L.OUT, a);
      const b64 = fs.readFileSync(f).toString('base64');
      return `<figure style="margin:0"><img src="data:image/png;base64,${b64}" style="width:${w}px;display:block;border:1px solid #ccc"><figcaption>${path.basename(f, '.png')}</figcaption></figure>`;
    }).join('') + '</div></body>';
  const b = await L.launch();
  const page = await b.newPage({ viewport: { width: (w + 8) * arqs.length + 12, height: 400 } });
  await page.setContent(html);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.isAbsolute(saida) ? saida : path.join(L.OUT, saida), fullPage: true });
  await b.close();
})();
