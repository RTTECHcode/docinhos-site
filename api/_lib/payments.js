// Confirmação de pagamento do Mercado Pago, compartilhada por três caminhos:
//  1. webhook (api/mp-webhook.js), quando o Mercado Pago avisa;
//  2. conferência de reserva no acompanhamento (api/order-status.js), quando o aviso não chega;
//  3. botão "Conferir pagamento" do painel (api/admin.js, a=payment_check).
// O dado vale só se vier da API do Mercado Pago com o nosso token. Regras iguais nos três caminhos:
// moeda BRL, valor pago em centavos igual ao total_cents do pedido, gravação idempotente (recusado não
// sobrescreve aprovado), pontos só em pagamento aprovado e pedido cancelado não credita (loyalty.onPaymentStatus).

const MP_API = 'https://api.mercadopago.com';
const DEFAULT_TIMEOUT_MS = 8000;

class PaymentLookupError extends Error {
  constructor(message, status) { super(message); this.name = 'PaymentLookupError'; this.status = status; }
}

// GET na API do Mercado Pago. 404 vira null; outros erros lançam PaymentLookupError.
// Usa o fetch global no momento da chamada (os testes trocam globalThis.fetch).
async function mpGet(token, path, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const res = await fetch(MP_API + path, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new PaymentLookupError(`Mercado Pago respondeu ${res.status}`, res.status);
  return res.json();
}

// Pagamento pelo id numérico (data.id do webhook ou payment_id do Pix).
async function fetchPayment(token, id, opts) {
  if (!/^\d+$/.test(String(id))) return null;
  return mpGet(token, '/v1/payments/' + String(id), opts);
}

// Pagamentos de um pedido pelo external_reference (code legado). Usado no cartão: o pedido guarda o id da
// preferência até o primeiro aviso, e o cliente pode ter tentado mais de um cartão.
async function searchPaymentsByReference(token, code, opts) {
  const qs = new URLSearchParams({ external_reference: String(code), sort: 'date_created', criteria: 'desc', limit: '20' });
  const data = await mpGet(token, '/v1/payments/search?' + qs.toString(), opts);
  return data && Array.isArray(data.results) ? data.results : [];
}

// Entre várias tentativas, vale a aprovada; senão, a mais recente.
function pickPayment(results) {
  const list = (results || []).filter(p => p && p.id && p.status);
  if (!list.length) return null;
  const approved = list.find(p => p.status === 'approved');
  if (approved) return approved;
  return list.slice().sort((a, b) => String(b.date_created || '').localeCompare(String(a.date_created || '')))[0];
}

// Pix (payment_method_id 'pix') vira 'pix'; qualquer outro pagamento vem do Checkout Pro com cartão.
function paymentMethodOf(pay) {
  return pay && pay.payment_method_id === 'pix' ? 'pix' : 'mercadopago_card';
}

// F3: pagamento criado antes do último retry_payment (folga de 2 s para o relógio do Mercado Pago). Sem data: não é ignorado.
// F5-S-02: nunca ignora aprovado, estorno (refunded) nem contestação (charged_back).
// Só pendente, recusado, cancelado ou vencido de pagamento criado antes da tentativa vira 'stale'. F5-S-03: o pagamento
// "atual" (payment_id) não tem exceção: durante a chamada ao Mercado Pago ele ainda é o Pix antigo, e o aviso de
// expiração dele não pode devolver as reservas. Se o Mercado Pago falhar, retry_payment devolve a hora anterior.
const SUPERSEDED_SKEW_MS = 2000;
const NEVER_STALE = ['approved', 'refunded', 'charged_back'];
function isSuperseded(pay, order) {
  if (!pay || NEVER_STALE.includes(pay.status) || !order || !order.payment_attempt_at || !pay.date_created) return false;
  const created = Date.parse(pay.date_created);
  if (!Number.isFinite(created)) return false;
  return created < new Date(order.payment_attempt_at).getTime() - SUPERSEDED_SKEW_MS;
}

// Grava no máximo um aviso por pedido + pagamento (o Mercado Pago reenvia a mesma notificação várias vezes).
const CANCELLED_PAID_ACTION = 'pagamento_apos_cancelamento';
async function noteCancelledPaid(sql, orderId, paymentId) {
  await sql.query(
    `insert into admin_audit (username, action, detail)
     select 'mercadopago', $2::text,
            'Pedido ' || public_code || ' estava cancelado e recebeu pagamento aprovado (pagamento ' || $3::text || '). '
            || 'Pontos não creditados. Estorne o valor manualmente no Mercado Pago.'
       from orders
      where id = $1 and fulfillment_status = 'cancelled' and payment_status = 'approved'
        and not exists (select 1 from admin_audit where action = $2::text and detail like 'Pedido ' || orders.public_code || ' %(pagamento ' || $3::text || ')%')`,
    [orderId, CANCELLED_PAID_ACTION, paymentId]);
}

// F5-S-02: estorno ou contestação de um pagamento que não é o atual do pedido (o pedido segue pago por outro). Não muda o
// pedido; avisa o admin na auditoria (uma vez por pedido + pagamento + status) para conferir e estornar à mão se preciso.
const OLD_PAYMENT_REVERSED_ACTION = 'estorno_pagamento_antigo';
async function noteOldPaymentReversed(sql, orderId, paymentId, status) {
  await sql.query(
    `insert into admin_audit (username, action, detail)
     select 'mercadopago', $2::text,
            'Pedido ' || public_code || ': pagamento antigo ' || $4::text || ' (pagamento ' || $3::text || '). '
            || 'O pedido segue com o pagamento ' || coalesce(payment_id, '-') || ' (' || payment_status || '). Confira no Mercado Pago.'
       from orders
      where id = $1 and payment_id is distinct from $3::text
        and not exists (select 1 from admin_audit where action = $2::text
                          and detail like 'Pedido ' || orders.public_code || ': pagamento antigo ' || $4::text || ' (pagamento ' || $3::text || ')%')`,
    [orderId, OLD_PAYMENT_REVERSED_ACTION, String(paymentId), status]);
}

// R6-03 (v8): segunda cobrança aprovada no mesmo pedido (ex.: cliente pagou o Pix duas vezes). Antes o 2º pagamento
// trocava o payment_id em silêncio e a cobrança dupla passava despercebida. Agora o pedido segue com o 1º pagamento, o
// 2º vai para orders.duplicate_payment_ids (o card do painel mostra "Pagamento duplicado") e a auditoria recebe um aviso
// (um por pedido + pagamento). Estornado o duplicado no Mercado Pago, o aviso some do card. Sem a coluna (código
// publicado antes da migração, erro 42703), fica só o aviso na auditoria; o webhook nunca falha por isso.
const DUPLICATE_PAID_ACTION = 'pagamento_duplicado_aprovado';
const DUPLICATE_GONE = ['refunded', 'charged_back', 'cancelled'];
const ignoreNoColumn = e => { if (!e || e.code !== '42703') throw e; return []; };
// Antes do update principal: estorno do pagamento ATUAL com duplicado ainda aprovado. O pedido segue pago pelo
// duplicado (vira o payment_id), em vez de virar estornado. O aviso de estorno antigo (F5-S-02) registra a troca.
async function promoteDuplicateOnReversal(sql, code, pay) {
  if (pay.status !== 'refunded' && pay.status !== 'charged_back') return;
  await sql.query(
    `update orders set payment_id = duplicate_payment_ids[1], duplicate_payment_ids = duplicate_payment_ids[2:]
      where code = $1 and payment_id = $2 and payment_status = 'approved' and cardinality(duplicate_payment_ids) > 0`,
    [String(code), String(pay.id)]).catch(ignoreNoColumn);
}
// Depois do update principal (assim dois avisos aprovados ao mesmo tempo também caem aqui): marca ou desmarca o duplicado.
async function noteDuplicatePayment(sql, code, pay) {
  const id = String(pay.id);
  if (DUPLICATE_GONE.includes(pay.status)) {
    await sql.query(`update orders set duplicate_payment_ids = array_remove(duplicate_payment_ids, $2::text)
                      where code = $1 and $2::text = any(duplicate_payment_ids)`, [String(code), id]).catch(ignoreNoColumn);
    return;
  }
  if (pay.status !== 'approved') return;
  await sql.query(`update orders set duplicate_payment_ids = array_append(duplicate_payment_ids, $2::text)
                    where code = $1 and payment_status = 'approved' and payment_id is not null and payment_id <> $2::text
                      and not ($2::text = any(duplicate_payment_ids))`, [String(code), id]).catch(ignoreNoColumn);
  await sql.query(
    `insert into admin_audit (username, action, detail)
     select 'mercadopago', $3::text,
            'Pedido ' || coalesce(public_code, code) || ': pagamento duplicado aprovado (pagamento ' || $2::text || '). '
            || 'O pedido já estava pago pelo pagamento ' || payment_id || '. Confira e estorne no Mercado Pago.'
       from orders
      where code = $1 and payment_status = 'approved' and payment_id is not null and payment_id <> $2::text
        and not exists (select 1 from admin_audit where action = $3::text
                          and detail like 'Pedido ' || coalesce(orders.public_code, orders.code) || ': pagamento duplicado aprovado (pagamento ' || $2::text || ')%')`,
    [String(code), id, DUPLICATE_PAID_ACTION]);
}

// Status do Mercado Pago em que o pagamento ainda pode acontecer (o Pix continua valendo).
const PENDING_STATUSES = ['pending', 'in_process', 'authorized'];

// U-01: apaga o Pix guardado quando o pagamento não está mais pendente ou o pedido foi cancelado. Idempotente.
async function clearPix(sql, orderId) {
  await sql.query(
    `update orders set pix_qr_code = null, pix_qr_base64 = null, pix_expires_at = null
      where id = $1 and (pix_qr_code is not null or pix_qr_base64 is not null or pix_expires_at is not null)
        and (payment_status <> all($2::text[]) or fulfillment_status = 'cancelled')`, [orderId, PENDING_STATUSES]);
}

/**
 * Aplica um pagamento lido da API do Mercado Pago ao pedido do external_reference.
 * @returns {Promise<{outcome: 'invalid'|'no_order'|'currency_mismatch'|'amount_mismatch'|'updated'|'unchanged',
 *   order_id?: number, payment_status?: string, payment_id?: string}>}
 */
async function syncPayment(sql, pay, { source = 'webhook' } = {}) {
  const code = pay && pay.external_reference;
  if (!code || !pay.status || !pay.id) return { outcome: 'invalid' };
  const [order] = await sql.query('select id, total_cents, payment_attempt_at, payment_id from orders where code = $1', [String(code)]);
  if (!order) return { outcome: 'no_order' };

  // Só confirma se moeda e valor pago batem com o total gravado no servidor.
  // S-06 (v4): a moeda é obrigatória. Pagamento sem currency_id também é recusado (antes passava).
  if (pay.currency_id !== 'BRL') {
    console.error(`[${source}] Moeda do pagamento diferente de BRL`, code, pay.id);
    return { outcome: 'currency_mismatch', order_id: order.id };
  }
  if (Math.round(Number(pay.transaction_amount) * 100) !== order.total_cents) {
    console.error(`[${source}] Valor do pagamento diferente do pedido`, code, pay.id);
    return { outcome: 'amount_mismatch', order_id: order.id };
  }

  // F3 (retry_payment): depois de um novo pagamento, aviso não aprovado de pagamento criado antes dele é ignorado (o Pix antigo
  // vencido não pode marcar como cancelado o pedido que tem um Pix novo em aberto). Aprovado vale sempre.
  if (isSuperseded(pay, order)) return { outcome: 'stale', order_id: order.id, payment_id: String(pay.id) };

  await promoteDuplicateOnReversal(sql, code, pay); // R6-03
  // Idempotente: só grava se algo mudou. Pedido aprovado nunca troca de pagamento (R6-03: outro aprovado é duplicado,
  // tratado em noteDuplicatePayment; recusado ou estorno de outro pagamento não sobrescreve).
  const changed = await sql.query(
    `update orders set payment_status = $2, payment_id = $3, payment_method = $4
     where code = $1
       and (payment_status is distinct from $2 or payment_id is distinct from $3)
       and not (payment_status = 'approved' and payment_id is not null and payment_id is distinct from $3)
     returning id`,
    [String(code), String(pay.status), String(pay.id), paymentMethodOf(pay)]
  );
  await noteDuplicatePayment(sql, code, pay); // R6-03
  // Pontos (O11): idempotente; aprovado credita e confirma o resgate, rejeitado/cancelado devolve a reserva,
  // estornado reverte. Roda sempre para consertar execução interrompida. Pedido já cancelado e pagamento aprovado
  // depois: não credita e avisa o admin na auditoria para estornar à mão (nada é estornado no Mercado Pago).
  // U-01 (v4): o Pix guardado só serve enquanto o pagamento está pendente. Saiu de pendente: apaga o código e o QR.
  await clearPix(sql, order.id);
  await noteCancelledPaid(sql, order.id, String(pay.id));
  // F5-S-02: estorno/contestação que não alterou o pedido (pagamento diferente do atual) vai para a auditoria do admin.
  if (!changed.length && (pay.status === 'refunded' || pay.status === 'charged_back')) {
    await noteOldPaymentReversed(sql, order.id, String(pay.id), String(pay.status));
  }
  await require('./loyalty').onPaymentStatus(sql, order.id);
  const [now] = await sql.query('select payment_status from orders where id = $1', [order.id]);
  // U-06 (v4): aviso de pedido pago nos aparelhos do admin (uma vez por pedido, nunca lança, desligado sem VAPID).
  if (now.payment_status === 'approved') await require('./push').notifyPaid(sql, order.id);
  // v10: pedido pago no WhatsApp da Gigi pelo servidor (uma vez por pedido, nunca lança, desligado sem CALLMEBOT_*).
  if (now.payment_status === 'approved') await require('./whatsapp-gigi').notifyPaid(sql, order.id);
  // v8 R7: evento "pago" do funil anônimo (idempotente por pedido, nunca lança, sem dado pessoal).
  if (now.payment_status === 'approved') await require('./funnel').recordPaid(sql, { id: order.id, code: String(code) }, paymentMethodOf(pay));
  return { outcome: changed.length ? 'updated' : 'unchanged', order_id: order.id, payment_status: now.payment_status, payment_id: String(pay.id) };
}

/**
 * Consulta o Mercado Pago pelo pedido e aplica o resultado (conferência de reserva e botão do painel).
 * Pix com id numérico: GET /v1/payments/{id}. Cartão (ou Pix sem id): busca por external_reference.
 * @param order linha com id, code, payment_id, payment_method
 * @returns {Promise<{outcome: string, payment_status?: string, mp_status?: string, payment_id?: string}>}
 *   outcome 'no_token' (sem MERCADOPAGO_ACCESS_TOKEN) ou 'not_found' (nenhum pagamento no Mercado Pago), além dos de syncPayment.
 */
async function checkOrderPayment(sql, order, { source = 'check', timeoutMs } = {}) {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) return { outcome: 'no_token' };
  let pay = null;
  if (order.payment_method === 'pix' && /^\d+$/.test(String(order.payment_id || ''))) {
    pay = await fetchPayment(token, order.payment_id, { timeoutMs });
  }
  if (!pay) pay = pickPayment(await searchPaymentsByReference(token, order.code, { timeoutMs }));
  if (!pay) return { outcome: 'not_found' };
  const r = await syncPayment(sql, pay, { source });
  return { ...r, mp_status: String(pay.status) };
}

module.exports = {
  PaymentLookupError, MP_API, mpGet, fetchPayment, searchPaymentsByReference, pickPayment, paymentMethodOf,
  CANCELLED_PAID_ACTION, noteCancelledPaid, DUPLICATE_PAID_ACTION, isSuperseded, syncPayment, checkOrderPayment, PENDING_STATUSES, clearPix
};
