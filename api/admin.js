'use strict';
/*
 * Painel /admin do Docinhos da Gigi — roteador único (uma só função serverless).
 * Ação em `?a=<acao>` (ou `a` no corpo JSON). Leituras = GET, mutações = POST (JSON).
 *
 * Segurança (resumo): sessão por cookie HttpOnly/Secure/SameSite=Strict (só o SHA-256 do token vai ao banco),
 * scrypt para senhas, anti força bruta por usuário e por IP, checagem de Origin/Host + Content-Type JSON
 * em toda requisição POST, SQL sempre parametrizado, entradas validadas e limitadas.
 *
 * A "caixa de comandos" (parseCommand) NÃO usa IA/LLM: são regras determinísticas em português
 * (normalização, verbos, casamento aproximado por tokens/prefixo/Levenshtein). Custo zero de tokens.
 */
const crypto = require('node:crypto');
const ordersLib = require('./_lib/orders');
const { autoPauseReason, sqlFlag } = require('./_lib/pause'); // v9: Volto logo automático e categoria pausada
const storeHours = require('./_lib/store-hours');
const shipping = require('./_lib/shipping');
const loyalty = require('./_lib/loyalty');
const payments = require('./_lib/payments');
// v4: Clube por itens (N3), cupons (N6), mimo (N8), relatórios (N5) e monitoramento (O-01).
const club = require('./_lib/club');
const coupons = require('./_lib/coupons');
const whatsapp = require('./_lib/whatsapp');
const gifts = require('./_lib/gifts');
const reports = require('./_lib/reports');
const scheduling = require('./_lib/scheduling'); // v4 N10: encomenda com data marcada
const showcase = require('./_lib/showcase'); // v4 N11: selo "Mais pedido" e prazo de entrega
const monitor = require('./_lib/monitor');
const push = require('./_lib/push');
const { isProduction } = require('./_lib/env');

const SESSION_COOKIE = '__Host-dg_admin';
const SESSION_TTL_MS = 12 * 3600 * 1000;
const SESSION_TTL_S = 12 * 3600;
const MAX_INT4 = 2147483647;
const MAX_CENTS = 1000000; // R$ 10.000,00
const MAX_IMAGE_BYTES = 2000000;
const MAX_IMAGE_B64 = 2800000;
// Status de preparo (O6): regras e rótulos em api/_lib/orders.js. 'delivered' (painel antigo) vale como 'completed'.
const FILTER_STATUSES = [...ordersLib.STATUSES, 'delivered'];
const HISTORY_PAGE_MAX = 100;
const DEFAULT_SETTINGS = {
  store_address: 'Manoel Hare Peralta, 101',
  delivery_fee_cents: '0',
  store_paused: '0',
  store_paused_message: 'Estamos com os pedidos pausados no momento. Volte em instantes!'
  // default_pause_label: OBSOLETO (D6, v3). A etiqueta da pausa agora é fixa; a chave pode existir no banco, mas ninguém lê nem grava.
};

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = message => { throw new HttpError(400, message); };
const { hasControlChars } = require('./_lib/validate');
const categoryIcons = require('./_lib/category-icons'); // v5: ícone ilustrado da categoria
const getSql = () => require('./_lib/db'); // carregado sob demanda: funções puras testáveis sem DATABASE_URL
const q = (text, params = []) => getSql().query(text, params);

// ---------- Senhas (scrypt): vivem em api/_lib/auth.js, compartilhadas com a conta do cliente ----------
const auth = require('./_lib/auth');
const { hashPassword, verifyPassword, dummyHash, sha256 } = auth;

// ---------- Anti força bruta (função pura) ----------
// O bloqueio por conta vale para o PAR usuário+IP (A1-04): um IP estranho errando a senha da Gigi não trava a Gigi
// no IP dela. Contra ataque espalhado em muitos IPs há um teto por usuário que só barra IPs DESCONHECIDOS
// (IP sem login certo desse usuário nos últimos 7 dias); IP conhecido segue só com o limite do par.
// failsMs: instantes (ms) das falhas do par usuário+IP desde o último acerto do par, da mais nova para a mais antiga (até 10).
// ipFails: falhas do IP (qualquer usuário) em 15 min. userFails: falhas do usuário (qualquer IP) em 1 h. knownIp: boolean.
// S-01 (v4): teto diário por usuário que vale para QUALQUER IP (inclusive o conhecido): 50 falhas em 24 h travam o login.
// userDayFails: falhas do usuário (qualquer IP) em 24 h.
const USER_SPREAD_MAX = 30;
const USER_DAY_MAX = 50;
function evaluateLock({ failsMs, ipFails, userFails = 0, userDayFails = 0, knownIp = false, nowMs }) {
  const MIN15 = 15 * 60 * 1000, H24 = 24 * 3600 * 1000;
  const f = failsMs || [];
  if (f.length >= 10 && nowMs - f[9] < H24) return { locked: true, reason: '24h', until: f[9] + H24 };
  if (f.length >= 5 && f[0] - f[4] <= MIN15 && nowMs - f[0] < MIN15) return { locked: true, reason: '15m', until: f[0] + MIN15 };
  if (ipFails >= 20) return { locked: true, reason: 'ip', until: null };
  if (!knownIp && userFails >= USER_SPREAD_MAX) return { locked: true, reason: 'spread', until: null };
  if (userDayFails >= USER_DAY_MAX) return { locked: true, reason: 'daily', until: null };
  return { locked: false, reason: null, until: null };
}

// ---------- Validadores ----------
function vId(v, label = 'Identificador') {
  if (!Number.isInteger(v) || v < 1 || v > MAX_INT4) bad(`${label} inválido.`);
  return v;
}
function vInt(v, min, max, label) {
  if (!Number.isInteger(v) || v < min || v > max) bad(`${label}: informe um número inteiro de ${min} a ${max}.`);
  return v;
}
function vStr(v, min, max, label, { multiline = false } = {}) {
  if (typeof v !== 'string') bad(`${label} inválido.`);
  const s = v.trim();
  if (hasControlChars(s, multiline)) bad(`${label} contém caracteres inválidos.`);
  if (s.length < min || s.length > max) bad(min > 0 ? `${label}: use de ${min} a ${max} caracteres.` : `${label}: use até ${max} caracteres.`);
  return s;
}
function vBool(v, label) {
  if (typeof v !== 'boolean') bad(`${label} inválido.`);
  return v;
}
function vCents(v, label, nullable = false) {
  if (nullable && (v === null || v === '')) return null;
  if (!Number.isInteger(v) || v < 0 || v > MAX_CENTS) bad(`${label}: informe um valor de R$ 0,00 a R$ ${(MAX_CENTS / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}.`);
  return v;
}
function vEnum(v, list, label) {
  if (typeof v !== 'string' || !list.includes(v)) bad(`${label} inválido.`);
  return v;
}
function vUsername(v) {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!/^[a-z0-9._-]{3,32}$/.test(s)) bad('Usuário inválido (3 a 32 letras minúsculas, números, ponto, hífen ou sublinhado).');
  return s;
}
function vPassword(v, label = 'Senha') {
  if (typeof v !== 'string' || v.length < 8 || v.length > 128) bad(`${label}: use de 8 a 128 caracteres.`);
  return v;
}
function vKey(v) {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!/^[a-z0-9_-]{1,40}$/.test(s)) bad('Chave inválida (use letras minúsculas, números, hífen ou sublinhado).');
  return s;
}

// Valida só os campos presentes (spec: campo -> função validadora). Ao criar, os obrigatórios precisam existir.
function pickFields(body, spec, required = []) {
  const out = {};
  for (const [field, fn] of Object.entries(spec)) {
    if (Object.prototype.hasOwnProperty.call(body, field) && body[field] !== undefined) out[field] = fn(body[field]);
  }
  return { out, missing: required.filter(f => !(f in out)) };
}

// ---------- Imagem: assinatura (magic bytes) ----------
function detectImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('latin1', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(buf.toString('latin1', 8, 12))) return 'image/avif';
  return null;
}
function decodeImage(b64) {
  if (typeof b64 !== 'string' || b64.length < 16 || b64.length > MAX_IMAGE_B64) bad('Imagem inválida ou grande demais (máximo 2 MB).');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) bad('Imagem inválida.');
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > MAX_IMAGE_BYTES) bad('A imagem passa de 2 MB.');
  const mime = detectImage(buf);
  if (!mime) bad('Formato de imagem não suportado (use JPEG, PNG, WebP ou AVIF).');
  return { buf, mime };
}

// ---------- Caixa de comandos em português (regras determinísticas, SEM IA/LLM) ----------
const PAUSE_VERBS = new Set(['pausar', 'pausa', 'pause', 'desativar', 'desativa', 'desative', 'tirar', 'tira', 'tire', 'retirar', 'retira',
  'acabou', 'acabar', 'acabaram', 'acaba', 'esgotou', 'esgotar', 'esgotado', 'esgotaram', 'fora', 'falta', 'faltou', 'sem', 'remover',
  'ocultar', 'esconder', 'fechar', 'fecha', 'feche', 'desligar', 'desliga', 'parar', 'suspender']);
const RESUME_VERBS = new Set(['reativar', 'reativa', 'reative', 'ativar', 'ativa', 'ative', 'voltar', 'volta', 'voltou', 'tem', 'temos',
  'liberar', 'libera', 'libere', 'abrir', 'abre', 'abra', 'reabrir', 'reabre', 'ligar', 'liga', 'repor', 'chegou', 'chegaram', 'disponivel']);
const STOP = new Set(['o', 'a', 'os', 'as', 'de', 'do', 'da', 'dos', 'das', 'um', 'uma', 'uns', 'umas', 'pra', 'para', 'por', 'com', 'e',
  'que', 'ja', 'agora', 'favor', 'pode', 'ai', 'la', 'mais', 'em', 'no', 'na', 'nos', 'nas', 'meu', 'minha', 'nosso', 'nossa']);
const SPLITTERS = new Set(['no', 'na', 'nos', 'nas', 'em']);
const ALL_WORDS = new Set(['todos', 'todas', 'todo', 'toda', 'tudo']);
const SCOPE_WORDS = {
  produto: 'product', produtos: 'product', complemento: 'complement', complementos: 'complement', adicional: 'complement',
  adicionais: 'complement', extra: 'complement', extras: 'complement', categoria: 'category', categorias: 'category',
  secao: 'category', secoes: 'category'
};
const KIND_WORD = { product: 'produto', complement: 'complemento', category: 'categoria' };
const KIND_LABEL = { product: 'Produto', complement: 'Complemento', category: 'Categoria', link: 'Complemento no produto', store: 'Loja' };
const HELP_EXAMPLES = ['pausar nutella', 'acabou o kitkat no monte seu copo', 'pausar todos os geladinhos', 'reativar brigadeiro de oreo', 'fechar a loja', 'abrir a loja'];

const { norm, words, stem } = require('./_lib/text');
const nameTokens = name => words(name).filter(w => !STOP.has(w)).map(stem);

// Distância de edição com troca de letras vizinhas contando 1 ("pasuar" -> "pausar").
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}
// Similaridade entre uma palavra digitada e uma palavra do nome: exata, prefixo ou erro de digitação leve.
function tokenSim(qt, nt) {
  if (qt === nt) return 1;
  if (qt.length >= 3 && nt.startsWith(qt)) return 0.9;
  if (nt.length >= 3 && qt.startsWith(nt) && nt.length >= qt.length - 2) return 0.85;
  if (qt.length >= 4 && nt.length >= 4) {
    const d = lev(qt, nt);
    if (d <= 1) return 0.8;
    if (qt.length >= 8 && d <= 2) return 0.7;
  }
  return 0;
}
// Retorna null se alguma palavra digitada não casa com o nome; senão { cov, nameCov, exact, score }.
function scoreEntity(qTokens, nTokens) {
  if (!nTokens.length) return null;
  let sum = 0, all = true;
  const used = new Set();
  for (const qt of qTokens) {
    let best = 0, bi = -1;
    nTokens.forEach((nt, i) => { const s = tokenSim(qt, nt); if (s > best) { best = s; bi = i; } });
    if (best === 0) all = false; else { sum += best; used.add(bi); }
  }
  let cov = all ? sum / qTokens.length : 0;
  const compact = qTokens.join('');
  if (!all && compact.length >= 4 && nTokens.join('').includes(compact)) { all = true; cov = 0.8; for (let i = 0; i < nTokens.length; i++) used.add(i); }
  if (!all) return null;
  const nameCov = used.size / nTokens.length;
  const a = [...new Set(qTokens)].sort().join('|'), b = [...new Set(nTokens)].sort().join('|');
  return { cov, nameCov, exact: a === b, score: cov * 0.6 + nameCov * 0.4 };
}

// Decide, entre os candidatos de um tipo, quais o usuário quis dizer.
// Retorna { kind: 'none' | 'one' | 'many', items: [{ type, ent, s }] }.
function resolveEntities(qTokens, pools, allFlag) {
  const cands = [];
  for (const [type, list] of pools) {
    for (const ent of list) {
      const s = scoreEntity(qTokens, nameTokens(ent.name));
      if (s) cands.push({ type, ent, s });
    }
  }
  if (!cands.length) return { kind: 'none', items: [] };
  cands.sort((a, b) => b.s.score - a.s.score || a.ent.name.localeCompare(b.ent.name));
  if (allFlag) return { kind: 'one', items: cands };
  const exacts = cands.filter(c => c.s.exact);
  if (exacts.length === 1) return { kind: 'one', items: exacts };
  if (exacts.length > 1) return { kind: 'many', items: exacts };
  if (cands.length === 1) return { kind: 'one', items: cands };
  if (cands[0].s.score - cands[1].s.score >= 0.15 && cands[0].s.cov >= 0.9) return { kind: 'one', items: [cands[0]] };
  return { kind: 'many', items: cands };
}

const MAX_CANDIDATES = 12;
function toTarget(type, ent, to, extra = {}) {
  return { type, id: ent.id, name: ent.name, from: type === 'link' ? extra.from : ent.active, to, ...extra };
}

/**
 * parseCommand(text, catalog) -> resultado puro, sem acesso ao banco.
 * catalog = { products:[{id,name,active,category_id}], complements:[{id,name,active}], categories:[{id,name,active}],
 *             links:[{product_id,complement_id,paused}], storePaused:boolean }
 * "available" (ligado) = ativo / não pausado. Pausar => to=false; reativar => to=true.
 * Resultados: { ok:true, action, targets, skipped } | { ok:false, kind:'ambiguous', action, candidates, message }
 *           | { ok:false, kind:'unknown'|'notfound', message, examples }
 */
