'use strict';
/*
 * Regras de pedido compartilhadas (O1, O6, O7): código público DG-####, token de rastreio,
 * máquina de status de preparo, conclusão automática preguiçosa e visão pública sem dados pessoais.
 */
const crypto = require('node:crypto');
const { sha256 } = require('./auth');

class OrderError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code || null; } }

// ---------- O1: códigos ----------
// DG-#### tem só 9000 combinações: NÃO é chave de rastreio nem de busca pública (é adivinhável).
// A unicidade é checada apenas entre pedidos dos últimos 90 dias (índice não único em orders.public_code).
const PUBLIC_CODE_RE = /^DG-\d{4}$/;
const PUBLIC_CODE_WINDOW = '90 days';
const newPublicCode = () => `DG-${crypto.randomInt(1000, 10000)}`;

// Rastreio: token aleatório de 128 bits (base64url, 22 caracteres). No banco fica só o SHA-256.
const TRACKING_RE = /^[A-Za-z0-9_-]{22}$/;
function newTrackingToken() {
  const token = crypto.randomBytes(16).toString('base64url');
  return { token, hash: sha256(token) };
}
const hashTrackingToken = token => sha256(String(token));

// ---------- O6: status de preparo ----------
const FLOW = ['new', 'accepted', 'preparing', 'ready', 'awaiting_delivery', 'completed'];
const STATUSES = [...FLOW, 'cancelled'];
const LABELS = {
  new: 'novo', accepted: 'aceito', preparing: 'em preparo', ready: 'pronto',
  awaiting_delivery: 'aguardando entrega', completed: 'concluído', cancelled: 'cancelado'
};
const PICKUP_LABELS = { awaiting_delivery: 'aguardando retirada' };
const TS_COLUMN = {
  accepted: 'accepted_at', preparing: 'preparing_at', ready: 'ready_at',
  awaiting_delivery: 'awaiting_delivery_at', completed: 'completed_at', cancelled: 'cancelled_at'
};
const AUTO_COMPLETE_AFTER = '1 hour'; // conclusão automática 1 h depois de "pronto"

// Valor antigo 'delivered' (painel anterior) equivale a 'completed'. Nunca mais é gravado; não alteramos dados antigos.
const normalizeStatus = s => (s === 'delivered' ? 'completed' : s);
const statusLabel = (status, method) => {
  const s = normalizeStatus(status);
  return (method === 'pickup' && PICKUP_LABELS[s]) || LABELS[s] || s;
};

// N1 (v4): rótulo para o cliente derivado do pagamento + preparo. Nenhum valor gravado muda.
// Retorna { key, label }. Cancelado vale sempre; "novo" depende do pagamento; os demais seguem o preparo.
const DISPLAY_LABELS = {
  cancelled: 'Cancelado', refunded: 'Pagamento estornado', payment_failed: 'Pagamento não concluído', awaiting_payment: 'Aguardando pagamento',
  received: 'Pedido recebido', accepted: 'Pedido aceito', preparing: 'Em preparo', ready: 'Pronto',
  awaiting_delivery: 'Aguardando o entregador', completed: 'Concluído'
};
function displayStatus(row) {
  const f = normalizeStatus(row.fulfillment_status);
  const pay = row.payment_status;
  let key;
  if (f === 'cancelled') key = 'cancelled';
  else if (f === 'new') {
    if (pay === 'refunded' || pay === 'charged_back') key = 'refunded';
    else if (pay === 'rejected' || pay === 'cancelled' || pay === 'expired') key = 'payment_failed';
    else if (pay === 'approved') key = 'received';
    else key = 'awaiting_payment';
  } else key = DISPLAY_LABELS[f] ? f : 'awaiting_payment';
  const label = key === 'awaiting_delivery' && row.delivery_method === 'pickup' ? 'Pronto para retirada' : DISPLAY_LABELS[key];
  return { key, label };
}

// Regras: só avança (pode pular etapas), nunca volta; cancelar vale até antes de concluir; concluído e cancelado são finais.
function checkTransition(fromRaw, to) {
  const from = normalizeStatus(fromRaw);
  if (!STATUSES.includes(to)) return { ok: false, message: 'Status inválido.' };
  if (from === to) return { ok: true, same: true };
  if (from === 'completed' || from === 'cancelled') return { ok: false, message: `O pedido já está ${LABELS[from]} e não pode mais mudar.` };
  if (to === 'cancelled') return { ok: true };
  if (FLOW.indexOf(to) < FLOW.indexOf(from)) return { ok: false, message: `Não é possível voltar o pedido de "${LABELS[from]}" para "${LABELS[to]}".` };
  return { ok: true };
}

