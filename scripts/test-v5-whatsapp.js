// Testes v5 B4: promoções por WhatsApp com mensagem livre (api/_lib/whatsapp.js + ações wa_* do admin), contra o banco de DESENVOLVIMENTO.
//  Funções puras (variáveis, máscara, link), permissões (admin x equipe x sem login), filtros de público, consentimento,
//  campanha (lista congelada, link wa.me, marca de enviado, retomar), modelos e entrada inválida.
// Uso: node -r ./scripts/dev-env.js scripts/test-v5-whatsapp.js
//  - Exige a migração scripts/migracoes/migrate-2026-11-17-v5-whatsapp.js já rodada no banco de dev.
//  - Usuários do painel "zz-v5-b4-*", clientes/pedidos "ZZ-v5-b4", cupons "ZZV5B4-*", campanhas e modelos de teste apagados no final.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const sql = require('../api/_lib/db');
const adminHandler = require('../api/admin');
const auth = require('../api/_lib/auth');
const wa = require('../api/_lib/whatsapp');

const P = 'ZZ-v5-b4';
const U = 'zz-v5-b4-';
const Q = (t, p = []) => sql.query(t, p);
const HOST = 'painel.test.local';
process.env.APP_ENV = 'development';
let ipN = 0;
const nextIp = () => `203.0.113.${(++ipN % 250) + 1}`;
const rnd = n => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
const phone = () => '119' + rnd(8);
const pass = () => 'Zz-' + crypto.randomBytes(12).toString('base64url');

async function acall(action, { method = 'GET', body, cookie, query = '' } = {}) {
  const headers = { host: HOST, 'x-real-ip': nextIp(), 'user-agent': 'test-v5-whatsapp' };
  if (method === 'POST') { headers.origin = 'https://' + HOST; headers['content-type'] = 'application/json'; }
  if (cookie) headers.cookie = cookie;
  const req = { method, url: `/api/admin?a=${action}${query}`, headers, body: body === undefined ? {} : body, socket: { remoteAddress: '127.0.0.1' } };
  const res = { statusCode: 200, headers: {}, body: '', setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; }, end(c) { this.body = c === undefined ? '' : c; } };
  await adminHandler(req, res);
  let json = null; try { json = JSON.parse(res.body); } catch { /* vazio */ }
  return { status: res.statusCode, json, headers: res.headers };
}
const login = async (username, password) => {
  const r = await acall('login', { method: 'POST', body: { username, password } });
  assert.equal(r.status, 200, 'login ' + username + ' ' + JSON.stringify(r.json));
  return String(r.headers['set-cookie']).split(';')[0];
};
async function adminUser(suffix, role, password) {
  const name = U + suffix;
  await Q(`insert into admin_users (username, password_hash, role, weak_password, security_question, security_answer_hash, security_set_at)
    values ($1, $2, $3, false, 'prof_favorito', $4, now())`, [name, await auth.hashPassword(password), role, await auth.hashAnswer('zz resposta v5')]);
  return name;
}
async function cleanup() {
  await Q(`delete from whatsapp_campaigns where name like $1`, [P + '%']);
  await Q(`delete from whatsapp_templates where name like $1`, [P + '%']);
  await Q(`delete from coupons where code like 'ZZV5B4-%'`);
  await Q(`delete from orders where customer_name like $1`, [P + '%']);
  await Q(`delete from customers where name like $1`, [P + '%']);
  await Q(`delete from login_attempts where username like $1`, [U + '%']);
  await Q(`delete from admin_audit where username like $1`, [U + '%']);
  await Q(`delete from admin_users where username like $1`, [U + '%']);
}
async function mkCustomer(label, { consent = true, optOut = false, active = true } = {}) {
  const ph = phone();
  const [c] = await Q(`insert into customers (name, phone, password_hash, security_question, security_answer_hash, whatsapp_consent, whatsapp_consent_at, whatsapp_opt_out_at, active)
    values ($1, $2, 'zz', 'prof_favorito', 'zz', $3, case when $3 then now() - interval '1 hour' end, case when $4 then now() end, $5) returning id`,
  [`${P} ${label} Silva`, ph, consent, optOut, active]);
  return { id: c.id, phone: ph };
}
async function mkOrder(ph, name, { total = 1500, daysAgo = 0, pay = 'approved' } = {}) {
  await Q(`insert into orders (code, customer_name, customer_phone, delivery_method, items, subtotal_cents, delivery_fee_cents, discount_cents,
      points_redeemed, total_cents, payment_status, fulfillment_status, created_at)
    values ($1, $2, $3, 'pickup', '[{"name":"ZZ doce","qty":1,"unit_total_cents":1500}]'::jsonb, $4, 0, 0, 0, $4, $5, 'new', now() - make_interval(days => $6::int))`,
  ['ZZV5B4' + crypto.randomBytes(4).toString('hex').toUpperCase(), name, ph, total, pay, daysAgo]);
}