function parseCommand(text, catalog) {
  const raw = typeof text === 'string' ? text.slice(0, 200) : '';
  const tokens = words(raw);
  const unknown = message => ({ ok: false, kind: 'unknown', message, examples: HELP_EXAMPLES });
  if (!tokens.length) return unknown('Escreva o que deseja fazer.');

  // 1) verbo (primeira ocorrência; se não houver, tolera erro de digitação no 1º termo)
  let vi = tokens.findIndex(t => PAUSE_VERBS.has(t) || RESUME_VERBS.has(t));
  if (vi < 0 && tokens[0].length >= 5) {
    const all = [...PAUSE_VERBS, ...RESUME_VERBS].filter(v => v.length >= 5);
    const hit = all.find(v => lev(tokens[0], v) <= 1);
    if (hit) { tokens[0] = hit; vi = 0; }
  }
  if (vi < 0) return unknown('Não entendi o que fazer. Use um verbo como pausar, acabou, reativar ou voltou.');
  const action = PAUSE_VERBS.has(tokens[vi]) ? 'pause' : 'resume';
  const to = action === 'resume';
  const rest = tokens.filter((_, i) => i !== vi);

  // 2) a loja inteira
  if (rest.some(t => t === 'loja' || t === 'lojinha')) {
    const open = !catalog.storePaused;
    if (open === to) return { ok: true, action, targets: [], skipped: 1, note: to ? 'A loja já está aberta.' : 'A loja já está pausada.' };
    return { ok: true, action, targets: [{ type: 'store', id: 0, name: 'Loja inteira', from: open, to }], skipped: 0 };
  }

  // 3) escopo explícito (produto/complemento/categoria) e palavra "todos"
  let scope = null, allFlag = false;
  const body = [];
  for (const t of rest) {
    if (SCOPE_WORDS[t] && !scope) scope = SCOPE_WORDS[t];
    else if (ALL_WORDS.has(t)) allFlag = true;
    else body.push(t);
  }
  const poolsFor = types => types.map(t => [t, t === 'product' ? catalog.products : t === 'complement' ? catalog.complements : catalog.categories]);
  const typesAllowed = scope ? [scope] : ['product', 'complement', 'category'];
  const qOf = list => list.filter(t => !STOP.has(t)).map(stem);

  // 4) complemento dentro de um produto: "acabou o kitkat no monte seu copo"
  const linkOf = (cid, pid) => catalog.links.find(l => l.complement_id === cid && l.product_id === pid);
  for (let i = 1; i < body.length - 1; i++) {
    const w = body[i];
    const isSplit = SPLITTERS.has(w) || (['de', 'do', 'da'].includes(w) && ALL_WORDS.has(rest[rest.indexOf(w) + 1] || ''));
    if (!isSplit) continue;
    const qL = qOf(body.slice(0, i));
    const rightRaw = rest.slice(rest.lastIndexOf(w) + 1);
    const rightAll = rightRaw.some(t => ALL_WORDS.has(t));
    const qR = qOf(rightRaw.filter(t => !ALL_WORDS.has(t) && !SCOPE_WORDS[t]));
    if (!qL.length) continue;
    const comps = resolveEntities(qL, poolsFor(['complement']), false);
    if (comps.kind === 'none') continue;
    const prods = qR.length ? resolveEntities(qR, poolsFor(['product']), rightAll) : { kind: rightAll ? 'one' : 'none', items: rightAll ? catalog.products.map(ent => ({ type: 'product', ent })) : [] };
    if (prods.kind === 'none') return { ok: false, kind: 'notfound', message: 'Não encontrei esse produto no cardápio.', examples: HELP_EXAMPLES };
    const pairs = [];
    for (const c of comps.items) for (const p of prods.items) {
      const l = linkOf(c.ent.id, p.ent.id);
      if (l) pairs.push({ c: c.ent, p: p.ent, l });
    }
    if (!pairs.length) return { ok: false, kind: 'notfound', message: 'Esse complemento não está vinculado a esse produto.', examples: HELP_EXAMPLES };
    const mk = x => ({ type: 'link', id: x.c.id, productId: x.p.id, name: `${x.c.name} em ${x.p.name}`, from: !x.l.paused, to });
    const ambiguous = (comps.kind === 'many' || (prods.kind === 'many' && !rightAll)) && pairs.length > 1;
    if (ambiguous) return { ok: false, kind: 'ambiguous', action, message: 'Encontrei mais de uma opção. Escolha:', candidates: pairs.slice(0, MAX_CANDIDATES).map(mk) };
    const targets = pairs.map(mk).filter(t => t.from !== to);
    return { ok: true, action, targets, skipped: pairs.length - targets.length };
  }

  // 5) "pausar tudo" / "pausar todos os complementos" sem nome
  const qAll = qOf(body);
  if (!qAll.length) {
    if (!allFlag && !scope) return unknown('Diga o que pausar ou reativar. Veja os exemplos:');
    const type = scope || 'product';
    const list = type === 'product' ? catalog.products : type === 'complement' ? catalog.complements : catalog.categories;
    const targets = list.filter(e => e.active !== to).map(e => toTarget(type, e, to));
    return { ok: true, action, targets, skipped: list.length - targets.length };
  }

  // 6) produto, complemento ou categoria pelo nome
  const res = resolveEntities(qAll, poolsFor(typesAllowed), allFlag);
  if (res.kind === 'none') return { ok: false, kind: 'notfound', message: 'Não encontrei nada com esse nome no cardápio.', examples: HELP_EXAMPLES };
  if (res.kind === 'many') {
    return { ok: false, kind: 'ambiguous', action, message: 'Encontrei mais de uma opção. Escolha:',
      candidates: res.items.slice(0, MAX_CANDIDATES).map(c => toTarget(c.type, c.ent, to)) };
  }
  let items = res.items;
  if (allFlag && !scope) {
    // "todos os geladinhos": prefere produtos; só usa complementos/categorias se não houver produto
    for (const t of ['product', 'complement', 'category']) {
      const only = items.filter(c => c.type === t);
      if (only.length) { items = only; break; }
    }
  }
  const targets = items.map(c => toTarget(c.type, c.ent, to)).filter(t => t.from !== to);
  return { ok: true, action, targets, skipped: items.length - targets.length };
}

// ---------- HTTP, sessão e anti força bruta ----------
const MSG_LOCKED = 'Muitas tentativas. Tente mais tarde.';
// F5-S-07: a mesma resposta serve para senha errada e para senha certa porém curta em produção (não confirma a senha).
const MSG_BAD_LOGIN = 'Usuário ou senha incorretos. Se a sua senha tem menos de 8 caracteres, use "Esqueci minha senha" para criar uma nova.';

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}
function baseHeaders(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}
const clientIp = auth.clientIp; // x-real-ip (Vercel) primeiro; x-forwarded-for só como reserva
const parseCookies = auth.parseCookies; // um só (api/_lib/auth.js), igual para admin e cliente
const sessionCookie = token => `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_S}`;
const clearCookie = () => `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`;

// CSRF: toda requisição mutável precisa de Origin igual ao Host (e não pode vir de outro site).
const sameOrigin = auth.sameOrigin; // api/_lib/auth.js
const isJsonType = auth.isJsonType;

async function audit(username, action, detail) {
  try {
    await q('insert into admin_audit (username, action, detail) values ($1, $2, $3)',
      [username ? String(username).slice(0, 64) : null, action, detail ? String(detail).slice(0, 500) : null]);
  } catch (error) { console.error('Falha ao gravar auditoria:', error.message); }
}

async function lockStatus(username, ip) {
  const [fails, ipRows, userRows, nowRows] = await Promise.all([
    q(`select (extract(epoch from at) * 1000)::float8 as ms from login_attempts
        where username = $1 and ip = $2 and ok = false and at > now() - interval '24 hours'
          and at > coalesce((select max(at) from login_attempts where username = $1 and ip = $2 and ok = true), '-infinity'::timestamptz)
        order by at desc limit 10`, [username, ip]),
    q(`select count(*)::int as n from login_attempts where ip = $1 and ok = false and at > now() - interval '15 minutes'`, [ip]),
    q(`select count(*) filter (where ok = false and at > now() - interval '1 hour')::int as fails,
              count(*) filter (where ok = false and at > now() - interval '24 hours')::int as day_fails,
              bool_or(ok and ip = $2) as known
         from login_attempts where username = $1`, [username, ip]),
    q(`select (extract(epoch from now()) * 1000)::float8 as ms`)
  ]);
  return evaluateLock({ failsMs: fails.map(r => Number(r.ms)), ipFails: ipRows[0].n, userFails: userRows[0].fails,
    userDayFails: userRows[0].day_fails, knownIp: !!userRows[0].known, nowMs: Number(nowRows[0].ms) });
}
// S-01: o teto diário gera UM aviso na auditoria por usuário a cada 24 h (o painel lê admin_audit).
async function noteDailyCap(username) {
  await q(
    `insert into admin_audit (username, action, detail)
     select $1::text, 'login_teto_diario', 'Login travado: ${USER_DAY_MAX} senhas erradas em 24 h (de qualquer IP). Troque a senha se não foi você.'
      where not exists (select 1 from admin_audit where username = $1::text and action = 'login_teto_diario' and at > now() - interval '24 hours')`,
    [String(username).slice(0, 64)]).catch(error => console.error('Falha ao gravar auditoria:', error.message));
}
// S-01: em produção, senha com menos de 8 caracteres não entra (força a troca pela recuperação).
const MIN_PASSWORD_PROD = 8;
const weakBlocked = password => isProduction() && password.length < MIN_PASSWORD_PROD; // F6 M3: APP_ENV, fail-closed
const recordAttempt = (username, ip, ok) =>
  q('insert into login_attempts (username, ip, ok) values ($1, $2, $3)', [String(username).slice(0, 64), ip, ok]);

async function createSession(userId, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  const ua = String(req.headers['user-agent'] || '').slice(0, 200);
  await q(`insert into admin_sessions (token_hash, user_id, expires_at, ip, ua)
           values ($1, $2, now() + make_interval(secs => $3::int), $4, $5)`, [sha256(token), userId, SESSION_TTL_S, clientIp(req), ua]);
  return token;
}

async function authenticate(req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token || token.length > 100) return null;
  const tokenHash = sha256(token);
  const rows = await q(
    `select u.id, u.username, u.role, u.weak_password, (u.security_answer_hash is null) as needs_security
       from admin_sessions s join admin_users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now() and s.created_at > now() - interval '7 days' and u.active`, [tokenHash]);
  if (!rows[0]) return null;
  // Renovação deslizante: só grava se já passaram 30 min desde a última renovação.
  await q(`update admin_sessions set expires_at = now() + make_interval(secs => $2::int)
            where token_hash = $1 and expires_at < now() + make_interval(secs => $3::int)`, [tokenHash, SESSION_TTL_S, SESSION_TTL_S - 1800]);
  const u = rows[0];
  return { id: u.id, username: u.username, role: u.role, weak: u.weak_password, needsSecurity: !!u.needs_security, token, tokenHash, ip: clientIp(req) };
}

async function doLogin(req, res, body) {
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase().slice(0, 64) : '';
  const password = typeof body.password === 'string' ? body.password.slice(0, 256) : '';
  if (!username || !password) return send(res, 400, { error: 'Informe usuário e senha.' });
  const ip = clientIp(req);
  const dummy = await dummyHash();
  const before = await lockStatus(username, ip);
  if (before.locked) {
    if (before.reason === 'daily') await noteDailyCap(username);
    return send(res, 429, { error: MSG_LOCKED });
  }

  const user = (await q('select id, username, password_hash, role, weak_password, active, security_answer_hash from admin_users where username = $1', [username]))[0];
  const usable = !!(user && user.active);
  // scrypt roda sempre (mesmo sem usuário) para não vazar existência pelo tempo de resposta.
  const matches = await verifyPassword(password, usable ? user.password_hash : dummy);
  // S-01 + F5-S-07: senha certa, mas curta demais em produção, responde IGUAL à senha errada (401, mesma mensagem, conta
  // como falha). Só o admin vê o motivo real na auditoria (login_senha_curta_bloqueado, ADMIN_ONLY_AUDIT).
  const weak = matches && usable && weakBlocked(password);
  if (!(matches && usable) || weak) {
    await recordAttempt(username, ip, false);
    await audit(username, weak ? 'login_senha_curta_bloqueado' : 'login_falhou', 'ip ' + ip);
    const after = await lockStatus(username, ip);
    if (after.locked) {
      if (after.reason === 'daily') await noteDailyCap(username);
      return send(res, 429, { error: MSG_LOCKED });
    }
    return send(res, 401, { error: MSG_BAD_LOGIN });
  }
  await recordAttempt(username, ip, true);
  const token = await createSession(user.id, req);
  await q('update admin_users set last_login_at = now() where id = $1', [user.id]);
  await audit(username, 'login_ok', 'ip ' + ip);
  // Limpeza oportunista de dados antigos.
  await q(`delete from admin_sessions where expires_at < now()`);
  await q(`delete from login_attempts where at < now() - interval '7 days'`);
  res.setHeader('Set-Cookie', sessionCookie(token));
  return send(res, 200, { ok: true, user: { username: user.username, role: user.role, weakPassword: user.weak_password, needsSecurity: !user.security_answer_hash } });
}

// ---------- Helpers de banco ----------
// Os nomes de colunas vêm sempre das chaves fixas dos specs (nunca do cliente); valores vão por parâmetro.
function buildUpdate(table, fields, id) {
  const cols = Object.keys(fields);
  if (!cols.length) bad('Nada para alterar.');
  const sets = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
  return q(`update ${table} set ${sets} where id = $${cols.length + 1} returning *`, [...cols.map(c => fields[c]), id]);
}
function buildInsert(table, fields) {
  const cols = Object.keys(fields);
  return q(`insert into ${table} (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning *`, cols.map(c => fields[c]));
}
async function getSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of await q('select key, value from settings')) if (r.key in DEFAULT_SETTINGS) out[r.key] = r.value;
  return out;
}
const publicSettings = s => ({ storeAddress: s.store_address, deliveryFeeCents: Number(s.delivery_fee_cents) || 0,
  storePaused: s.store_paused === '1', storePausedMessage: s.store_paused_message });
const setSetting = (key, value) => q('insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value', [key, String(value)]);
async function getPinned() {
  const r = await q(`select value from settings where key = 'pinned_complements'`);
  try { const a = JSON.parse(r[0] ? r[0].value : '[]'); return Array.isArray(a) ? a.filter(Number.isInteger).slice(0, 50) : []; } catch { return []; }
}
const own = (rows, notFound) => { if (!rows[0]) throw new HttpError(404, notFound); return rows[0]; };
const imageIdOf = path => { const m = /^\/api\/img\?id=(\d{1,10})$/.exec(String(path || '')); return m ? Number(m[1]) : null; };

const PRODUCT_SPEC = {
  name: v => vStr(v, 1, 120, 'Nome'), description: v => vStr(v, 0, 500, 'Descrição', { multiline: true }),
  price_cents: v => vCents(v, 'Preço', true), category_id: v => vId(v, 'Categoria'),
  sort_order: v => vInt(v, 0, 100000, 'Ordem'), active: v => vBool(v, 'Ativo')
};
const vIcon = v => { try { return categoryIcons.parseIcon(v); } catch (e) { return bad(e.message); } };
// v9: paused = categoria pausada ("Volto logo" nos produtos dela). active = visível no cardápio (desligado = ocultar de vez).
const CATEGORY_SPEC = { name: v => vStr(v, 1, 60, 'Nome'), sort_order: v => vInt(v, 0, 100000, 'Ordem'), active: v => vBool(v, 'Ativo'), paused: v => vBool(v, 'Pausada'), icon: vIcon };
const COMPLEMENT_SPEC = {
  name: v => vStr(v, 1, 80, 'Nome'), price_cents: v => vCents(v, 'Preço'),
  kind: v => vEnum(v, ['size', 'additional'], 'Tipo'), active: v => vBool(v, 'Ativo')
};
const GROUP_SPEC = {
  key: vKey, label: v => vStr(v, 1, 80, 'Título do grupo'), min_choices: v => vInt(v, 0, 50, 'Mínimo'),
  max_choices: v => vInt(v, 1, 50, 'Máximo'), sort_order: v => vInt(v, 0, 100000, 'Ordem')
};

