// Teste puro (sem banco e sem rede) das iscas de segurança (api/_lib/honeypot.js, api/isca.js, netlify.toml).
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const hp = require('../api/_lib/honeypot');
let n = 0;
const t = async (nome, fn) => { await fn(); n++; console.log('ok   -', nome); };
// sql falso: rate_hits devolve o contador pedido; admin_audit e push guardam o que veio.
const fakeSql = ({ hitN = 1, subs = [] } = {}) => {
  const q = [];
  return { q, query: async (text, p) => {
    q.push([text, p]);
    if (/rate_hits/.test(text)) return [{ n: typeof hitN === 'function' ? hitN(p[0]) : hitN }];
    if (/admin_push_subscriptions/.test(text)) return subs;
    return [];
  } };
};
const audits = sql => sql.q.filter(([s]) => /insert into admin_audit/.test(s)).map(([, p]) => p);

(async () => {
  await t('arquivo-isca traz o usuário e a senha falsos', () => {
    const f = hp.baitFile();
    assert.ok(f.includes('usuario: ' + hp.HONEY_USER) && f.includes(hp.HONEY_PASSWORD));
  });
  await t('usuário falso reconhecido sem diferença de maiúsculas e espaços', () => {
    assert.ok(hp.isHoneyUser(' Gigi.Admin ')); assert.ok(!hp.isHoneyUser('gigi')); assert.ok(!hp.isHoneyUser(undefined));
  });
  await t('caminho original vira a chave certa; outros caminhos não são isca', () => {
    const cases = { '/senhas.txt': 'senhas', '/.env': 'env', '/.env.local': 'env', '/.git/config': 'git', '/wp-login.php': 'wp',
      '/wp-admin': 'wpadmin', '/wp-admin/x': 'wpadmin', '/backup.sql': 'sql', '/phpmyadmin/': 'pma', '/admin.php': 'adminphp' };
    for (const [p, k] of Object.entries(cases)) assert.equal(hp.keyForPath(p), k, p);
    for (const p of ['/', '/painel/', '/index.html', '/senhas.txt.bak', '/envios', '']) assert.equal(hp.keyForPath(p), '', p);
  });
  await t('acesso a isca vai para a auditoria (só admin vê) com caminho e IP; chave desconhecida não grava', async () => {
    const sql = fakeSql();
    assert.equal((await hp.recordHit(sql, { key: 'env', ip: '1.2.3.4', ua: 'curl/8\nfalso' })).recorded, true);
    const [row] = audits(sql);
    assert.equal(row[1], hp.ACTION_HIT); assert.ok(row[2].includes('/.env') && row[2].includes('1.2.3.4') && !row[2].includes('\n'));
    const sql2 = fakeSql();
    assert.equal((await hp.recordHit(sql2, { key: 'xyz', ip: '1.2.3.4' })).recorded, false);
    assert.equal(sql2.q.length, 0);
  });
  await t('robô insistente: acima do limite por IP ou geral não grava mais', async () => {
    for (const scope of ['honeypot_hit', 'honeypot_hit_global']) {
      const sql = fakeSql({ hitN: s => (s === scope ? 999 : 1) });
      assert.equal((await hp.recordHit(sql, { key: 'wp', ip: '9.9.9.9' })).recorded, false);
      assert.equal(audits(sql).length, 0);
    }
  });
  await t('login com o usuário falso: auditoria + push só para aparelhos de admin', async () => {
    const sql = fakeSql({ subs: [{ id: 1 }] });
    const sent = [];
    const push = { sendMany: async (s, rows, msg) => { sent.push([rows, msg]); return { sent: rows.length }; } };
    const r = await hp.recordLogin(sql, { ip: '5.6.7.8', ua: 'x' }, { push });
    assert.equal(r.pushed, true);
    assert.equal(audits(sql)[0][1], hp.ACTION_LOGIN);
    assert.ok(sql.q.some(([s]) => /u\.role = 'admin'/.test(s)));
    assert.equal(sent[0][1].title, 'Alerta de segurança'); assert.ok(!JSON.stringify(sent[0][1]).includes('5.6.7.8'));
  });
  await t('login com o usuário falso: no máximo 1 push por janela (auditoria continua)', async () => {
    const sql = fakeSql({ hitN: s => (s === 'honeypot_push' ? 2 : 1) });
    let called = false;
    const r = await hp.recordLogin(sql, { ip: '5.6.7.8' }, { push: { sendMany: async () => { called = true; return { sent: 1 }; } } });
    assert.equal(r.pushed, false); assert.equal(called, false); assert.equal(audits(sql).length, 1);
  });
  await t('erro de banco não lança (a isca nunca derruba nada)', async () => {
    const sql = { query: async () => { throw new Error('sem banco'); } };
    assert.equal((await hp.recordHit(sql, { key: 'env', ip: 'x' })).recorded, false);
    assert.equal((await hp.recordLogin(sql, { ip: 'x' })).pushed, false);
  });
  await t('api/isca.js: /senhas.txt mostra a isca; os outros respondem 404; ?p= inválido usa o caminho original', async () => {
    const isca = require('../api/isca');
    const run = async (url, originalPath, method = 'GET') => {
      const res = { statusCode: 0, h: {}, body: '', setHeader(k, v) { this.h[k.toLowerCase()] = v; }, end(b) { this.body = b || ''; } };
      await isca({ method, url, originalPath, headers: {} }, res);
      return res;
    };
    const a = await run('/api/isca?p=senhas', '/senhas.txt');
    assert.equal(a.statusCode, 200); assert.ok(a.body.includes(hp.HONEY_USER)); assert.equal(a.h['cache-control'], 'no-store');
    assert.equal((await run('/api/isca?p=env', '/.env')).statusCode, 404);
    const c = await run('/api/isca', '/senhas.txt');
    assert.equal(c.statusCode, 200);
    assert.equal((await run('/api/isca?p=senhas', '/senhas.txt', 'POST')).statusCode, 404);
  });
  await t('netlify.toml reescreve cada isca para a Function isca, com status 200', () => {
    const text = fs.readFileSync(path.join(__dirname, '..', 'netlify.toml'), 'utf8');
    for (const [from, key] of [['/senhas.txt', 'senhas'], ['/.env', 'env'], ['/.git/*', 'git'], ['/wp-login.php', 'wp'], ['/wp-admin/*', 'wpadmin'], ['/phpmyadmin/*', 'pma']]) {
      const re = new RegExp(`from = "${from.replace(/[.*/]/g, m => '\\' + m)}"\\s+to = "/\\.netlify/functions/isca\\?p=${key}"\\s+status = 200\\s+force = true`);
      assert.match(text, re, from);
    }
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'netlify', 'functions', 'isca.js')));
  });
  await t('ninguém consegue criar usuário de verdade com o nome da isca', () => {
    const { vUsername } = require('../api/admin')._internal;
    assert.throws(() => vUsername('gigi.admin'), /reservado/);
    assert.equal(vUsername('gigi'), 'gigi');
  });
  console.log(`\n${n} teste(s) passaram.`);
})().catch(e => { console.error(e); process.exit(1); });
