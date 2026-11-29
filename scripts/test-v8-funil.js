// Teste (banco DEV) da rota de eventos do funil: POST /api/store?a=evento, limite de taxa e "pago" idempotente.
// Dados de teste: sessão "dead7e57dead7e57", pedido falso com código ZZR7-TESTE (contexto "zzr7"), IP "zzr7-...";
// apagados no começo e no fim (só esses).
// Uso: node -r ./scripts/dev-env.js scripts/test-v8-funil.js
const assert = require('node:assert/strict');
const sql = require('../api/_lib/db');
const funnel = require('../api/_lib/funnel');
const store = require('../api/store');
const { FUNNEL_MAX_PER_IP } = store._internal;
const SESS = 'dead7e57dead7e57';
const ORDER = { id: -7, code: 'ZZR7-TESTE' };
const ip = () => 'zzr7-' + Math.random().toString(36).slice(2, 10);
const cleanup = async () => {
  await sql.query(`delete from funnel_events where sessao = $1 or (evento = 'pago' and contexto = 'zzr7')`, [SESS]);
  await sql.query(`delete from rate_hits where ip like 'zzr7-%'`);
};
function post(body, address, method = 'POST') {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200, setHeader() {},
      status(c) { this.statusCode = c; return this; },
      json(d) { resolve({ status: this.statusCode, body: d }); return this; },
      end() { resolve({ status: this.statusCode }); return this; }
    };
    Promise.resolve(store({ method, query: { a: 'evento' }, headers: { 'x-real-ip': address }, body }, res)).catch(reject);
  });
}
let passed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('ok   -', name); } catch (e) { console.error('FAIL -', name, '\n      ', e.message); process.exitCode = 1; }
}
const count = async (where, args = []) => Number((await sql.query(`select count(*)::int n from funnel_events where ${where}`, args))[0].n);

(async () => {
  await cleanup();
  await t('evento válido grava 204 e uma linha, sem IP; utm fora da lista vira "outro"', async () => {
    const r = await post(JSON.stringify({ e: 'carrinho_adicionou', s: SESS, u: 'tiktok' }), ip());
    assert.equal(r.status, 204);
    const [row] = await sql.query(`select * from funnel_events where sessao = $1`, [SESS]);
    assert.equal(row.evento, 'carrinho_adicionou');
    assert.equal(row.utm_source, 'outro');
    assert.deepEqual(Object.keys(row).sort(), ['contexto', 'evento', 'id', 'momento', 'ref', 'sessao', 'utm_source']);
  });
  await t('nome inválido e "pago" vindo do navegador são recusados com 400 e não gravam', async () => {
    const antes = await count('sessao = $1', [SESS]);
    for (const e of ['pago', 'qualquer', '']) assert.equal((await post({ e, s: SESS }, ip())).status, 400);
    assert.equal(await count('sessao = $1', [SESS]), antes);
  });
  await t('GET na ação evento = 405', async () => { assert.equal((await post(undefined, ip(), 'GET')).status, 405); });
  await t('limite de taxa: passou do teto por IP = 429 e não grava', async () => {
    const a = ip();
    await sql.query(`insert into rate_hits (scope, ip, minute, n) values ('funnel_event', $1, date_trunc('minute', now()) - interval '2 minutes', $2)`, [a, FUNNEL_MAX_PER_IP]);
    const antes = await count('sessao = $1', [SESS]);
    const r = await post({ e: 'loja_abriu', s: SESS }, a);
    assert.equal(r.status, 429);
    assert.equal(r.body.code, 'rate_limited');
    assert.equal(await count('sessao = $1', [SESS]), antes);
  });
  await t('"pago" é idempotente: chamar 3 vezes grava uma linha só, sem sessão, origem nem código do pedido', async () => {
    for (let i = 0; i < 3; i++) await funnel.recordPaid(sql, ORDER, 'zzr7');
    assert.equal(await count(`evento = 'pago' and contexto = 'zzr7'`), 1);
    const [row] = await sql.query(`select * from funnel_events where evento = 'pago' and contexto = 'zzr7'`);
    assert.equal(row.sessao, null);
    assert.equal(row.utm_source, null);
    assert.ok(!JSON.stringify(row).includes('ZZR7-TESTE'));
  });
  await cleanup();
  console.log(`${passed} teste(s) passaram.`);
})().catch(e => { console.error(e); process.exitCode = 1; });