async function saveEntity({ table, spec, required, body, label, extra }) {
  const { out, missing } = pickFields(body, spec, required);
  if (body.id === undefined || body.id === null) {
    if (missing.length) bad('Preencha os campos obrigatórios.');
    return { created: true, row: (await buildInsert(table, { ...out, ...(extra || {}) }))[0] };
  }
  const id = vId(body.id);
  return { created: false, row: own(await buildUpdate(table, out, id), `${label} não encontrado.`) };
}

// ---------- Ações: catálogo ----------
const A = {}; // nome -> { m: 'GET'|'POST', role?: 'admin', fn(ctx) }

A.me = { m: 'GET', fn: async ({ user }) => ({ user: { username: user.username, role: user.role, weakPassword: user.weak, needsSecurity: user.needsSecurity } }) };

A.catalog = { m: 'GET', fn: async () => {
  const [categories, products, complements, links, groups, pinned, settings] = await Promise.all([
    q(`select c.id, c.name, c.sort_order, c.active, ${sqlFlag('c', 'paused')} as paused, c.icon from categories c order by c.sort_order, c.id`),
    q('select id, category_id, name, description, price_cents, image_path, active, sort_order, paused from products order by sort_order, name'),
    q(`select c.id, c.name, c.price_cents, c.kind, c.active,
              (select count(*) from product_complements pc where pc.complement_id = c.id)::int as uses
         from complements c order by uses desc, c.name`),
    q(`select product_id, complement_id, max_quantity, group_id, paused, ${sqlFlag('pc', 'essential')} as essential, sort_order from product_complements pc order by product_id, sort_order, complement_id`),
    q('select id, product_id, key, label, min_choices, max_choices, sort_order from product_groups order by product_id, sort_order, id'),
    getPinned(), getSettings()
  ]);
  // v9 açaí: máximo do grupo por tamanho. Sem a tabela (antes de migrate-2026-12-11-v9-acai-unico.js, erro 42P01), lista vazia.
  let size_limits = [];
  try { size_limits = await q('select group_id, size_complement_id, max_choices from product_group_size_limits order by group_id, size_complement_id'); }
  catch (e) { if (!e || e.code !== '42P01') throw e; }
  // v5: category_icons = ícones que o painel pode escolher ({ key, label, src, anim }).
  const category_icons = categoryIcons.CATEGORY_ICONS.map(i => ({ ...categoryIcons.iconInfo(i.key), label: i.label }));
  // v9: auto_pause = por que o produto está em "Volto logo" automático (etapa obrigatória vazia / essencial em falta), ou null.
  const compById = new Map(complements.map(c => [c.id, c]));
  for (const p of products) {
    const own = links.filter(l => l.product_id === p.id).map(l => {
      const c = compById.get(l.complement_id) || {};
      return { name: c.name, kind: c.kind, group_id: l.group_id, essential: l.essential, available: !l.paused && c.active !== false };
    });
    p.auto_pause = autoPauseReason(own, groups.filter(g => g.product_id === p.id));
  }
  return { categories, products, complements, links, groups, size_limits, pinned, settings: publicSettings(settings), storeState: await storeHours.getStoreState(getSql()), category_icons };
} };

A.category_save = { m: 'POST', fn: async ({ body, user }) => {
  const r = await saveEntity({ table: 'categories', spec: CATEGORY_SPEC, required: ['name'], body, label: 'Categoria' });
  await audit(user.username, r.created ? 'categoria_criada' : 'categoria_editada', `#${r.row.id} ${r.row.name}`);
  return { ok: true, category: r.row };
} };

// Produto ATIVO precisa de preço ou de pelo menos um tamanho (complemento kind = 'size' ativo e vinculado). Sem isso a loja
// mostrava "Consulte", deixava pôr no carrinho por R$ 0,00 e o pedido só era recusado no fim (bug do QA, A2 rodada 3).
// Produto desligado pode ficar sem preço: é o caminho para criar um item com preço só pelo tamanho (criar desligado,
// vincular os tamanhos e depois ativar).
const MSG_ACTIVE_NEEDS_PRICE = 'Produto ativo precisa de preço ou de pelo menos um tamanho. Informe o preço, ou deixe o item desligado, vincule os tamanhos e depois ative.';
async function assertSellable(productId, active, priceCents) {
  if (!active || (priceCents !== null && priceCents !== undefined)) return;
  if (productId) {
    const [r] = await q(`select exists (select 1 from product_complements pc join complements c on c.id = pc.complement_id
                                        where pc.product_id = $1 and c.kind = 'size' and c.active) as ok`, [productId]);
    if (r.ok) return;
  }
  bad(MSG_ACTIVE_NEEDS_PRICE);
}
const sent = (body, field) => Object.prototype.hasOwnProperty.call(body, field) && body[field] !== undefined;

A.product_save = { m: 'POST', fn: async ({ body, user }) => {
  // Estado final do produto (o que veio no corpo, senão o que já está no banco; produto novo nasce ativo e sem preço).
  const isNew = body.id === undefined || body.id === null;
  const id = isNew ? null : vId(body.id);
  const cur = isNew ? { active: true, price_cents: null } : own(await q('select active, price_cents from products where id = $1', [id]), 'Produto não encontrado.');
  await assertSellable(id, sent(body, 'active') ? PRODUCT_SPEC.active(body.active) : cur.active,
    sent(body, 'price_cents') ? PRODUCT_SPEC.price_cents(body.price_cents) : cur.price_cents);
  const r = await saveEntity({ table: 'products', spec: PRODUCT_SPEC, required: ['name', 'category_id'], body, label: 'Produto' });
  await audit(user.username, r.created ? 'produto_criado' : 'produto_editado', `#${r.row.id} ${r.row.name}`);
  return { ok: true, product: r.row };
} };

A.product_toggle = { m: 'POST', fn: async ({ body, user }) => {
  const id = vId(body.id), active = vBool(body.active, 'Ativo');
  if (active) await assertSellable(id, true, own(await q('select price_cents from products where id = $1', [id]), 'Produto não encontrado.').price_cents);
  const row = own(await q('update products set active = $2 where id = $1 returning id, name, active', [id, active]), 'Produto não encontrado.');
  await audit(user.username, active ? 'produto_ativado' : 'produto_pausado', `#${row.id} ${row.name}`);
  return { ok: true, product: row };
} };

A.product_delete = { m: 'POST', fn: async ({ body, user }) => {
  const id = vId(body.id);
  const row = own(await q('delete from products where id = $1 returning id, name, image_path', [id]), 'Produto não encontrado.');
  const imgId = imageIdOf(row.image_path);
  if (imgId) await q('delete from images where id = $1', [imgId]);
  await audit(user.username, 'produto_excluido', `#${row.id} ${row.name}`);
  return { ok: true };
} };

A.product_image = { m: 'POST', fn: async ({ body, user }) => {
  const productId = vId(body.product_id, 'Produto');
  const old = own(await q('select id, image_path from products where id = $1', [productId]), 'Produto não encontrado.');
  const { buf, mime } = decodeImage(body.data);
  const img = (await q(`insert into images (mime, data) values ($1, decode($2::text, 'base64')) returning id`, [mime, buf.toString('base64')]))[0];
  const path = `/api/img?id=${img.id}`;
  await q('update products set image_path = $2 where id = $1', [productId, path]);
  const oldId = imageIdOf(old.image_path);
  if (oldId) await q('delete from images where id = $1', [oldId]);
  await audit(user.username, 'foto_enviada', `produto #${productId} (${mime}, ${buf.length} bytes)`);
  return { ok: true, image_path: path };
} };

A.product_image_remove = { m: 'POST', fn: async ({ body, user }) => {
  const productId = vId(body.product_id, 'Produto');
  const old = own(await q('select id, image_path from products where id = $1', [productId]), 'Produto não encontrado.');
  await q('update products set image_path = null where id = $1', [productId]);
  const oldId = imageIdOf(old.image_path);
  if (oldId) await q('delete from images where id = $1', [oldId]);
  await audit(user.username, 'foto_removida', `produto #${productId}`);
  return { ok: true };
} };

A.complement_save = { m: 'POST', fn: async ({ body, user }) => {
  const r = await saveEntity({ table: 'complements', spec: COMPLEMENT_SPEC, required: ['name', 'kind'], body, label: 'Complemento' });
  await audit(user.username, r.created ? 'complemento_criado' : 'complemento_editado', `#${r.row.id} ${r.row.name}`);
  return { ok: true, complement: r.row };
} };

A.complement_toggle = { m: 'POST', fn: async ({ body, user }) => {
  const id = vId(body.id), active = vBool(body.active, 'Ativo');
  const row = own(await q('update complements set active = $2 where id = $1 returning id, name, active', [id, active]), 'Complemento não encontrado.');
  await audit(user.username, active ? 'complemento_ativado' : 'complemento_pausado', `#${row.id} ${row.name}`);
  return { ok: true, complement: row };
} };

A.complement_delete = { m: 'POST', fn: async ({ body, user }) => {
  const id = vId(body.id);
  const row = own(await q('delete from complements where id = $1 returning id, name', [id]), 'Complemento não encontrado.');
  await audit(user.username, 'complemento_excluido', `#${row.id} ${row.name}`);
  return { ok: true };
} };

// ---------- Ações: vínculos produto x complemento e grupos ----------
A.link_save = { m: 'POST', fn: async ({ body, user }) => {
  const productId = vId(body.product_id, 'Produto'), complementId = vId(body.complement_id, 'Complemento');
  const maxQty = body.max_quantity === undefined ? 1 : vInt(body.max_quantity, 1, 50, 'Quantidade máxima');
  const paused = body.paused === undefined ? false : vBool(body.paused, 'Pausado');
  const essential = body.essential === undefined ? null : vBool(body.essential, 'Essencial'); // v9: "Se faltar, pausar o produto"
  const comp = own(await q('select id, kind, name from complements where id = $1', [complementId]), 'Complemento não encontrado.');
  own(await q('select id from products where id = $1', [productId]), 'Produto não encontrado.');
  let groupId = body.group_id === undefined || body.group_id === null ? null : vId(body.group_id, 'Grupo');
  if (comp.kind === 'size') groupId = null;
  if (groupId !== null) own(await q('select id from product_groups where id = $1 and product_id = $2', [groupId, productId]), 'Grupo não pertence a este produto.');
  // Ordem (arrastar no painel): vínculo novo vai para o fim da lista do produto; se mudar de grupo, também vai para o fim.
  await q(`insert into product_complements (product_id, complement_id, max_quantity, group_id, paused, essential, sort_order)
           values ($1, $2, $3, $4, $5, coalesce($6::boolean, false), (select coalesce(max(sort_order) + 1, 0) from product_complements where product_id = $1))
           on conflict (product_id, complement_id) do update set max_quantity = excluded.max_quantity, group_id = excluded.group_id, paused = excluded.paused,
             essential = coalesce($6::boolean, product_complements.essential),
             sort_order = case when product_complements.group_id is distinct from excluded.group_id then excluded.sort_order else product_complements.sort_order end`,
  [productId, complementId, maxQty, groupId, paused, essential]);
  await audit(user.username, 'vinculo_salvo', `produto #${productId} + ${comp.name}`);
  return { ok: true };
} };

A.link_delete = { m: 'POST', fn: async ({ body, user }) => {
  const productId = vId(body.product_id, 'Produto'), complementId = vId(body.complement_id, 'Complemento');
  own(await q('delete from product_complements where product_id = $1 and complement_id = $2 returning product_id', [productId, complementId]), 'Vínculo não encontrado.');
  await audit(user.username, 'vinculo_removido', `produto #${productId} - complemento #${complementId}`);
  return { ok: true };
} };

A.link_toggle = { m: 'POST', fn: async ({ body, user }) => {
  const productId = vId(body.product_id, 'Produto'), complementId = vId(body.complement_id, 'Complemento'), paused = vBool(body.paused, 'Pausado');
  own(await q('update product_complements set paused = $3 where product_id = $1 and complement_id = $2 returning product_id', [productId, complementId, paused]), 'Vínculo não encontrado.');
  await audit(user.username, paused ? 'vinculo_pausado' : 'vinculo_reativado', `produto #${productId} - complemento #${complementId}`);
  return { ok: true };
} };

A.group_save = { m: 'POST', fn: async ({ body, user }) => {
  const { out } = pickFields(body, GROUP_SPEC);
  let row;
  if (body.id === undefined || body.id === null) {
    const productId = vId(body.product_id, 'Produto');
    own(await q('select id from products where id = $1', [productId]), 'Produto não encontrado.');
    if (!out.key || !out.label || out.max_choices === undefined) bad('Preencha título, chave e máximo.');
    const next = (await q('select coalesce(max(sort_order) + 1, 0)::int as n from product_groups where product_id = $1', [productId]))[0].n;
    const g = { product_id: productId, min_choices: 0, sort_order: next, ...out };
    if (g.min_choices > g.max_choices) bad('O mínimo não pode ser maior que o máximo.');
    row = (await buildInsert('product_groups', g))[0];
  } else {
    const id = vId(body.id);
    const cur = own(await q('select * from product_groups where id = $1', [id]), 'Grupo não encontrado.');
    const merged = { ...cur, ...out };
    if (merged.min_choices > merged.max_choices) bad('O mínimo não pode ser maior que o máximo.');
    row = Object.keys(out).length ? own(await buildUpdate('product_groups', out, id), 'Grupo não encontrado.') : cur;
  }
  // v9 açaí: size_limits = [{ size_id, max_choices | null }] troca o máximo do grupo em cada tamanho do produto
  // (null ou vazio = sem limite próprio, vale o máximo do grupo). Só tamanhos vinculados a este produto.
  if (body.size_limits !== undefined) {
    if (!Array.isArray(body.size_limits) || body.size_limits.length > 20) bad('Limites por tamanho inválidos.');
    const sizes = new Set((await q(`select pc.complement_id from product_complements pc join complements c on c.id = pc.complement_id
      where pc.product_id = $1 and c.kind = 'size'`, [row.product_id])).map(r => r.complement_id));
    for (const s of body.size_limits) {
      if (!s || typeof s !== 'object') bad('Limites por tamanho inválidos.');
      const sizeId = vId(s.size_id, 'Tamanho');
      if (!sizes.has(sizeId)) bad('Tamanho não pertence a este produto.');
      if (s.max_choices === null || s.max_choices === undefined || s.max_choices === '') {
        await q('delete from product_group_size_limits where group_id = $1 and size_complement_id = $2', [row.id, sizeId]);
        continue;
      }
      const max = vInt(s.max_choices, 0, 50, 'Máximo do tamanho');
      if (max < row.min_choices) bad('O máximo do tamanho não pode ser menor que o mínimo do grupo.');
      await q(`insert into product_group_size_limits (group_id, size_complement_id, max_choices) values ($1, $2, $3)
        on conflict (group_id, size_complement_id) do update set max_choices = excluded.max_choices`, [row.id, sizeId, max]);
    }
  }
  await audit(user.username, 'grupo_salvo', `#${row.id} ${row.label} (produto #${row.product_id})`);
  return { ok: true, group: row };
} };

A.group_delete = { m: 'POST', fn: async ({ body, user }) => {
  const id = vId(body.id);
  const row = own(await q('delete from product_groups where id = $1 returning id, label', [id]), 'Grupo não encontrado.');
  await audit(user.username, 'grupo_excluido', `#${row.id} ${row.label}`);
  return { ok: true };
} };

