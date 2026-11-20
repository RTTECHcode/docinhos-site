// Testes (banco de DESENVOLVIMENTO) da ordenação por arrastar: rota admin `reorder` e ordem na loja (/api/menu).
// Uso: node -r ./scripts/dev-env.js scripts/test-v5-ordem.js
//  - Usuários "zz-v5o-*", categorias/produtos/complementos "ZZ-v5o" criados aqui e apagados no final.
//  - A ordem das categorias reais é restaurada no final (o teste de categorias reordena a lista inteira).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const sql = require('../api/_lib/db');
const adminHandler = require('../api/admin');
const menuHandler = require('../api/menu');
const auth = require('../api/_lib/auth');

const P = 'ZZ-v5o';
const U = 'zz-v5o-';
const Q = (t, p = []) => sql.query(t, p);
const HOST = 'painel.test.local';
let ipN = 0;
const nextIp = () => `198.51.100.${(++ipN % 250) + 1}`; // TEST-NET-2
const pass = () => 'Zz-' + crypto.randomBytes(12).toString('base64url');

async function acall(action, { method = 'GET', body, cookie } = {}) {
  const headers = { host: HOST, 'x-real-ip': nextIp(), 'user-agent': 'test-v5-ordem' };
  if (method === 'POST') { headers.origin = 'https://' + HOST; headers['content-type'] = 'application/json'; }
  if (cookie) headers.cookie = cookie;
  const req = { method, url: `/api/admin?a=${action}`, headers, body: body === undefined ? {} : body, socket: { remoteAddress: '127.0.0.1' } };
  const res = { statusCode: 200, headers: {}, body: '', setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; }, end(c) { this.body = c === undefined ? '' : c; } };
  await adminHandler(req, res);
  let json = null; try { json = JSON.parse(res.body); } catch { /* vazio */ }
  return { status: res.statusCode, json, headers: res.headers };
}
const cookieOf = r => (r.headers['set-cookie'] ? String(r.headers['set-cookie']).split(';')[0] : null);
async function adminUser(suffix, role, password) {
  const name = U + suffix;
  await Q(`insert into admin_users (username, password_hash, role, weak_password, security_question, security_answer_hash, security_set_at)
    values ($1, $2, $3, false, 'prof_favorito', $4, now())`, [name, await auth.hashPassword(password), role, await auth.hashAnswer('zz resposta v5o')]);
  return name;
}
async function menu() {
  const req = { method: 'GET', url: '/api/menu', headers: { host: HOST }, socket: { remoteAddress: '127.0.0.1' } };
  const res = { statusCode: 200, headers: {}, body: '', setHeader() {}, status(c) { this.statusCode = c; return this; }, json(o) { this.body = JSON.stringify(o); }, end(c) { this.body = c; } };
  await menuHandler(req, res);
  assert.equal(res.statusCode, 200);
  return JSON.parse(res.body);
}

let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('ok   -', name); }
  catch (e) { failed++; console.error('FAIL -', name, '\n      ', String(e.message).split('\n')[0].slice(0, 300)); process.exitCode = 1; }
}

let catSnap = null;
async function cleanup() {
  await Q(`delete from products where name like $1`, [P + '%']);
  await Q(`delete from complements where name like $1`, [P + '%']);
  await Q(`delete from categories where name like $1`, [P + '%']);
  await Q(`delete from login_attempts where username like $1`, [U + '%']);
  await Q(`delete from admin_audit where username like $1`, [U + '%']);
  await Q(`delete from admin_users where username like $1`, [U + '%']);
}

