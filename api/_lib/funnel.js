'use strict';
// v8 R7: medição anônima do funil. Tabela funnel_events (scripts/migracoes/migrate-2026-11-29-v8-funnel.js).
// Nunca guarda IP, nome, telefone, e-mail, endereço nem id de cliente. Nunca lança: medir não pode quebrar a loja.
const crypto = require('node:crypto');

// Eventos aceitos do navegador. "pago" NÃO está aqui: só o servidor grava (recordPaid).
// links_abriu e link_clicou vêm da página /links (link da bio); o contexto do clique é o destino (site, whatsapp, instagram, ifood, n99, keeta, conta).
const BROWSER_EVENTS = new Set(['loja_abriu', 'copo_abriu', 'carrinho_adicionou', 'checkout_iniciou', 'pix_gerado', 'links_abriu', 'link_clicou']);
// Origem (utm_source): lista fixa. Qualquer outro valor vira "outro"; ausente fica sem origem (null).
const UTM_ALLOWED = new Set(['instagram', 'whatsapp', 'google', 'ifood', 'panfleto', 'outro']);
const SESSION_RE = /^[a-f0-9]{16,32}$/;
const CONTEXT_RE = /^[a-z0-9_.:-]{1,40}$/;
const MAX_BODY_CHARS = 600;

const normUtm = v => {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim().toLowerCase();
  if (!s) return null;
  return UTM_ALLOWED.has(s) ? s : 'outro';
};

/** Valida o corpo vindo do navegador. @returns {{ok:true, row}|{ok:false, error}} */
function parseEvent(body) {
  let b = body;
  if (typeof b === 'string') {
    if (b.length > MAX_BODY_CHARS) return { ok: false, error: 'too_large' };
    try { b = JSON.parse(b); } catch { return { ok: false, error: 'bad_json' }; }
  }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { ok: false, error: 'bad_body' };
  const evento = typeof b.e === 'string' ? b.e : '';
  if (!BROWSER_EVENTS.has(evento)) return { ok: false, error: 'bad_event' };
  const sessao = typeof b.s === 'string' ? b.s : '';
  if (!SESSION_RE.test(sessao)) return { ok: false, error: 'bad_session' };
  let contexto = null;
  if (b.c !== undefined && b.c !== null && b.c !== '') {
    if (typeof b.c !== 'string' || !CONTEXT_RE.test(b.c)) return { ok: false, error: 'bad_context' };
    contexto = b.c;
  }
  return { ok: true, row: { evento, sessao, utm_source: normUtm(typeof b.u === 'string' ? b.u.slice(0, 40) : null), contexto } };
}

async function insertEvent(sql, row) {
  await sql.query(
    'insert into funnel_events (evento, sessao, utm_source, contexto) values ($1, $2, $3, $4)',
    [row.evento, row.sessao, row.utm_source, row.contexto]);
  // F3: o POST é anônimo; sem limpeza a tabela só cresce. Guarda 90 dias, como o rate_hits faz com 1 dia.
  if (Math.random() < 0.02) await sql.query(`delete from funnel_events where momento < now() - interval '90 days'`);
}

/**
 * Evento "pago" (servidor). Idempotente: ref = hash curto do pedido, índice único; chamar de novo não duplica.
 * Contexto = método ('pix' ou 'card'). Sem sessão e sem origem. Nunca lança.
 */
async function recordPaid(sql, order, metodo) {
  try {
    const ref = 'pago:' + crypto.createHash('sha256').update(`${order.id}|${order.code}`).digest('hex').slice(0, 24);
    const ctx = CONTEXT_RE.test(String(metodo || '')) ? String(metodo) : null;
    await sql.query(
      `insert into funnel_events (evento, contexto, ref) values ('pago', $1, $2) on conflict (ref) where ref is not null do nothing`,
      [ctx, ref]);
  } catch (error) {
    console.error('Funil: não gravou "pago":', error.message);
  }
}

module.exports = { BROWSER_EVENTS, UTM_ALLOWED, normUtm, parseEvent, insertEvent, recordPaid };