// ---------- Ordem por arrastar (painel): categorias, produtos de uma categoria, grupos e complementos de um produto ----------
// Valida a lista de ids enviada contra os ids atuais do mesmo pai (função pura, testada em scripts/test-v5-ordem.js).
// A lista tem de ser a do PAI INTEIRO, só com ids dele, sem repetir: assim ninguém mexe em item de outro produto/categoria e uma
// lista desatualizada (item criado ou apagado em outro aparelho) é recusada em vez de embaralhar a ordem.
const REORDER_MAX = 200;
function validateReorder(rawIds, currentIds, label) {
  if (!Array.isArray(rawIds) || !rawIds.length) bad('Envie a lista de itens na nova ordem.');
  if (rawIds.length > REORDER_MAX) bad(`Lista grande demais (máximo ${REORDER_MAX} itens).`);
  const ids = rawIds.map(v => vId(v, 'Item da lista'));
  if (new Set(ids).size !== ids.length) bad('A lista tem item repetido.');
  const cur = new Set(currentIds);
  if (ids.some(id => !cur.has(id))) bad(`A lista tem item que não pertence a ${label}. Atualize a página e tente de novo.`);
  if (ids.length !== cur.size) bad(`A lista de ${label} mudou (item novo ou apagado em outro aparelho). Atualize a página e tente de novo.`);
  return ids;
}
const REORDER_TYPES = ['categories', 'products', 'groups', 'links'];
const REORDER_SCOPES = ['sizes', 'ungrouped', 'group'];
// Um único UPDATE com unnest: a troca de ordem é atômica (tudo ou nada).
const setOrder = (table, idCol, ids, extraWhere = '', extraParams = []) => q(
  `update ${table} t set sort_order = o.pos from unnest($1::int[], $2::int[]) as o(id, pos) where t.${idCol} = o.id${extraWhere}`,
  [ids, ids.map((_, i) => i), ...extraParams]);

A.reorder = { m: 'POST', fn: async ({ body, user }) => {
  const type = vEnum(body.type, REORDER_TYPES, 'Tipo');
  let ids, detail;
  if (type === 'categories') {
    ids = validateReorder(body.ids, (await q('select id from categories')).map(r => r.id), 'categorias');
    await setOrder('categories', 'id', ids);
    detail = 'categorias';
  } else if (type === 'products') {
    const categoryId = vId(body.category_id, 'Categoria');
    const cat = own(await q('select id, name from categories where id = $1', [categoryId]), 'Categoria não encontrada.');
    ids = validateReorder(body.ids, (await q('select id from products where category_id = $1', [categoryId])).map(r => r.id), 'esta categoria');
    await setOrder('products', 'id', ids, ' and t.category_id = $3', [categoryId]);
    detail = `produtos de ${cat.name}`;
  } else if (type === 'groups') {
    const productId = vId(body.product_id, 'Produto');
    const prod = own(await q('select id, name from products where id = $1', [productId]), 'Produto não encontrado.');
    ids = validateReorder(body.ids, (await q('select id from product_groups where product_id = $1', [productId])).map(r => r.id), 'este produto');
    await setOrder('product_groups', 'id', ids, ' and t.product_id = $3', [productId]);
    detail = `grupos de ${prod.name}`;
  } else {
    // Complementos de UM produto, dentro de UM grupo (scope 'group' + group_id), dos tamanhos ('sizes') ou dos sem grupo ('ungrouped').
    // Os ids são ids de COMPLEMENTO (a chave do vínculo é produto + complemento).
    const productId = vId(body.product_id, 'Produto');
    const scope = vEnum(body.scope, REORDER_SCOPES, 'Seção');
    const prod = own(await q('select id, name from products where id = $1', [productId]), 'Produto não encontrado.');
    let where, params = [productId], label;
    if (scope === 'group') {
      const groupId = vId(body.group_id, 'Grupo');
      own(await q('select id from product_groups where id = $1 and product_id = $2', [groupId, productId]), 'Grupo não pertence a este produto.');
      where = 'pc.group_id = $2'; params = [productId, groupId]; label = 'este grupo';
    } else if (scope === 'sizes') { where = "c.kind = 'size'"; label = 'os tamanhos'; }
    else { where = "c.kind <> 'size' and pc.group_id is null"; label = 'os complementos sem grupo'; }
    ids = validateReorder(body.ids, (await q(
      `select pc.complement_id as id from product_complements pc join complements c on c.id = pc.complement_id where pc.product_id = $1 and ${where}`, params)).map(r => r.id), label);
    await setOrder('product_complements', 'complement_id', ids, ' and t.product_id = $3', [productId]);
    detail = `complementos de ${prod.name} (${scope === 'group' ? 'grupo #' + body.group_id : scope === 'sizes' ? 'tamanhos' : 'sem grupo'})`;
  }
  await audit(user.username, 'ordem_alterada', detail);
  return { ok: true, type, order: ids };
} };

// ---------- Pausa rápida, favoritos e loja ----------
A.pin_toggle = { m: 'POST', fn: async ({ body, user }) => {
  const id = vId(body.complement_id, 'Complemento'), pinned = vBool(body.pinned, 'Fixado');
  own(await q('select id from complements where id = $1', [id]), 'Complemento não encontrado.');
  const cur = (await getPinned()).filter(x => x !== id);
  if (pinned) cur.unshift(id);
  await setSetting('pinned_complements', JSON.stringify(cur.slice(0, 50)));
  await audit(user.username, pinned ? 'favorito_fixado' : 'favorito_removido', `complemento #${id}`);
  return { ok: true, pinned: cur.slice(0, 50) };
} };

A.store_save = { m: 'POST', fn: async ({ body, user }) => {
  const spec = {
    store_address: v => vStr(v, 3, 200, 'Endereço'), delivery_fee_cents: v => vCents(v, 'Taxa de entrega'),
    store_paused: v => (vBool(v, 'Loja pausada') ? '1' : '0'), store_paused_message: v => vStr(v, 0, 200, 'Mensagem')
  };
  const { out } = pickFields(body, spec);
  if (!Object.keys(out).length) bad('Nada para alterar.');
  for (const [k, v] of Object.entries(out)) await setSetting(k, v);
  await audit(user.username, 'loja_atualizada', Object.keys(out).map(k => (k === 'store_paused' ? `${k}=${out[k]}` : k)).join(', '));
  return { ok: true, settings: publicSettings(await getSettings()) };
} };

async function loadCommandCatalog() {
  const [products, complements, categories, links, settings] = await Promise.all([
    // v9: para o comando, "ligado" = não pausado em produto e categoria ("Volto logo"); em complemento = disponível em todos.
    q('select id, name, not paused as active, category_id from products'), q('select id, name, active from complements'),
    q(`select c.id, c.name, not ${sqlFlag('c', 'paused')} as active from categories c`), q('select product_id, complement_id, paused from product_complements'), getSettings()
  ]);
  return { products, complements, categories, links, storePaused: settings.store_paused === '1' };
}

// Prévia: nada é alterado aqui. O cliente mostra o antes/depois e só então chama command_apply.
A.command = { m: 'POST', fn: async ({ body }) => {
  const text = vStr(body.text, 1, 200, 'Comando');
  // "voltou morango" / "reativar morango": se houver pausa em lote aberta desse ingrediente, mostra a prévia da reativação por lote
  const toks = words(text), vi = toks.findIndex(t => RESUME_VERBS.has(t));
  if (vi >= 0) {
    const term = toks.filter((_, i) => i !== vi).filter(t => !STOP.has(t) && !SCOPE_WORDS[t] && !ALL_WORDS.has(t)).join(' ');
    if (term.length >= 2) {
      const r = await resumePreviewFor(term);
      if (r.batches.length) return { ok: true, kind: 'ingredient_resume', action: 'resume', term, apply: { a: 'resume_apply', body: { term, confirm: true } }, ...r };
    }
  }
  return parseCommand(text, await loadCommandCatalog());
} };

A.command_apply = { m: 'POST', fn: async ({ body, user }) => {
  if (!Array.isArray(body.targets) || !body.targets.length || body.targets.length > 300) bad('Nada para aplicar.');
  const groups = { product: { on: [], off: [] }, complement: { on: [], off: [] }, category: { on: [], off: [] }, link: { on: [], off: [] } };
  let store = null;
  for (const t of body.targets) {
    if (!t || typeof t !== 'object' || Array.isArray(t)) bad('Alvo inválido.');
    const to = vBool(t.to, 'Estado');
    if (t.type === 'store') { store = to; continue; }
    if (!groups[t.type]) bad('Tipo de alvo inválido.');
    const id = vId(t.id);
    groups[t.type][to ? 'on' : 'off'].push(t.type === 'link' ? [vId(t.productId, 'Produto'), id] : id);
  }
  // v9: pausar/reativar produto e categoria por comando mexe em paused ("Volto logo"), não em active (ocultar). Complemento
  // continua em active (pausado em todos = "Indisponível" na loja). Reativar não mostra produto oculto nem sem preço.
  const queries = [];
  const tables = { product: ['products', 'paused'], complement: ['complements', 'active'], category: ['categories', 'paused'] };
  for (const [type, [table, col]] of Object.entries(tables)) {
    for (const [side, ids] of Object.entries(groups[type])) {
      if (ids.length) queries.push(getSql().query(`update ${table} set ${col} = $2 where id = any($1::int[]) returning id`, [ids, col === 'paused' ? side === 'off' : side === 'on']));
    }
  }
  for (const [side, pairs] of Object.entries(groups.link)) {
    if (pairs.length) queries.push(getSql().query(
      `update product_complements pc set paused = $3 from unnest($1::int[], $2::int[]) as t(pid, cid)
        where pc.product_id = t.pid and pc.complement_id = t.cid returning pc.product_id`,
      [pairs.map(p => p[0]), pairs.map(p => p[1]), side === 'off']));
  }
  if (store !== null) queries.push(getSql().query(
    `insert into settings (key, value) values ('store_paused', $1) on conflict (key) do update set value = excluded.value returning key`, [store ? '0' : '1']));
  if (!queries.length) bad('Nada para aplicar.');
  const results = await getSql().transaction(queries);
  const changed = results.reduce((n, r) => n + r.length, 0);
  await audit(user.username, 'comando_aplicado', `${changed} alterações (${body.targets.length} alvos)`);
  return { ok: true, changed };
} };

// ---------- Ações: pedidos ----------
// 'completed' também inclui o valor antigo 'delivered'.
const statusGroup = f => (f === 'completed' || f === 'delivered' ? ['completed', 'delivered'] : [f]);

// R6-03 (v8): ids de pagamentos aprovados a mais (cobrança dupla) para o aviso no card. Consulta à parte com desvio
// para o erro 42703, assim a lista de pedidos funciona mesmo antes da migração da coluna duplicate_payment_ids.
async function attachDuplicatePayments(rows) {
  if (!rows.length) return rows;
  let dup = [];
  try {
    dup = await q(`select id, duplicate_payment_ids from orders where id = any($1::int[]) and cardinality(duplicate_payment_ids) > 0`, [rows.map(r => r.id)]);
  } catch (e) { if (!e || e.code !== '42703') throw e; }
  const byId = new Map(dup.map(d => [d.id, d.duplicate_payment_ids]));
  return rows.map(r => ({ ...r, duplicate_payment_ids: byId.get(r.id) || [] }));
}

// v9 "Pedir avaliação": review_requested_at (quando a loja pediu a avaliação no Google pelo WhatsApp) e wa_opted_out
// (o cliente tinha aceitado receber mensagens no WhatsApp e depois saiu: aí o painel não oferece o botão).
// Desvio para o erro 42703: antes da migração da coluna, a lista segue funcionando (sem a marca de "já pedida").
async function attachReviewInfo(rows) {
  if (!rows.length) return rows;
  const ids = rows.map(r => r.id);
  const optOut = `(c.id is not null and not c.whatsapp_consent and c.whatsapp_opt_out_at is not null) as wa_opted_out`;
  let info;
  try {
    info = await q(`select o.id, o.review_requested_at, ${optOut} from orders o left join customers c on c.id = o.customer_id where o.id = any($1::int[])`, [ids]);
  } catch (e) {
    if (!e || e.code !== '42703') throw e;
    info = await q(`select o.id, null::timestamptz as review_requested_at, ${optOut} from orders o left join customers c on c.id = o.customer_id where o.id = any($1::int[])`, [ids]);
  }
  const byId = new Map(info.map(i => [i.id, i]));
  return rows.map(r => {
    const i = byId.get(r.id);
    return { ...r, review_requested_at: i && i.review_requested_at ? new Date(i.review_requested_at).toISOString() : null, wa_opted_out: !!(i && i.wa_opted_out) };
  });
}
// Link de avaliação dos Ajustes (null = desligado: o painel não mostra "Pedir avaliação").
const reviewUrlNow = async () => (await gifts.reviewSettings(getSql())).google_review_url;

// Lista do painel: só pedidos com menos de 24 h (todos os status). Os mais antigos ficam no histórico (order_history).
// v4 N10: pedido agendado fica na lista até 24 h depois da data marcada. f=scheduled mostra só os agendados, ordenados
// pela data marcada (a mais próxima primeiro).
A.orders = { m: 'GET', fn: async ({ query }) => {
  const f = String(query.get('f') || '');
  const status = FILTER_STATUSES.includes(f) ? statusGroup(f) : null;
  const search = String(query.get('s') || '').trim().toLowerCase().slice(0, 60);
  await ordersLib.sweepOrders(getSql()); // pronto há mais de 1 h vira concluído (sem cron)
  const rows = await q(
    `select ${ordersLib.ADMIN_COLUMNS} from orders
      where (created_at > now() - interval '24 hours' or scheduled_for > now() - interval '24 hours')
        and ($1::text[] is null or fulfillment_status = any($1::text[]))
        and ($2::boolean = false or payment_status = 'approved')
        and ($3::text = '' or strpos(lower(code), $3) > 0 or strpos(lower(coalesce(public_code, '')), $3) > 0 or strpos(lower(customer_name), $3) > 0)
        and ($4::boolean = false or scheduled_for is not null)
      order by case when $4::boolean then scheduled_for end asc, created_at desc limit 200`, [status, f === 'paid', search, f === 'scheduled']);
  // N8: gift = { id, label } quando o telefone tem mimo pendente concedido antes deste pedido (senão null).
  return { orders: (await attachReviewInfo(await attachDuplicatePayments(await gifts.attachGifts(getSql(), rows)))).map(ordersLib.adminView), window_hours: 24, review_url: await reviewUrlNow() };
} };

