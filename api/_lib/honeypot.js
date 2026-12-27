'use strict';
/*
 * Iscas de segurança do site (v10). Substituem, para o site, o senhas.txt do Drive: este só avisa quem fuça a pasta do Muse.
 *  - /senhas.txt (público, mas sem link em lugar nenhum) mostra um usuário e uma senha FALSOS do painel. Ninguém legítimo
 *    abre esse arquivo. Tentar entrar no painel com o usuário falso (HONEY_USER) só acontece depois de ler a isca: vira
 *    alerta vermelho no painel (admin) e notificação push nos aparelhos dos admins.
 *  - Endereços que robôs de invasão procuram (/.env, /.git/config, /wp-login.php...) só ficam registrados na auditoria
 *    (sem push): varredura automática é comum e um aviso por visita viraria barulho.
 * Gravação limitada por IP e geral (tabela rate_hits) para um robô não encher o banco. Nunca lança: a isca não pode
 * derrubar nada. O alerta diz quando e de qual IP, não quem foi.
 */
const { hitExceeded } = require('./rate-limit');

const HONEY_USER = 'gigi.admin';
const HONEY_PASSWORD = 'Brigadeiro#2026!';
// p= (vindo da reescrita do netlify.toml) -> endereço mostrado no painel
const BAIT_PATHS = {
  senhas: '/senhas.txt', env: '/.env', git: '/.git/config', wp: '/wp-login.php', wpadmin: '/wp-admin', sql: '/backup.sql',
  pma: '/phpmyadmin', adminphp: '/admin.php'
};
const ACTION_HIT = 'isca_acesso';
const ACTION_LOGIN = 'isca_login';
const HIT_PER_IP = 10, HIT_GLOBAL = 200, HIT_WINDOW_MIN = 10; // gravações na auditoria
const PUSH_WINDOW_MIN = 15; // no máximo 1 push de alerta a cada 15 min

// Caminho original -> chave (reserva para quando a reescrita não repassa o ?p=).
function keyForPath(pathname) {
  const p = String(pathname || '').toLowerCase();
  if (p === '/senhas.txt') return 'senhas';
  if (p === '/.env' || p.startsWith('/.env.')) return 'env';
  if (p.startsWith('/.git/')) return 'git';
  if (p === '/wp-login.php') return 'wp';
  if (p === '/wp-admin' || p.startsWith('/wp-admin/')) return 'wpadmin';
  if (p === '/backup.sql') return 'sql';
  if (p === '/phpmyadmin' || p.startsWith('/phpmyadmin/')) return 'pma';
  if (p === '/admin.php') return 'adminphp';
  return '';
}

const isHoneyUser = u => String(u || '').trim().toLowerCase() === HONEY_USER;

function baitFile() {
  return [
    '# acesso do painel - Docinhos da Gigi',
    '# NAO COMPARTILHAR',
    '',
    'painel:  https://docinhosdagigioz.com.br/painel/',
    `usuario: ${HONEY_USER}`,
    `senha:   ${HONEY_PASSWORD}`,
    ''
  ].join('\n');
}

const clip = (v, n) => String(v || '').replace(/[\r\n\t]+/g, ' ').slice(0, n);

async function audit(sql, action, detail) {
  await sql.query('insert into admin_audit (username, action, detail) values ($1, $2, $3)', [null, action, clip(detail, 500)]);
}

// Acesso a um endereço-isca. Só auditoria, com limite.
async function recordHit(sql, { key, ip, ua }) {
  try {
    const path = BAIT_PATHS[key];
    if (!path) return { recorded: false };
    if (await hitExceeded(sql, 'honeypot_hit', ip, { windowMinutes: HIT_WINDOW_MIN, max: HIT_PER_IP })) return { recorded: false };
    if (await hitExceeded(sql, 'honeypot_hit_global', 'global', { windowMinutes: HIT_WINDOW_MIN, max: HIT_GLOBAL })) return { recorded: false };
    await audit(sql, ACTION_HIT, `${path} - ip ${clip(ip, 64)} - ${clip(ua, 80) || 'sem navegador'}`);
    return { recorded: true };
  } catch (e) {
    console.error('Isca (acesso):', e.message);
    return { recorded: false };
  }
}

// Tentativa de login com o usuário falso: alerta crítico (auditoria + push para os admins).
async function recordLogin(sql, { ip, ua }, opts = {}) {
  try {
    await audit(sql, ACTION_LOGIN, `login com o usuário falso do /senhas.txt - ip ${clip(ip, 64)} - ${clip(ua, 80) || 'sem navegador'}`);
    if (await hitExceeded(sql, 'honeypot_push', 'global', { windowMinutes: PUSH_WINDOW_MIN, max: 1 })) return { pushed: false };
    const push = opts.push || require('./push');
    const rows = await sql.query(`select s.id, s.endpoint, s.p256dh, s.auth from admin_push_subscriptions s
      join admin_users u on u.username = s.username and u.active and u.role = 'admin' order by s.id limit 50`);
    const r = await push.sendMany(sql, rows, { title: 'Alerta de segurança', body: 'Alguém tentou entrar no painel com a senha falsa da isca.', tag: 'isca', url: '/painel/' });
    return { pushed: !!(r && r.sent) };
  } catch (e) {
    console.error('Isca (login):', e.message);
    return { pushed: false };
  }
}

// Resumo para o painel (só admin): tentativas com o usuário falso e acessos às iscas nos últimos 7 dias.
async function summary(sql) {
  const [r] = await sql.query(
    `select count(*) filter (where action = $1)::int as logins, max(at) filter (where action = $1) as last_login,
            count(*) filter (where action = $2)::int as hits, max(at) filter (where action = $2) as last_hit
       from admin_audit where action in ($1, $2) and at > now() - interval '7 days'`, [ACTION_LOGIN, ACTION_HIT]);
  const iso = v => (v ? new Date(v).toISOString() : null);
  return { logins_7d: r.logins, last_login_at: iso(r.last_login), hits_7d: r.hits, last_hit_at: iso(r.last_hit) };
}

module.exports = { keyForPath, HONEY_USER, HONEY_PASSWORD, BAIT_PATHS, ACTION_HIT, ACTION_LOGIN, isHoneyUser, baitFile, recordHit, recordLogin, summary };
