// V1: mede altura do copo (canvas e desenho), faixa livre para rolar opcoes, sticky ao rolar. Todas as telas.
const L = require('./lib');
(async () => {
  const b = await L.launch();
  const extra = { '360x640': { viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } };
  L.VIEWS['360x640'] = extra['360x640'];
  for (const v of ['360x640', '360', '390', 'deitado', '1366']) {
    const { page } = await L.novaPagina(b, v);
    await L.abrirCopo(page);
    const m = await page.evaluate(async () => {
      const vh = innerHeight, vw = innerWidth;
      const R = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom) }; };
      const cv = document.querySelector('canvas.cp-canvas');
      // bbox do desenho do copo (pixels nao transparentes) no canvas
      const ctx = cv.getContext('2d'); const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      let y0 = 1e9, y1 = -1, x0 = 1e9, x1 = -1;
      for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) if (d[(y * cv.width + x) * 4 + 3] > 40) { if (y < y0) y0 = y; if (y > y1) y1 = y; if (x < x0) x0 = x; if (x > x1) x1 = x; }
      const esc = cv.getBoundingClientRect().height / cv.height;
      const foot = R('#product-modal .pm-foot');
      const copo = R('#pm-copo');
      // rola o corpo ate a metade e confere se o copo continua no mesmo lugar (sticky)
      const sc = document.querySelector('#product-modal .modal-panel');
      const scrolls = [...document.querySelectorAll('#product-modal, #product-modal .modal-panel, #product-modal-body')].map(e => ({ id: e.id || e.className, sh: e.scrollHeight, ch: e.clientHeight, ov: getComputedStyle(e).overflowY }));
      const topAntes = copo.y;
      const alvo = scrolls.find(s => s.ov === 'auto' || s.ov === 'scroll');
      return { vh, vw, canvas: R('canvas.cp-canvas'), copoBox: copo, foot, desenhoPx: { h: Math.round((y1 - y0) * esc), w: Math.round((x1 - x0) * esc), topo: Math.round(y0 * esc) }, desenhoPctVh: Math.round(100 * (y1 - y0) * esc / vh), canvasPctVh: Math.round(100 * cv.getBoundingClientRect().height / vh), faixaLivre: foot ? foot.y - copo.bottom : null, scrolls };
    });
    console.log(v, JSON.stringify(m));
    // depois de rolar
    const apos = await page.evaluate(async () => {
      const el = [...document.querySelectorAll('#product-modal-body, #product-modal .modal-panel')].find(e => e.scrollHeight > e.clientHeight + 5 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowY));
      if (el) el.scrollTop = 400;
      await new Promise(r => setTimeout(r, 300));
      const c = document.querySelector('#pm-copo').getBoundingClientRect();
      const chip = document.querySelector('[data-opt="6"]').closest('label').getBoundingClientRect();
      const mid = document.elementFromPoint(innerWidth / 2, (c.bottom + document.querySelector('#product-modal .pm-foot').getBoundingClientRect().top) / 2);
      return { scrolled: el ? el.scrollTop : null, scroller: el ? (el.id || el.className) : null, copoY: Math.round(c.y), copoBottom: Math.round(c.bottom), chipY: Math.round(chip.y), meio: mid ? (mid.className || mid.tagName) : null };
    });
    console.log('  apos rolar', JSON.stringify(apos));
    await page.context().close();
  }
  await b.close();
})();