const vDate = (v, label) => {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v + 'T00:00:00Z'))) bad(`${label}: use o formato AAAA-MM-DD.`);
  return v;
};
// Histórico: pedidos com mais de 24 h (agendado: 24 h depois da data marcada). Filtros: from/to (datas no horário de São Paulo), f (status), s (busca), page, page_size.
A.order_history = { m: 'GET', fn: async ({ query }) => {
  const from = vDate(query.get('from'), 'Data inicial'), to = vDate(query.get('to'), 'Data final');
  const f = String(query.get('f') || '');
  const status = FILTER_STATUSES.includes(f) ? statusGroup(f) : null;
  const search = String(query.get('s') || '').trim().toLowerCase().slice(0, 60);
  const pageSize = Math.min(Math.max(Number.parseInt(query.get('page_size'), 10) || 20, 1), HISTORY_PAGE_MAX);
  const page = Math.min(Math.max(Number.parseInt(query.get('page'), 10) || 1, 1), 100000);
  await ordersLib.sweepOrders(getSql());
  const rows = await q(
    `select ${ordersLib.ADMIN_COLUMNS}, count(*) over ()::int as total_rows from orders
      where created_at <= now() - interval '24 hours' and (scheduled_for is null or scheduled_for <= now() - interval '24 hours')
        and ($1::date is null or created_at >= ($1::date)::timestamp at time zone 'America/Sao_Paulo')
        and ($2::date is null or created_at < (($2::date + 1))::timestamp at time zone 'America/Sao_Paulo')
        and ($3::text[] is null or fulfillment_status = any($3::text[]))
        and ($4::boolean = false or payment_status = 'approved')
        and ($5::text = '' or strpos(lower(code), $5) > 0 or strpos(lower(coalesce(public_code, '')), $5) > 0 or strpos(lower(customer_name), $5) > 0)
        and ($8::boolean = false or scheduled_for is not null)
      order by created_at desc, id desc limit $6 offset $7`,
    [from, to, status, f === 'paid', search, pageSize, (page - 1) * pageSize, f === 'scheduled']);
  let total = rows.length ? rows[0].total_rows : 0;
  if (!rows.length && page > 1) { // página além do fim: o total real ainda precisa ser informado
    total = (await q(
      `select count(*)::int as n from orders where created_at <= now() - interval '24 hours' and (scheduled_for is null or scheduled_for <= now() - interval '24 hours')
        and ($1::date is null or created_at >= ($1::date)::timestamp at time zone 'America/Sao_Paulo')
        and ($2::date is null or created_at < (($2::date + 1))::timestamp at time zone 'America/Sao_Paulo')
        and ($3::text[] is null or fulfillment_status = any($3::text[]))
        and ($4::boolean = false or payment_status = 'approved')
        and ($5::text = '' or strpos(lower(code), $5) > 0 or strpos(lower(coalesce(public_code, '')), $5) > 0 or strpos(lower(customer_name), $5) > 0)
        and ($6::boolean = false or scheduled_for is not null)`,
      [from, to, status, f === 'paid', search, f === 'scheduled']))[0].n;
  }
  const withGifts = await attachReviewInfo(await attachDuplicatePayments(await gifts.attachGifts(getSql(), rows.map(({ total_rows, ...r }) => r))));
  return { orders: withGifts.map(ordersLib.adminView), page, page_size: pageSize, total, total_pages: Math.max(1, Math.ceil(total / pageSize)), review_url: await reviewUrlNow() };
} };

// Status: new -> accepted -> preparing -> ready -> awaiting_delivery -> completed (+ cancelled). Só avança; cancelar vale até concluir.
A.order_status = { m: 'POST', fn: async ({ body, user }) => {
  const id = vId(body.id, 'Pedido');
  let status = vEnum(body.status, FILTER_STATUSES, 'Status');
  if (status === 'delivered') status = 'completed';
  const reason = body.reason === undefined || body.reason === null || body.reason === '' ? null : vStr(body.reason, 1, 200, 'Motivo');
  const row = await ordersLib.changeStatus(getSql(), { id, to: status, reason });
  let reversal = false;
  if (status === 'cancelled' && row.changed) {
    const sql = getSql();
    await loyalty.releaseReserve(sql, id, 'pedido cancelado'); // devolve os pontos reservados (se não foi pago)
    // A-10 (v4): pedido já pago e cancelado no painel: tira os pontos ganhos e devolve os gastos (prêmio/resgate). O dinheiro
    // continua sendo estornado à mão no Mercado Pago. O uso do cupom volta a ficar livre (pago ou não).
    const [pay] = await sql.query('select payment_status from orders where id = $1', [id]);
    if (pay && pay.payment_status === 'approved') reversal = await loyalty.reverseOrder(sql, id, 'pedido pago cancelado no painel');
    await coupons.releaseForOrder(sql, id);
    await payments.clearPix(sql, id); // U-01: pedido cancelado não mostra mais o Pix
  }
  if (row.changed) await audit(user.username, 'pedido_status', `${row.public_code || row.code} -> ${status}${reversal ? ' (pontos estornados)' : ''}`);
  return { ok: true, order: { id: row.id, code: row.code, public_code: row.public_code, fulfillment_status: row.fulfillment_status, fulfillment_label: ordersLib.statusLabel(row.fulfillment_status, row.delivery_method) } };
} };

// v9 "Pedir avaliação": o painel abre o WhatsApp (wa.me) e avisa aqui para marcar o pedido. Só pedido concluído
// (entregue ou retirado). Mandar de novo é permitido (a tela pede um toque a mais) e atualiza a data.
A.review_request = { m: 'POST', fn: async ({ body, user }) => {
  const id = vId(body.id, 'Pedido');
  const [row] = await q('select id, code, public_code, fulfillment_status from orders where id = $1', [id]);
  if (!row) throw new HttpError(404, 'Pedido não encontrado.');
  if (!['completed', 'delivered'].includes(row.fulfillment_status)) throw new HttpError(409, 'Peça a avaliação só depois que o pedido for entregue ou retirado.');
  let at = null;
  try {
    [{ review_requested_at: at }] = await q('update orders set review_requested_at = now() where id = $1 returning review_requested_at', [id]);
  } catch (e) { if (!e || e.code !== '42703') throw e; } // sem a migração: o WhatsApp abre, só não fica marcado
  await audit(user.username, 'avaliacao_pedida', row.public_code || row.code);
  return { ok: true, saved: !!at, review_requested_at: at ? new Date(at).toISOString() : null };
} };

// "Conferir pagamento" (P6): consulta o Mercado Pago e aplica o resultado com as mesmas regras do webhook
// (_lib/payments.js). Qualquer usuário logado do painel. Até 6 conferências por pedido por minuto (escopo
// 'payment_check', chave "admin-order:<id>") para não martelar a API do Mercado Pago.
const PAYMENT_CHECK_MSG = {
  updated: 'Pagamento atualizado pelo Mercado Pago.',
  unchanged: 'Nada mudou: o pedido já estava igual ao Mercado Pago.',
  not_found: 'O Mercado Pago ainda não tem pagamento para este pedido.',
  amount_mismatch: 'O valor pago no Mercado Pago é diferente do total do pedido. Confira no Mercado Pago antes de aceitar.',
  currency_mismatch: 'O pagamento no Mercado Pago não está em reais. Confira no Mercado Pago.',
  no_order: 'O pagamento encontrado não corresponde a este pedido.',
  invalid: 'O Mercado Pago devolveu um pagamento incompleto. Tente de novo em instantes.',
  stale: 'O pagamento encontrado é anterior ao último pagamento gerado para o pedido e foi ignorado.'
};
A.payment_check = { m: 'POST', fn: async ({ body, user }) => {
  const id = vId(body.id, 'Pedido');
  const [row] = await q('select id, code, public_code, payment_id, payment_method, payment_status from orders where id = $1', [id]);
  if (!row) throw new HttpError(404, 'Pedido não encontrado.');
  if (!process.env.MERCADOPAGO_ACCESS_TOKEN) throw new HttpError(503, 'Mercado Pago não configurado neste ambiente.');
  const { hitExceeded } = require('./_lib/rate-limit');
  if (await hitExceeded(getSql(), 'payment_check', 'admin-order:' + id, { windowMinutes: 0, max: 6 })) {
    throw new HttpError(429, 'Muitas conferências seguidas. Aguarde um minuto.');
  }
  let r;
  try {
    r = await payments.checkOrderPayment(getSql(), row, { source: 'admin' });
  } catch (error) {
    console.error('Conferência de pagamento no painel falhou:', error.message);
    throw new HttpError(502, 'Não foi possível falar com o Mercado Pago agora. Tente de novo em instantes.');
  }
  const [now] = await q('select payment_status, payment_method from orders where id = $1', [id]);
  await audit(user.username, 'pagamento_conferido',
    `${row.public_code || row.code}: ${row.payment_status} -> ${now.payment_status} (${r.outcome}${r.payment_id ? ', pagamento ' + r.payment_id : ''})`);
  return {
    ok: true, outcome: r.outcome, message: PAYMENT_CHECK_MSG[r.outcome] || 'Conferência concluída.',
    mp_status: r.mp_status || null,
    order: { id: row.id, public_code: row.public_code, payment_status: now.payment_status, payment_method: now.payment_method }
  };
} };

// ---------- Ações: conta e usuários ----------
const killSessions = (userId, exceptHash) =>
  q('delete from admin_sessions where user_id = $1 and token_hash <> $2', [userId, exceptHash || '']);

A.logout = { m: 'POST', fn: async ({ user, res }) => {
  await q('delete from admin_sessions where token_hash = $1', [user.tokenHash]);
  await audit(user.username, 'logout', null);
  res.setHeader('Set-Cookie', clearCookie());
  return { ok: true };
} };

// Confere a senha atual com sessão aberta (A1-07): a falha conta no mesmo bloqueio do login (par usuário+IP e IP).
// Bloqueado: 429 mesmo com a senha certa. Retorna a senha atual digitada quando confere.
async function checkCurrentPassword(user, body, failAction) {
  const current = typeof body.current_password === 'string' ? body.current_password.slice(0, 256) : '';
  if ((await lockStatus(user.username, user.ip)).locked) throw new HttpError(429, MSG_LOCKED);
  const row = own(await q('select password_hash from admin_users where id = $1', [user.id]), 'Usuário não encontrado.');
  if (!(await verifyPassword(current, row.password_hash))) {
    await recordAttempt(user.username, user.ip, false);
    await audit(user.username, failAction, 'ip ' + user.ip);
    if ((await lockStatus(user.username, user.ip)).locked) throw new HttpError(429, MSG_LOCKED);
    throw new HttpError(400, 'A senha atual está incorreta.');
  }
  return current;
}

A.password_change = { m: 'POST', fn: async ({ body, user }) => {
  const next = vPassword(body.new_password, 'Nova senha');
  const current = await checkCurrentPassword(user, body, 'troca_senha_falhou');
  if (next === current) bad('A nova senha precisa ser diferente da atual.');
  await q('update admin_users set password_hash = $2, weak_password = false where id = $1', [user.id, await hashPassword(next)]);
  await killSessions(user.id, user.tokenHash);
  await audit(user.username, 'senha_trocada', null);
  return { ok: true };
} };

// Eventos com IP e usuário DIGITADO (pode ser senha colada no campo errado) ficam só para o admin (A1-08).
// F5-S-05: login_senha_curta_bloqueado (com IP) e login_teto_diario também só para o admin. Para o staff, qualquer
// "ip <endereço>" que sobrar no detalhe (ex.: login_ok) sai mascarado.
const ADMIN_ONLY_AUDIT = ['login_falhou', 'recuperacao_falhou', 'login_senha_curta_bloqueado', 'login_teto_diario'];
const maskIp = detail => (typeof detail === 'string' ? detail.replace(/\bip [0-9A-Fa-f:.]+(\.zz)?/g, 'ip (oculto)') : detail);
A.audit = { m: 'GET', fn: async ({ user }) => {
  const isAdmin = user.role === 'admin';
  const rows = await q(`select id, username, action, detail, at from admin_audit
                  where $1::boolean or action <> all($2::text[]) order by at desc, id desc limit 50`, [isAdmin, ADMIN_ONLY_AUDIT]);
  return { rows: isAdmin ? rows : rows.map(r => ({ ...r, detail: maskIp(r.detail) })) };
} };

A.users = { m: 'GET', role: 'admin', fn: async () => ({
  users: await q('select id, username, role, active, weak_password, created_at, last_login_at from admin_users order by id')
}) };

A.user_create = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const username = vUsername(body.username), password = vPassword(body.password);
  const role = body.role === undefined ? 'staff' : vEnum(body.role, ['admin', 'staff'], 'Perfil');
  const row = (await q(`insert into admin_users (username, password_hash, role, weak_password) values ($1, $2, $3, false) returning id, username, role`,
    [username, await hashPassword(password), role]))[0];
  await audit(user.username, 'usuario_criado', `${row.username} (${row.role})`);
  return { ok: true, target: row };
} };

A.user_toggle = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const id = vId(body.id, 'Usuário'), active = vBool(body.active, 'Ativo');
  if (id === user.id && !active) bad('Você não pode desativar o seu próprio usuário.');
  const row = own(await q('update admin_users set active = $2 where id = $1 returning id, username, active', [id, active]), 'Usuário não encontrado.');
  if (!active) await killSessions(id, '');
  // F5-S-04: desativado também perde os avisos de pedido pago nos aparelhos dele.
  const pushRemoved = active ? 0 : await push.removeAllFor(getSql(), row.username);
  await audit(user.username, active ? 'usuario_ativado' : 'usuario_desativado', row.username + (pushRemoved ? ` (${pushRemoved} aparelho(s) de aviso removido(s))` : ''));
  return { ok: true, target: row };
} };

// A senha definida pelo admin é provisória: weak_password = true obriga a pessoa a trocar no próximo login
// (403 password_change_required até trocar). Quem redefine a PRÓPRIA senha já escolheu a senha e não fica preso.
A.user_reset = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const id = vId(body.id, 'Usuário'), password = vPassword(body.new_password, 'Nova senha');
  const row = own(await q('update admin_users set password_hash = $2, weak_password = $3 where id = $1 returning id, username',
    [id, await hashPassword(password), id !== user.id]), 'Usuário não encontrado.');
  await killSessions(id, id === user.id ? user.tokenHash : '');
  await audit(user.username, 'senha_redefinida', row.username);
  return { ok: true };
} };

// ---------- Segurança da conta: pergunta/resposta, códigos de recuperação e recuperação de senha (O9) ----------
const RECOVERY_MAX_FAILS = 3;
const RECOVERY_LOCK_MS = 3600 * 1000;
const MSG_RECOVERY_LOCKED = 'Muitas tentativas. Tente novamente em 1 hora.';
const MSG_RECOVERY_FAIL = 'Não foi possível recuperar com esses dados.';

async function recoveryLocked(username, ip) {
  const [byUser, byIp, nowRows] = await Promise.all([
    q(`select (extract(epoch from at) * 1000)::float8 as ms from admin_recovery_attempts
        where username = $1 and ok = false and at > now() - interval '1 hour'
          and at > coalesce((select max(at) from admin_recovery_attempts where username = $1 and ok = true), '-infinity'::timestamptz)
        order by at desc limit 10`, [username]),
    q(`select (extract(epoch from at) * 1000)::float8 as ms from admin_recovery_attempts
        where ip = $1 and ok = false and at > now() - interval '1 hour' order by at desc limit 10`, [ip]),
    q(`select (extract(epoch from now()) * 1000)::float8 as ms`)
  ]);
  const nowMs = Number(nowRows[0].ms), ms = rows => rows.map(r => Number(r.ms));
  const p = { nowMs, max: RECOVERY_MAX_FAILS, lockMs: RECOVERY_LOCK_MS };
  return auth.evaluateAttemptLock({ failsMs: ms(byUser), ...p }).locked || auth.evaluateAttemptLock({ failsMs: ms(byIp), ...p }).locked;
}
const recordRecovery = (username, ip, ok) => q('insert into admin_recovery_attempts (username, ip, ok) values ($1, $2, $3)', [username.slice(0, 64), ip, ok]);

