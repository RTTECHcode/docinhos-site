// V7 (nomes abaixo das fotos), produto pausado (mock do /api/menu), fechar com X depois de rolar, 1280x600.
const L = require('./lib');
const path = require('node:path');
(async () => {
  const b = await L.launch();
  // V7: grupos inteiros (elemento) em 390 e 1366
  for (const v of ['390', '1366']) {
    const { page } = await L.novaPagina(b, v, { deviceScaleFactor: 1 });
    await L.abrirCopo(page);
    const r = await page.evaluate(() => [...document.querySelectorAll('.chip-com-foto')].map(c => {
      const f = c.querySelector('.chip-pote').getBoundingClientRect(), n = c.querySelector('.chip-name').getBoundingClientRect();
      return { nome: c.querySelector('.chip-name').textContent, abaixo: n.top >= f.bottom - 1, sobrepoe: !(n.bottom <= f.top || n.top >= f.bottom || n.right <= f.left || n.left >= f.right), fotoW: Math.round(f.width) };
    }));
    console.log(v, 'chips', r.length, 'nome abaixo:', r.filter(x => x.abaixo).length, 'sobrepostos:', r.filter(x => x.sobrepoe).map(x => x.nome), 'fotoW', [...new Set(r.map(x => x.fotoW))]);
    await page.evaluate(() => { const g = document.querySelector('.choice-group[data-gid="4"]'); g.scrollIntoView({ block: 'start' }); });
    await page.waitForTimeout(300);
    await page.locator('.choice-group[data-gid="4"]').screenshot({ path: path.join(L.OUT, 'V7-grupo-topping-' + v + '.png') });
    await page.locator('.choice-group[data-gid="3"]').screenshot({ path: path.join(L.OUT, 'V7-grupo-recheio-' + v + '.png') });
    await page.context().close();
  }
  // produto pausado
  {
    const { page, ctx, log } = await L.novaPagina(b, '390');
    await page.route('**/api/menu', async route => {
      const resp = await route.fetch(); const j = await resp.json();
      (j.categories || []).forEach(c => c.products.forEach(p => { if (p.id === 69) p.paused = true; }));
      route.fulfill({ response: resp, json: j });
    });
    await page.goto(L.BASE + '/', { waitUntil: 'load' });
    await page.waitForSelector('.card[data-pid="69"]');
    await page.evaluate(() => document.querySelector('.card[data-pid="69"]').scrollIntoView());
    await page.click('.card[data-pid="69"]'); await page.waitForTimeout(1500);
    const e = await page.evaluate(() => ({ aberto: document.querySelector('#product-modal').classList.contains('is-open'), canvas: !!document.querySelector('canvas.cp-canvas'), add: document.querySelector('#pm-add').textContent.trim(), addDisabled: document.querySelector('#pm-add').disabled, nota: (document.querySelector('#pm-paused-note') || {}).textContent }));
    console.log('pausado', JSON.stringify(e), JSON.stringify(log.console));
    await L.shot(page, 'produto-pausado-390');
    await ctx.close();
  }
  // PC 1280x600 (notebook pequeno)
  {
    L.VIEWS['1280x600'] = { viewport: { width: 1280, height: 600 } };
    const { page } = await L.novaPagina(b, '1280x600');
    await L.abrirCopo(page);
    const m = await page.evaluate(() => { const c = document.querySelector('canvas.cp-canvas').getBoundingClientRect(), f = document.querySelector('#product-modal .pm-foot').getBoundingClientRect(); return { canvasH: Math.round(c.height), canvasBottom: Math.round(c.bottom), footTop: Math.round(f.top), vh: innerHeight }; });
    console.log('1280x600', JSON.stringify(m));
    await L.shot(page, '1280x600-vazio');
  }
  await b.close();
})().catch(e => { console.error('ERRO', e); process.exit(1); });
