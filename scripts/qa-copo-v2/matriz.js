// Matriz de prints: 4 telas x 3 tamanhos x estados. Saida em %LOCALAPPDATA%\gigi-tools\copo-v2\c3\
const L = require('./lib');
const TAM = { '250': 1, '300': 2, '500': 3 };
const PASSOS = [
  ['1-vazio', []],
  ['2-brig1', [6]],
  ['3-brig2-brownie-kitkat', [7, 4, 56]],
  ['4-frutas-morango-uva', [11, 10]],
  ['5-toppings-nutella-ferrero', [13, 69]],
  ['6-desmarcado', 'limpar']
];
(async () => {
  const b = await L.launch();
  const resumo = {};
  const so = process.argv[2] ? process.argv[2].split(',') : Object.keys(L.VIEWS);
  for (const v of so) {
    const { page, log } = await L.novaPagina(b, v);
    for (const [tn, tid] of Object.entries(TAM)) {
      await L.abrirCopo(page);
      await L.tamanho(page, tid);
      await L.espera(page, 900);
      const marcados = [];
      for (const [nome, ids] of PASSOS) {
        if (ids === 'limpar') {
          for (const id of marcados.slice().reverse()) await L.opt(page, id);
          marcados.length = 0;
        } else {
          for (const id of ids) { await L.opt(page, id); marcados.push(id); await page.waitForTimeout(120); }
        }
        await L.espera(page, 1500);
        await L.shot(page, `${v}-${tn}-${nome}`);
      }
      // fecha para a proxima
      await page.evaluate(() => { const c = document.querySelector('#product-modal .modal-close, #product-modal [data-close]'); if (c) c.click(); });
      await page.waitForTimeout(600);
    }
    resumo[v] = log;
    await page.context().close();
  }
  console.log(JSON.stringify(resumo, null, 1));
  await b.close();
})();