// Pública: pergunta de segurança do usuário. Usuário inexistente (ou sem pergunta) recebe uma pergunta falsa estável.
async function doRecoverQuestion(req, res, body) {
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase().slice(0, 64) : '';
  if (!username) return send(res, 400, { error: 'Informe o usuário.' });
  const user = (await q('select security_question, active from admin_users where username = $1', [username]))[0];
  const id = user && user.active && user.security_question ? user.security_question : auth.fakeQuestionFor('admin', username);
  return send(res, 200, { question_id: id, question: auth.questionText(id) });
}

// Pública: usuário + resposta + código de recuperação (uso único) + nova senha. 3 erros = bloqueio de 1 h (usuário e IP).
async function doRecover(req, res, body) {
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase().slice(0, 64) : '';
  if (!username || typeof body.answer !== 'string' || typeof body.code !== 'string') return send(res, 400, { error: 'Informe usuário, resposta e código de recuperação.' });
  let next;
  try { next = auth.validatePassword(body.new_password, 'Nova senha'); } catch (e) { return send(res, 400, { error: e.message }); }
  const ip = clientIp(req);
  const dummy = await dummyHash();
  if (await recoveryLocked(username, ip)) return send(res, 429, { error: MSG_RECOVERY_LOCKED });
  const user = (await q('select id, username, security_answer_hash, active from admin_users where username = $1', [username]))[0];
  const usable = !!(user && user.active && user.security_answer_hash);
  const answerOk = await auth.verifyAnswer(body.answer, usable ? user.security_answer_hash : dummy); // gasta o mesmo tempo sem usuário
  let codeId = null;
  if (usable && answerOk) {
    const codes = await q('select id, code_hash from admin_recovery_codes where user_id = $1 and used_at is null', [user.id]);
    codeId = await auth.matchRecoveryCode(body.code, codes);
  }
  if (!(usable && answerOk && codeId)) {
    await recordRecovery(username, ip, false);
    await audit(username, 'recuperacao_falhou', 'ip ' + ip);
    if (await recoveryLocked(username, ip)) return send(res, 429, { error: MSG_RECOVERY_LOCKED });
    return send(res, 400, { error: MSG_RECOVERY_FAIL });
  }
  const used = await q('update admin_recovery_codes set used_at = now() where id = $1 and used_at is null returning id', [codeId]);
  if (!used.length) { // outro pedido usou o mesmo código ao mesmo tempo
    await recordRecovery(username, ip, false);
    return send(res, 400, { error: MSG_RECOVERY_FAIL });
  }
  await recordRecovery(username, ip, true);
  await q('update admin_users set password_hash = $2, weak_password = false where id = $1', [user.id, await hashPassword(next)]);
  await killSessions(user.id, '');
  await q('delete from login_attempts where username = $1', [username]);
  await audit(username, 'senha_recuperada', 'ip ' + ip);
  return send(res, 200, { ok: true });
}

// Estas ações funcionam mesmo antes de a pessoa cadastrar a pergunta de segurança; as outras ficam bloqueadas.
const ALLOWED_WITHOUT_SECURITY = new Set(['me', 'security_questions', 'security_setup', 'logout']);
// Senha fraca (A1-06): só dá para trocar a senha, sair e cuidar da segurança da conta; o resto recebe 403 password_change_required.
const ALLOWED_WITH_WEAK_PASSWORD = new Set(['me', 'password_change', 'logout', 'security_questions', 'security_status', 'security_setup', 'recovery_codes_new']);

A.security_questions = { m: 'GET', fn: async () => ({ questions: auth.SECURITY_QUESTIONS }) };

A.security_status = { m: 'GET', fn: async ({ user }) => {
  const row = own(await q('select security_question, security_set_at from admin_users where id = $1', [user.id]), 'Usuário não encontrado.');
  const left = (await q('select count(*)::int as n from admin_recovery_codes where user_id = $1 and used_at is null', [user.id]))[0].n;
  return { security: { set: !!row.security_question, question_id: row.security_question, question: auth.questionText(row.security_question), set_at: row.security_set_at, codes_left: left } };
} };

// Gera 10 códigos novos (apaga os antigos) e devolve o texto UMA vez. No banco só vão os hashes.
async function replaceRecoveryCodes(userId) {
  const gen = await auth.generateRecoveryCodes();
  await getSql().transaction([
    getSql().query('delete from admin_recovery_codes where user_id = $1', [userId]),
    getSql().query('insert into admin_recovery_codes (user_id, code_hash) select $1::int, unnest($2::text[])', [userId, gen.map(c => c.hash)])
  ]);
  return gen.map(c => c.code);
}

A.security_setup = { m: 'POST', fn: async ({ body, user }) => {
  const questionId = auth.validateQuestionId(body.question_id);
  const answerHash = await auth.hashAnswer(body.answer);
  const row = own(await q('select security_answer_hash from admin_users where id = $1', [user.id]), 'Usuário não encontrado.');
  const had = !!row.security_answer_hash;
  if (had) await checkCurrentPassword(user, body, 'troca_pergunta_falhou'); // trocar pergunta já cadastrada exige a senha atual
  await q('update admin_users set security_question = $2, security_answer_hash = $3, security_set_at = now() where id = $1', [user.id, questionId, answerHash]);
  const codes = await replaceRecoveryCodes(user.id);
  await audit(user.username, had ? 'pergunta_trocada' : 'pergunta_cadastrada', `${codes.length} códigos novos`);
  return { ok: true, codes, codes_notice: 'Guarde estes códigos agora: eles não serão mostrados de novo. Cada um vale uma vez.' };
} };

A.recovery_codes_new = { m: 'POST', fn: async ({ body, user }) => {
  await checkCurrentPassword(user, body, 'codigos_recuperacao_falhou');
  const codes = await replaceRecoveryCodes(user.id);
  await audit(user.username, 'codigos_recuperacao_novos', `${codes.length} códigos`);
  return { ok: true, codes, codes_notice: 'Guarde estes códigos agora: eles não serão mostrados de novo. Cada um vale uma vez.' };
} };

// ---------- Pausa de produtos (O2) ----------
// "paused" (volto logo) é diferente de "active" (ativo/oculto): produto pausado continua aparecendo no cardápio, sem poder ser pedido.
// D6 (v3): a etiqueta da pausa é fixa; `pause_label` no corpo é ignorado (sem erro) e nada é lido nem gravado nessa coluna.
A.product_pause = { m: 'POST', fn: async ({ body, user }) => {
  const id = vId(body.id), paused = vBool(body.paused, 'Pausado');
  const row = own(await q('update products set paused = $2 where id = $1 returning id, name, paused', [id, paused]), 'Produto não encontrado.');
  await audit(user.username, paused ? 'produto_em_pausa' : 'produto_retomado', `#${row.id} ${row.name}`);
  return { ok: true, product: row };
} };

// OBSOLETA (D6, v3): a etiqueta padrão virou texto fixo. A ação continua respondendo ok (para telas antigas) e não grava nada.
A.pause_default_label = { m: 'POST', fn: async () => ({ ok: true, obsolete: true }) };

// ---------- Horários e estado da loja (O3, O4) ----------
A.store_hours = { m: 'GET', fn: async () => { const hours = await storeHours.loadHours(getSql()); return { hours, timezone: storeHours.TZ, hours_warning: storeHours.hoursWarning(hours) }; } };

A.store_hours_save = { m: 'POST', fn: async ({ body, user }) => {
  const rows = await storeHours.saveHours(getSql(), body.hours);
  await audit(user.username, 'horarios_salvos', `${rows.length} faixas`);
  // D8: lista vazia é aceita, mas a loja fica FECHADA; hours_warning: 'no_hours' pede ao painel um aviso.
  return { ok: true, hours: rows, hours_warning: storeHours.hoursWarning(rows) };
} };

A.store_state = { m: 'GET', fn: async () => {
  const state = await storeHours.getStoreState(getSql());
  const manual = await storeHours.loadManual(getSql());
  return { hours_warning: state.hours_warning, state, manual: manual && { closed_until: manual.closed_until && manual.closed_until.toISOString(), closed_indefinitely: manual.closed_indefinitely, closed_message: manual.closed_message, updated_by: manual.updated_by, updated_at: manual.updated_at } };
} };

A.store_close = { m: 'POST', fn: async ({ body, user }) => {
  await storeHours.closeStore(getSql(), { minutes: body.minutes, indefinite: body.indefinite === true, message: body.message, user: user.username });
  await audit(user.username, 'loja_fechada', body.indefinite === true ? 'até reabrir' : `${body.minutes} min`);
  return { ok: true, state: await storeHours.getStoreState(getSql()) };
} };

A.store_reopen = { m: 'POST', fn: async ({ user }) => {
  await storeHours.reopenStore(getSql(), user.username);
  await audit(user.username, 'loja_reaberta', null);
  return { ok: true, state: await storeHours.getStoreState(getSql()) };
} };

// ---------- Frete por faixas (O5) ----------
async function shippingInfo() {
  const [bands, rows] = await Promise.all([shipping.getBands(getSql()),
    q(`select key, value from settings where key in ('store_origin_address', 'store_origin_lat', 'store_origin_lon')`)]);
  const st = {};
  for (const r of rows) st[r.key] = r.value;
  const lat = Number(st.store_origin_lat), lon = Number(st.store_origin_lon);
  return {
    bands, max_km: shipping.maxKmOf(bands), pickup_fee_cents: 0,
    origin_address: st.store_origin_address || shipping.DEFAULT_ORIGIN_ADDRESS,
    origin: st.store_origin_lat && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null
  };
}
A.shipping_get = { m: 'GET', fn: async () => ({ shipping: await shippingInfo() }) };

A.shipping_save = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  let warning = null;
  if (body.bands === undefined && body.origin_address === undefined) bad('Nada para alterar.');
  if (body.bands !== undefined) {
    await shipping.saveBands(getSql(), body.bands);
    await audit(user.username, 'frete_faixas_salvas', JSON.stringify(await shipping.getBands(getSql())).slice(0, 400));
  }
  if (body.origin_address !== undefined) {
    const address = vStr(body.origin_address, 5, 200, 'Endereço de origem');
    await setSetting('store_origin_address', address);
    await q(`delete from settings where key in ('store_origin_lat', 'store_origin_lon')`);
    try { await shipping.getOrigin(getSql(), { refresh: true }); }
    catch (e) { warning = 'Endereço salvo, mas não foi possível localizá-lo agora. Ele será localizado no próximo cálculo de frete.'; }
    await audit(user.username, 'frete_origem_alterada', address);
  }
  return { ok: true, shipping: await shippingInfo(), ...(warning ? { warning } : {}) };
} };

// ---------- Regra de pontos (settings points_*; validação e cálculo em api/_lib/loyalty.js) ----------
const pointsInfo = async () => ({ rules: await loyalty.getRules(getSql()), defaults: { ...loyalty.DEFAULT_RULES }, limits: loyalty.RULE_LIMITS });
const rulesText = r => `${r.enabled ? 'ligado' : 'desligado'}, ${r.points_per_real} pt/R$ 1`;
A.points_get = { m: 'GET', fn: async () => ({ points: await pointsInfo() }) };

// Só admin. Vale para os próximos pedidos: o que já foi creditado ou reservado não muda.
// F3: só Clube ligado/desligado e pontos por R$ 1,00. block_points e block_value_cents (desconto antigo) são ignorados se vierem.
A.points_save = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const before = await loyalty.getRules(getSql());
  const r = await loyalty.saveEarnRules(getSql(), { enabled: body.enabled, points_per_real: body.points_per_real });
  await audit(user.username, 'pontos_regra_alterada', `${rulesText(before)} -> ${rulesText(r)}`);
  return { ok: true, points: await pointsInfo() };
} };

// ---------- Pausa em lote por ingrediente com prévia (O8) ----------
// v4 N4: os sinônimos acabaram (ações synonyms, synonym_save e synonym_delete removidas). A tabela ingredient_synonyms
// continua no banco, sem uso. A busca normaliza (minúsculas, sem acento, singular) e procura o termo DENTRO do texto,
// a partir do começo de uma palavra: "oreo" acha "Biscoito Oreo", "morangos" acha "Morango", "choco" acha "Chocolate".
// "ovo" não acha "novo" (o termo precisa começar uma palavra). A prévia continua: nada muda sem confirmação.
const stemText = text => words(text).map(stem).join(' ');

// Termos de busca: só o digitado, normalizado (mantém o formato de lista usado pela prévia e pelos lotes).
function expandTerms(term) {
  const t = norm(term);
  return t ? [t] : [];
}
// O termo (normalizado, singular) aparece no texto a partir do começo de uma palavra.
function textMatches(text, termList) {
  const hay = ' ' + stemText(text);
  if (hay.length < 2) return null;
  for (const term of termList) {
    const t = stemText(term);
    if (t && hay.includes(' ' + t)) return term;
  }
  return null;
}
function searchByTerms(termList, { products, complements, links }) {
  const foundProducts = [];
  for (const p of products) {
    const inName = textMatches(p.name, termList);
    const inDesc = inName ? null : textMatches(p.description || '', termList);
    if (inName || inDesc) foundProducts.push({ id: p.id, name: p.name, matched_in: inName ? 'nome' : 'descrição', matched_term: inName || inDesc, active: p.active, paused: p.paused, builder: !!p.builder });
  }
  const foundComplements = [];
  for (const c of complements) {
    const hit = textMatches(c.name, termList);
    if (!hit) continue;
    foundComplements.push({
      id: c.id, name: c.name, matched_term: hit, active: c.active,
      links: links.filter(l => l.complement_id === c.id).map(l => ({ product_id: l.product_id, product_name: l.product_name, group_label: l.group_label || null, paused: l.paused }))
    });
  }
  return { products: foundProducts, complements: foundComplements };
}

// PRÉVIA: só lê. Mostra o que seria afetado; nada muda até pause_apply (com confirmação).
A.pause_preview = { m: 'POST', fn: async ({ body }) => {
  const term = vStr(body.term, 2, 60, 'Ingrediente');
  if (norm(term).length < 2) bad('Escreva o nome do ingrediente.');
  const [products, complements, links] = await Promise.all([
    q('select id, name, description, active, paused, exists (select 1 from product_groups g where g.product_id = products.id) as builder from products order by name'),
    q('select id, name, active from complements order by name'),
    q(`select pc.product_id, pc.complement_id, pc.paused, p.name as product_name, g.label as group_label from product_complements pc join products p on p.id = pc.product_id left join product_groups g on g.id = pc.group_id`)
  ]);
  const terms = expandTerms(term);
  const found = searchByTerms(terms, { products, complements, links });
  const linkCount = found.complements.reduce((n, c) => n + c.links.length, 0);
  return { ok: true, term, terms, ...found, summary: { products: found.products.length, complements: found.complements.length, links: linkCount } };
} };