let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('ok   -', name); }
  catch (e) { failed++; console.error('FAIL -', name, '\n      ', String(e.message).split('\n')[0].slice(0, 300)); process.exitCode = 1; }
}
const rejects = (p, status, code) => assert.rejects(p, e => e instanceof wa.WhatsappError && e.status === status && (!code || e.code === code));

(async () => {
  await cleanup();
  try {
    // ---------- puras ----------
    await t('troca de variáveis: {nome} vira o primeiro nome e {cupom} o código', () => {
      assert.equal(wa.renderMessage('Oi, {nome}! Use {cupom}.', { name: '  Maria  da Silva', couponCode: 'GIGI10' }), 'Oi, Maria! Use GIGI10.');
      assert.equal(wa.renderMessage('{nome}{nome}', { name: 'Ana' }), 'AnaAna');
      assert.equal(wa.renderMessage('Oi {nome}', { name: '' }), 'Oi tudo bem');
      assert.equal(wa.renderMessage('Oi {nome}', { name: '$& $1 Zé' }), 'Oi $&', 'o nome não vira padrão de substituição');
    });
    await t('validação da mensagem: vazia, grande, variável desconhecida, chave solta', () => {
      assert.equal(wa.validateMessage('  Oi {nome}  '), 'Oi {nome}');
      for (const bad of ['', '   ', 5, null, undefined, 'x'.repeat(wa.MESSAGE_MAX + 1), 'Oi {nmoe}', 'Oi {', 'Oi } {nome}', '{}', '{{nome}}']) {
        assert.throws(() => wa.validateMessage(bad), e => e instanceof wa.WhatsappError && e.status === 400, String(bad).slice(0, 20));
      }
      assert.equal(wa.validateMessage('x'.repeat(wa.MESSAGE_MAX)).length, wa.MESSAGE_MAX);
    });
    await t('telefone mascarado e link wa.me com 55', () => {
      assert.equal(wa.maskPhone('(11) 91234-5678'), '(11) *****-5678');
      assert.equal(wa.maskPhone('+5511912345678'), '(11) *****-5678');
      assert.equal(wa.maskPhone('123'), '****');
      assert.ok(!wa.maskPhone('11912345678').includes('9123'));
      assert.equal(wa.waUrl('11912345678', 'Oi, Zé & cia?'), 'https://wa.me/5511912345678?text=Oi%2C%20Z%C3%A9%20%26%20cia%3F');
      assert.equal(wa.waUrl('+55 11 91234-5678', 'a'), 'https://wa.me/5511912345678?text=a');
      assert.equal(wa.waUrl('12', 'a'), null);
    });

    // ---------- dados ----------
    const ADMP = pass(), STP = pass();
    const ADM = await adminUser('adm', 'admin', ADMP);
    const STF = await adminUser('staff', 'staff', STP);
    const AC = await login(ADM, ADMP), SC = await login(STF, STP);

    const cA = await mkCustomer('Ana');        // comprou há 5 dias, R$ 50
    const cB = await mkCustomer('Bia');        // comprou há 60 dias, R$ 300
    const cC = await mkCustomer('Carla');      // nunca comprou
    const cN = await mkCustomer('SemConsent', { consent: false });
    const cO = await mkCustomer('Saiu', { optOut: true });
    const cI = await mkCustomer('Inativo', { active: false });
    await mkOrder(cA.phone, P + ' Ana', { total: 5000, daysAgo: 5 });
    await mkOrder(cB.phone, P + ' Bia', { total: 30000, daysAgo: 60 });
    await mkOrder(cN.phone, P + ' SemConsent', { total: 99999999, daysAgo: 1 });
    await mkOrder(cO.phone, P + ' Saiu', { total: 99999999, daysAgo: 1 });
    await mkOrder(cA.phone, P + ' Ana', { total: 99999999, daysAgo: 1, pay: 'pending' }); // não pago não conta
    const ids = r => r.json.customers.map(c => c.customer_id);
    const aud = async audience => { const r = await acall('wa_audience', { method: 'POST', cookie: AC, body: { audience } }); assert.equal(r.status, 200, JSON.stringify(r.json)); return r; };

    // ---------- permissões ----------
    await t('permissões: sem login 401; equipe 403 em todas as ações; admin passa', async () => {
      const calls = [['wa_templates', 'GET'], ['wa_template_save', 'POST'], ['wa_template_delete', 'POST'], ['wa_audience', 'POST'],
        ['wa_campaign_create', 'POST'], ['wa_campaigns', 'GET'], ['wa_campaign', 'GET'], ['wa_target_sent', 'POST'], ['wa_campaign_delete', 'POST']];
      for (const [a, m] of calls) {
        assert.equal((await acall(a, { method: m })).status, 401, a + ' sem login');
        assert.equal((await acall(a, { method: m, cookie: SC, body: {} })).status, 403, a + ' equipe');
      }
      assert.equal((await acall('wa_templates', { cookie: AC })).status, 200);
      assert.equal((await acall('wa_audience', { method: 'GET', cookie: AC })).status, 405, 'método errado');
    });

    // ---------- público e consentimento ----------
    await t('público "todos": só quem tem consentimento ativo (sem consentimento, opt-out e conta inativa ficam de fora)', async () => {
      const r = await aud({ type: 'all' });
      const got = ids(r);
      for (const c of [cA, cB, cC]) assert.ok(got.includes(c.id));
      for (const c of [cN, cO, cI]) assert.ok(!got.includes(c.id));
      assert.equal(r.json.count, got.length);
    });
    await t('público: comprou nos últimos 30 dias / há 7 dias ou mais sem comprar / gastou a partir de R$ Y', async () => {
      let g = ids(await aud({ type: 'bought_within', days: 30 }));
      assert.ok(g.includes(cA.id) && !g.includes(cB.id) && !g.includes(cC.id));
      g = ids(await aud({ type: 'bought_within', days: 90 }));
      assert.ok(g.includes(cA.id) && g.includes(cB.id) && !g.includes(cC.id));
      g = ids(await aud({ type: 'inactive_for', days: 30 }));
      assert.ok(!g.includes(cA.id) && g.includes(cB.id) && g.includes(cC.id), 'inativos');
      g = ids(await aud({ type: 'spent_over', cents: 10000 }));
      assert.ok(!g.includes(cA.id) && g.includes(cB.id) && !g.includes(cC.id), 'gasto: pedido pendente e sem consentimento não contam');
      assert.ok(!g.includes(cN.id) && !g.includes(cO.id));
    });
    await t('prévia só mostra nome e telefone mascarado (nunca o número completo)', async () => {
      const r = await aud({ type: 'bought_within', days: 30 });
      const a = r.json.customers.find(c => c.customer_id === cA.id);
      assert.equal(a.phone_masked, `(${cA.phone.slice(0, 2)}) *****-${cA.phone.slice(-4)}`);
      assert.ok(!JSON.stringify(r.json).includes(cA.phone));
    });
    await t('público inválido: tipo, dias e valor fora dos limites, formato errado', async () => {
      const badOnes = [undefined, null, 'all', [], {}, { type: 'x' }, { type: 'bought_within' }, { type: 'bought_within', days: 0 }, { type: 'bought_within', days: 3651 },
        { type: 'bought_within', days: 1.5 }, { type: 'bought_within', days: '30' }, { type: 'inactive_for', days: -1 }, { type: 'spent_over', cents: 0 },
        { type: 'spent_over', cents: 100000001 }, { type: 'spent_over', cents: '100' }, { type: "all'; drop table customers;--" }];
      for (const a of badOnes) {
        const r = await acall('wa_audience', { method: 'POST', cookie: AC, body: { audience: a } });
        assert.equal(r.status, 400, JSON.stringify(a));
      }
      assert.equal((await aud({ type: 'bought_within', days: 3650 })).status, 200);
      assert.equal((await aud({ type: 'spent_over', cents: 100000000 })).status, 200);
    });

    // ---------- cupom ----------
    const [cp] = await Q(`insert into coupons (code, kind, value, active) values ('ZZV5B4-ON', 'percent', 10, true) returning id`);
    const [cpOff] = await Q(`insert into coupons (code, kind, value, active) values ('ZZV5B4-OFF', 'percent', 10, false) returning id`);
    const [cpOld] = await Q(`insert into coupons (code, kind, value, active, expires_at) values ('ZZV5B4-OLD', 'percent', 10, true, now() - interval '1 day') returning id`);

    // ---------- campanha ----------
    let campId;
    const create = body => acall('wa_campaign_create', { method: 'POST', cookie: AC, body });
    await t('campanha: cria com {nome} e {cupom}, lista congelada só de quem consentiu, link wa.me com variáveis trocadas', async () => {
      const r = await create({ name: P + ' campanha 1', message: 'Oi, {nome}! Use {cupom} hoje.', coupon_id: cp.id, audience: { type: 'bought_within', days: 90 } });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      campId = r.json.campaign_id;
      assert.ok(r.json.count >= 2);
      const g = await acall('wa_campaign', { cookie: AC, query: '&id=' + campId });
      assert.equal(g.status, 200, JSON.stringify(g.json));
      const ta = g.json.targets.find(x => x.customer_id === cA.id), tb = g.json.targets.find(x => x.customer_id === cB.id);
      assert.ok(ta && tb);
      assert.ok(!g.json.targets.some(x => [cN.id, cO.id, cI.id, cC.id].includes(x.customer_id)));
      assert.equal(ta.wa_url, `https://wa.me/55${cA.phone}?text=${encodeURIComponent('Oi, ' + P + '! Use ZZV5B4-ON hoje.')}`);
      assert.ok(ta.phone_masked.includes('*') && !JSON.stringify(g.json).includes('"' + cA.phone));
      assert.equal(ta.sent_at, null);
      assert.equal(g.json.campaign.coupon_code, 'ZZV5B4-ON');
    });
    await t('campanha: mensagem inválida, cupom exigido/inativo/vencido/inexistente, nome, público vazio', async () => {
      const aud1 = { type: 'all' };
      const cases = [
        [{ name: P + ' x', message: '', audience: aud1 }, 400, 'invalid_message'],
        [{ name: P + ' x', message: 'x'.repeat(801), audience: aud1 }, 400, 'invalid_message'],
        [{ name: P + ' x', message: 'Oi {foo}', audience: aud1 }, 400, 'invalid_variable'],
        [{ name: P + ' x', message: 'Use {cupom}', audience: aud1 }, 400, 'coupon_required'],
        [{ name: P + ' x', message: 'Use {cupom}', coupon_id: cpOff.id, audience: aud1 }, 400, 'coupon_inactive'],
        [{ name: P + ' x', message: 'Use {cupom}', coupon_id: cpOld.id, audience: aud1 }, 400, 'coupon_inactive'],
        [{ name: P + ' x', message: 'Use {cupom}', coupon_id: 99999999, audience: aud1 }, 400, 'coupon_inactive'],
        [{ name: P + ' x', message: 'Use {cupom}', coupon_id: '1', audience: aud1 }, 400, 'coupon_required'],
        [{ name: '', message: 'Oi', audience: aud1 }, 400, 'invalid_name'],
        [{ name: 'n'.repeat(61), message: 'Oi', audience: aud1 }, 400, 'invalid_name'],
        [{ name: P + ' x', message: 'Oi', audience: { type: 'bought_within', days: 0 } }, 400, null],
        [{ name: P + ' x', message: 'Oi', audience: { type: 'spent_over', cents: 100000000 } }, 409, 'empty_audience']
      ];
      for (const [body, status, code] of cases) {
        const r = await create(body);
        assert.equal(r.status, status, JSON.stringify(body).slice(0, 80) + ' -> ' + JSON.stringify(r.json));
        if (code) assert.equal(r.json.code, code);
      }
      for (const body of [null, 5, 'x']) assert.equal((await acall('wa_campaign_create', { method: 'POST', cookie: AC, body })).status, 400);
      assert.equal((await Q(`select count(*)::int n from whatsapp_campaigns where name = $1`, [P + ' x']))[0].n, 0, 'nada gravado');
    });
    await t('campanha sem {cupom} ignora o cupom enviado', async () => {
      const r = await create({ name: P + ' sem cupom', message: 'Oi, {nome}!', coupon_id: cp.id, audience: { type: 'bought_within', days: 30 } });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const [k] = await Q('select coupon_id, coupon_code from whatsapp_campaigns where id = $1', [r.json.campaign_id]);
      assert.equal(k.coupon_id, null); assert.equal(k.coupon_code, null);
    });
    await t('marcar enviado: grava no servidor, mantém o primeiro envio, desmarca, progresso na lista e retomada', async () => {
      const m = body => acall('wa_target_sent', { method: 'POST', cookie: AC, body });
      let r = await m({ campaign_id: campId, customer_id: cA.id });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const first = r.json.sent_at; assert.ok(first);
      r = await m({ campaign_id: campId, customer_id: cA.id, sent: true });
      assert.equal(r.json.sent_at, first, 'não muda a data do primeiro envio');
      assert.equal((await Q('select sent_by from whatsapp_campaign_targets where campaign_id = $1 and customer_id = $2', [campId, cA.id]))[0].sent_by, ADM);
      let list = (await acall('wa_campaigns', { cookie: AC })).json.campaigns.find(k => k.id === campId);
      assert.equal(list.sent, 1); assert.ok(list.total >= 2);
      // "outro aparelho": nova sessão lê o mesmo estado
      const AC2 = await login(ADM, ADMP);
      const g = await acall('wa_campaign', { cookie: AC2, query: '&id=' + campId });
      assert.equal(g.json.targets.find(x => x.customer_id === cA.id).sent_at, first);
      assert.equal(g.json.targets.find(x => x.customer_id === cB.id).sent_at, null);
      r = await m({ campaign_id: campId, customer_id: cA.id, sent: false });
      assert.equal(r.json.sent_at, null);
      list = (await acall('wa_campaigns', { cookie: AC })).json.campaigns.find(k => k.id === campId);
      assert.equal(list.sent, 0);
    });
    await t('marcar enviado: entrada inválida e cliente fora da campanha', async () => {
      const m = body => acall('wa_target_sent', { method: 'POST', cookie: AC, body });
      assert.equal((await m({ campaign_id: campId, customer_id: cN.id })).status, 404);
      assert.equal((await m({ campaign_id: 99999999, customer_id: cA.id })).status, 404);
      for (const b of [{}, { campaign_id: '1', customer_id: cA.id }, { campaign_id: campId, customer_id: 1.5 }, { campaign_id: 0, customer_id: 1 },
        { campaign_id: campId, customer_id: cA.id, sent: 'sim' }, { campaign_id: campId, customer_id: "1; drop table customers" }]) {
        assert.equal((await m(b)).status, 400, JSON.stringify(b));
      }
    });
    await t('consentimento conferido de novo: quem saiu depois da campanha perde o link', async () => {
      await Q('update customers set whatsapp_opt_out_at = now() where id = $1', [cB.id]);
      const g = await acall('wa_campaign', { cookie: AC, query: '&id=' + campId });
      const tb = g.json.targets.find(x => x.customer_id === cB.id);
      assert.equal(tb.consent_ok, false); assert.equal(tb.wa_url, null);
      assert.ok(g.json.targets.find(x => x.customer_id === cA.id).wa_url);
      await Q('update customers set whatsapp_opt_out_at = null where id = $1', [cB.id]);
    });
    await t('abrir campanha: id inválido ou inexistente', async () => {
      assert.equal((await acall('wa_campaign', { cookie: AC, query: '&id=99999999' })).status, 404);
      for (const q of ['', '&id=abc', '&id=0', '&id=-3', '&id=1.5']) assert.equal((await acall('wa_campaign', { cookie: AC, query: q })).status, 400, q);
    });

    // ---------- modelos ----------
    await t('modelos: criar, listar, editar, apagar; validação de nome e texto; limite', async () => {
      const save = body => acall('wa_template_save', { method: 'POST', cookie: AC, body });
      let r = await save({ name: P + ' modelo', body: 'Oi, {nome}! {cupom}' });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const id = r.json.template.id;
      r = await save({ id, name: P + ' modelo 2', body: 'Novo texto {nome}' });
      assert.equal(r.status, 200);
      const list = (await acall('wa_templates', { cookie: AC })).json.templates.find(x => x.id === id);
      assert.equal(list.name, P + ' modelo 2'); assert.equal(list.body, 'Novo texto {nome}');
      for (const b of [{ name: '', body: 'x' }, { name: 'a', body: '' }, { name: 'a', body: 'Oi {x}' }, { name: 'n'.repeat(61), body: 'x' }, { name: 'a', body: 'x'.repeat(801) },
        { name: P + 'a', body: 'x', id: 'abc' }, { name: P + 'a', body: 'x', id: 0 }, {}]) {
        assert.equal((await save(b)).status, 400, JSON.stringify(b).slice(0, 60));
      }
      assert.equal((await save({ id: 99999999, name: P + 'a', body: 'x' })).status, 404);
      assert.equal((await acall('wa_template_delete', { method: 'POST', cookie: AC, body: { id } })).status, 200);
      assert.equal((await acall('wa_template_delete', { method: 'POST', cookie: AC, body: { id } })).status, 404);
      assert.equal((await acall('wa_template_delete', { method: 'POST', cookie: AC, body: { id: 'x' } })).status, 400);
      // limite: só testa o código (não enche o banco)
      const [{ n }] = await Q('select count(*)::int n from whatsapp_templates');
      if (n < wa.TEMPLATES_MAX) {
        const need = wa.TEMPLATES_MAX - n;
        await Q(`insert into whatsapp_templates (name, body) select $1 || ' lote ' || g, 'x' from generate_series(1, $2::int) g`, [P, need]);
        const over = await save({ name: P + ' extra', body: 'x' });
        assert.equal(over.status, 400); assert.equal(over.json.code, 'templates_limit');
        await Q(`delete from whatsapp_templates where name like $1`, [P + '%']);
      }
    });
    await t('SQL injection: texto estranho na mensagem e no nome é gravado como texto', async () => {
      const nm = P + " ');drop table customers;--";
      const r = await create({ name: nm, message: "Oi {nome}'); drop table customers; --", audience: { type: 'bought_within', days: 30 } });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.equal((await Q('select message from whatsapp_campaigns where id = $1', [r.json.campaign_id]))[0].message, "Oi {nome}'); drop table customers; --");
      assert.ok((await Q('select count(*)::int n from customers'))[0].n > 0);
    });
    await t('auditoria: ações gravadas sem telefone', async () => {
      const rows = await Q(`select action, detail from admin_audit where username = $1 and action like 'whatsapp_%'`, [ADM]);
      const acts = new Set(rows.map(r => r.action));
      for (const a of ['whatsapp_campanha_criada', 'whatsapp_envio_marcado', 'whatsapp_campanha_aberta', 'whatsapp_modelo_salvo', 'whatsapp_modelo_apagado', 'whatsapp_publico_consultado']) assert.ok(acts.has(a), a);
      assert.ok(!rows.some(r => r.detail.includes(cA.phone)));
    });
    await t('apagar campanha apaga os alvos', async () => {
      assert.equal((await acall('wa_campaign_delete', { method: 'POST', cookie: AC, body: { id: campId } })).status, 200);
      assert.equal((await Q('select count(*)::int n from whatsapp_campaign_targets where campaign_id = $1', [campId]))[0].n, 0);
      assert.equal((await acall('wa_campaign_delete', { method: 'POST', cookie: AC, body: { id: campId } })).status, 404);
    });
  } finally {
    await cleanup();
    const [left] = await Q(`select (select count(*) from admin_users where username like $1)::int u, (select count(*) from customers where name like $2)::int c,
      (select count(*) from whatsapp_campaigns where name like $2)::int k, (select count(*) from orders where customer_name like $2)::int o`, [U + '%', P + '%']);
    console.log('limpeza:', JSON.stringify(left));
  }
  console.log(`${passed} passaram, ${failed} falharam`);
})().catch(async e => { console.error('ERRO:', String(e.message).slice(0, 300)); process.exitCode = 1; try { await cleanup(); } catch { /* */ } });
