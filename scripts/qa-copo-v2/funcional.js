// V6, V8, V9, Q1-Q4, console/404, fluxo ate o carrinho. Saida: JSON no stdout + prints em OUT.
const L = require('./lib');
const path = require('node:path'), fs = require('node:fs');
const R = {};
const medirAnim = (page, id) => page.evaluate(async id => {
  const cv = document.querySelector('canvas.cp-canvas');
  const snap = () => { const t = document.createElement('canvas'); t.width = 48; t.height = 48; const c = t.getContext('2d'); c.drawImage(cv, 0, 0, 48, 48); return c.getImageData(0, 0, 48, 48).data; };
  const dif = (a, b) => { let s = 0; for (let i = 0; i < a.length; i += 4) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]); return s; };
  let prev = snap(), t0 = performance.now(), first = null, last = null, frames = [], lp = t0;
  const lab = document.querySelector('[data-opt="' + id + '"]').closest('label');
  lab.click();
  await new Promise(res => {
    const f = now => {
      frames.push(now - lp); lp = now;
      const cur = snap(); const d = dif(prev, cur); prev = cur;
      if (d > 40) { if (first == null) first = now - t0; last = now - t0; }
      if (now - t0 > 2200) res(); else requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  frames.shift();
  const s = frames.slice().sort((a, b) => a - b);
  return { primeiraMudancaMs: first && Math.round(first), ultimaMudancaMs: last && Math.round(last), quadros: frames.length, quadroMedioMs: +(frames.reduce((a, b) => a + b, 0) / frames.length).toFixed(1), quadroP95Ms: +s[Math.floor(s.length * 0.95)].toFixed(1), quadroMaxMs: +s[s.length - 1].toFixed(1) };
}, id);

(async () => {
  const b = await L.launch();
  // ---- V6 animacao: normal, CPU 4x, reduzida
  for (const modo of ['normal', 'cpu4x', 'reduzido']) {
    const { page, ctx } = await L.novaPagina(b, '390', modo === 'reduzido' ? { reducedMotion: 'reduce' } : {});
    await L.abrirCopo(page);
    if (modo === 'cpu4x') { const c = await ctx.newCDPSession(page); await c.send('Emulation.setCPUThrottlingRate', { rate: 4 }); }
    await L.opt(page, 6); await page.waitForTimeout(1500);
    const entra = await medirAnim(page, 4);          // recheio entra
    await page.waitForTimeout(500);
    const entra2 = await medirAnim(page, 11);        // fruta entra (mesmo com 1 recheio so)
    await page.waitForTimeout(500);
    const sai = await medirAnim(page, 4);            // desmarca
    R['V6-' + modo] = { entra, entra2, sai };
    await ctx.close();
  }
  // ---- V8: descricao sr-only e falha do canvas
  {
    const { page, ctx } = await L.novaPagina(b, '390');
    await L.abrirCopo(page);
    const d0 = await page.evaluate(() => { const e = document.querySelector('#cp-desc'); const cs = getComputedStyle(e); return { texto: e.textContent, w: e.getBoundingClientRect().width, pos: cs.position, live: e.getAttribute('aria-live') }; });
    for (const i of [6, 7, 4, 56, 11, 13]) await L.opt(page, i);
    await page.waitForTimeout(1500);
    const d1 = await page.evaluate(() => document.querySelector('#cp-desc').textContent);
    await L.opt(page, 13); await page.waitForTimeout(1200);
    const d2 = await page.evaluate(() => document.querySelector('#cp-desc').textContent);
    R.V8_desc = { vazio: d0, cheio: d1, semNutella: d2 };
    await ctx.close();
  }
  {
    const { page, ctx, log } = await L.novaPagina(b, '390');
    await page.addInitScript(() => { const o = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function () { return null; }; });
    await L.abrirCopo(page, 69).catch(() => {}); // sem canvas, a espera falha: ignorar
    await page.waitForSelector('.card[data-pid="69"]');
    const aberto = await page.evaluate(() => !!document.querySelector('#product-modal.is-open'));
    if (!aberto) { await page.click('.card[data-pid="69"]'); await page.waitForTimeout(900); }
    const e = await page.evaluate(() => ({ copo: !!document.querySelector('#pm-copo'), canvas: !!document.querySelector('canvas.cp-canvas'), fotoVisivel: (() => { const f = document.querySelector('.pm-photo'); return !!f && !f.hidden && f.getBoundingClientRect().height > 0; })(), pmLado: document.querySelector('#product-modal .modal-panel').classList.contains('pm-lado'), chips: document.querySelectorAll('[data-opt]').length }));
    await L.shot(page, 'V8-sem-canvas-390');
    for (const i of [6, 4, 56]) await L.opt(page, i);
    await page.evaluate(() => document.querySelector('#pm-add').click()); await page.waitForTimeout(900);
    e.carrinhoFab = await page.evaluate(() => { const f = document.querySelector('#cart-fab, .cart-fab'); return f ? { hidden: f.hidden, txt: f.textContent.trim() } : null; });
    e.console = log.console;
    R.V8_semCanvas = e;
    await ctx.close();
  }
  // ---- V9 salvar foto (desktop, download)
  {
    const { page, ctx } = await L.novaPagina(b, '1366', { acceptDownloads: true });
    await L.abrirCopo(page);
    for (const i of [6, 7, 4, 56, 11, 10, 13, 69]) await L.opt(page, i);
    await page.waitForTimeout(1800);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('.cp-salvar')]);
    const f = path.join(L.OUT, 'V9-foto-copo.png'); await dl.saveAs(f);
    R.V9 = { arquivo: dl.suggestedFilename(), bytes: fs.statSync(f).size };
    await ctx.close();
  }
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})().catch(e => { console.error('ERRO', e); process.exit(1); });
