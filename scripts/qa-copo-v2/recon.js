const L = require('./lib');
(async () => {
  const b = await L.launch();
  for (const v of ['390', '1366']) {
    const { page, log } = await L.novaPagina(b, v);
    await L.abrirCopo(page);
    const m = await page.evaluate(() => {
      const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
      return { canvas: r('canvas.cp-canvas'), palco: r('.cp-palco'), copo: r('#pm-copo'), panel: r('#product-modal .modal-panel'), body: r('#product-modal-body'), salvar: r('.cp-salvar'), cw: document.querySelector('canvas.cp-canvas').width, ch: document.querySelector('canvas.cp-canvas').height, pos: getComputedStyle(document.querySelector('#pm-copo')).position };
    });
    console.log(v, JSON.stringify(m)); console.log(JSON.stringify(log));
    await L.shot(page, 'recon-' + v);
  }
  await b.close();
})();
