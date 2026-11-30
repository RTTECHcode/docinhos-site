// v8 R6-03: segunda cobrança aprovada no mesmo pedido. O pedido segue com o 1º pagamento, o 2º fica em
// orders.duplicate_payment_ids (aviso no card do painel) e a auditoria recebe um aviso. Estorno do duplicado tira o aviso;
// estorno do pagamento atual com duplicado aprovado mantém o pedido pago pelo duplicado.
// Contra o banco de DESENVOLVIMENTO. Sem Mercado Pago (syncPayment recebe o pagamento pronto).
// Uso: node -r ./scripts/dev-env.js scripts/test-r6-pagamento-duplicado.js   (cria e apaga só dados "ZZR6-")
// Com R6_SEM_COLUNA=1 só confere o desvio para banco sem a coluna (antes da migração).
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const sql = require('../api/_lib/db');
const payments = require('../api/_lib/payments');
const ordersLib = require('../api/_lib/orders');
const { A } = require('../api/admin')._internal;

const NAME = 'ZZR6-dup';
const Q = (t, p = []) => sql.query(t, p);
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + String((e && e.stack) || e).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1; }
}
async function mkOrder(tag) {
  const code = 'ZZR6' + crypto.randomBytes(5).toString('hex').toUpperCase();
  const tr = ordersLib.newTrackingToken();
  const [o] = await Q(`insert into orders (code, tracking_token_hash, customer_name, customer_phone, delivery_method, items,
      subtotal_cents, delivery_fee_cents, discount_cents, points_redeemed, total_cents, payment_method, payment_status, fulfillment_status)
    values ($1, $2, $3, '11900006606', 'pickup', '[]'::jsonb, 1500, 0, 0, 0, 1500, 'pix', 'pending', 'new') returning id, code, total_cents`,
  [code, tr.hash, NAME + ' ' + tag]);
  return o;
}
let seq = 0;
const pay = (o, status, id) => ({ id: id || 880000000 + Math.floor(Math.random() * 9e6) + (++seq), status, external_reference: o.code,
  transaction_amount: o.total_cents / 100, currency_id: 'BRL', payment_method_id: 'pix', date_created: new Date().toISOString() });
const audits = code => Q(`select detail from admin_audit where username = 'mercadopago' and action = $1 and detail like $2`, [payments.DUPLICATE_PAID_ACTION, 'Pedido ' + code + ':%']);
async function cleanup() {
  await Q(`delete from admin_audit where username = 'mercadopago' and detail like 'Pedido ZZR6%'`);
  await Q(`delete from loyalty_ledger where order_id in (select id from orders where customer_name like 'ZZR6-%')`);
  await Q(`delete from orders where customer_name like 'ZZR6-%'`);
}

(async () => {
  console.log('test-r6-pagamento-duplicado');
  await cleanup();
  const semColuna = process.env.R6_SEM_COLUNA === '1';
  try {
    if (semColuna) {
      await test('sem a coluna (antes da migração): 2º aprovado não troca o pagamento, avisa na auditoria e a lista funciona', async () => {
        const o = await mkOrder('sem-coluna');
        const a = pay(o, 'approved'), b = pay(o, 'approved');
        await payments.syncPayment(sql, a);
        await payments.syncPayment(sql, b);
        await payments.syncPayment(sql, pay(o, 'refunded', b.id));
        assert.equal((await Q('select payment_id from orders where id = $1', [o.id]))[0].payment_id, String(a.id));
        assert.equal((await audits(o.code)).length, 1);
        const r = await A.orders.fn({ query: new URLSearchParams({ s: o.code.toLowerCase() }) });
        assert.deepEqual(r.orders.find(x => x.id === o.id).duplicate_payment_ids, []);
      });
      return;
    }
    const dupOf = async id => (await Q('select payment_status, payment_id, duplicate_payment_ids from orders where id = $1', [id]))[0];

    await test('2º aprovado: pedido segue com o 1º, duplicado guardado, um aviso só (reenvio não repete)', async () => {
      const o = await mkOrder('dup');
      const a = pay(o, 'approved'), b = pay(o, 'approved');
      assert.equal((await payments.syncPayment(sql, a)).outcome, 'updated');
      assert.equal((await payments.syncPayment(sql, b)).outcome, 'unchanged');
      await payments.syncPayment(sql, b);
      assert.deepEqual(await dupOf(o.id), { payment_status: 'approved', payment_id: String(a.id), duplicate_payment_ids: [String(b.id)] });
      const n = await audits(o.code);
      assert.equal(n.length, 1);
      assert.match(n[0].detail, new RegExp('pagamento ' + b.id + '.*pago pelo pagamento ' + a.id));
      // o painel recebe o campo para o aviso no card
      const r = await A.orders.fn({ query: new URLSearchParams({ s: o.code.toLowerCase() }) });
      assert.deepEqual(r.orders.find(x => x.id === o.id).duplicate_payment_ids, [String(b.id)]);
      // estornado o duplicado no Mercado Pago, o aviso some do card e o pedido segue pago pelo 1º
      await payments.syncPayment(sql, pay(o, 'refunded', b.id));
      assert.deepEqual(await dupOf(o.id), { payment_status: 'approved', payment_id: String(a.id), duplicate_payment_ids: [] });
    });

    await test('dois aprovados ao mesmo tempo: um vira o pagamento, o outro o duplicado', async () => {
      const o = await mkOrder('corrida');
      const a = pay(o, 'approved'), b = pay(o, 'approved');
      await Promise.all([payments.syncPayment(sql, a), payments.syncPayment(sql, b)]);
      const r = await dupOf(o.id);
      assert.equal(r.payment_status, 'approved');
      assert.deepEqual([r.payment_id, ...r.duplicate_payment_ids].sort(), [String(a.id), String(b.id)].sort());
    });

    await test('estorno do pagamento atual com duplicado aprovado: pedido segue pago pelo duplicado', async () => {
      const o = await mkOrder('promove');
      const a = pay(o, 'approved'), b = pay(o, 'approved');
      await payments.syncPayment(sql, a);
      await payments.syncPayment(sql, b);
      await payments.syncPayment(sql, pay(o, 'refunded', a.id));
      assert.deepEqual(await dupOf(o.id), { payment_status: 'approved', payment_id: String(b.id), duplicate_payment_ids: [] });
      // estorno também do 2º: agora sim o pedido fica estornado
      await payments.syncPayment(sql, pay(o, 'refunded', b.id));
      assert.equal((await dupOf(o.id)).payment_status, 'refunded');
    });

    await test('recusado ou pendente de outro pagamento não vira duplicado nem troca o aprovado', async () => {
      const o = await mkOrder('recusado');
      const a = pay(o, 'approved');
      await payments.syncPayment(sql, a);
      await payments.syncPayment(sql, pay(o, 'rejected'));
      await payments.syncPayment(sql, pay(o, 'pending'));
      assert.deepEqual(await dupOf(o.id), { payment_status: 'approved', payment_id: String(a.id), duplicate_payment_ids: [] });
      assert.equal((await audits(o.code)).length, 0);
    });
  } finally {
    await cleanup();
    console.log(`\n${passed} ok`);
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
