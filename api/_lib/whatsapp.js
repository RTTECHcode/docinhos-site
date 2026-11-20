'use strict';
/*
 * Promoções por WhatsApp com mensagem livre (v5 B4). Sem API paga e sem envio automático: o servidor monta a lista e o link
 * wa.me de cada cliente; a Gigi toca, envia no WhatsApp dela e a linha fica marcada como "enviado" (gravado por campanha).
 *  - Mensagem: 1 a 800 caracteres, com as variáveis opcionais {nome} (primeiro nome) e {cupom} (código de um cupom ativo).
 *    Variável desconhecida é recusada (evita mandar "{nmoe}" para o cliente).
 *  - Público: o mesmo dos cupons (todos, compraram nos últimos X dias, sem comprar há X dias, gastaram a partir de R$ Y),
 *    sempre só com consentimento ativo de WhatsApp (customers.whatsapp_consent, sem opt-out posterior). Conferido de novo
 *    ao abrir a campanha: quem saiu depois de criada a lista aparece como "saiu" e não ganha link.
 *  - Telefone na lista: mascarado. O número completo só vai dentro do link wa.me.
 *  - Campanha congela a lista de clientes ao ser criada; a marca de enviado fica em whatsapp_campaign_targets.
 *  - Modelos: nome + texto, no máximo 50.
 */
const { phoneKey } = require('./text');
const coupons = require('./coupons');

class WhatsappError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code || null; } }
const bad = (message, code) => { throw new WhatsappError(400, message, code); };
const notFound = what => { throw new WhatsappError(404, what + ' não encontrado.', 'not_found'); };

const MESSAGE_MAX = 800;
const NAME_MAX = 60;
const TEMPLATES_MAX = 50;
const VARS = ['nome', 'cupom'];
const isInt = v => Number.isInteger(v);
const iso = v => (v ? new Date(v).toISOString() : null);

// ---------- Mensagem ----------
function validateMessage(raw) {
  if (typeof raw !== 'string') bad('Escreva a mensagem.', 'invalid_message');
  const text = raw.replace(/\r\n/g, '\n').trim();
  if (!text) bad('Escreva a mensagem.', 'invalid_message');
  if (text.length > MESSAGE_MAX) bad(`A mensagem pode ter no máximo ${MESSAGE_MAX} caracteres.`, 'invalid_message');
  for (const m of text.matchAll(/\{([^{}]*)\}/g)) {
    if (!VARS.includes(m[1])) bad(`Variável {${m[1]}} não existe. Use só {nome} e {cupom}.`, 'invalid_variable');
  }
  if (/[{}]/.test(text.replace(/\{(nome|cupom)\}/g, ''))) bad('Chaves { } só servem para {nome} e {cupom}.', 'invalid_variable');
  return text;
}
function validateName(raw) {
  if (typeof raw !== 'string') bad('Dê um nome.', 'invalid_name');
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) bad('Dê um nome.', 'invalid_name');
  if (name.length > NAME_MAX) bad(`O nome pode ter no máximo ${NAME_MAX} caracteres.`, 'invalid_name');
  return name;
}
const usesCoupon = text => text.includes('{cupom}');
const firstName = name => String(name || '').trim().split(/\s+/)[0] || 'tudo bem';

// Troca as variáveis (função pura). Usa função no replace: "$&" e afins no nome do cliente não viram padrão.
function renderMessage(text, { name, couponCode }) {
  return String(text).replace(/\{nome\}/g, () => firstName(name)).replace(/\{cupom\}/g, () => couponCode || '');
}

// Telefone: máscara parcial (DDD e 4 últimos dígitos) e link wa.me (55 + DDD + número).
function maskPhone(phone) {
  const k = phoneKey(phone);
  if (k.length < 8) return '****';
  return k.length >= 10 ? `(${k.slice(0, 2)}) *****-${k.slice(-4)}` : `*****-${k.slice(-4)}`;
}
function waUrl(phone, message) {
  const k = phoneKey(phone);
  if (!/^\d{10,11}$/.test(k)) return null;
  return `https://wa.me/55${k}?text=${encodeURIComponent(message)}`;
}

