// Teste puro (sem banco e sem rede) do aviso de pedido pago no WhatsApp da Gigi (api/_lib/whatsapp-gigi.js).
const assert = require('node:assert/strict');
const wa = require('../api/_lib/whatsapp-gigi');
let n = 0;
const t = async (nome, fn) => { await fn(); n++; console.log('ok   -', nome); };
const CFG = { phone: '5511987882303', apikey: 'abc123' };
const ORDER = {
  id: 7, code: 'X1', public_code: 'DG-1234', customer_name: 'Ana  Souza', customer_phone: '(11) 99999-0000', delivery_method: 'delivery',
  address: 'Rua A, 10 - Centro, Osasco', delivery_fee_cents: 800, discount_cents: 500, coupon_code: 'OI10', total_cents: 4300,
  payment_method: 'pix', notes: 'sem granulado', scheduled_for: null,
  items: [{ name: 'Copo da felicidade', size: '500 ml', extras: ['Nutella', 'Morango'], qty: 2, unit_total_cents: 2000 },
          { name: 'Brigadeiro', size: null, extras: [], qty: 1, unit_total_cents: 0, reward: true }]
};
// sql falso: responde ao update de marca com a linha do pedido (ou nada) e guarda as consultas.
const fakeSql = row => { const q = []; return { q, query: async (text, p) => { q.push([text, p]); return /set gigi_whatsapp_at = now\(\)/.test(text) ? (row ? [row] : []) : []; } }; };
const okFetch = calls => async url => { calls.push(url); return { ok: true, status: 200, text: async () => 'Message queued.' }; };

(async () => {
  await t('sem as duas variáveis (ou inválidas) fica desligado', () => {
    assert.equal(wa.config({}), null);
    assert.equal(wa.config({ CALLMEBOT_PHONE: '11987882303', CALLMEBOT_APIKEY: 'abc123' }), null); // sem 55
    assert.equal(wa.config({ CALLMEBOT_PHONE: '5511987882303', CALLMEBOT_APIKEY: 'a b&c' }), null);
    assert.deepEqual(wa.config({ CALLMEBOT_PHONE: '+55 (11) 98788-2303', CALLMEBOT_APIKEY: ' abc123 ' }), CFG);
  });
  await t('mensagem traz código, itens, total, cliente, entrega e link do painel', () => {
    const m = wa.orderMessage(ORDER, { base: 'https://x.com.br' });
    for (const s of ['*Novo pedido DG-1234* (pago ✓)', '• 2x Copo da felicidade (500 ml)', 'Nutella, Morango', '• 1x Brigadeiro', 'prêmio do Clube',
      'Frete: R$ 8,00', 'Cupom OI10: − R$ 5,00', '*Total: R$ 43,00*', 'Nome: Ana Souza', 'WhatsApp: (11) 99999-0000',
      'Entrega: Rua A, 10 - Centro, Osasco', 'Pagamento: Pix', 'Obs.: sem granulado', 'Painel: https://x.com.br/painel/#pedidos']) assert.ok(m.includes(s), s);
    const p = wa.orderMessage({ ...ORDER, delivery_method: 'pickup', notes: '', payment_method: 'mercadopago_card', delivery_fee_cents: 0 }, { base: 'https://x' });
    assert.ok(p.includes('Retirada em:') && p.includes('Pagamento: Cartão') && !p.includes('Obs.') && !p.includes('Frete'));
  });
  await t('desligado: não consulta o banco nem a rede', async () => {
    const sql = fakeSql(ORDER), calls = [];
    const r = await wa.notifyPaid(sql, 7, { cfg: null, fetch: okFetch(calls) });
    // cfg null cai no config() do ambiente do teste, que não tem CALLMEBOT_*
    assert.equal(r.skipped, 'disabled'); assert.equal(sql.q.length, 0); assert.equal(calls.length, 0);
  });
  await t('pago: envia uma vez para o número e a chave configurados', async () => {
    const sql = fakeSql(ORDER), calls = [];
    const r = await wa.notifyPaid(sql, 7, { cfg: CFG, fetch: okFetch(calls), base: 'https://x' });
    assert.equal(r.ok, true); assert.equal(calls.length, 1);
    const u = new URL(calls[0]);
    assert.equal(u.origin + u.pathname, wa.API_URL);
    assert.equal(u.searchParams.get('phone'), CFG.phone); assert.equal(u.searchParams.get('apikey'), CFG.apikey);
    assert.ok(u.searchParams.get('text').includes('DG-1234'));
    assert.equal(sql.q.length, 1); // não desfaz a marca
  });
  await t('já enviado (ou não elegível): não envia de novo', async () => {
    const sql = fakeSql(null), calls = [];
    const r = await wa.notifyPaid(sql, 7, { cfg: CFG, fetch: okFetch(calls) });
    assert.equal(r.skipped, 'already_or_not_eligible'); assert.equal(calls.length, 0);
  });
  await t('falha no envio (chave errada, HTTP ou rede): desfaz a marca para tentar de novo', async () => {
    const fails = [async () => ({ ok: true, status: 200, text: async () => '<p>APIKey is invalid.</p>' }),
                   async () => ({ ok: false, status: 503, text: async () => '' }),
                   async () => { throw new Error('rede'); }];
    for (const f of fails) {
      const sql = fakeSql(ORDER);
      const r = await wa.notifyPaid(sql, 7, { cfg: CFG, fetch: f });
      assert.equal(r.ok, false);
      assert.ok(/gigi_whatsapp_at = null/.test(sql.q[1][0]));
    }
  });
  await t('sem a coluna (falta migração): não lança e não envia', async () => {
    const calls = [];
    const sql = { query: async () => { const e = new Error('column does not exist'); e.code = '42703'; throw e; } };
    const r = await wa.notifyPaid(sql, 7, { cfg: CFG, fetch: okFetch(calls) });
    assert.equal(r.skipped, 'error'); assert.equal(calls.length, 0);
  });
  console.log(`\n${n} teste(s) passaram.`);
})().catch(e => { console.error(e); process.exit(1); });
