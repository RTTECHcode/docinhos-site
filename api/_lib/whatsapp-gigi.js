'use strict';
/*
 * Aviso de pedido pago no WhatsApp da Gigi, enviado pelo SERVIDOR (não depende do cliente tocar em "Enviar pelo WhatsApp").
 * Usa o CallMeBot (https://www.callmebot.com/blog/free-api-whatsapp-messages/): grátis, manda mensagem só para o número
 * que ativou a chave. Ativação (uma vez, no celular da Gigi): adicionar o contato do CallMeBot e mandar para ele
 * "I allow callmebot to send me messages"; a resposta traz a apikey.
 * Variáveis (Netlify/Vercel): CALLMEBOT_PHONE (DDI+DDD+número, ex.: 5511987882303) e CALLMEBOT_APIKEY.
 * Sem as duas (ou com valor inválido) o aviso fica DESLIGADO: nada é enviado e nada lança erro.
 * Uma vez por pedido (orders.gigi_whatsapp_at), só pedidos pagos das últimas 24 h e não cancelados. Falhou o envio: a marca
 * volta a nulo e a próxima conferência do pagamento (webhook repetido, painel) tenta de novo.
 */
const { scheduledLabel } = require('./scheduling');
const { siteUrl } = require('./site');

const API_URL = 'https://api.callmebot.com/whatsapp.php';
const SEND_TIMEOUT_MS = 8000;
const STORE_ADDRESS = 'Manoel Hare Peralta, 101';

function config(env = process.env) {
  const phone = String(env.CALLMEBOT_PHONE || '').replace(/\D/g, '');
  const apikey = String(env.CALLMEBOT_APIKEY || '').trim();
  if (!/^\d{12,13}$/.test(phone) || !/^[A-Za-z0-9_-]{4,64}$/.test(apikey)) return null;
  return { phone, apikey };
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

// Envia um texto para o WhatsApp configurado. Devolve { ok, status, error? }. Nunca lança.
async function sendText(text, opts = {}) {
  const cfg = opts.cfg || config();
  if (!cfg) return { ok: false, error: 'disabled' };
  const fetchFn = opts.fetch || fetch;
  const url = `${API_URL}?phone=${cfg.phone}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(cfg.apikey)}`;
  try {
    const r = await fetchFn(url, { method: 'GET', signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
    const body = await r.text().catch(() => '');
    // O CallMeBot responde 200 mesmo com chave errada; o erro vem no texto.
    if (!r.ok || /apikey is invalid|apikey.{0,40}not (valid|activated)/i.test(body)) {
      return { ok: false, status: r.status, error: body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) || `HTTP ${r.status}` };
    }
    return { ok: true, status: r.status };
  } catch (e) {
    return { ok: false, error: e.name === 'TimeoutError' ? 'timeout' : e.message };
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

module.exports = { API_URL, config, enabled, orderMessage, sendText, notifyPaid };