// Cupom escolhido: precisa estar ativo e dentro da vigência. Só é exigido quando a mensagem usa {cupom}.
async function resolveCoupon(sql, text, couponId) {
  if (!usesCoupon(text)) return null;
  if (!isInt(couponId) || couponId < 1) bad('A mensagem usa {cupom}: escolha um cupom ativo.', 'coupon_required');
  const [c] = await sql.query(
    `select id, code from coupons where id = $1 and active and (starts_at is null or starts_at <= now()) and (expires_at is null or expires_at > now())`, [couponId]);
  if (!c) bad('Esse cupom não está ativo. Escolha outro.', 'coupon_inactive');
  return c;
}

// ---------- Modelos ----------
async function templatesList(sql) {
  const rows = await sql.query('select id, name, body, created_by, updated_at from whatsapp_templates order by lower(name), id');
  return rows.map(r => ({ id: r.id, name: r.name, body: r.body, created_by: r.created_by, updated_at: iso(r.updated_at) }));
}
async function templateSave(sql, body, by) {
  if (!body || typeof body !== 'object') bad('Dados inválidos.');
  const name = validateName(body.name), text = validateMessage(body.body);
  if (body.id !== undefined && body.id !== null) {
    if (!isInt(body.id) || body.id < 1) bad('Modelo inválido.');
    const rows = await sql.query('update whatsapp_templates set name = $2, body = $3, updated_at = now() where id = $1 returning id, name, body', [body.id, name, text]);
    if (!rows.length) notFound('Modelo');
    return rows[0];
  }
  const [{ n }] = await sql.query('select count(*)::int as n from whatsapp_templates');
  if (n >= TEMPLATES_MAX) bad(`Limite de ${TEMPLATES_MAX} modelos. Apague algum para criar outro.`, 'templates_limit');
  const [row] = await sql.query('insert into whatsapp_templates (name, body, created_by) values ($1, $2, $3) returning id, name, body', [name, text, String(by || 'admin').slice(0, 60)]);
  return row;
}
async function templateDelete(sql, body) {
  if (!body || !isInt(body.id) || body.id < 1) bad('Modelo inválido.');
  const rows = await sql.query('delete from whatsapp_templates where id = $1 returning id, name', [body.id]);
  if (!rows.length) notFound('Modelo');
  return rows[0];
}

// ---------- Público ----------
// Valida com as regras dos cupons e devolve os clientes (só com consentimento ativo).
async function audienceRows(sql, audienceInput) {
  let audience;
  try { audience = coupons.validateAudience(audienceInput); } catch (e) { if (e instanceof coupons.CouponError) bad(e.message, e.code); throw e; }
  const rows = await sql.query(coupons.audienceSql(), coupons.audienceParams(audience));
  return { audience, rows };
}
// Prévia: contagem e os clientes (nome + telefone mascarado). Não grava nada.
async function audiencePreview(sql, body) {
  if (!body || typeof body !== 'object') bad('Dados inválidos.');
  const { audience, rows } = await audienceRows(sql, body.audience);
  return { audience, count: rows.length, capped: rows.length >= coupons.MAX_TARGETS,
    customers: rows.map(r => ({ customer_id: r.id, name: r.name, phone_masked: maskPhone(r.phone) })) };
}

// ---------- Campanhas ----------
async function campaignCreate(sql, body, by) {
  if (!body || typeof body !== 'object') bad('Dados inválidos.');
  const message = validateMessage(body.message);
  const name = validateName(body.name);
  const coupon = await resolveCoupon(sql, message, body.coupon_id);
  const { audience, rows } = await audienceRows(sql, body.audience);
  if (!rows.length) throw new WhatsappError(409, 'Nenhum cliente com consentimento de WhatsApp neste público.', 'empty_audience');
  const [camp] = await sql.query(
    `insert into whatsapp_campaigns (name, message, coupon_id, coupon_code, audience, created_by) values ($1, $2, $3, $4, $5::jsonb, $6) returning id, created_at`,
    [name, message, coupon ? coupon.id : null, coupon ? coupon.code : null, JSON.stringify(audience), String(by || 'admin').slice(0, 60)]);
  await sql.query(
    `insert into whatsapp_campaign_targets (campaign_id, customer_id) select $1::int, x from unnest($2::int[]) as x on conflict do nothing`,
    [camp.id, rows.map(r => r.id)]);
  return { campaign_id: camp.id, count: rows.length, audience, created_at: iso(camp.created_at) };
}

