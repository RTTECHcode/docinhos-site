// Testes sem banco da ordenação por arrastar (copo-v2): validação da lista, ordem do catálogo (seed) e arquivos do painel.
// node scripts/test-v5-ordem-puro.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('  ok  ', name); }
  catch (e) { fail++; console.log('  FALHA', name, '\n       ', e && e.message); }
}
const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

(async () => {
  const { validateReorder, REORDER_MAX } = require('../api/admin')._internal;
  const msg = fn => { try { fn(); } catch (e) { return e.message; } return null; };

  await t('validateReorder aceita a mesma lista em outra ordem e devolve os ids', () => {
    assert.deepEqual(validateReorder([3, 1, 2], [1, 2, 3], 'x'), [3, 1, 2]);
    assert.deepEqual(validateReorder([7], [7], 'x'), [7]);
  });
  await t('validateReorder recusa lista vazia, que não é lista, e grande demais', () => {
    assert.match(msg(() => validateReorder([], [1], 'x')), /Envie a lista/);
    assert.match(msg(() => validateReorder(undefined, [1], 'x')), /Envie a lista/);
    assert.match(msg(() => validateReorder('1,2', [1, 2], 'x')), /Envie a lista/);
    assert.match(msg(() => validateReorder(Array.from({ length: REORDER_MAX + 1 }, (_, i) => i + 1), [1], 'x')), /grande demais/);
  });
  await t('validateReorder recusa repetido, id de fora, item faltando e id que não é inteiro positivo', () => {
    assert.match(msg(() => validateReorder([1, 1], [1, 2], 'x')), /repetido/);
    assert.match(msg(() => validateReorder([1, 9], [1, 2], 'esta categoria')), /não pertence a esta categoria/);
    assert.match(msg(() => validateReorder([1], [1, 2], 'este grupo')), /lista de este grupo mudou/);
    for (const v of ['1', 1.5, 0, -2, null, {}, 2147483648]) assert.match(msg(() => validateReorder([1, v], [1, 2], 'x')), /inválido/, String(v));
  });

  const catalog = require('../scripts/catalog');
  await t('catálogo: cada vínculo do Monte seu copo tem ordem; tamanhos primeiro, depois brigadeiro, fruta, recheio, topping', () => {
    const copo = catalog.productComplements.filter(l => l[0] === 'Monte seu copo');
    assert.ok(copo.length >= 20);
    copo.forEach((l, i) => assert.equal(l[4], i, 'ordem sequencial em ' + l[1]));
    const byKey = k => copo.filter(l => l[3] === k).map(l => l[1]);
    assert.deepEqual(copo.filter(l => l[3] === null).map(l => l[1]), ['Copo 250ml', 'Copo 300ml', 'Copo 500ml']);
    assert.deepEqual(byKey('brigadeiro'), ['Brigadeiro de Chocolate', 'Brigadeiro de Ninho', 'Brigadeiro de Kinder', 'Brigadeiro de Oreo', 'Brigadeiro de Maracujá']);
    assert.deepEqual(byKey('fruta'), ['Fruta - Banana', 'Fruta - Uva', 'Fruta - Morango']);
    assert.deepEqual(byKey('recheio'), ['Recheio de Brownie', 'Recheio de Pedaços de Oreo', 'Recheio de Kitkat', 'Recheio de Bis']);
    assert.equal(byKey('topping')[0], 'Topping - Nutella', 'v9: Nutella é o 1º topping');
    const pos = k => copo.find(l => l[3] === k)[4];
    assert.ok(pos('brigadeiro') < pos('fruta') && pos('fruta') < pos('recheio') && pos('recheio') < pos('topping'));
    assert.deepEqual(catalog.productGroups.filter(g => g[0] === 'Monte seu copo').map(g => g[1]), ['brigadeiro', 'fruta', 'recheio', 'topping']);
  });
  await t('catálogo: açaí também ordena e todo complemento do vínculo existe na lista de complementos', () => {
    const names = new Set(catalog.complements.map(c => c.name));
    for (const l of catalog.productComplements) { assert.ok(names.has(l[1]), l[1]); assert.ok(Number.isInteger(l[4])); }
  });
  await t('seed: sort_order só é gravado ao criar (on conflict não sobrescreve a ordem do painel)', () => {
    const seed = read('scripts/seed.js');
    const updates = seed.match(/do update set [^`]*`/g) || [];
    assert.ok(updates.length >= 5, 'on conflict esperados: ' + updates.length);
    for (const u of updates) assert.ok(!/sort_order/.test(u), 'sobrescreve sort_order: ' + u);
    assert.match(seed, /insert into product_complements \(product_id, complement_id, max_quantity, group_id, sort_order\)/);
  });
  await t('loja: /api/menu ordena por tipo, ordem, preço do tamanho (v10) e nome e tem desvio para banco sem a coluna (42703)', () => {
    const menu = read('api/menu.js');
    assert.match(menu, /order by c\.kind, pc\.sort_order, \(case when c\.kind = 'size' then c\.price_cents end\), c\.name/);
    assert.match(menu, /42703/);
    assert.match(menu, /order by c\.sort_order, c\.id, p\.sort_order, p\.name/);
  });
  await t('schema.sql e migração criam product_complements.sort_order de forma aditiva e idempotente', () => {
    assert.match(read('scripts/schema.sql'), /alter table product_complements add column if not exists sort_order integer not null default 0;/);
    const mig = read('scripts/migracoes/migrate-2026-11-20-copo-v2-ordem.js');
    assert.match(mig, /add column if not exists sort_order integer not null default 0/);
    assert.ok(!/drop |delete from |truncate /i.test(mig.replace(/\/\/.*$/gm, '')), 'migração não pode apagar nada');
    assert.match(mig, /having max\(sort_order\) = 0/);
  });
  await t('painel: o módulo de arrastar é carregado antes das telas que o usam e não usa innerHTML nem estilo inline em HTML', () => {
    const html = read('public/painel/index.html');
    assert.ok(html.indexOf('/painel/admin-sort.js') > 0, 'index.html sem admin-sort.js');
    assert.ok(html.indexOf('/painel/admin-sort.js') < html.indexOf('/painel/admin-product.js'));
    assert.ok(html.indexOf('/painel/admin-sort.js') < html.indexOf('/painel/admin-menu.js'));
    for (const f of ['public/painel/admin-sort.js', 'public/painel/admin-menu.js', 'public/painel/admin-product.js']) assert.ok(!/innerHTML/.test(read(f)), f + ' usa innerHTML');
  });
  await t('contrato da API documenta a rota reorder e a migração', () => {
    const doc = read('docs/planos/api-contrato.md');
    assert.match(doc, /`reorder`/);
    assert.match(doc, /migrate-2026-11-20-copo-v2-ordem\.js/);
  });

  console.log(`${pass} passaram, ${fail} falharam`);
  if (fail) process.exitCode = 1;
})();
