'use strict';
/*
 * Aviso de pedido pago no WhatsApp da Gigi, enviado pelo SERVIDOR (não depende do cliente tocar em "Enviar pelo WhatsApp").
 * Usa o GREEN-API (https://green-api.com, plano Developer grátis: até 3 contatos, basta o da Gigi). Um número de WhatsApp
 * extra (chip só para isso) é conectado pelo QR code no console do GREEN-API e manda o pedido para o WhatsApp da Gigi.
 * Variáveis (Netlify):
 *   GREENAPI_ID_INSTANCE   idInstance do console (só dígitos)
 *   GREENAPI_TOKEN         apiTokenInstance do console
 *   GREENAPI_URL           apiUrl do console (ex.: https://7103.api.greenapi.com). Opcional; padrão https://api.green-api.com
 *   GIGI_WHATSAPP          destino (DDI+DDD+número). Opcional; padrão 5511987882303
 * Sem ID e token válidos o aviso fica DESLIGADO: nada é enviado e nada lança erro.
 * Uma vez por pedido (orders.gigi_whatsapp_at), só pedidos pagos das últimas 24 h e não cancelados. Falhou o envio: a marca
 * volta a nulo e a próxima conferência do pagamento (webhook repetido, painel) tenta de novo.
 */
const { scheduledLabel } = require('./scheduling');
const { siteUrl } = require('./site');

const DEFAULT_URL = 'https://api.green-api.com';
const DEFAULT_TO = '5511987882303';
const SEND_TIMEOUT_MS = 8000;
const STORE_ADDRESS = 'Manoel Hare Peralta, 101';
// O token só vai para servidores do GREEN-API (evita mandar a chave para um endereço digitado errado).
const URL_RE = /^https:\/\/([a-z0-9-]+\.)*(green-api\.com|greenapi\.com)$/;

function config(env = process.env) {
  const id = String(env.GREENAPI_ID_INSTANCE || '').trim();
  const token = String(env.GREENAPI_TOKEN || '').trim();
  const url = String(env.GREENAPI_URL || '').trim().replace(/\/+$/, '').toLowerCase() || DEFAULT_URL;
  const to = String(env.GIGI_WHATSAPP || '').replace(/\D/g, '') || DEFAULT_TO;
  if (!/^\d{4,15}$/.test(id) || !/^[A-Za-z0-9]{10,100}$/.test(token) || !URL_RE.test(url) || !/^\d{12,13}$/.test(to)) return null;
  return { id, token, url, to };
}
const enabled = (env = process.env) => !!config(env);

const brl = cents => 'R$ ' + (cents / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const int = v => (Number.isInteger(v) ? v : Number.isInteger(Number(v)) && v !== null && v !== '' ? Number(v) : null);
const clean = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();

// Texto do aviso (função pura). order: linha de orders (items jsonb já lido como array).
function orderMessage(order, { base = siteUrl() } = {}) {
  const code = order.public_code || order.code;
  const lines = [`*Novo pedido ${code}* (pago ✓)`, ''];
  const items = Array.isArray(order.items) ? order.items : [];
  for (const i of items) {
    if (!i) continue;
    let line = `• ${int(i.qty) || 1}x ${clean(i.name)}`;
    if (i.size) line += ` (${clean(i.size)})`;
    if (Array.isArray(i.extras) && i.extras.length) line += `\n   ${i.extras.map(clean).join(', ')}`;
    if (i.reward) line += '\n   prêmio do Clube (grátis)';
    lines.push(line);
  }
  lines.push('');
  const fee = int(order.delivery_fee_cents), disc = int(order.discount_cents);
  if (fee > 0) lines.push(`Frete: ${brl(fee)}`);
  if (disc > 0) lines.push(`${order.coupon_code ? `Cupom ${clean(order.coupon_code)}` : 'Desconto'}: − ${brl(disc)}`);
  lines.push(`*Total: ${brl(int(order.total_cents) || 0)}*`);
  lines.push('', `Nome: ${clean(order.customer_name)}`, `WhatsApp: ${clean(order.customer_phone)}`);
  const sched = scheduledLabel(order.scheduled_for);
  if (sched) lines.push(sched);
  if (order.delivery_method === 'pickup') lines.push(`Retirada em: ${STORE_ADDRESS}`);
  else lines.push(`Entrega: ${clean(order.address) || 'a combinar'}`);
  lines.push(`Pagamento: ${order.payment_method === 'pix' ? 'Pix' : order.payment_method ? 'Cartão' : 'confirmado'}`);
  if (clean(order.notes)) lines.push(`Obs.: ${clean(order.notes)}`);
  lines.push('', `Painel: ${base}/painel/#pedidos`);
  return lines.join('\n');
}

// Envia um texto para o WhatsApp da Gigi. Devolve { ok, status, error? }. Nunca lança.
async function sendText(text, opts = {}) {
  const cfg = opts.cfg || config();
  if (!cfg) return { ok: false, error: 'disabled' };
  const fetchFn = opts.fetch || fetch;
  const endpoint = `${cfg.url}/waInstance${cfg.id}/sendMessage/${cfg.token}`;
  try {
    const r = await fetchFn(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId: `${cfg.to}@c.us`, message: text }), signal: AbortSignal.timeout(SEND_TIMEOUT_MS)
    });
    const body = await r.text().catch(() => '');
    let data = null; try { data = JSON.parse(body); } catch { /* corpo não-JSON */ }
    if (r.ok && data && data.idMessage) return { ok: true, status: r.status };
    // Nunca devolve o endereço (tem o token); só o status e um trecho da resposta.
    return { ok: false, status: r.status, error: `HTTP ${r.status} ${body.replace(/\s+/g, ' ').slice(0, 150)}`.trim() };
  } catch (e) {
    return { ok: false, error: e.name === 'TimeoutError' ? 'timeout' : 'falha de rede' };
  }
}

// Pedido pago (webhook e conferência): manda o pedido para o WhatsApp da Gigi UMA vez. Nunca lança.
async function notifyPaid(sql, orderId, opts = {}) {
  try {
    const cfg = opts.cfg || config();
    if (!cfg) return { skipped: 'disabled' };
    const [order] = await sql.query(
      `update orders set gigi_whatsapp_at = now()
        where id = $1 and gigi_whatsapp_at is null and payment_status = 'approved'
          and fulfillment_status is distinct from 'cancelled' and created_at > now() - interval '24 hours'
        returning id, code, public_code, customer_name, customer_phone, delivery_method, address, items, delivery_fee_cents,
                  discount_cents, coupon_code, total_cents, payment_method, notes, scheduled_for`, [orderId]);
    if (!order) return { skipped: 'already_or_not_eligible' };
    if (typeof order.items === 'string') { try { order.items = JSON.parse(order.items); } catch { order.items = []; } }
    const r = await sendText(orderMessage(order, opts), { ...opts, cfg });
    if (!r.ok) {
      await sql.query('update orders set gigi_whatsapp_at = null where id = $1', [orderId]);
      console.error('Aviso de pedido no WhatsApp da Gigi falhou:', order.public_code || order.code, r.error);
    }
    return r;
  } catch (e) {
    // 42703: coluna gigi_whatsapp_at ainda não existe (falta a migração). Não envia sem a marca, para não repetir.
    console.error('Falha no aviso de pedido no WhatsApp da Gigi:', e.code === '42703' ? 'falta rodar a migração v10 (orders.gigi_whatsapp_at)' : e.message);
    return { skipped: 'error' };
  }
}

module.exports = { DEFAULT_URL, config, enabled, orderMessage, sendText, notifyPaid };