async function campaignsList(sql) {
  const rows = await sql.query(
    `select k.id, k.name, k.audience, k.coupon_code, k.created_by, k.created_at, count(t.customer_id)::int as total, count(t.sent_at)::int as sent
       from whatsapp_campaigns k left join whatsapp_campaign_targets t on t.campaign_id = k.id
      group by k.id order by k.created_at desc, k.id desc limit 50`);
  return rows.map(r => ({ id: r.id, name: r.name, audience: r.audience, coupon_code: r.coupon_code, created_by: r.created_by, created_at: iso(r.created_at), total: r.total, sent: r.sent }));
}

async function campaignGet(sql, id) {
  if (!isInt(id) || id < 1) bad('Campanha inválida.');
  const [k] = await sql.query('select id, name, message, coupon_id, coupon_code, audience, created_by, created_at from whatsapp_campaigns where id = $1', [id]);
  if (!k) notFound('Campanha');
  const rows = await sql.query(
    `select t.customer_id, c.name, c.phone, t.sent_at, t.sent_by,
            (c.active and c.whatsapp_consent and (c.whatsapp_opt_out_at is null or c.whatsapp_opt_out_at < c.whatsapp_consent_at)) as consent_ok
       from whatsapp_campaign_targets t join customers c on c.id = t.customer_id
      where t.campaign_id = $1 order by c.name, t.customer_id`, [id]);
  const targets = rows.map(t => {
    const text = renderMessage(k.message, { name: t.name, couponCode: k.coupon_code });
    return { customer_id: t.customer_id, name: t.name, phone_masked: maskPhone(t.phone), consent_ok: !!t.consent_ok,
      wa_url: t.consent_ok ? waUrl(t.phone, text) : null, sent_at: iso(t.sent_at), sent_by: t.sent_by || null };
  });
  return { campaign: { id: k.id, name: k.name, message: k.message, coupon_code: k.coupon_code, audience: k.audience, created_by: k.created_by, created_at: iso(k.created_at) }, targets };
}

async function targetSent(sql, body, by) {
  if (!body || !isInt(body.campaign_id) || !isInt(body.customer_id) || body.campaign_id < 1 || body.customer_id < 1) bad('Dados inválidos.');
  const sent = body.sent === undefined ? true : body.sent;
  if (typeof sent !== 'boolean') bad('Dados inválidos.');
  const rows = await sql.query(
    `update whatsapp_campaign_targets set sent_at = case when $3::boolean then coalesce(sent_at, now()) else null end,
            sent_by = case when $3::boolean then coalesce(sent_by, $4::text) else null end
      where campaign_id = $1 and customer_id = $2 returning sent_at`, [body.campaign_id, body.customer_id, sent, String(by || 'admin').slice(0, 60)]);
  if (!rows.length) notFound('Cliente desta campanha');
  return { sent_at: iso(rows[0].sent_at) };
}

async function campaignDelete(sql, body) {
  if (!body || !isInt(body.id) || body.id < 1) bad('Campanha inválida.');
  const rows = await sql.query('delete from whatsapp_campaigns where id = $1 returning id, name', [body.id]);
  if (!rows.length) notFound('Campanha');
  return rows[0];
}

module.exports = {
  WhatsappError, MESSAGE_MAX, NAME_MAX, TEMPLATES_MAX, validateMessage, validateName, renderMessage, maskPhone, waUrl, usesCoupon,
  templatesList, templateSave, templateDelete, audiencePreview, campaignCreate, campaignsList, campaignGet, targetSent, campaignDelete
};