// APLICA depois da confirmação: pausa em lote os produtos e os vínculos produto-complemento escolhidos na prévia e GRAVA O LOTE
// (ingredient_pause_batches + ingredient_pause_items) para poder reativar depois ("voltou morango") ou desfazer logo em seguida.
// Itens que já estavam pausados por outro motivo (manual) não entram no lote. Itens já pausados por outro lote aberto entram
// como "compartilhados": só voltam quando TODOS os lotes que os seguram forem liberados.
A.pause_apply = { m: 'POST', fn: async ({ body, user }) => {
  if (body.confirm !== true) bad('Confirme para aplicar a pausa.');
  if (body.paused !== undefined && body.paused !== true) bad('Para reativar use resume_preview e resume_apply (ou pause_undo logo após pausar).');
  const term = vStr(body.term, 2, 60, 'Ingrediente');
  const termNorm = norm(term);
  if (termNorm.length < 2) bad('Escreva o nome do ingrediente.');
  const productIds = body.product_ids === undefined ? [] : body.product_ids;
  const linkList = body.links === undefined ? [] : body.links;
  if (!Array.isArray(productIds) || !Array.isArray(linkList) || productIds.length > 300 || linkList.length > 600) bad('Lista inválida.');
  if (!productIds.length && !linkList.length) bad('Nada para aplicar.');
  const pids = [...new Set(productIds.map(v => vId(v, 'Produto')))];
  const pairs = linkList.map(l => { if (!l || typeof l !== 'object') bad('Vínculo inválido.'); return [vId(l.product_id, 'Produto'), vId(l.complement_id, 'Complemento')]; });
  const pairKeys = [...new Set(pairs.map(p => p.join(':')))].map(k => k.split(':').map(Number));
  // D6 (v3): `pause_label` no corpo é ignorado (a etiqueta da pausa é fixa); o lote não grava etiqueta.

  // Uma instrução só (CTEs que alteram dados): pausa o que estava ativo, acha o que já é segurado por outro lote aberto,
  // cria o lote e grava os itens. Tudo ou nada.
  const [r] = await q(
    `with cand_p as (
       select id from products where id = any($1::int[]) and paused = false for update),
     upd_p as (
       update products p set paused = true from cand_p where p.id = cand_p.id returning p.id),
     want_l as (select * from unnest($2::int[], $3::int[]) as t(pid, cid)),
     cand_l as (
       select pc.product_id, pc.complement_id from product_complements pc join want_l w on w.pid = pc.product_id and w.cid = pc.complement_id
        where pc.paused = false for update of pc),
     upd_l as (
       update product_complements pc set paused = true from cand_l
        where pc.product_id = cand_l.product_id and pc.complement_id = cand_l.complement_id returning pc.product_id, pc.complement_id),
     held as (
       select distinct i.product_id, i.complement_id from ingredient_pause_items i join ingredient_pause_batches b on b.id = i.batch_id
        where b.released_at is null and b.term_norm <> $5::text -- o mesmo termo reaplicado não cria dependência nova
          and ((i.complement_id is null and i.product_id = any($1::int[]))
            or (i.complement_id is not null and exists (select 1 from want_l w where w.pid = i.product_id and w.cid = i.complement_id)))),
     rows_all as (
       select id as pid, null::int as cid, true as changed from upd_p
       union all select product_id, complement_id, true from upd_l
       union all select h.product_id, h.complement_id, false from held h
        where not exists (select 1 from upd_p u where h.complement_id is null and u.id = h.product_id)
          and not exists (select 1 from upd_l u where h.complement_id is not null and u.product_id = h.product_id and u.complement_id = h.complement_id)),
     b as (
       insert into ingredient_pause_batches (term, term_norm, created_by)
       select $4::text, $5::text, $6::text where exists (select 1 from rows_all) returning id),
     ins as (
       insert into ingredient_pause_items (batch_id, product_id, complement_id, changed)
       select b.id, r.pid, r.cid, r.changed from b cross join rows_all r returning 1)
     select (select id from b) as batch_id,
            (select count(*)::int from upd_p) as products_changed,
            (select count(*)::int from upd_l) as links_changed,
            (select count(*)::int from held) as shared,
            (select count(*)::int from ins) as items`,
    [pids, pairKeys.map(p => p[0]), pairKeys.map(p => p[1]), term, termNorm, user.username]);
  const touched = [...new Set([...pids, ...pairKeys.map(p => p[0])])];
  const emptied = touched.length ? await q(
    `select g.product_id, p.name as product_name, g.label as group_label from product_groups g join products p on p.id = g.product_id
      where g.product_id = any($1::int[]) and g.min_choices > 0
        and not exists (select 1 from product_complements pc join complements c on c.id = pc.complement_id where pc.group_id = g.id and not pc.paused and c.active)`, [touched]) : [];
  const warnings = emptied.map(g => ({ product_id: g.product_id, product_name: g.product_name, group_label: g.group_label,
    message: `Todas as opções de "${g.group_label}" em "${g.product_name}" estão pausadas e a escolha é obrigatória: o produto não poderá ser pedido.` }));
  const requested = pids.length + pairKeys.length;
  const already = Math.max(0, requested - r.products_changed - r.links_changed - r.shared);
  await audit(user.username, 'pausa_em_lote', `${term}: ${r.products_changed} produtos, ${r.links_changed} vínculos${r.batch_id ? ` (lote #${r.batch_id})` : ''}`);
  return { ok: true, batch_id: r.batch_id || null, term, products_changed: r.products_changed, links_changed: r.links_changed, shared_with_other_batches: r.shared, already_paused: already, ...(warnings.length ? { warnings } : {}) };
} };

// ---------- Reativar pausa em lote por ingrediente (e desfazer) ----------
const stemKey = text => words(text).map(stem).join(' ');

// Lotes abertos do termo (plural tolerado). v4 N4: sem sinônimos.
async function openBatchesFor(term) {
  const terms = expandTerms(term);
  const keys = new Set(terms.map(stemKey).filter(Boolean));
  const open = await q('select id, term, term_norm, created_by, created_at from ingredient_pause_batches where released_at is null order by id');
  return { terms, batches: open.filter(b => keys.has(stemKey(b.term_norm))) };
}

// Plano de liberação (só lê): o que volta, o que continua pausado (e por quê) e o que já estava ativo.
async function releasePlan(batchIds) {
  if (!batchIds.length) return [];
  const items = await q(
    `select i.batch_id, i.product_id, i.complement_id, i.changed, p.name as product_name, c.name as complement_name,
            case when i.complement_id is null then p.paused else pc.paused end as is_paused,
            (i.complement_id is not null and pc.product_id is null) as link_gone
       from ingredient_pause_items i join products p on p.id = i.product_id
       left join complements c on c.id = i.complement_id
       left join product_complements pc on pc.product_id = i.product_id and pc.complement_id = i.complement_id
      where i.batch_id = any($1::int[]) order by i.batch_id, i.id`, [batchIds]);
  const holders = await q(
    `select i.product_id, i.complement_id, b.term from ingredient_pause_items i join ingredient_pause_batches b on b.id = i.batch_id
      where b.released_at is null and b.id <> all($1::int[]) and i.product_id = any($2::int[])`, [batchIds, [...new Set(items.map(i => i.product_id))]]);
  const heldBy = new Map();
  for (const h of holders) {
    const k = `${h.product_id}:${h.complement_id || 0}`;
    if (!heldBy.has(k)) heldBy.set(k, new Set());
    heldBy.get(k).add(h.term);
  }
  const plan = new Map();
  for (const i of items) {
    if (i.link_gone) continue; // vínculo foi removido do cardápio: nada a reativar
    const k = `${i.product_id}:${i.complement_id || 0}`;
    let e = plan.get(k);
    if (!e) {
      e = { type: i.complement_id ? 'link' : 'product', product_id: i.product_id, complement_id: i.complement_id || null,
            name: i.complement_id ? `${i.complement_name} em ${i.product_name}` : i.product_name,
            held_by: [...(heldBy.get(k) || [])], batch_ids: [] };
      e.action = !i.is_paused ? 'already_active' : e.held_by.length ? 'keep_paused' : 'resume';
      plan.set(k, e);
    }
    e.batch_ids.push(i.batch_id);
  }
  return [...plan.values()];
}

const planView = plan => {
  const pick = a => plan.filter(e => e.action === a).map(e => ({ type: e.type, product_id: e.product_id, complement_id: e.complement_id, name: e.name, ...(e.held_by.length ? { held_by: e.held_by } : {}) }));
  const will = pick('resume'), keep = pick('keep_paused'), active = pick('already_active');
  return { will_resume: will, keep_paused: keep, already_active: active, summary: { resume: will.length, keep_paused: keep.length, already_active: active.length } };
};
const batchView = b => ({ id: b.id, term: b.term, created_by: b.created_by, created_at: b.created_at });

async function executeRelease(plan, batchIds, username) {
  const rp = plan.filter(e => e.action === 'resume' && e.type === 'product'), rl = plan.filter(e => e.action === 'resume' && e.type === 'link');
  const queries = [];
  if (rp.length) queries.push(getSql().query(
    'update products set paused = false where id = any($1::int[]) and paused = true returning id', [rp.map(e => e.product_id)]));
  if (rl.length) queries.push(getSql().query(
    `update product_complements pc set paused = false from unnest($1::int[], $2::int[]) as t(pid, cid)
      where pc.product_id = t.pid and pc.complement_id = t.cid and pc.paused = true returning pc.product_id`,
    [rl.map(e => e.product_id), rl.map(e => e.complement_id)]));
  queries.push(getSql().query(
    'update ingredient_pause_batches set released_at = now(), released_by = $2 where id = any($1::int[]) and released_at is null returning id', [batchIds, username]));
  const results = await getSql().transaction(queries);
  const released = results[results.length - 1].map(r => r.id);
  return { released, products_resumed: rp.length ? results[0].length : 0, links_resumed: rl.length ? results[rp.length ? 1 : 0].length : 0 };
}

async function resumePreviewFor(term) {
  const { terms, batches } = await openBatchesFor(term);
  if (!batches.length) return { terms, batches: [], will_resume: [], keep_paused: [], already_active: [], summary: { resume: 0, keep_paused: 0, already_active: 0 } };
  return { terms, batches: batches.map(batchView), ...planView(await releasePlan(batches.map(b => b.id))) };
}

// PRÉVIA da reativação por ingrediente ("voltou morango"): só lê.
A.resume_preview = { m: 'POST', fn: async ({ body }) => {
  const term = vStr(body.term, 2, 60, 'Ingrediente');
  if (norm(term).length < 2) bad('Escreva o nome do ingrediente.');
  const r = await resumePreviewFor(term);
  return { ok: true, term, ...r, ...(r.batches.length ? {} : { message: 'Não há pausa em lote aberta para esse ingrediente.' }) };
} };

// Reativa só o que os lotes abertos do ingrediente pausaram e que ainda está pausado; o que outro lote aberto segura continua pausado.
A.resume_apply = { m: 'POST', fn: async ({ body, user }) => {
  if (body.confirm !== true) bad('Confirme para reativar.');
  const term = vStr(body.term, 2, 60, 'Ingrediente');
  const { batches } = await openBatchesFor(term);
  if (!batches.length) throw new HttpError(404, 'Não há pausa em lote aberta para esse ingrediente.');
  const ids = batches.map(b => b.id), plan = await releasePlan(ids);
  const done = await executeRelease(plan, ids, user.username);
  await audit(user.username, 'retomada_em_lote', `${term}: ${done.products_resumed} produtos, ${done.links_resumed} vínculos (lotes ${ids.join(', ')})`);
  return { ok: true, term, batches_released: done.released, products_resumed: done.products_resumed, links_resumed: done.links_resumed, ...planView(plan) };
} };

// "Desfazer" logo depois de pausar: libera um lote específico (mesmas regras de itens compartilhados).
A.pause_undo = { m: 'POST', fn: async ({ body, user }) => {
  const id = vId(body.batch_id, 'Lote');
  const b = own(await q('select id, term, released_at from ingredient_pause_batches where id = $1', [id]), 'Lote não encontrado.');
  if (b.released_at) throw new HttpError(409, 'Esse lote já foi desfeito.');
  const plan = await releasePlan([id]);
  const done = await executeRelease(plan, [id], user.username);
  if (!done.released.length) throw new HttpError(409, 'Esse lote já foi desfeito.');
  await audit(user.username, 'pausa_em_lote_desfeita', `${b.term}: lote #${id}, ${done.products_resumed} produtos, ${done.links_resumed} vínculos`);
  return { ok: true, batch_id: id, term: b.term, products_resumed: done.products_resumed, links_resumed: done.links_resumed, ...planView(plan) };
} };

// Lotes abertos (ou todos com ?all=1, os 50 mais recentes) com a situação atual dos itens.
A.pause_batches = { m: 'GET', fn: async ({ query }) => {
  const all = query.get('all') === '1';
  const rows = await q(
    `select b.id, b.term, b.created_by, b.created_at, b.released_at, b.released_by,
            count(*) filter (where i.complement_id is null)::int as products, count(*) filter (where i.complement_id is not null)::int as links
       from ingredient_pause_batches b left join ingredient_pause_items i on i.batch_id = b.id
      where ($1::boolean or b.released_at is null) group by b.id order by b.id desc limit 50`, [all]);
  return { batches: rows };
} };

// ---------- v4 O-01: monitoramento ----------
// F5-S-06 (decisão do A0): só admin, como o plano pedia (o painel mostra o aviso só para o admin). Nunca devolve valor de variável.
A.health_detail = { m: 'GET', role: 'admin', fn: async () => {
  const r = await monitor.healthChecks(getSql);
  return { health: { ok: r.ok, checks: r.checks, ...(r.summary || { last_accepted_at: null, last_unauthorized_at: null, unauthorized_24h: null, accepted_24h: null }) } };
} };

// ---------- v4 U-06: Web Push de pedido pago (PWA do painel) ----------
// Qualquer usuário logado pode ativar no próprio aparelho. Sem chaves VAPID no servidor: enabled false, nada quebra.
A.push_config = { m: 'GET', fn: async ({ user }) => ({
  push: { enabled: push.enabled(), public_key: push.publicKey(), devices: push.enabled() ? await push.countFor(getSql(), user.username) : 0 }
}) };
A.push_subscribe = { m: 'POST', fn: async ({ req, body, user }) => {
  const r = await push.subscribe(getSql(), user.username, body.subscription, req.headers['user-agent']);
  await audit(user.username, 'push_ativado', `aparelho #${r.id}`);
  return { ok: true, device: r, devices: await push.countFor(getSql(), user.username) };
} };
A.push_unsubscribe = { m: 'POST', fn: async ({ body, user }) => {
  const r = await push.unsubscribe(getSql(), user, body.endpoint);
  if (r.removed) await audit(user.username, 'push_desativado', `${r.removed} aparelho(s)`);
  return { ok: true, removed: r.removed, devices: await push.countFor(getSql(), user.username) };
} };
A.push_test = { m: 'POST', fn: async ({ user }) => {
  const r = await push.sendTest(getSql(), user.username);
  return { ok: true, ...r };
} };

// ---------- v4 N3: Clube de pontos por itens ----------
A.club_rewards = { m: 'GET', fn: async () => ({ rewards: await club.adminList(getSql()), rules: await loyalty.getRules(getSql()) }) };
A.club_reward_save = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const reward = await club.save(getSql(), body);
  await audit(user.username, 'clube_premio_salvo', `#${reward.id} ${reward.product_name}${reward.size_name ? ' ' + reward.size_name : ''}: ${reward.points_cost} pts, ${reward.active ? 'ligado' : 'desligado'}`);
  return { ok: true, reward };
} };
A.club_reward_toggle = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const reward = await club.toggle(getSql(), body);
  await audit(user.username, 'clube_premio_' + (reward.active ? 'ligado' : 'desligado'), `#${reward.id} ${reward.product_name}`);
  return { ok: true, reward };
} };