// Conclusão automática, calculada na leitura (sem cron): pronto/aguardando entrega há mais de 1 h viram concluído.
// completed_at fica igual ao instante em que a regra venceu (ready_at + 1 h), não ao da consulta.
// v4 N10: pedido agendado só conta a partir da data marcada (pronto cedo para as 15:00 não conclui antes das 16:00).
async function sweepOrders(sql, { id = null } = {}) {
  const done = await sql.query(
    `update orders
        set fulfillment_status = 'completed', completed_at = greatest(coalesce(ready_at, created_at), scheduled_for) + interval '${AUTO_COMPLETE_AFTER}'
      where fulfillment_status in ('ready', 'awaiting_delivery')
        and greatest(coalesce(ready_at, created_at), scheduled_for) < now() - interval '${AUTO_COMPLETE_AFTER}'
        and ($1::int is null or id = $1::int)
      returning id`, [id]);
  // N8: pedido concluído pela regra automática também entrega o mimo pendente do telefone (idempotente).
  if (done.length) await require('./gifts').deliverForOrders(sql, done.map(r => r.id));
}

// Muda o status com validação no servidor. Retorna a linha atualizada.
async function changeStatus(sql, { id, to, reason }) {
  const [cur] = await sql.query('select id, code, public_code, delivery_method, fulfillment_status from orders where id = $1', [id]);
  if (!cur) throw new OrderError(404, 'Pedido não encontrado.');
  const check = checkTransition(cur.fulfillment_status, to);
  if (!check.ok) throw new OrderError(409, check.message, 'invalid_transition');
  if (check.same) return { ...cur, fulfillment_status: normalizeStatus(cur.fulfillment_status), changed: false };
  const col = TS_COLUMN[to]; // vem de um mapa fixo, nunca do cliente
  const cancel = to === 'cancelled';
  const rows = await sql.query(
    `update orders set fulfillment_status = $2, ${col} = now(), cancel_reason = case when $4::boolean then $5::text else cancel_reason end
      where id = $1 and fulfillment_status = $3
      returning id, code, public_code, delivery_method, fulfillment_status`,
    [id, to, cur.fulfillment_status, cancel, cancel && reason ? String(reason).slice(0, 200) : null]);
  if (!rows[0]) throw new OrderError(409, 'O pedido foi alterado por outra pessoa. Atualize a lista.', 'conflict');
  if (to === 'completed') await require('./gifts').deliverForOrders(sql, [id]); // N8: entrega o mimo pendente do telefone
  return { ...rows[0], changed: true, from: normalizeStatus(cur.fulfillment_status) };
}

// ---------- Visões ----------
const iso = v => (v ? new Date(v).toISOString() : null);
const { scheduledLabel } = require('./scheduling');

// Endereço da loja gravado nos pedidos de retirada ("pickup") e mostrado no rastreio. O painel pode trocar (settings.store_address).
const STORE_ADDRESS = 'Manoel Hare Peralta, 101';
async function storeAddress(sql) {
  const [r] = await sql.query(`select value from settings where key = 'store_address'`);
  return (r && r.value) || STORE_ADDRESS;
}

