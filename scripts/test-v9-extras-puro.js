// Testes sem banco da v9: "Pedir de novo" (remontar itens com o cardápio atual) e "Pedir avaliação" no painel.
// node scripts/test-v9-extras-puro.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok  ', name); }
  catch (e) { fail++; console.log('  FALHA', name, '\n       ', e && e.message); }
}
const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const { montar, aviso } = require('../public/pedir-de-novo.js');
const { reorderItems } = require('../api/_lib/orders');
const { priceItems } = require('../api/order')._internal;

// Cardápio no formato do /api/menu: copo com tamanho e grupos (brigadeiro obrigatório, topping opcional) e um docinho simples.
function cardapio(over = {}) {
  const copo = {
    id: 6, name: 'Monte seu copo', priceCents: null, groups: [
      { id: 1, label: 'Brigadeiro', minChoices: 1, maxChoices: 1 },
      { id: 2, label: 'Topping', minChoices: 0, maxChoices: 2 }
    ],
    complements: [
      { id: 60, kind: 'size', name: '250 ml', priceCents: 1800 },
      { id: 61, kind: 'size', name: '300 ml', priceCents: 2200 },
      { id: 70, kind: 'additional', name: 'Ninho', priceCents: 0, groupId: 1, maxQuantity: 1 },
      { id: 71, kind: 'additional', name: 'Tradicional', priceCents: 0, groupId: 1, maxQuantity: 1 },
      { id: 80, kind: 'additional', name: 'Granulado', priceCents: 200, groupId: 2, maxQuantity: 1 },
      { id: 81, kind: 'additional', name: 'Morango', priceCents: 400, groupId: 2, maxQuantity: 1 }
    ]
  };
  const doce = { id: 2, name: 'Brigadeiro', priceCents: 350, complements: [], groups: [] };
  for (const [k, v] of Object.entries(over)) {
    const [pid, cid] = k.split(':').map(Number);
    const p = [copo, doce].find(x => x.id === pid);
    if (cid) Object.assign(p.complements.find(c => c.id === cid), v); else Object.assign(p, v);
  }
  return [{ id: 1, name: 'Doces', products: [copo, doce] }];
}
const pedidoNovo = [
  { product_id: 6, name: 'Monte seu copo', qty: 1, size_id: 61, size: '300 ml', extras: [{ id: 70, name: 'Ninho', qty: 1 }, { id: 81, name: 'Morango', qty: 1 }] },
  { product_id: 2, name: 'Brigadeiro', qty: 4, size_id: null, size: null, extras: [] }
];

