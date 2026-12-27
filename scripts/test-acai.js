// Testes sem banco do "Monte seu açaí" (v9): mapa (public/acai/acai-assets-map.js), adaptador (public/acai/acai-modal.js),
// o motor do copo com o mapa do açaí e a ligação com a loja (index.html, app.js).
// node scripts/test-acai.js
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('  ok  ', name); }
  catch (e) { fail++; console.log('  FALHA', name, '\n       ', e && e.message); }
}

const ROOT = path.resolve(__dirname, '..');
const MAPA = require('../public/acai/acai-assets-map.js').ACAI_ASSETS;
const A = require('../public/acai/acai-modal.js');
const V2 = require('../public/copo/copo-v2.js').CopoV2;
const COPO = require('../public/copo/copo-assets-map.js').COPO_V2_ASSETS;
const catalog = require('./catalog.js');
const LIMITE = 60 * 1024;
const extras = catalog.productComplements.filter(pc => /a[cç]a[ií]/i.test(pc[0]) && pc[3] === 'complementos');
const nomes = [...new Set(extras.map(pc => pc[1]))];
const semComentarios = js => js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

(async () => {
  await t('mapa: arquivos existem, são WebP de até 60 KB e não há órfão em images/acai', () => {
    assert.equal(MAPA.base, '/images/');
    assert.deepEqual(MAPA.camadas.filter(c => c !== 'meio'), COPO.camadas, 'mesmas camadas do motor do copo (+ meio, só no açaí)');
    assert.deepEqual(Object.keys(MAPA.copo).sort(), ['300', '500']);
    const usados = new Set();
    for (const c of MAPA.camadas) for (const [id, d] of Object.entries(MAPA[c])) {
      assert.ok(d.nome && d.chaves && d.chaves.length && /^#[0-9a-f]{6}$/i.test(d.cor), `${c}/${id}`);
      for (const k of ['lado', 'cima', 'escorre', 'pote']) if (d[k]) usados.add(d[k]);
      if (d.pecas) usados.add(d.pecas.src);
      if (c !== 'brigadeiro') assert.ok(d.pote, `${c}/${id}: potinho`);
    }
    for (const f of usados) {
      const p = path.join(ROOT, 'public', MAPA.base, f);
      assert.ok(fs.existsSync(p), 'falta ' + f);
      const b = fs.readFileSync(p);
      assert.ok(b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP', f + ' não é WebP');
      assert.ok(b.length <= LIMITE, f + ' maior que 60 KB');
    }
    for (const f of fs.readdirSync(path.join(ROOT, 'public/images/acai'))) assert.ok(usados.has('acai/' + f), 'órfão: acai/' + f);
  });

  await t('catálogo: todo complemento do açaí tem etapa, desenho e potinho; Nutella em 1º', () => {
    assert.ok(nomes.length >= 10);
    assert.equal(nomes[0], 'Nutella', 'Nutella é a 1ª opção (pedido do dono)');
    for (const n of nomes) {
      const c = A.classifyItem(n);
      assert.notEqual(c, 'outros', n);
      assert.ok(A.idDe(c, n), 'sem desenho: ' + n);
      assert.ok(A.fotoDe(c, n), 'sem potinho: ' + n);
    }
    assert.equal(A.idDe('meio', 'Ovomaltine em pó'), 'ovomaltinePo');
    assert.equal(A.idDe('topping', 'Creme de Ovomaltine'), 'ovomaltine');
    // v10 (pedido da Gigi): leite condensado, leite em pó e Ovomaltine em pó vão no meio do açaí, não por cima
    for (const n of ['Leite em Pó', 'Leite Condensado', 'Ovomaltine em pó']) assert.equal(A.classifyItem(n), 'meio', n);
    assert.equal(A.classifyItem('Creme de Ovomaltine'), 'topping');
    assert.equal(A.classifyItem('Nutella'), 'topping');
    assert.equal(A.classifyItem('Confetes (tipo M&M)'), 'recheio');
    assert.equal(A.classifyItem('Kiwi'), 'outros');
  });

  await t('etapas: um grupo só no servidor, dividido na tela com o mesmo limite total', () => {
    const opts = nomes.map((n, i) => ({ id: 100 + i, name: n }));
    const g = A.dividir([{ id: 5, label: 'Escolha seus complementos', min: 0, max: 3, opts }]);
    assert.deepEqual(g.map(x => x.label), ['Escolha as coberturas', 'Escolha as frutas', 'Escolha os crocantes', 'Escolha o que vai no meio do açaí'], 'etapa da Nutella primeiro (ordem do painel)');
    assert.equal(g[0].opts[0].name, 'Nutella');
    assert.ok(g.every(x => x.pool === g[0].pool && x.pool.max === 3 && x.min === 0 && x.id < 0));
    assert.equal(new Set(g.map(x => x.id)).size, 4);
    assert.equal(g.reduce((n, x) => n + x.opts.length, 0), opts.length, 'nenhum item some');
    assert.equal(g.find(x => /frutas/.test(x.label)).max, 2, 'etapa com menos itens que o total: máximo = itens livres');
    // pausado não conta como livre
    const pausado = A.dividir([{ id: 6, min: 0, max: 5, opts: opts.map(o => /Banana|Uva/.test(o.name) ? { ...o, unavailable: true } : o) }]);
    assert.equal(pausado.find(x => /frutas/.test(x.label)).max, 0);
    // grupo obrigatório ou de uma camada só fica como está
    const obrig = { id: 7, min: 1, max: 2, opts };
    assert.deepEqual(A.dividir([obrig]), [obrig]);
    const so = { id: 8, min: 0, max: 2, opts: opts.filter(o => /Banana|Uva/.test(o.name)) };
    assert.deepEqual(A.dividir([so]), [so]);
    // ordem do painel manda: fruta em 1º abre em Frutas
    const f1 = A.dividir([{ id: 9, min: 0, max: 3, opts: [opts[1], ...opts.filter((o, i) => i !== 1)] }]);
    assert.equal(f1[0].label, 'Escolha as frutas');
  });

  await t('adaptador: elegível só no açaí com grupo; estado do motor com a base de açaí', () => {
    const comps = nomes.map((n, i) => ({ id: 100 + i, name: n, kind: 'additional', groupId: 5 }));
    const p = { name: 'Açaí 500ml - Monte seu copo', groups: [{ id: 5, label: 'Escolha seus complementos' }], complements: comps };
    assert.equal(A.eligible(p), true);
    assert.equal(A.eligible({ name: 'Açaí Trufado 300ml - Brigadeiro de Ninho', groups: [] }), false);
    assert.equal(A.eligible({ name: 'Monte seu copo', groups: [{ id: 1, label: 'Escolha o brigadeiro' }] }), false, 'o copo continua com o copo');
    assert.equal(A.tamanhoDe('Açaí 300ml - Monte Seu Copo'), '300');
    assert.equal(A.tamanhoDe('Açaí 500ml - Monte seu copo'), '500');
    const id = n => comps.find(c => c.name === n).id;
    const sel = { extras: { [id('Granola')]: 1, [id('Banana')]: 1, [id('Nutella')]: 1 } };
    const e = A.estadoDe(p, sel, { [id('Nutella')]: 1, [id('Banana')]: 2, [id('Granola')]: 3 });
    assert.deepEqual(e, { tamanho: '500', brigadeiro: ['acai'], meio: [], recheio: ['granola'], fruta: ['banana'], topping: ['nutella'] });
    assert.deepEqual(A.estadoDe(p, { extras: {} }).brigadeiro, ['acai'], 'sem nada: só o açaí');
  });

  await t('motor do copo com o mapa do açaí: base roxa, peças no topo sem cobertura, várias coberturas', () => {
    const m = V2._montar(MAPA, { tamanho: '300', brigadeiro: ['acai'], recheio: ['granola'], fruta: ['banana'] });
    assert.deepEqual(m.faixas.map(f => f.chave), ['brig:acai', 'rech:granola', 'fruta:banana', 'brig:acai#2', 'rech:granola#2', 'fruta:banana#2']);
    assert.equal(m.topo.caldas.length, 0, 'sem cobertura: as frutas ficam à mostra no topo');
    assert.ok(m.faixas[m.faixas.length - 1].pecasSup.length > 0);
    const so = V2._montar(MAPA, { tamanho: '300', brigadeiro: ['acai'] });
    assert.deepEqual(so.topo.caldas.map(c => c.id), ['brig-acai'], 'só açaí: montinho de açaí');
    const duas = V2._montar(MAPA, { tamanho: '500', brigadeiro: ['acai'], topping: ['nutella', 'ovomaltine'] });
    assert.deepEqual(duas.topo.caldas.map(c => c.id), ['nutella', 'ovomaltine']);
    // v10: meio = faixas finas entre o açaí, nunca no topo nem como calda
    const meio = V2._montar(MAPA, { tamanho: '300', brigadeiro: ['acai'], meio: ['leiteCondensado', 'leiteEmPo'] });
    assert.deepEqual(meio.faixas.map(f => f.chave), ['brig:acai', 'meio:leiteCondensado', 'meio:leiteEmPo', 'brig:acai#2']);
    assert.deepEqual(meio.topo.caldas.map(c => c.id), ['brig-acai'], 'topo continua açaí');
    const meioPecas = V2._montar(MAPA, { tamanho: '500', brigadeiro: ['acai'], meio: ['ovomaltinePo'], fruta: ['banana'], topping: ['nutella'] });
    assert.deepEqual(meioPecas.faixas.map(f => f.chave), ['brig:acai', 'fruta:banana', 'meio:ovomaltinePo', 'brig:acai#2', 'fruta:banana#2']);
    assert.deepEqual(meioPecas.topo.caldas.map(c => c.id), ['nutella']);
    assert.ok(V2._montar(MAPA, { tamanho: '500', brigadeiro: ['acai'] }).cp.altura > so.cp.altura, '500 maior que 300');
    // o copo não muda: sem topping, o brigadeiro de cima fecha o copo
    const copo = V2._montar(COPO, { tamanho: '500', brigadeiro: ['chocolate'], fruta: ['morango'] });
    assert.deepEqual(copo.topo.caldas.map(c => c.id), ['brig-chocolate']);
  });

  await t('CSP: módulos do açaí sem innerHTML/eval/estilo inline', () => {
    const dir = path.join(ROOT, 'public/acai');
    assert.deepEqual(fs.readdirSync(dir).sort(), ['acai-assets-map.js', 'acai-modal.js']);
    const js = fs.readdirSync(dir).map(f => semComentarios(fs.readFileSync(path.join(dir, f), 'utf8'))).join('\n');
    assert.equal(js.match(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\(\s*'style'|\.style\./), null);
  });

  await t('loja: index.html carrega o açaí depois do copo e antes do app.js; app.js liga a bancada no açaí', () => {
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    const pos = s => html.indexOf(s);
    const a = pos('src="/copo/copo-modal.js"'), b = pos('src="/acai/acai-assets-map.js"'), c = pos('src="/acai/acai-modal.js"'), d = pos('src="/app.js"');
    assert.ok(a > 0 && a < b && b < c && c < d, 'ordem');
    const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
    assert.match(app, /const comAcai = !comCopo && !!\(window\.AcaiModal && AcaiModal\.eligible\(activeProduct\)\);/);
    assert.match(app, /if \(comAcai\) pmGroups = AcaiModal\.dividir\(pmGroups\);/);
    assert.match(app, /copoVivo = AcaiModal\.mount\(copoHost, activeProduct, \{ aoFalhar: semCopo \}\)/);
    assert.match(app, /g\.pool && pmPoolCount\(g\.pool\) >= g\.pool\.max\) \{ e\.preventDefault\(\); return; \}/, 'limite total do grupo no clique');
    const total = app.slice(app.indexOf('function pmTotalCents'), app.indexOf('function updatePmTotal'));
    assert.doesNotMatch(total, /acai|Acai|pool/, 'o desenho e as etapas não entram no preço');
  });

  await t('migração da Nutella em 1º: existe, idempotente e com --simular', () => {
    const f = path.join(__dirname, 'migracoes', 'migrate-2026-12-10-v9-acai-nutella-primeiro.js');
    const s = fs.readFileSync(f, 'utf8');
    assert.match(s, /--simular/);
    assert.match(s, /já está com a Nutella em 1º/);
  });

  console.log(`\n${pass} ok, ${fail} falha(s)`);
  process.exit(fail ? 1 : 0);
})();