// F3: itens do pedido no rastreio público: só nome, tamanho e quantidade (sem preço ou id).
// v9: + os nomes dos adicionais escolhidos (sabores do copo), que o cliente já viu no carrinho; nada de preço.
function publicItems(items) {
  const list = Array.isArray(items) ? items.slice(0, 30) : [];
  return list.filter(i => i && typeof i === 'object').map(i => ({
    name: String(i.name || 'Item').slice(0, 80), size: i.size ? String(i.size).slice(0, 40) : null,
    qty: Number.isInteger(i.qty) && i.qty > 0 ? i.qty : 1, reward: !!i.reward,
    extras: Array.isArray(i.extras) ? i.extras.slice(0, 30).map(x => String((x && x.name) || x || '').slice(0, 80)).filter(Boolean) : []
  }));
}
// v9 "Pedir de novo": o que a loja precisa para remontar os itens do pedido no carrinho. Só ids do cardápio, nomes e
// quantidades (o mesmo pedido que a página já mostra, mais os adicionais do copo); nunca preço, telefone ou endereço.
// A loja confere tudo no cardápio atual (preço e disponibilidade) e o servidor recalcula no checkout.
// Prêmio do Clube fica de fora (é troca de pontos, não compra). Pedidos antigos não têm size_id/extra_ids: vão só os nomes.
const posId = v => (Number.isInteger(v) && v > 0 ? v : null);
const posQty = (v, max) => (Number.isInteger(v) && v > 0 ? Math.min(v, max) : 1);
function reorderItems(items) {
  const list = Array.isArray(items) ? items.slice(0, 30) : [];
  return list.filter(i => i && typeof i === 'object' && !i.reward && posId(i.product_id)).map(i => {
    const names = Array.isArray(i.extras) ? i.extras.slice(0, 30).map(x => String((x && x.name) || x || '')) : [];
    const ids = Array.isArray(i.extra_ids) && i.extra_ids.length === names.length ? i.extra_ids : null;
    const extras = names.map((raw, k) => {
      const m = /^(.*\S) x(\d{1,2})$/.exec(raw); // "Nutella x2" (gravado assim quando qty > 1)
      const id = ids && ids[k] ? posId(ids[k].id) : null;
      const qty = ids && ids[k] ? posQty(ids[k].qty, 20) : (m ? posQty(Number(m[2]), 20) : 1);
      return { id, name: (m && qty > 1 ? m[1] : raw).slice(0, 80), qty };
    }).filter(x => x.id || x.name);
    return {
      product_id: i.product_id, name: String(i.name || 'Item').slice(0, 80), qty: posQty(i.qty, 20),
      size_id: posId(i.size_id), size: i.size ? String(i.size).slice(0, 40) : null, extras
    };
  });
}
// F3: endereço resumido do rastreio. Entrega: só bairro e cidade (do CEP, gravados no pedido; nunca rua, número ou
// complemento; pedido antigo sem esses campos = null). Retirada: o endereço da loja.
function addressSummary(row, storeAddr = STORE_ADDRESS) {
  if (!row) return null;
  if (row.delivery_method === 'pickup') return storeAddr;
  return [row.address_district, row.address_city].filter(v => typeof v === 'string' && v.trim()).map(v => v.trim()).join(', ') || null;
}

// Visão pública (rastreio): nunca telefone nem endereço.
function trackingView(row) {
  const status = normalizeStatus(row.fulfillment_status);
  const shown = displayStatus(row);
  return {
    status_key: shown.key,
    status_label: shown.label,
    public_code: row.public_code || null,
    payment_status: row.payment_status,
    fulfillment_status: status,
    fulfillment_label: statusLabel(status, row.delivery_method),
    delivery_method: row.delivery_method,
    total_cents: row.total_cents,
    created_at: iso(row.created_at),
    accepted_at: iso(row.accepted_at),
    preparing_at: iso(row.preparing_at),
    ready_at: iso(row.ready_at),
    awaiting_delivery_at: iso(row.awaiting_delivery_at),
    completed_at: iso(row.completed_at),
    cancelled_at: iso(row.cancelled_at),
    scheduled_for: iso(row.scheduled_for), // v4 N10: null = o quanto antes
    scheduled_label: scheduledLabel(row.scheduled_for)
  };
}
const TRACKING_COLUMNS = `public_code, payment_status, fulfillment_status, delivery_method, total_cents, created_at,
  accepted_at, preparing_at, ready_at, awaiting_delivery_at, completed_at, cancelled_at, scheduled_for`;

// Colunas completas para o painel admin (inclui dados pessoais: só atrás de login).
const ADMIN_COLUMNS = `id, code, public_code, customer_name, customer_phone, delivery_method, address, items, subtotal_cents,
  delivery_fee_cents, discount_cents, points_redeemed, club_points, coupon_code, coupon_discount_cents, total_cents, distance_km, payment_method, payment_status, fulfillment_status,
  notes, created_at, accepted_at, preparing_at, ready_at, awaiting_delivery_at, completed_at, cancelled_at, cancel_reason, customer_id, scheduled_for`;
function adminView(row) {
  const shown = displayStatus(row);
  return {
    ...row,
    status_key: shown.key,
    status_label: shown.label,
    distance_km: row.distance_km === null || row.distance_km === undefined ? null : Number(row.distance_km),
    fulfillment_status: normalizeStatus(row.fulfillment_status),
    fulfillment_label: statusLabel(row.fulfillment_status, row.delivery_method),
    scheduled_for: iso(row.scheduled_for), // v4 N10
    scheduled_label: scheduledLabel(row.scheduled_for)
  };
}

module.exports = {
  OrderError, PUBLIC_CODE_RE, PUBLIC_CODE_WINDOW, newPublicCode, TRACKING_RE, newTrackingToken, hashTrackingToken,
  FLOW, STATUSES, LABELS, TS_COLUMN, normalizeStatus, statusLabel, displayStatus, DISPLAY_LABELS, checkTransition, sweepOrders, changeStatus,
  trackingView, TRACKING_COLUMNS, ADMIN_COLUMNS, adminView, STORE_ADDRESS, storeAddress, publicItems, addressSummary, reorderItems
};
