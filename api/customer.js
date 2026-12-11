'use strict';
/*
 * Conta do cliente (A10): roteador único em /api/customer?a=<acao> (uma só função serverless).
 * Regras de negócio ficam em api/_lib/customer.js, auth.js e loyalty.js; aqui só HTTP, CSRF, limites e formato das respostas.
 *
 * Segurança (resumo): POST só com JSON + Origin igual ao Host + Sec-Fetch-Site same-origin; cookie __Host-dg_cliente
 * (HttpOnly, Secure, SameSite=Lax, Path=/) montado por _lib; Cache-Control no-store; métodos restritos (405);
 * mensagens genéricas (não revelam se o telefone existe); erros sem stack; corpo limitado; SQL parametrizado.
 *
 * CONTRATO com a loja (A6): GET ?a=me retorna { logged_in: false } ou
 * { logged_in: true, customer: { name, points: { balance, locked_until } } }. NÃO mude esse formato.
 */
const auth = require('./_lib/auth');
const customerLib = require('./_lib/customer');
const loyalty = require('./_lib/loyalty');
const orderApi = require('./order')._internal; // D4: a prévia de pontos reaproveita a precificação do pedido (priceItems/loadCatalog)
const { hitExceeded } = require('./_lib/rate-limit');
const club = require('./_lib/club'); // v4 N3
const coupons = require('./_lib/coupons'); // v4 N6
const ordersLib = require('./_lib/orders'); // v9: reorderItems
const { phoneKey } = require('./_lib/text');
const getSql = () => require('./_lib/db'); // carregado sob demanda, como no admin

const MAX_BODY_BYTES = 20 * 1024;
const REGISTER_MAX_PER_HOUR = 15;   // tentativas de cadastro por IP em 1 h (inclusive as que dão 400 e 409)
const PREVIEW_WINDOW_MINUTES = 10, PREVIEW_MAX_PER_IP = 120; // points_preview: por IP em 10 min (escopo próprio, banco)
const COUPON_WINDOW_MINUTES = 10, COUPON_MAX_PER_IP = 20; // coupon_check (v4 N6): por IP em 10 min, contra adivinhação de código
const MSG_LOGIN_REQUIRED = 'Entre na sua conta para continuar.';
const MSG_METHOD = 'Método não permitido.';

class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code || null; }
}

function send(res, status, payload, extraHeaders) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (extraHeaders && extraHeaders['Set-Cookie']) res.setHeader('Set-Cookie', extraHeaders['Set-Cookie']);
  res.end(JSON.stringify(payload));
}
function baseHeaders(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}
function readBody(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
  if (Buffer.isBuffer(b)) { try { b = JSON.parse(b.toString('utf8')); } catch { b = null; } }
  return b && typeof b === 'object' && !Array.isArray(b) ? b : null;
}
const ctxOf = (req, source) => ({ ip: auth.clientIp(req), ua: req.headers['user-agent'], source });
const profileView = p => ({
  name: p.name, phone: p.phone, email: p.email,
  whatsapp_consent: p.whatsapp_consent, whatsapp_consent_at: p.whatsapp_consent_at, whatsapp_opt_out_at: p.whatsapp_opt_out_at,
  birth_day: p.birth_day, birth_month: p.birth_month, points_locked_until: p.points_locked_until,
  security_question: p.security_question, created_at: p.created_at
});