console.log('Pedir de novo (public/pedir-de-novo.js)');
t('remonta com os preços de AGORA (nunca o preço antigo)', () => {
  const r = montar(pedidoNovo, cardapio({ '6:61': { priceCents: 2500 } }));
  assert.deepEqual(r.fora, []);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].unitTotal, 2500 + 0 + 400);
  assert.deepEqual(r.items[0].size, { id: 61, name: '300 ml', priceCents: 2500 });
  assert.deepEqual(r.items[0].extras.map(x => x.id), [70, 81]);
  assert.equal(r.items[1].qty, 4);
  assert.equal(r.items[1].unitTotal, 350);
});
t('produto pausado fica de fora e entra no aviso', () => {
  const r = montar(pedidoNovo, cardapio({ 2: { unavailable: true, paused: true } }));
  assert.equal(r.items.length, 1);
  assert.deepEqual(r.fora, ['Brigadeiro']);
  assert.match(aviso(r.fora, true), /Ficou de fora .*Brigadeiro/);
});
t('produto removido do cardápio fica de fora (usa o nome gravado)', () => {
  const menu = cardapio(); menu[0].products.pop();
  assert.deepEqual(montar(pedidoNovo, menu).fora, ['Brigadeiro']);
});
t('complemento opcional pausado: item entra sem ele, com aviso', () => {
  const r = montar(pedidoNovo, cardapio({ '6:81': { unavailable: true } }));
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items[0].extras.map(x => x.id), [70]);
  assert.equal(r.items[0].unitTotal, 2200);
  assert.deepEqual(r.fora, ['Morango (Monte seu copo)']);
});
t('escolha obrigatória pausada (brigadeiro): o copo inteiro fica de fora', () => {
  const r = montar(pedidoNovo, cardapio({ '6:70': { unavailable: true } }));
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].productId, 2);
  assert.equal(r.fora.length, 1);
  assert.match(r.fora[0], /^Monte seu copo \(Ninho\)$/);
});
t('tamanho pausado: o item fica de fora', () => {
  const r = montar(pedidoNovo, cardapio({ '6:61': { unavailable: true } }));
  assert.deepEqual(r.fora, ['Monte seu copo (300 ml)']);
});
t('pedido antigo (sem ids): acha tamanho e adicionais pelo nome do mesmo produto', () => {
  const antigo = [{ product_id: 6, name: 'Monte seu copo', qty: 2, size_id: null, size: '250 ml', extras: [{ id: null, name: 'Tradicional', qty: 1 }, { id: null, name: 'granulado', qty: 1 }] }];
  const r = montar(antigo, cardapio());
  assert.deepEqual(r.fora, []);
  assert.equal(r.items[0].size.id, 60);
  assert.deepEqual(r.items[0].extras.map(x => x.id), [71, 80]);
  assert.equal(r.items[0].unitTotal, 1800 + 200);
  assert.equal(r.items[0].qty, 2);
});
t('quantidade do adicional respeita o máximo atual; lixo é ignorado', () => {
  const r = montar([null, 'x', { product_id: 6, qty: 1, size_id: 60, extras: [{ id: 70, qty: 5 }, { id: 70, qty: 1 }] }], cardapio());
  assert.equal(r.items.length, 1);
  assert.deepEqual(r.items[0].extras.map(x => [x.id, x.qty]), [[70, 1]]);
});
t('aviso: vazio quando nada ficou de fora; texto próprio quando nada entrou', () => {
  assert.equal(aviso([], true), '');
  assert.match(aviso(['A', 'A', 'B'], false), /^Nenhum item deste pedido está disponível agora: A, B\.$/);
});

console.log('Servidor: itens gravados e reorder');
const catalog = {
  products: new Map([[6, { id: 6, name: 'Monte seu copo', price_cents: null }]]),
  complements: new Map([[6, new Map([
    [61, { id: 61, name: '300 ml', price_cents: 2200, kind: 'size', max_quantity: 1, group_id: null }],
    [70, { id: 70, name: 'Ninho', price_cents: 0, kind: 'additional', max_quantity: 1, group_id: 1 }],
    [81, { id: 81, name: 'Morango', price_cents: 400, kind: 'additional', max_quantity: 2, group_id: 2 }]
  ])]]),
  groups: new Map()
};
t('priceItems grava size_id e extra_ids (ids na mesma ordem de extras)', () => {
  const r = priceItems([{ product_id: 6, size_id: 61, qty: 1, extras: [{ id: 70, qty: 1 }, { id: 81, qty: 2 }] }], catalog);
  assert.equal(r.items[0].size_id, 61);
  assert.deepEqual(r.items[0].extra_ids, [{ id: 70, qty: 1 }, { id: 81, qty: 2 }]);
  assert.deepEqual(r.items[0].extras, ['Ninho', 'Morango x2']);
});
t('reorderItems: ids quando gravados; nomes "x2" viram qty; prêmio do Clube fora; sem preço', () => {
  const stored = [
    { product_id: 6, name: 'Monte seu copo', size: '300 ml', size_id: 61, extras: ['Ninho', 'Morango x2'], extra_ids: [{ id: 70, qty: 1 }, { id: 81, qty: 2 }], qty: 1, unit_total_cents: 3000 },
    { product_id: 2, name: 'Brigadeiro', size: null, extras: ['Granulado x3'], qty: 2, unit_total_cents: 350 },
    { product_id: 9, name: 'Brinde', reward: true, qty: 1, unit_total_cents: 0 }
  ];
  const r = reorderItems(stored);
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { product_id: 6, name: 'Monte seu copo', qty: 1, size_id: 61, size: '300 ml', extras: [{ id: 70, name: 'Ninho', qty: 1 }, { id: 81, name: 'Morango', qty: 2 }] });
  assert.deepEqual(r[1].extras, [{ id: null, name: 'Granulado', qty: 3 }]);
  assert.equal(r[1].size_id, null);
  assert.ok(!JSON.stringify(r).includes('unit_total'), 'reorder não leva preço');
  assert.deepEqual(reorderItems(null), []);
});
t('order-status e conta mandam reorder (e nada de telefone/endereço novo)', () => {
  const os = read('api/order-status.js');
  assert.match(os, /reorder: reorderItems\(row\.items\)/);
  assert.match(read('api/customer.js'), /reorder: ordersLib\.reorderItems\(o\.items\)/);
});

