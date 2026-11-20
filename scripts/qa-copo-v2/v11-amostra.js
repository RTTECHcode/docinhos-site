// V11: gera foto de exemplo (pecas em fundo branco) em pasta temporaria para testar scripts/copo-assets.js.
const L = require('./lib');
const path = require('node:path'), fs = require('node:fs');
(async () => {
  const dir = path.join(L.OUT, 'v11-entrada'); fs.mkdirSync(dir, { recursive: true });
  const b = await L.launch(); const page = await b.newPage({ viewport: { width: 1000, height: 700 } });
  const pts = [[150, 150], [400, 120], [700, 180], [180, 450], [450, 480], [760, 450], [300, 600], [620, 610]];
  await page.setContent('<body style="margin:0;background:#fff">' + pts.map(([x, y], i) => `<div style="position:absolute;left:${x}px;top:${y}px;width:${70 + i * 3}px;height:${70 + i * 3}px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ff6a6a,#b3122a)"></div>`).join('') + '</body>');
  await page.screenshot({ path: path.join(dir, 'morango-pecas.png') });
  await b.close();
})();