// ---------- Rótulos em português ----------
const PAYMENT_LABELS = {
  approved: 'pago', authorized: 'aguardando pagamento', pending: 'aguardando pagamento', in_process: 'aguardando pagamento',
  rejected: 'recusado', cancelled: 'cancelado', refunded: 'estornado', charged_back: 'estornado'
};
const paymentLabel = s => PAYMENT_LABELS[s] || 'aguardando pagamento';
function orderView(o) {
  const items = Array.isArray(o.items) ? o.items.slice(0, 30) : [];
  return {
    public_code: o.public_code, created_at: o.created_at, total_cents: o.total_cents,
    subtotal_cents: o.subtotal_cents, delivery_fee_cents: o.delivery_fee_cents, discount_cents: o.discount_cents, points_redeemed: o.points_redeemed,
    // v4 N1: rótulo único de status (o mesmo do acompanhamento). N3/N6: pontos dos prêmios e cupom usados no pedido.
    status_key: o.status_key, status_label: o.status_label,
    club_points: o.club_points || 0, coupon_code: o.coupon_code || null, coupon_discount_cents: o.coupon_discount_cents || 0,
    fulfillment_status: o.fulfillment_status, fulfillment_label: o.fulfillment_label,
    payment_status: o.payment_status, payment_label: paymentLabel(o.payment_status),
    delivery_method: o.delivery_method,
    items_summary: items.map(i => `${Number(i && i.qty) || 1}x ${String((i && i.name) || 'Item').slice(0, 80)}${i && i.size ? ` (${String(i.size).slice(0, 40)})` : ''}${i && i.reward ? ' (prêmio do Clube)' : ''}`),
    // v9: itens para o botão "Pedir de novo" (a loja confere preço e disponibilidade no cardápio atual).
    reorder: ordersLib.reorderItems(o.items),
    // F3: os pedidos guardam só o SHA-256 do token de acompanhamento (o token não volta). O link da conta usa o número interno
    // do pedido (?o=) e só abre com a sessão do próprio cliente (order-status confere o dono). Nada novo é gravado.
    tracking_url: Number.isInteger(o.id) ? `/pedido.html?o=${o.id}` : null
  };
}
// Descrição do extrato em português (o servidor monta; a tela só exibe com textContent).
function ledgerDescription(row) {
  const code = row.public_code ? ` ${row.public_code}` : '';
  switch (row.kind) {
    case 'earn': return `Pontos do pedido${code} (pagamento aprovado)`;
    case 'redeem_reserve': return `Pontos usados no pedido${code}`;
    case 'redeem_release': return `Pontos devolvidos${code ? ` (pedido${code} não foi pago)` : ''}`;
    case 'redeem_commit': return `Desconto confirmado no pedido${code} (pagamento aprovado)`;
    case 'reward_reserve': return `Prêmio do Clube no pedido${code}`;
    case 'reward_release': return `Pontos do prêmio devolvidos${code ? ` (pedido${code} não foi pago)` : ''}`;
    case 'reward_commit': return `Prêmio confirmado no pedido${code} (pagamento aprovado)`;
    case 'reversal': return `Pontos estornados do pedido${code}`;
    case 'adjust': return row.note ? `Ajuste da loja: ${String(row.note).slice(0, 120)}` : 'Ajuste da loja';
    default: return 'Movimentação de pontos';
  }
}

// ---------- Limites extras (além dos de _lib/customer.js) ----------
// Cadastro: no máximo REGISTER_MAX_PER_HOUR TENTATIVAS por IP por hora. Toda tentativa conta (201, 400, 409...),
// gravada antes de validar. Pedido já barrado (429) não grava, para a tabela não crescer sob ataque.
async function checkRegisterLimit(sql, ip) {
  if (await customerLib.registerAttemptsLastHour(sql, ip) >= REGISTER_MAX_PER_HOUR) throw new HttpError(429, 'Muitas tentativas. Tente novamente mais tarde.', 'locked');
  await customerLib.recordRegisterAttempt(sql, ip);
}
// Consentimento: quem marca o aceite precisa ter visto o texto atual. Versão diferente = 409 consent_outdated
// (a tela recarrega o texto e pede para confirmar de novo). Desmarcar nunca é barrado.
function checkConsentVersion(body) {
  if (body.whatsapp_consent === true && body.consent_version !== customerLib.CONSENT_VERSION) {
    throw new HttpError(409, 'O texto do consentimento foi atualizado. Leia o texto novo e marque de novo, se quiser.', 'consent_outdated');
  }
}

async function requireSession(sql, req) {
  const session = await customerLib.getSession(sql, req);
  if (!session) throw new HttpError(401, MSG_LOGIN_REQUIRED, 'login_required');
  return session;
}
const str = v => (typeof v === 'string' ? v : '');