(async () => {
  await cleanup();
  catSnap = await Q('select id, sort_order from categories');
  const admPass = pass(), stfPass = pass();
  const ADM = await adminUser('adm', 'admin', admPass), STF = await adminUser('stf', 'staff', stfPass);
  const login = (u, p) => acall('login', { method: 'POST', body: { username: u, password: p } });
  const AC = cookieOf(await login(ADM, admPass)), SC = cookieOf(await login(STF, stfPass));
  const post = (cookie, body) => acall('reorder', { method: 'POST', cookie, body });

  try {
    // ---- dados de teste ----
    const [catA] = await Q(`insert into categories (name, sort_order, active) values ($1, 9001, true) returning id`, [P + ' Cat A']);
    const [catB] = await Q(`insert into categories (name, sort_order, active) values ($1, 9002, true) returning id`, [P + ' Cat B']);
    const mkProd = async (cat, n, i) => (await Q(`insert into products (category_id, name, price_cents, active, sort_order) values ($1, $2, 1000, true, $3) returning id`, [cat, `${P} ${n}`, i]))[0].id;
    const pa = [await mkProd(catA.id, 'A1', 0), await mkProd(catA.id, 'A2', 1), await mkProd(catA.id, 'A3', 2)];
    const pb = await mkProd(catB.id, 'B1', 0);
    const mkComp = async (n, kind) => (await Q(`insert into complements (name, price_cents, kind, active) values ($1, 0, $2, true) returning id`, [`${P} ${n}`, kind]))[0].id;
    const [g1] = await Q(`insert into product_groups (product_id, key, label, min_choices, max_choices, sort_order) values ($1, 'zzbrig', 'Brigadeiro', 0, 2, 0) returning id`, [pa[0]]);
    const [g2] = await Q(`insert into product_groups (product_id, key, label, min_choices, max_choices, sort_order) values ($1, 'zzfruta', 'Fruta', 0, 2, 1) returning id`, [pa[0]]);
    const [gOther] = await Q(`insert into product_groups (product_id, key, label, min_choices, max_choices, sort_order) values ($1, 'zzoutro', 'Outro', 0, 1, 0) returning id`, [pb]);
    const sz = [await mkComp('Copo 250', 'size'), await mkComp('Copo 500', 'size')];
    const br = [await mkComp('Brig Ninho', 'additional'), await mkComp('Brig Chocolate', 'additional'), await mkComp('Brig Kinder', 'additional')];
    const fr = [await mkComp('Fruta Uva', 'additional')];
    const loose = [await mkComp('Granola', 'additional'), await mkComp('Paçoca', 'additional')];
    // vínculos com ordem inicial = ordem alfabética por nome (como a migração deixa)
    const link = (prod, comp, grp, pos) => Q(`insert into product_complements (product_id, complement_id, max_quantity, group_id, sort_order) values ($1, $2, 1, $3, $4)`, [prod, comp, grp, pos]);
    await link(pa[0], sz[0], null, 0); await link(pa[0], sz[1], null, 1);
    await link(pa[0], br[1], g1.id, 2); await link(pa[0], br[2], g1.id, 3); await link(pa[0], br[0], g1.id, 4); // Chocolate, Kinder, Ninho
    await link(pa[0], fr[0], g2.id, 5);
    await link(pa[0], loose[0], null, 6); await link(pa[0], loose[1], null, 7);
    await link(pb, br[0], null, 0);
    const orderOf = async (table, where, params, col = 'id') => (await Q(`select ${col} as id from ${table} where ${where} order by sort_order, ${col}`, params)).map(r => r.id);

    console.log('Acesso');
    await t('logins funcionam; sem sessão: 401; GET: 405', async () => {
      assert.ok(AC && SC);
      assert.equal((await post(undefined, { type: 'categories', ids: [1] })).status, 401);
      assert.equal((await acall('reorder', { cookie: AC })).status, 405);
    });
    await t('staff também pode reordenar (como nas outras ações do cardápio)', async () => {
      const r = await post(SC, { type: 'products', category_id: catA.id, ids: pa });
      assert.equal(r.status, 200, JSON.stringify(r.json));
    });

    console.log('Produtos de uma categoria');
    await t('reordena produtos: sort_order vira 0..n-1 na nova ordem, só dentro da categoria', async () => {
      const nova = [pa[2], pa[0], pa[1]];
      const r = await post(AC, { type: 'products', category_id: catA.id, ids: nova });
      assert.equal(r.status, 200); assert.deepEqual(r.json.order, nova);
      assert.deepEqual(await orderOf('products', 'category_id = $1', [catA.id]), nova);
      assert.deepEqual((await Q('select sort_order from products where id = $1', [pa[2]])).map(x => x.sort_order), [0]);
      assert.equal((await Q('select sort_order from products where id = $1', [pb]))[0].sort_order, 0, 'outra categoria não mudou');
      assert.ok((await Q(`select detail from admin_audit where username = $1 and action = 'ordem_alterada' order by id desc limit 1`, [ADM]))[0].detail.includes('produtos de'));
    });
    await t('recusa: id de outra categoria, faltando item, repetido, vazio, tipo ruim, categoria inexistente, ids não inteiros', async () => {
      const bad = async (body, status, re) => { const r = await post(AC, body); assert.equal(r.status, status, JSON.stringify(body) + ' -> ' + JSON.stringify(r.json)); if (re) assert.match(r.json.error, re); };
      await bad({ type: 'products', category_id: catA.id, ids: [pa[0], pa[1], pb] }, 400, /não pertence/);
      await bad({ type: 'products', category_id: catA.id, ids: [pa[0], pa[1]] }, 400, /mudou/);
      await bad({ type: 'products', category_id: catA.id, ids: [pa[0], pa[0], pa[1]] }, 400, /repetido/);
      await bad({ type: 'products', category_id: catA.id, ids: [] }, 400, /lista/);
      await bad({ type: 'products', category_id: catA.id }, 400);
      await bad({ type: 'products', category_id: catA.id, ids: 'x' }, 400);
      await bad({ type: 'products', category_id: catA.id, ids: [pa[0], '2', pa[1]] }, 400, /inválido/);
      await bad({ type: 'products', category_id: catA.id, ids: [pa[0], 1.5, pa[1]] }, 400);
      await bad({ type: 'products', category_id: catA.id, ids: [pa[0], -1, pa[1]] }, 400);
      await bad({ type: 'nada', ids: [1] }, 400, /Tipo/);
      await bad({ type: 'products', category_id: 999999999, ids: [1] }, 404, /Categoria não encontrada/);
      await bad({ type: 'products', ids: pa }, 400, /Categoria inválido/);
      await bad({ type: 'products', category_id: catA.id, ids: Array.from({ length: 201 }, (_, i) => i + 1) }, 400, /grande demais/);
      assert.deepEqual(await orderOf('products', 'category_id = $1', [catA.id]), [pa[2], pa[0], pa[1]], 'nada mudou depois dos erros');
    });

    console.log('Categorias');
    await t('reordena a lista inteira de categorias; recusa lista parcial', async () => {
      const all = (await Q('select id from categories order by sort_order, id')).map(r => r.id);
      const rev = [...all].reverse();
      assert.equal((await post(AC, { type: 'categories', ids: all.slice(1) })).status, 400);
      const r = await post(AC, { type: 'categories', ids: rev });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.deepEqual((await Q('select id from categories order by sort_order, id')).map(x => x.id), rev);
      assert.equal((await Q('select sort_order from categories where id = $1', [rev[0]]))[0].sort_order, 0);
      assert.equal((await Q('select sort_order from categories where id = $1', [rev[rev.length - 1]]))[0].sort_order, rev.length - 1);
    });
    await t('a loja mostra as categorias na ordem nova', async () => {
      const m = await menu();
      const ids = m.categories.map(c => c.id);
      const db = (await Q('select id from categories where active order by sort_order, id')).map(r => r.id);
      const withProducts = db.filter(id => ids.includes(id));
      assert.deepEqual(ids, withProducts);
    });

    console.log('Grupos de um produto');
    await t('reordena grupos; recusa grupo de outro produto', async () => {
      assert.equal((await post(AC, { type: 'groups', product_id: pa[0], ids: [g2.id, g1.id] })).status, 200);
      assert.deepEqual(await orderOf('product_groups', 'product_id = $1', [pa[0]]), [g2.id, g1.id]);
      const r = await post(AC, { type: 'groups', product_id: pa[0], ids: [g2.id, gOther.id] });
      assert.equal(r.status, 400); assert.match(r.json.error, /não pertence/);
      assert.equal((await post(AC, { type: 'groups', product_id: 999999999, ids: [1] })).status, 404);
      assert.equal((await Q('select sort_order from product_groups where id = $1', [gOther.id]))[0].sort_order, 0);
    });
    await t('a loja manda os grupos na ordem nova', async () => {
      const m = await menu();
      const prod = m.categories.flatMap(c => c.products).find(p => p.id === pa[0]);
      assert.deepEqual(prod.groups.map(g => g.id), [g2.id, g1.id]);
    });

    console.log('Complementos de um produto');
    await t('reordena dentro de um grupo (ids de complemento) sem mexer nos outros grupos', async () => {
      const nova = [br[0], br[1], br[2]]; // Ninho, Chocolate, Kinder
      const r = await post(AC, { type: 'links', product_id: pa[0], scope: 'group', group_id: g1.id, ids: nova });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.deepEqual(await orderOf('product_complements', 'product_id = $1 and group_id = $2', [pa[0], g1.id], 'complement_id'), nova);
      assert.deepEqual((await Q('select sort_order from product_complements where product_id = $1 and complement_id = $2', [pa[0], fr[0]])).map(x => x.sort_order), [5]);
      assert.deepEqual((await Q('select sort_order from product_complements where product_id = $1 and complement_id = $2', [pb, br[0]])).map(x => x.sort_order), [0], 'outro produto intacto');
    });
    await t('reordena tamanhos e sem grupo; seções não se misturam', async () => {
      assert.equal((await post(AC, { type: 'links', product_id: pa[0], scope: 'sizes', ids: [sz[1], sz[0]] })).status, 200);
      assert.deepEqual(await orderOf('product_complements', `product_id = $1 and complement_id = any($2::int[])`, [pa[0], sz], 'complement_id'), [sz[1], sz[0]]);
      assert.equal((await post(AC, { type: 'links', product_id: pa[0], scope: 'ungrouped', ids: [loose[1], loose[0]] })).status, 200);
      const r = await post(AC, { type: 'links', product_id: pa[0], scope: 'ungrouped', ids: [loose[1], sz[0]] });
      assert.equal(r.status, 400); assert.match(r.json.error, /não pertence/);
    });
    await t('recusa: grupo de outro produto, seção inválida, lista incompleta, sem group_id', async () => {
      assert.equal((await post(AC, { type: 'links', product_id: pa[0], scope: 'group', group_id: gOther.id, ids: [br[0]] })).status, 404);
      assert.equal((await post(AC, { type: 'links', product_id: pa[0], scope: 'tudo', ids: [br[0]] })).status, 400);
      assert.equal((await post(AC, { type: 'links', product_id: pa[0], scope: 'group', ids: [br[0]] })).status, 400);
      const r = await post(AC, { type: 'links', product_id: pa[0], scope: 'group', group_id: g1.id, ids: [br[0], br[1]] });
      assert.equal(r.status, 400); assert.match(r.json.error, /mudou/);
      assert.equal((await post(AC, { type: 'links', product_id: 999999999, scope: 'sizes', ids: [1] })).status, 404);
    });
    await t('a loja mostra os complementos por tipo, ordem e nome (não mais só por nome)', async () => {
      const m = await menu();
      const prod = m.categories.flatMap(c => c.products).find(p => p.id === pa[0]);
      const names = prod.complements.map(c => c.name.replace(P + ' ', ''));
      // additional vem antes de size (ordem do tipo, como sempre foi); dentro de cada tipo vale a ordem do painel
      const adds = prod.complements.filter(c => c.kind === 'additional').map(c => c.id);
      assert.deepEqual(adds.filter(id => br.includes(id)), [br[0], br[1], br[2]], names.join(','));
      assert.deepEqual(prod.complements.filter(c => c.kind === 'size').map(c => c.id), [sz[1], sz[0]]);
      assert.deepEqual(adds.filter(id => loose.includes(id)), [loose[1], loose[0]]);
    });
    await t('catálogo do painel devolve sort_order dos vínculos', async () => {
      const c = await acall('catalog', { cookie: AC });
      const l = c.json.links.find(x => x.product_id === pa[0] && x.complement_id === br[0]);
      assert.equal(typeof l.sort_order, 'number');
    });

    console.log('Vínculo e grupo novos vão para o fim');
    await t('link_save novo vai para o fim do produto; editar sem mudar de grupo mantém a ordem; trocar de grupo vai para o fim', async () => {
      const novo = await mkComp('Brig Oreo', 'additional');
      const max0 = (await Q('select max(sort_order)::int m from product_complements where product_id = $1', [pa[0]]))[0].m;
      assert.equal((await acall('link_save', { method: 'POST', cookie: AC, body: { product_id: pa[0], complement_id: novo, max_quantity: 1, group_id: g1.id } })).status, 200);
      const pos = async c => (await Q('select sort_order from product_complements where product_id = $1 and complement_id = $2', [pa[0], c]))[0].sort_order;
      assert.equal(await pos(novo), max0 + 1);
      const before = await pos(br[0]);
      assert.equal((await acall('link_save', { method: 'POST', cookie: AC, body: { product_id: pa[0], complement_id: br[0], max_quantity: 2, group_id: g1.id } })).status, 200);
      assert.equal(await pos(br[0]), before);
      assert.equal((await acall('link_save', { method: 'POST', cookie: AC, body: { product_id: pa[0], complement_id: br[0], max_quantity: 2, group_id: g2.id } })).status, 200);
      assert.ok(await pos(br[0]) > max0);
    });
    await t('group_save novo (sem ordem) vai para o fim; com ordem respeita', async () => {
      const r = await acall('group_save', { method: 'POST', cookie: AC, body: { product_id: pa[0], key: 'zznovo', label: 'Novo', max_choices: 1 } });
      assert.equal(r.status, 200);
      assert.equal(r.json.group.sort_order, 2);
      const r2 = await acall('group_save', { method: 'POST', cookie: AC, body: { product_id: pa[0], key: 'zznovo2', label: 'Novo 2', max_choices: 1, sort_order: 0 } });
      assert.equal(r2.json.group.sort_order, 0);
    });

    console.log('Infra');
    await t('coluna inexistente dá o código 42703 (o /api/menu usa isso para cair na ordem antiga)', async () => {
      let code = null;
      try { await sql`select zz_coluna_que_nao_existe from product_complements limit 1`; } catch (e) { code = e.code; }
      assert.equal(code, '42703');
    });
    await t('a migração é idempotente (roda de novo sem mudar nada)', async () => {
      const antes = JSON.stringify(await Q('select product_id, complement_id, sort_order from product_complements order by 1, 2'));
      const { spawnSync } = require('node:child_process');
      const r = spawnSync(process.execPath, ['-r', './scripts/dev-env.js', 'scripts/migracoes/migrate-2026-11-20-copo-v2-ordem.js'], { cwd: require('node:path').resolve(__dirname, '..'), encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Ordem inicial gravada em 0 vínculo/);
      assert.equal(JSON.stringify(await Q('select product_id, complement_id, sort_order from product_complements order by 1, 2')), antes);
    });
  } finally {
    await cleanup();
    for (const c of catSnap) await Q('update categories set sort_order = $2 where id = $1', [c.id, c.sort_order]);
    const [left] = await Q(`select (select count(*) from admin_users where username like $1)::int u, (select count(*) from products where name like $2)::int p,
      (select count(*) from categories where name like $2)::int c, (select count(*) from complements where name like $2)::int k`, [U + '%', P + '%']);
    console.log('limpeza:', JSON.stringify(left));
  }
  console.log(`${passed} passaram, ${failed} falharam`);
})().catch(async e => { console.error('ERRO:', String(e.message).slice(0, 300)); process.exitCode = 1; try { await cleanup(); if (catSnap) for (const c of catSnap) await Q('update categories set sort_order = $2 where id = $1', [c.id, c.sort_order]); } catch { /* */ } });
