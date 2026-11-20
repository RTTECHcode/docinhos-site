// Catalogo visual: cada ingrediente e combinacoes, so o canvas (1366, dpr 2). Para V2-V5.
const L = require('./lib');
const path = require('node:path');
const ESTADOS = {
  'b-chocolate': [6], 'b-ninho': [7], 'b-oreo': [61], 'b-kinder': [8], 'b-choc+ninho': [6, 7], 'b-ninho+oreo': [7, 61],
  'r-bis+brownie': [6, 57, 4], 'r-kitkat+oreopedacos': [6, 56, 5], 'r-brownie+kitkat': [6, 4, 56], 'r-bis+kitkat': [6, 57, 56], 'r-brownie+oreopedacos': [6, 4, 5],
  'f-banana': [6, 4, 56, 9], 'f-morango': [6, 4, 56, 11], 'f-uva': [6, 4, 56, 10], 'f-banana+uva': [6, 4, 56, 9, 10], 'f-morango+uva': [6, 4, 56, 11, 10], 'f-morango+banana': [6, 4, 56, 11, 9],
  't-nutella': [6, 4, 56, 13], 't-ovomaltine': [6, 4, 56, 14], 't-ferrero': [6, 4, 56, 69], 't-oreo': [6, 4, 56, 15], 't-kinder': [6, 4, 56, 72], 't-brownie': [6, 4, 56, 12],
  't-tubesavela': [6, 4, 56, 71], 't-tubesmorango': [6, 4, 56, 70], 't-nutella+ferrero': [6, 4, 56, 13, 69], 't-ovomaltine+oreo': [6, 4, 56, 14, 15], 't-nutella+tubesmorango': [6, 4, 56, 13, 70], 't-kinder+brownie': [6, 4, 56, 72, 12],
  'cheio-max': [6, 7, 4, 56, 11, 10, 13, 69]
};
(async () => {
  const b = await L.launch();
  const tam = process.argv[2] || '300';
  const tid = { '250': 1, '300': 2, '500': 3 }[tam];
  const { page } = await L.novaPagina(b, '1366', { deviceScaleFactor: 2 });
  await L.abrirCopo(page);
  await L.tamanho(page, tid);
  let atual = [];
  const so = process.argv[3] ? process.argv[3].split(',') : null;
  for (const [nome, ids] of Object.entries(ESTADOS)) {
    if (so && !so.some(s => nome.startsWith(s))) continue;
    for (const id of atual.filter(i => !ids.includes(i))) await L.opt(page, id);
    for (const id of ids.filter(i => !atual.includes(i))) await L.opt(page, id);
    atual = ids.slice();
    await page.waitForTimeout(1700);
    await page.locator('canvas.cp-canvas').screenshot({ path: path.join(L.OUT, `cat-${tam}-${nome}.png`) });
  }
  await b.close();
})();