// ---------- Ações: { m: método, fn(ctx) } ----------
const A = {
  // Contrato com a loja: formato fixo.
  me: { m: 'GET', async fn({ sql, req }) {
    const session = await customerLib.getSession(sql, req);
    if (!session) return { body: { logged_in: false } };
    const pts = await loyalty.getBalance(sql, session.customer.id);
    const locked = pts.locked_until || null;
    return { body: { logged_in: true, customer: { name: session.customer.name, points: { balance: pts.balance, locked_until: locked } } } };
  } },

  questions: { m: 'GET', async fn() {
    return { body: {
      questions: customerLib.SECURITY_QUESTIONS.map(q => ({ id: q.id, text: q.text })),
      consent: { text: customerLib.CONSENT_TEXT, version: customerLib.CONSENT_VERSION }
    } };
  } },

  register: { m: 'POST', async fn({ sql, req, body }) {
    const ctx = ctxOf(req, 'cadastro');
    await checkRegisterLimit(sql, ctx.ip);
    checkConsentVersion(body);
    // Só campos conhecidos. O consentimento só vale com true booleano explícito (nunca pré-marcado).
    const input = {
      name: body.name, phone: body.phone, email: body.email, password: body.password,
      security_question: body.security_question, security_answer: body.security_answer,
      whatsapp_consent: body.whatsapp_consent === true, birth_day: body.birth_day, birth_month: body.birth_month,
      address: body.address // opcional (D1): { cep, street, number, complement?, district?, city? }
    };
    const { customer, token } = await customerLib.createAccount(sql, input, ctx);
    return { status: 201, cookie: customerLib.sessionCookie(token), body: { ok: true, customer: { name: customer.name }, whatsapp_consent: customer.whatsapp_consent } };
  } },

  login: { m: 'POST', async fn({ sql, req, body }) {
    const { customer, token } = await customerLib.login(sql, { phone: body.phone, password: body.password }, ctxOf(req));
    return { cookie: customerLib.sessionCookie(token), body: { ok: true, customer: { name: customer.name } } };
  } },

  logout: { m: 'POST', async fn({ sql, req }) {
    return { cookie: await customerLib.logoutFromRequest(sql, req), body: { ok: true } };
  } },

  // Recuperação passo 1: pergunta (conta inexistente recebe pergunta falsa estável, igual na forma).
  recover_question: { m: 'POST', async fn({ sql, body }) {
    const q = await customerLib.recoveryQuestion(sql, { phone: body.phone });
    return { body: { question_id: q.question_id, question: q.question } };
  } },

  // Recuperação passo 2: telefone + resposta + nova senha. Derruba sessões e trava pontos por 48 h (feito em _lib).
  recover: { m: 'POST', async fn({ sql, req, body }) {
    const r = await customerLib.recover(sql, { phone: body.phone, answer: body.answer, new_password: body.new_password }, ctxOf(req));
    return { cookie: customerLib.clearSessionCookie(), body: { ok: true, points_locked_until: r.points_locked_until, points_lock_hours: 48 } };
  } },

  profile: { m: 'GET', async fn({ sql, req }) {
    const { customer } = await requireSession(sql, req);
    return { body: { customer: profileView(customerLib.customerView(customer)) } };
  } },

  // D1: endereço da própria conta (1 por cliente). A conta vem SEMPRE da sessão; nenhum id vem do navegador.
  address: { m: 'GET', async fn({ sql, req }) {
    const { customer } = await requireSession(sql, req);
    return { body: { address: await customerLib.getAddress(sql, customer.id) } };
  } },

  address_save: { m: 'POST', async fn({ sql, req, body }) {
    const { customer } = await requireSession(sql, req);
    const input = body.address && typeof body.address === 'object' ? body.address : body; // aceita { address: {...} } ou os campos soltos
    return { body: { ok: true, address: await customerLib.saveAddress(sql, customer.id, input) } };
  } },

  address_clear: { m: 'POST', async fn({ sql, req }) {
    const { customer } = await requireSession(sql, req);
    await customerLib.clearAddress(sql, customer.id);
    return { body: { ok: true, address: null } };
  } },

  // D2: dados da conta para preencher o checkout. Só do próprio cliente; visitante recebe { logged_in: false } (sem erro). Sempre no-store.
  prefill: { m: 'GET', async fn({ sql, req }) {
    const session = await customerLib.getSession(sql, req);
    if (!session) return { body: { logged_in: false } };
    return { body: { logged_in: true, ...customerLib.checkoutPrefill(session.customer) } };
  } },

  // D4: quantos pontos o carrinho vai gerar. Preço recalculado no servidor (mesma precificação do pedido) e mesma regra de
  // loyalty.earnPoints. Funciona para visitante e logado. v4 N3: o desconto por pontos acabou, use_points é ignorado.
  // A prévia não considera cupom (o pedido final pode gerar um pouco menos de pontos se tiver cupom).
  points_preview: { m: 'POST', async fn({ sql, req, body }) {
    if (await hitExceeded(sql, 'points_preview', auth.clientIp(req), { windowMinutes: PREVIEW_WINDOW_MINUTES, max: PREVIEW_MAX_PER_IP })) {
      throw new HttpError(429, 'Muitas consultas de pontos. Aguarde alguns minutos.', 'rate_limited');
    }
    const rules = await loyalty.getRules(sql);
    const resp = (points, subtotal) => ({ body: { points, enabled: rules.enabled, rules, subtotal_cents: subtotal } });
    const items = body.items;
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'O carrinho está vazio.', 'invalid_items');
    if (items.length > orderApi.MAX_ITEMS) throw new HttpError(400, `O carrinho tem itens demais (máximo ${orderApi.MAX_ITEMS}).`, 'invalid_items');
    if (!rules.enabled) return resp(0, null);
    const ids = [...new Set(items.map(i => (i && orderApi.isId(i.product_id) ? i.product_id : null)).filter(Boolean))];
    let priced;
    try { priced = orderApi.priceItems(items, await orderApi.loadCatalog(sql, ids)); } catch (e) {
      if (e instanceof orderApi.ValidationError) throw new HttpError(400, e.message, 'invalid_items');
      throw e;
    }
    return resp(loyalty.earnPoints(priced.subtotal_cents, 0, rules), priced.subtotal_cents);
  } },

  // v4 N3: Clube da conta: saldo, reservado, bloqueio de 48 h e prêmios com quanto falta para cada um.
  club: { m: 'GET', async fn({ sql, req }) {
    const { customer } = await requireSession(sql, req);
    return { body: { club: await club.customerClub(sql, customer.id) } };
  } },

  // v4 N6: confere o cupom no carrinho. Visitante ou logado. O subtotal é recalculado no servidor (os preços do navegador
  // são ignorados). Limite por cliente: só o telefone da conta (logado). F5-S-08: o `phone` digitado por visitante é
  // ignorado (revelaria se o telefone de outra pessoa já usou o cupom); para visitante o limite por pessoa vale no pedido.
  // É só uma prévia: o pedido valida tudo de novo (e reserva o uso) na hora de criar.
  coupon_check: { m: 'POST', async fn({ sql, req, body }) {
    if (await hitExceeded(sql, 'coupon_check', auth.clientIp(req), { windowMinutes: COUPON_WINDOW_MINUTES, max: COUPON_MAX_PER_IP })) {
      throw new HttpError(429, 'Muitas tentativas de cupom. Aguarde alguns minutos.', 'rate_limited');
    }
    if (typeof body.code !== 'string' || !body.code.trim()) throw new HttpError(400, 'Digite o código do cupom.', 'invalid_coupon');
    const items = body.items;
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'O carrinho está vazio.', 'invalid_items');
    if (items.length > orderApi.MAX_ITEMS) throw new HttpError(400, `O carrinho tem itens demais (máximo ${orderApi.MAX_ITEMS}).`, 'invalid_items');
    const ids = [...new Set(items.map(i => (i && orderApi.isId(i.product_id) ? i.product_id : null)).filter(Boolean))];
    let priced;
    try { priced = orderApi.priceItems(items, await orderApi.loadCatalog(sql, ids)); } catch (e) {
      if (e instanceof orderApi.ValidationError) throw new HttpError(400, e.message, 'invalid_items');
      throw e;
    }
    const session = await customerLib.getSession(sql, req);
    const phone = session ? session.customer.phone : '';
    const hasRewards = Array.isArray(body.rewards) && body.rewards.length > 0;
    const ev = await coupons.evaluate(sql, { code: body.code, paidSubtotalCents: priced.subtotal_cents, phoneKey: phoneKey(phone) || null, hasRewards });
    const c = ev.coupon;
    return { body: {
      ok: true, coupon: { code: c.code, kind: c.kind, value: c.value, stacks_with_club: !!c.stacks_with_club, expires_at: c.expires_at ? new Date(c.expires_at).toISOString() : null },
      subtotal_cents: priced.subtotal_cents, discount_cents: ev.discount_cents
    } };
  } },

  orders: { m: 'GET', async fn({ sql, req, query }) {
    const { customer } = await requireSession(sql, req);
    const list = await customerLib.listOrders(sql, customer.id, { limit: query.get('limit') || 20, offset: query.get('offset') || 0 });
    return { body: { orders: list.map(orderView) } };
  } },

  points: { m: 'GET', async fn({ sql, req }) {
    const { customer } = await requireSession(sql, req);
    const p = await customerLib.getPoints(sql, customer.id, { limit: 50 });
    return { body: {
      balance: p.balance, reserved: p.reserved, earned_total: p.earned_total, locked_until: p.locked_until,
      points_per_real: p.points_per_real, block_points: p.block_points, block_value_cents: p.block_value_cents, points_enabled: p.points_enabled,
      history: p.history.map(h => ({
        id: Number(h.id), kind: h.kind, points: h.points, created_at: new Date(h.created_at).toISOString(),
        public_code: h.public_code || null, description: ledgerDescription(h)
      }))
    } };
  } },

  consent: { m: 'POST', async fn({ sql, req, body }) {
    const { customer } = await requireSession(sql, req);
    if (typeof body.whatsapp_consent !== 'boolean') throw new HttpError(400, 'Consentimento inválido.', 'invalid_consent');
    checkConsentVersion(body);
    const p = await customerLib.setWhatsappConsent(sql, customer.id, body.whatsapp_consent, ctxOf(req, 'conta'));
    return { body: { ok: true, customer: profileView(p) } };
  } },

  password: { m: 'POST', async fn({ sql, req, body }) {
    const { customer, tokenHash } = await requireSession(sql, req);
    // Contagem própria da troca de senha (separada do login): 5 erros = 30 min, 10 em 24 h = 24 h.
    await customerLib.assertPasswordNotLocked(sql, customer.phone);
    try {
      await customerLib.changePassword(sql, customer.id, { current_password: str(body.current_password), new_password: body.new_password }, tokenHash);
    } catch (e) {
      if (e && e.code === 'bad_password') await customerLib.recordPasswordAttempt(sql, customer.phone, auth.clientIp(req), false);
      throw e;
    }
    await customerLib.recordPasswordAttempt(sql, customer.phone, auth.clientIp(req), true);
    return { body: { ok: true } };
  } }
};