console.log('Ligações nas páginas');
t('loja carrega pedir-de-novo.js antes do app.js e aplica depois do cardápio', () => {
  const html = read('public/index.html');
  assert.ok(html.indexOf('/pedir-de-novo.js') > 0 && html.indexOf('/pedir-de-novo.js') < html.indexOf('/app.js'));
  const app = read('public/app.js');
  assert.match(app, /observeCats\(\);\r?\n  aplicarPedirDeNovo\(\);/); // \r?\n: os arquivos do projeto sao CRLF
  assert.match(app, /existing\.qty \+ it\.qty/, 'soma ao carrinho, não apaga');
});
t('conta e página do pedido guardam em sessionStorage e abrem a loja', () => {
  for (const f of ['public/conta/conta.js', 'public/pedido.js']) {
    const s = read(f);
    assert.match(s, /sessionStorage\.setItem\('dg-pedir-de-novo'/, f);
    assert.match(s, /location\.href = '\/\?pedir-de-novo=1'/, f);
  }
  assert.match(read('public/pedido.html'), /id="t-reorder-btn"/);
});

console.log('Pedir avaliação (painel)');
t('texto do WhatsApp: primeiro nome, código e link do Google', () => {
  const src = read('public/painel/admin.js');
  const m = /DG\.reviewText = ([\s\S]*?Obrigada!');/.exec(src);
  assert.ok(m, 'DG.reviewText encontrado');
  const reviewText = eval(m[1]); // eslint-disable-line no-eval
  const txt = reviewText({ customer_name: 'Ana Maria Souza', public_code: 'DG-1234' }, 'https://g.page/r/abc/review');
  assert.match(txt, /^Oi, Ana! /);
  assert.match(txt, /DG-1234/);
  assert.match(txt, /https:\/\/g\.page\/r\/abc\/review/);
  assert.ok(txt.length < 300, 'mensagem curta');
});
t('botão só para concluído, com link configurado; servidor recusa pedido não concluído', () => {
  const src = read('public/painel/admin.js');
  assert.match(src, /const done = o\.fulfillment_status === 'completed' \|\| o\.fulfillment_status === 'delivered';/);
  assert.match(src, /if \(!done \|\| !reviewUrl/);
  const adm = read('api/admin.js');
  assert.match(adm, /A\.review_request = \{ m: 'POST'/);
  assert.match(adm, /\['completed', 'delivered'\]\.includes\(row\.fulfillment_status\)/);
  assert.match(adm, /review_url: await reviewUrlNow\(\)/);
});

console.log('Convite "Avaliar no Google" só depois de concluído (gifts.postPayment)');
(async () => {
  const gifts = require('../api/_lib/gifts');
  const fakeSql = { query: async () => [] }; // sem ajuste salvo = link padrão
  const pp = st => gifts.postPayment(fakeSql, { payment_status: 'approved', fulfillment_status: st });
  for (const st of ['new', 'accepted', 'preparing', 'ready', 'awaiting_delivery', 'cancelled']) {
    const r = await pp(st);
    if (r === null) { pass++; console.log('  ok   ', 'pago e ' + st + ': sem convite'); } else { fail++; console.log('  FALHA', 'pago e ' + st + ' devolveu convite'); }
  }
  for (const st of ['completed', 'delivered']) {
    const r = await pp(st);
    if (r && /^https:/.test(r.review_url)) { pass++; console.log('  ok   ', 'pago e ' + st + ': com convite'); } else { fail++; console.log('  FALHA', st + ' sem convite'); }
  }
  const naoPago = await gifts.postPayment(fakeSql, { payment_status: 'pending', fulfillment_status: 'completed' });
  if (naoPago === null) { pass++; console.log('  ok   ', 'concluído sem pagamento aprovado: sem convite'); } else { fail++; console.log('  FALHA não pago'); }
  console.log(`\n${pass} ok, ${fail} falha(s)`);
  if (fail) process.exitCode = 1;
})();
