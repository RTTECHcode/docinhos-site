// QA C3: cria admin temporario "zz-qa-c3" no banco DEV, reativa itens pausados e restaura. Uso:
//   node -r ./scripts/dev-env.js scripts/qa-copo-v2/admin-dev.js setup|restore|cleanup   (dev-server na porta 3111)
// Estado original e senha aleatoria ficam em %LOCALAPPDATA%\gigi-tools\copo-v2\c3\admin-estado.json (fora do repo).
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);
const sql = require('../../api/_lib/db');
const DIR = path.join(process.env.LOCALAPPDATA, 'gigi-tools', 'copo-v2', 'c3');
const FILE = path.join(DIR, 'admin-estado.json');
const BASE = 'http://localhost:3111';
const USER = 'zz-qa-c3';
const IDS = { comps: [8, 11, 72], product: 69 };

async function hash(pw) {
  const N = 32768, r = 8, p = 1, salt = crypto.randomBytes(16);
  const dk = await scrypt(pw.normalize('NFKC'), salt, 64, { N, r, p, maxmem: 128 * N * r * 2 + 1048576 });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${dk.toString('base64')}`;
}
let cookie = '';
async function api(a, body) {
  const res = await fetch(`${BASE}/api/admin?a=${a}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', origin: BASE, cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
(async () => {
  // F3: cria admin e reativa itens; só no banco DEV (mesma trava do club-seed: só com scripts/dev-env.js carregado).
  if (process.env.GIGI_ENV_LOADED !== '1') { console.error('Recusado: este script só roda no banco de desenvolvimento (node -r ./scripts/dev-env.js ...).'); process.exit(1); }
  const cmd = process.argv[2];
  fs.mkdirSync(DIR, { recursive: true });
  if (cmd === 'setup') {
    const pw = crypto.randomBytes(12).toString('hex');
    await sql.query(`insert into admin_users (username, password_hash, role, weak_password, active) values ($1,$2,'admin',false,true) on conflict (username) do update set password_hash=excluded.password_hash, active=true`, [USER, await hash(pw)]);
    const l = await api('login', { username: USER, password: pw });
    if (l.status !== 200) throw new Error('login ' + l.status + ' ' + JSON.stringify(l.json));
    if (l.json.user.needsSecurity) {
      const q = await api('security_questions');
      const id = (q.json.questions && q.json.questions[0] && (q.json.questions[0].id || q.json.questions[0])) || 'q1';
      const s = await api('security_setup', { question_id: id, answer: 'resposta qa c3' });
      console.log('security_setup', s.status, JSON.stringify(s.json).slice(0, 100));
    }
    const cat = await api('catalog');
    const orig = {
      comps: cat.json.complements.filter(c => IDS.comps.includes(c.id)).map(c => ({ id: c.id, name: c.name, active: c.active })),
      links: cat.json.links.filter(k => k.product_id === IDS.product && IDS.comps.includes(k.complement_id)).map(k => ({ complement_id: k.complement_id, paused: k.paused }))
    };
    fs.writeFileSync(FILE, JSON.stringify({ pw, orig }, null, 1));
    console.log('estado original', JSON.stringify(orig));
    for (const c of orig.comps) if (!c.active) console.log('ativa comp', c.id, (await api('complement_toggle', { id: c.id, active: true })).status);
    for (const k of orig.links) if (k.paused) console.log('reativa vinculo', k.complement_id, (await api('link_toggle', { product_id: IDS.product, complement_id: k.complement_id, paused: false })).status);
  } else if (cmd === 'restore' || cmd === 'cleanup') {
    const { pw, orig } = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const l = await api('login', { username: USER, password: pw });
    if (l.status !== 200) throw new Error('login ' + l.status);
    for (const c of orig.comps) console.log('restaura comp', c.id, c.active, (await api('complement_toggle', { id: c.id, active: c.active })).status);
    for (const k of orig.links) console.log('restaura vinculo', k.complement_id, k.paused, (await api('link_toggle', { product_id: IDS.product, complement_id: k.complement_id, paused: k.paused })).status);
    if (cmd === 'cleanup') {
      await sql.query('delete from admin_sessions where user_id = (select id from admin_users where username = $1)', [USER]);
      await sql.query('delete from admin_users where username = $1', [USER]);
      console.log('admin temporario removido');
    }
  }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