// ---------- v4 N6: cupons e disparo por WhatsApp (só admin) ----------
A.coupons = { m: 'GET', role: 'admin', fn: async () => ({ coupons: await coupons.adminList(getSql()) }) };
A.coupon_save = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const coupon = await coupons.save(getSql(), body, user.username);
  await audit(user.username, 'cupom_salvo', `${coupon.code}: ${coupon.kind === 'percent' ? coupon.value + '%' : coupon.value + ' centavos'}, ${coupon.active ? 'ligado' : 'desligado'}`);
  return { ok: true, coupon };
} };
A.coupon_toggle = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const coupon = await coupons.toggle(getSql(), body);
  await audit(user.username, 'cupom_' + (coupon.active ? 'ligado' : 'desligado'), coupon.code);
  return { ok: true, coupon };
} };
A.coupon_audience = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const r = await coupons.audiencePreview(getSql(), body);
  await audit(user.username, 'cupom_publico_consultado', `cupom #${body.coupon_id}: ${JSON.stringify(r.audience)} -> ${r.count} clientes`);
  return { ok: true, ...r };
} };
A.coupon_campaign_create = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const r = await coupons.campaignCreate(getSql(), body, user.username);
  await audit(user.username, 'cupom_campanha_criada', `campanha #${r.campaign_id} (cupom #${body.coupon_id}): ${JSON.stringify(r.audience)} -> ${r.count} clientes`);
  return { ok: true, ...r };
} };
A.coupon_campaign = { m: 'GET', role: 'admin', fn: async ({ query, user }) => {
  const id = query.get('id') ? Number.parseInt(query.get('id'), 10) : null;
  const couponId = query.get('coupon_id') ? Number.parseInt(query.get('coupon_id'), 10) : null;
  const r = await coupons.campaignGet(getSql(), { id: Number.isNaN(id) ? -1 : id, couponId: Number.isNaN(couponId) ? -1 : couponId });
  if (r.campaign) await audit(user.username, 'cupom_campanha_aberta', `campanha #${r.campaign.id}: ${r.targets.length} clientes`);
  return { ok: true, ...r };
} };
A.coupon_target_sent = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const r = await coupons.targetSent(getSql(), body, user.username);
  await audit(user.username, 'cupom_envio_marcado', `campanha #${body.campaign_id}, cliente #${body.customer_id}: ${r.sent_at ? 'enviado' : 'desmarcado'}`);
  return { ok: true, ...r };
} };

// ---------- v5 B4: promoções por WhatsApp com mensagem livre (só admin; sem API paga, sem envio automático) ----------
A.wa_templates = { m: 'GET', role: 'admin', fn: async () => ({ templates: await whatsapp.templatesList(getSql()), limits: { message: whatsapp.MESSAGE_MAX, name: whatsapp.NAME_MAX, templates: whatsapp.TEMPLATES_MAX } }) };
A.wa_template_save = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const t = await whatsapp.templateSave(getSql(), body, user.username);
  await audit(user.username, 'whatsapp_modelo_salvo', `modelo #${t.id} ${t.name}`.slice(0, 200));
  return { ok: true, template: t };
} };
A.wa_template_delete = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const t = await whatsapp.templateDelete(getSql(), body);
  await audit(user.username, 'whatsapp_modelo_apagado', `modelo #${t.id} ${t.name}`.slice(0, 200));
  return { ok: true };
} };
A.wa_audience = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const r = await whatsapp.audiencePreview(getSql(), body);
  await audit(user.username, 'whatsapp_publico_consultado', `${JSON.stringify(r.audience)} -> ${r.count} clientes`);
  return { ok: true, ...r };
} };
A.wa_campaign_create = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const r = await whatsapp.campaignCreate(getSql(), body, user.username);
  await audit(user.username, 'whatsapp_campanha_criada', `campanha #${r.campaign_id}: ${JSON.stringify(r.audience)} -> ${r.count} clientes`);
  return { ok: true, ...r };
} };
A.wa_campaigns = { m: 'GET', role: 'admin', fn: async () => ({ campaigns: await whatsapp.campaignsList(getSql()) }) };
A.wa_campaign = { m: 'GET', role: 'admin', fn: async ({ query, user }) => {
  const id = Number(query.get('id'));
  const r = await whatsapp.campaignGet(getSql(), Number.isInteger(id) ? id : -1);
  await audit(user.username, 'whatsapp_campanha_aberta', `campanha #${r.campaign.id}: ${r.targets.length} clientes`);
  return { ok: true, ...r };
} };
A.wa_target_sent = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const r = await whatsapp.targetSent(getSql(), body, user.username);
  await audit(user.username, 'whatsapp_envio_marcado', `campanha #${body.campaign_id}, cliente #${body.customer_id}: ${r.sent_at ? 'enviado' : 'desmarcado'}`);
  return { ok: true, ...r };
} };
A.wa_campaign_delete = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const r = await whatsapp.campaignDelete(getSql(), body);
  await audit(user.username, 'whatsapp_campanha_apagada', `campanha #${r.id} ${r.name}`.slice(0, 200));
  return { ok: true };
} };

// ---------- v4 N8: avaliação no Google e mimo ----------
const maskKey = k => (k ? '*'.repeat(Math.max(0, String(k).length - 4)) + String(k).slice(-4) : '');
// Por pedido (order_id): qualquer usuário logado. Por telefone (phone, tela de relatório de clientes): só admin.
A.gift_grant = { m: 'POST', fn: async ({ body, user }) => {
  const byOrder = body.order_id !== undefined && body.order_id !== null;
  if (!byOrder && user.role !== 'admin') throw new HttpError(403, 'Sem permissão para esta ação.');
  const r = await gifts.grant(getSql(), { orderId: byOrder ? body.order_id : null, phone: byOrder ? null : body.phone, by: user.username });
  await audit(user.username, 'mimo_concedido', `mimo #${r.id} ${byOrder ? 'pelo pedido #' + body.order_id : 'pelo telefone ' + maskKey(r.phone_key)}`);
  return { ok: true, gift: { id: r.id, label: r.label, granted_at: r.granted_at } };
} };
A.gift_cancel = { m: 'POST', fn: async ({ body, user }) => {
  const r = await gifts.cancel(getSql(), body.id, user.username);
  await audit(user.username, 'mimo_cancelado', `mimo #${r.id}`);
  return { ok: true, gift: { id: r.id } };
} };
A.review_gifts = { m: 'GET', role: 'admin', fn: async () => ({ gifts: await gifts.listPending(getSql()) }) };
A.review_settings = { m: 'GET', fn: async () => ({ review: await gifts.reviewSettings(getSql()) }) };
A.review_settings_save = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const review = await gifts.saveReviewSettings(getSql(), body);
  await audit(user.username, 'avaliacao_ajustes_salvos', `avaliação: ${review.google_review_url ? (review.review_url_is_default ? 'padrão' : 'personalizado') : 'desligado'}, instagram: ${review.instagram_url ? 'sim' : 'não'}`);
  return { ok: true, review };
} };

// ---------- v4 N10/N11: ajustes de pedido (agendamento, selo "Mais pedido" e prazo de entrega) ----------
const orderSettingsView = (sc, sh) => ({
  scheduling_enabled: sc.enabled, scheduling_min_lead_min: sc.min_lead_min, scheduling_max_days: sc.max_days,
  scheduling_slot_capacity: sc.slot_capacity, best_seller_enabled: sh.best_seller_enabled,
  delivery_eta_min: sh.delivery_eta_min, delivery_eta_max: sh.delivery_eta_max,
  limits: { scheduling_min_lead_min: scheduling.LIMITS.min_lead_min, scheduling_max_days: scheduling.LIMITS.max_days,
    scheduling_slot_capacity: scheduling.LIMITS.slot_capacity, delivery_eta: showcase.ETA_RANGE }
});
A.order_settings = { m: 'GET', fn: async () => {
  const sql = getSql();
  const [sc, sh] = await Promise.all([scheduling.getConfig(sql), showcase.getConfig(sql)]);
  return { settings: orderSettingsView(sc, sh) };
} };
// Só os campos enviados mudam. Tudo validado antes de gravar (nada é gravado se um campo estiver errado).
A.order_settings_save = { m: 'POST', role: 'admin', fn: async ({ body, user }) => {
  const sql = getSql();
  const sh0 = await showcase.getConfig(sql);
  const scPart = scheduling.validateConfig(body), shPart = showcase.validateConfig(body, sh0);
  const statements = [...scheduling.saveStatements(sql, scPart), ...showcase.saveStatements(sql, shPart)];
  if (!statements.length) bad('Nada para alterar.');
  await sql.transaction(statements);
  const [sc, sh] = await Promise.all([scheduling.getConfig(sql), showcase.getConfig(sql)]);
  const view = orderSettingsView(sc, sh);
  const changed = [...Object.keys(scPart).map(k => scheduling.KEYS[k]), ...Object.keys(shPart)];
  await audit(user.username, 'ajustes_pedido_salvos', changed.map(k => `${k}=${view[k]}`).join(', ').slice(0, 300));
  return { ok: true, settings: view };
} };

// ---------- v4 N5: relatórios (só admin; S-04: toda consulta e exportação vai para a auditoria, sem o termo buscado) ----------
const qp = (query, k) => (query.get(k) === null ? undefined : query.get(k));
A.report_customers = { m: 'GET', role: 'admin', fn: async ({ query, user }) => {
  const r = await reports.customers(getSql(), { s: qp(query, 's'), sort: qp(query, 'sort'), dir: qp(query, 'dir'), page: qp(query, 'page') });
  await audit(user.username, 'relatorio_consulta', `clientes: ordem ${r.sort} ${r.dir}, página ${r.page}, busca ${r.search ? 'sim' : 'não'}, ${r.customers.length} linhas`);
  const { search, ...rest } = r;
  return { report: { ...rest, search: search || '' } };
} };
A.report_sales = { m: 'GET', role: 'admin', fn: async ({ query, user }) => {
  const r = await reports.sales(getSql(), { from: qp(query, 'from'), to: qp(query, 'to') });
  await audit(user.username, 'relatorio_consulta', `vendas: ${r.from} a ${r.to}, ${r.by_day.length} dias com venda, ${r.paid_orders} pedidos pagos`);
  return { report: r };
} };
A.report_customers_csv = { m: 'GET', role: 'admin', fn: async ({ query, user }) => {
  const pii = query.get('pii') === '1';
  const r = await reports.customersCsv(getSql(), { s: qp(query, 's'), sort: qp(query, 'sort'), dir: qp(query, 'dir') }, { pii });
  await audit(user.username, 'relatorio_csv', `clientes: ordem ${r.filters.sort} ${r.filters.dir}, busca ${r.filters.search ? 'sim' : 'não'}, telefone ${pii ? 'completo' : 'mascarado'}, ${r.rows} linhas`);
  return { __csv: { filename: `clientes-${reports.todaySP()}.csv`, body: r.csv } };
} };
A.report_sales_csv = { m: 'GET', role: 'admin', fn: async ({ query, user }) => {
  const r = await reports.salesCsv(getSql(), { from: qp(query, 'from'), to: qp(query, 'to') });
  await audit(user.username, 'relatorio_csv', `vendas: ${r.from} a ${r.to}, ${r.rows} linhas`);
  return { __csv: { filename: `vendas-${r.from}-a-${r.to}.csv`, body: r.csv } };
} };

// ---------- Roteador ----------
function readBody(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
  if (Buffer.isBuffer(b)) { try { b = JSON.parse(b.toString('utf8')); } catch { b = null; } }
  return b && typeof b === 'object' && !Array.isArray(b) ? b : null;
}

async function handler(req, res) {
  baseHeaders(res);
  try {
    if (req.method !== 'GET' && req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return send(res, 405, { error: 'Método não permitido.' }); }
    const url = new URL(req.url || '/', 'http://localhost');
    const query = url.searchParams;
    let body = {};
    if (req.method === 'POST') {
      if (!sameOrigin(req)) return send(res, 403, { error: 'Origem não permitida.' });
      if (!isJsonType(req)) return send(res, 415, { error: 'Envie os dados como JSON.' });
      body = readBody(req);
      if (!body) return send(res, 400, { error: 'Dados inválidos.' });
    }
    const name = String(query.get('a') || body.a || '').slice(0, 40);

    if (name === 'login') {
      if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { error: 'Método não permitido.' }); }
      return await doLogin(req, res, body);
    }

    if (name === 'recover_question' || name === 'recover') {
      if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { error: 'Método não permitido.' }); }
      return await (name === 'recover' ? doRecover : doRecoverQuestion)(req, res, body);
    }

    const user = await authenticate(req);
    // v8 B-04: o painel pergunta se há sessão sem gerar 401 no console. Sem sessão: 200 { logged: false } (não abre nenhuma rota protegida).
    if (name === 'session' && req.method === 'GET') return send(res, 200, { logged: !!user });
    if (!user) return send(res, 401, { error: 'Sessão expirada. Entre novamente.' });
    if (user.needsSecurity && !ALLOWED_WITHOUT_SECURITY.has(name)) {
      return send(res, 403, { error: 'Cadastre sua pergunta de segurança para continuar.', code: 'security_setup_required' });
    }
    if (user.weak && !ALLOWED_WITH_WEAK_PASSWORD.has(name)) {
      return send(res, 403, { error: 'Troque a sua senha para continuar.', code: 'password_change_required' });
    }
    const action = Object.prototype.hasOwnProperty.call(A, name) ? A[name] : null;
    if (!action) return send(res, 404, { error: 'Ação não encontrada.' });
    if (action.m !== req.method) { res.setHeader('Allow', action.m); return send(res, 405, { error: 'Método não permitido.' }); }
    if (action.role && user.role !== action.role) return send(res, 403, { error: 'Sem permissão para esta ação.' });

    const result = await action.fn({ req, res, body, query, user });
    if (result && result.__csv) { // N5: download do CSV (não é JSON)
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${String(result.__csv.filename).replace(/[^A-Za-z0-9._-]/g, '_')}"`);
      return res.end(result.__csv.body);
    }
    const stillNeeds = user.needsSecurity && name !== 'security_setup';
    return send(res, 200, { ...result, user: { username: user.username, role: user.role, weakPassword: name === 'password_change' ? false : user.weak, needsSecurity: stillNeeds } });
  } catch (error) {
    if (error instanceof HttpError) return send(res, error.status, { error: error.message });
    if ([auth.AuthError, ordersLib.OrderError, storeHours.StoreError, shipping.ShippingError, loyalty.LoyaltyError,
      club.ClubError, coupons.CouponError, whatsapp.WhatsappError, gifts.GiftError, reports.ReportError, push.PushError, scheduling.ScheduleError, showcase.ShowcaseError].some(C => error instanceof C)) {
      return send(res, error.status, { error: error.message, ...(error.code ? { code: error.code } : {}) });
    }
    if (error && error.code === '23505') return send(res, 400, { error: 'Já existe um item com esse nome ou chave.' });
    if (error && error.code === '23503') return send(res, 400, { error: 'Referência inválida ou item em uso.' });
    console.error('Erro no admin:', error && error.message);
    return send(res, 500, { error: 'Não foi possível concluir a operação.' });
  }
}

module.exports = handler;
module.exports._internal = { maskIp, ADMIN_ONLY_AUDIT,
  hashPassword, verifyPassword, evaluateLock, parseCommand, norm, detectImage, decodeImage, sameOrigin, isJsonType,
  vId, vInt, vStr, vBool, vCents, vEnum, vUsername, vPassword, vKey, HttpError, validateReorder, REORDER_MAX, MSG_ACTIVE_NEEDS_PRICE, FILTER_STATUSES, DEFAULT_SETTINGS, SESSION_COOKIE, expandTerms, textMatches, searchByTerms,
  USER_DAY_MAX, USER_SPREAD_MAX, weakBlocked, MIN_PASSWORD_PROD, A
};
