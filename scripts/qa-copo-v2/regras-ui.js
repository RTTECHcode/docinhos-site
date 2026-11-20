// Q1-Q3, Q5, fluxo ate o carrinho (celular), pausados, ordem de escolha, console/404. JSON no stdout.
const L = require('./lib');
const R = {};
(async () => {
  const b = await L.launch();
  const modo = process.argv[2] || 'ativo';
  const { page, ctx, log } = await L.novaPagina(b, '390');
  await page.goto(L.BASE + '/', { waitUntil: 'networkidle' });
  R.abortadosNaCargaInicial = log.falhas.slice();
  await L.abrirCopo(page);
  R.textos = await page.evaluate(() => [...document.querySelectorAll('.choice-group')].map(g => ({ titulo: g.querySelector('h4').textContent, hint: g.querySelector('.hint').textContent, cont: g.querySelector('[data-gcount]').textContent })));
  R.descricao = await page.evaluate(() => document.querySelector('.pm-desc').textContent);
  R.pausados = await page.evaluate(() => [...document.querySelectorAll('.chip.is-unavailable .chip-name')].map(e => e.textContent));
  if (modo === 'pausado') {
    await L.shot(page, 'pausado-opcoes');
    await page.evaluate(() => document.querySelector('.chip.is-unavailable').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300); await L.shot(page, 'pausado-chip-390');
  }
  const estado = () => page.evaluate(() => ({ cont: [...document.querySelectorAll('[data-gcount]')].map(e => e.textContent), addAria: document.querySelector('#pm-add').getAttribute('aria-disabled'), addTxt: document.querySelector('#pm-add').textContent.trim() }));
  R.inicial = await estado();
  // Q2: tenta 3 brigadeiros
  await L.opt(page, 6); await L.opt(page, 7);
  const antes = await estado();
  await page.evaluate(() => document.querySelector('[data-opt="61"]').closest('label').click());
  await page.waitForTimeout(500);
  R.terceiroBrig = { antes: antes.cont[0], depois: (await estado()).cont[0], marcado61: await page.evaluate(() => document.querySelector('[data-opt="61"]').checked), ariaDisabled61: await page.evaluate(() => document.querySelector('[data-opt="61"]').getAttribute('aria-disabled')) };
  // Q3: tenta adicionar sem recheios
  R.addSemMinimos = await estado();
  await page.evaluate(() => document.querySelector('#pm-add').click());
  await page.waitForTimeout(600);
  R.erroSemMinimos = await page.evaluate(() => ({ erro: [...document.querySelectorAll('[data-gerr]')].filter(e => !e.hidden).map(e => e.textContent), toast: (document.querySelector('.toast, #toast') || {}).textContent, cartFab: !document.querySelector('#cart-fab').hidden, modalAberto: document.querySelector('#product-modal').classList.contains('is-open') }));
  await L.shot(page, 'Q3-erro-minimos-390');
  // recheios: 1 -> ainda bloqueia; 2 -> libera; 3o recheio bloqueado
  await L.opt(page, 4); R.com1Recheio = (await estado()).addAria;
  await L.opt(page, 56); R.com2Recheios = (await estado()).addAria;
  await page.evaluate(() => document.querySelector('[data-opt="57"]').closest('label').click()); await page.waitForTimeout(300);
  R.terceiroRecheio = await page.evaluate(() => ({ marcado: document.querySelector('[data-opt="57"]').checked, cont: document.querySelector('[data-gid="3"] [data-gcount]').textContent, full: document.querySelector('[data-gid="3"]').classList.contains('is-full') }));
  // frutas e toppings: max 2
  for (const i of [9, 10, 11]) await page.evaluate(i => document.querySelector('[data-opt="' + i + '"]').closest('label').click(), i);
  for (const i of [13, 14, 69]) await page.evaluate(i => document.querySelector('[data-opt="' + i + '"]').closest('label').click(), i);
  await page.waitForTimeout(500);
  R.maxFrutaTopping = await page.evaluate(() => [...document.querySelectorAll('[data-gcount]')].map(e => e.textContent));
  // ordem de escolha: limpa e escolhe kitkat antes de brownie
  for (const i of [9, 10, 11, 13, 14, 69, 4, 56, 7]) await page.evaluate(i => { const e = document.querySelector('[data-opt="' + i + '"]'); if (e && e.checked) e.closest('label').click(); }, i);
  await page.waitForTimeout(700);
  await L.opt(page, 56); await L.opt(page, 4); await page.waitForTimeout(1400);
  R.descKitkatDepoisBrownie = await page.evaluate(() => document.querySelector('#cp-desc').textContent);
  await L.shot(page, 'ordem-kitkat-depois-brownie');
  // fluxo: adiciona e abre o carrinho
  await page.evaluate(() => document.querySelector('#pm-add').click()); await page.waitForTimeout(1200);
  R.carrinho = await page.evaluate(() => { document.querySelector('#cart-fab').click(); return null; });
  await page.waitForTimeout(900);
  R.carrinhoTexto = await page.evaluate(() => (document.querySelector('#cart-modal .cart-items, #cart-items') || document.querySelector('#cart-modal')).innerText.slice(0, 400));
  await L.shot(page, 'fluxo-carrinho-390');
  R.console = log.console; R.http404 = log.http404; R.falhas = log.falhas;
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})().catch(e => { console.error('ERRO', e); process.exit(1); });
