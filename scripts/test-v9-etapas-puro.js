// v9 polimento (puro, sem banco): sabores do copo por etapa, na ordem de montagem (public/copo/etapas.js).
// Uso: node scripts/test-v9-etapas-puro.js
const assert = require('node:assert/strict');
const E = require('../public/copo/etapas.js');
const ordersLib = require('../api/_lib/orders.js');

let ok = 0;
const t = (nome, fn) => { fn(); ok++; console.log('ok   - ' + nome); };

t('ordem Brigadeiro, Recheio, Fruta, Topping, sem prefixo, com quantidade', () => {
  const g = E.agrupar(['Topping - Nutella x2', 'Brigadeiro de Ninho', 'Fruta - Morango', 'Recheio de Bis', 'Brigadeiro de Chocolate']);
  assert.deepEqual(g.map(x => x.titulo), ['Brigadeiro', 'Recheio', 'Fruta', 'Topping']);
  assert.deepEqual(g[0].itens, ['Ninho', 'Chocolate']);
  assert.deepEqual(g[3].itens, ['Nutella ×2']);
});
t('carrinho ({ name, qty }) e etapa pelo grupo do cardápio vence o nome', () => {
  const grupo = { 'Brigadeiro redondinho tradicional': 'topping' };
  const g = E.agrupar([{ name: 'Brigadeiro redondinho tradicional', qty: 1 }, { name: 'Brigadeiro de Oreo', qty: 2 }], n => grupo[n] || null);
  assert.deepEqual(g, [{ etapa: 'brigadeiro', titulo: 'Brigadeiro', itens: ['Oreo ×2'] }, { etapa: 'topping', titulo: 'Topping', itens: ['Brigadeiro redondinho tradicional'] }]);
});
t('sem adicional de copo (açaí): null, a tela mostra a lista simples', () => {
  assert.equal(E.agrupar(['Nutella', 'Banana']), null);
  assert.equal(E.agrupar([]), null);
  assert.equal(E.agrupar(null), null);
});
t('grupos do cardápio', () => {
  assert.equal(E.etapaDoGrupo('brigadeiro Escolha o brigadeiro'), 'brigadeiro');
  assert.equal(E.etapaDoGrupo('Escolha sua fruta'), 'fruta');
  assert.equal(E.etapaDoGrupo('Recheio de brigadeiro'), 'recheio');
  assert.equal(E.etapaDoGrupo('topping Escolha o topping'), 'topping');
  assert.equal(E.etapaDoGrupo('complementos Escolha seus complementos'), 'complemento');
  assert.equal(E.etapaDoGrupo('Tamanho'), null);
});
t('acompanhamento: publicItems leva só os nomes dos adicionais (sem preço nem id)', () => {
  const [i] = ordersLib.publicItems([{ product_id: 69, name: 'Copo', size: 'Copo 300ml', qty: 1, unit_total_cents: 3500, extras: ['Fruta - Uva', 'Topping - Nutella x2'], extra_ids: [{ id: 10, qty: 1 }] }]);
  assert.deepEqual(i, { name: 'Copo', size: 'Copo 300ml', qty: 1, reward: false, extras: ['Fruta - Uva', 'Topping - Nutella x2'] });
});
t('"Aguardando entrega" aparece ao cliente como "Aguardando o entregador" (retirada: "Pronto para retirada")', () => {
  assert.equal(ordersLib.displayStatus({ fulfillment_status: 'awaiting_delivery', payment_status: 'approved', delivery_method: 'delivery' }).label, 'Aguardando o entregador');
  assert.equal(ordersLib.displayStatus({ fulfillment_status: 'awaiting_delivery', payment_status: 'approved', delivery_method: 'pickup' }).label, 'Pronto para retirada');
});
console.log(`\n${ok} ok`);