async function handler(req, res) {
  baseHeaders(res);
  try {
    if (req.method !== 'GET' && req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return send(res, 405, { error: MSG_METHOD }); }
    const url = new URL(req.url || '/', 'http://localhost');
    const query = url.searchParams;
    const name = String(query.get('a') || '').slice(0, 40);
    const action = Object.prototype.hasOwnProperty.call(A, name) ? A[name] : null;
    if (!action) return send(res, 404, { error: 'Ação não encontrada.' });
    if (action.m !== req.method) { res.setHeader('Allow', action.m); return send(res, 405, { error: MSG_METHOD }); }

    let body = {};
    if (req.method === 'POST') {
      // CSRF: Origin igual ao Host, não vindo de outro site, e corpo JSON.
      if (!auth.sameOrigin(req)) return send(res, 403, { error: 'Origem não permitida.' });
      if (!auth.isJsonType(req)) return send(res, 415, { error: 'Envie os dados como JSON.' });
      if (Number(req.headers['content-length'] || 0) > MAX_BODY_BYTES) return send(res, 413, { error: 'Dados grandes demais.' });
      body = readBody(req);
      if (!body) return send(res, 400, { error: 'Dados inválidos.' });
    }

    const result = await action.fn({ sql: getSql(), req, res, body, query });
    return send(res, result.status || 200, result.body, result.cookie ? { 'Set-Cookie': result.cookie } : null);
  } catch (error) {
    const known = error instanceof HttpError || error instanceof customerLib.CustomerError || error instanceof auth.AuthError || error instanceof loyalty.LoyaltyError
      || error instanceof club.ClubError || error instanceof coupons.CouponError;
    if (known) return send(res, error.status, { error: error.message, ...(error.code ? { code: error.code } : {}) });
    // Só o código do erro (ex.: '23505') ou um rótulo fixo: a mensagem pode trazer SQL, valores ou dados pessoais.
    const code = error && typeof error.code === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(error.code) ? error.code : 'sem_codigo';
    console.error('Erro na conta do cliente:', code);
    return send(res, 500, { error: 'Não foi possível concluir a operação.' });
  }
}

module.exports = handler;
module.exports._internal = { PREVIEW_MAX_PER_IP, orderView, ledgerDescription, paymentLabel, profileView };
