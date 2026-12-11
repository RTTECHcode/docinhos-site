// Testes sem banco do "Copo ao vivo v2": mapa de imagens, adaptador do modal (copo-modal.js), camadas do motor
// (copo-v2.js) e a ligação com a loja (index.html, app.js). Substitui o test-v5-copo (preview antigo em SVG).
// node scripts/test-copo-v2.js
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
const MAPA = require('../public/copo/copo-assets-map.js').COPO_V2_ASSETS;
const M = require('../public/copo/copo-modal.js');
const V2 = require('../public/copo/copo-v2.js').CopoV2;
const catalog = require('./catalog.js');
const IMG = path.join(ROOT, 'public', MAPA.base);
const LIMITE = 60 * 1024; // cada imagem do copo: WebP de até 60 KB

function arquivosDoMapa() {
  const out = new Set();
  for (const camada of MAPA.camadas) {
    for (const d of Object.values(MAPA[camada])) {
      for (const k of ['lado', 'cima', 'tapete', 'escorre', 'pote']) if (d[k]) out.add(d[k]);
      if (d.pecas) out.add(d.pecas.src);
    }
  }
  return out;
}
function semComentarios(js) { return js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); }

(async () => {
  await t('mapa: camadas, base e copos 250/300/500', () => {
    assert.deepEqual(MAPA.camadas, ['brigadeiro', 'recheio', 'fruta', 'topping']);
    assert.equal(MAPA.base, '/images/copo-v2/');
    assert.deepEqual(Object.keys(MAPA.copo).sort(), ['250', '300', '500']);
    for (const camada of MAPA.camadas) {
      for (const [id, d] of Object.entries(MAPA[camada])) {
        assert.ok(d.nome && Array.isArray(d.chaves) && d.chaves.length, `${camada}/${id}: nome e chaves`);
        assert.match(d.cor, /^#[0-9a-f]{6}$/i, `${camada}/${id}: cor`);
        if (d.pecas) assert.ok(d.pecas.cols > 0 && d.pecas.rows > 0, `${camada}/${id}: grade da folha`);
        for (const e of [d, d.comOutros || {}]) {
          if (e.pose) assert.ok(['apoiado', 'espetado', 'enfiado'].includes(e.pose), `${camada}/${id}: pose`);
          if (e.celulas) assert.ok(e.celulas.every(c => Number.isInteger(c) && c >= 0 && c < d.pecas.cols * d.pecas.rows), `${camada}/${id}: células da folha`);
        }
      }
    }
  });

  await t('imagens: todo arquivo do mapa existe, é WebP e tem até 60 KB; nada sobrando na pasta', () => {
    const usados = arquivosDoMapa();
    assert.ok(usados.size >= 25, 'poucos arquivos no mapa: ' + usados.size); // v7: recheio e fruta sem tapete (só folhas de peças)
    for (const f of usados) {
      const p = path.join(IMG, f);
      assert.ok(fs.existsSync(p), 'falta ' + f);
      const buf = fs.readFileSync(p);
      assert.equal(buf.slice(0, 4).toString(), 'RIFF', f + ' não é WebP');
      assert.equal(buf.slice(8, 12).toString(), 'WEBP', f + ' não é WebP');
      assert.ok(buf.length <= LIMITE, `${f}: ${Math.round(buf.length / 1024)} KB (máx. 60)`);
    }
    const naPasta = fs.readdirSync(IMG);
    for (const f of naPasta) assert.ok(usados.has(f), 'órfão (não está no mapa): ' + f);
    assert.ok(!naPasta.some(f => /-referencia\b/.test(f)), 'foto de referência não vai para o site');
  });

  await t('classifyGroup / classifyItem / sortGroups: rótulos reais e variações', () => {
    const casos = {
      'Escolha o brigadeiro': 'brigadeiro', 'Escolha sua fruta': 'fruta', 'Escolha o recheio': 'recheio',
      'Escolha o topping': 'topping', 'Escolha seus complementos': 'complemento', 'Escolha o tamanho': 'copo',
      'BRIGADEIROS': 'brigadeiro', 'Frutas': 'fruta', 'Recheios': 'recheio', 'Coberturas': 'topping', 'Calda': 'topping'
    };
    for (const [label, esperado] of Object.entries(casos)) assert.equal(M.classifyGroup(label), esperado, label);
    for (const x of ['', null, undefined, 'Bebidas']) assert.equal(M.classifyGroup(x), null, String(x));
    assert.equal(M.classifyItem('Fruta - Uva', ''), 'fruta');
    assert.equal(M.classifyItem('Topping - Nutella', null), 'topping');
    assert.equal(M.classifyItem('Nutella', 'Escolha o topping'), 'topping', 'o grupo manda');
    const g = l => ({ label: l });
    const ordem = M.sortGroups([g('Escolha o brigadeiro'), g('Escolha sua fruta'), g('Escolha o recheio'), g('Escolha o topping'), g('Outra coisa')]).map(x => x.label);
    assert.deepEqual(ordem, ['Escolha o brigadeiro', 'Escolha o recheio', 'Escolha sua fruta', 'Outra coisa', 'Escolha o topping']);
    assert.deepEqual(M.sortGroups(null), []);
  });

  await t('catálogo real: todo item do "Monte seu copo" acha sua imagem (idDe) e tem miniatura (fotoDe)', () => {
    const grupos = catalog.productGroups.filter(gr => /Monte/.test(gr[0]) && /copo/i.test(gr[0]) && gr[1] !== 'complementos');
    assert.ok(grupos.length >= 4);
    const rotulo = Object.fromEntries(grupos.map(gr => [gr[1], gr[2]]));
    const itens = catalog.productComplements.filter(c => c[0] === grupos[0][0] && c[3]);
    assert.ok(itens.length >= 15);
    for (const [, nome, , chave] of itens) {
      const camada = M.classifyItem(nome, rotulo[chave]);
      assert.equal(camada, chave, nome);
      assert.ok(M.idDe(camada, nome), 'sem imagem: ' + nome);
      const foto = M.fotoDe(camada, nome);
      assert.ok(foto && foto.src.startsWith(MAPA.base), 'sem miniatura: ' + nome);
    }
    assert.equal(M.idDe('topping', 'Topping - Kinder Bueno'), 'kinderBueno');
    assert.equal(M.idDe('brigadeiro', 'Brigadeiro de Kinder'), 'kinder', 'a chave mais longa vence só quando casa');
    assert.equal(M.idDe('topping', 'Topping - Tubes de Avelã'), 'tubesAvela');
    assert.equal(M.idDe('recheio', 'Recheio de Biscoito'), null, '"Biscoito" não vira "Bis"');
  });

  await t('R0-05: brigadeiro redondinho (tradicional e Ninho) no grupo de toppings vira peça do topo, sem colidir', () => {
    for (const [nome, id] of [['Brigadeiro redondinho tradicional', 'redondinhoTradicional'], ['Brigadeiro redondinho Ninho', 'redondinhoNinho']]) {
      assert.equal(M.classifyItem(nome, 'Escolha o topping'), 'topping', nome);
      assert.equal(M.classifyItem(nome, 'Toppings'), 'topping', nome);
      assert.equal(M.idDe('topping', nome), id, nome);
      const d = MAPA.topping[id];
      assert.equal(d.tipo, 'peca'); assert.ok(d.pecas && fs.existsSync(path.join(IMG, d.pecas.src)), 'folha ' + id);
      const foto = M.fotoDe('topping', nome);
      assert.ok(foto && foto.src.startsWith(MAPA.base), 'miniatura ' + nome);
      // não rouba nome de outras camadas nem de outros toppings
      assert.equal(M.idDe('brigadeiro', 'Brigadeiro de Ninho'), 'ninho');
      assert.equal(M.idDe('topping', 'Topping - Ferrero Rocher'), 'ferrero');
    }
    for (const c of ['brigadeiro', 'recheio', 'fruta', 'copo']) assert.ok(!Object.keys(MAPA[c]).some(k => /redondinho/i.test(k)), 'redondinho só no topping: ' + c);
    const outros = Object.keys(MAPA.topping).filter(k => !/^redondinho/.test(k));
    for (const k of outros) for (const ch of MAPA.topping[k].chaves) assert.ok(!/redondinho/.test(ch), 'chave ' + ch);
    // uma bolinha só, como o Ferrero; com outro topping, uma de cada
    const so = V2._montar(MAPA, { tamanho: '300', brigadeiro: ['ninho'], topping: ['redondinhoTradicional'] });
    const dois = V2._montar(MAPA, { tamanho: '300', brigadeiro: ['ninho'], topping: ['redondinhoTradicional', 'redondinhoNinho'] });
    assert.equal(so.topo.pecas.length, 1);
    assert.equal(dois.topo.pecas.length, 2);
  });

  await t('bancada: toda opção do mapa tem potinho; título curto; seletor e valor lado a lado', () => {
    for (const camada of MAPA.camadas) for (const [id, d] of Object.entries(MAPA[camada])) assert.ok(d.pote, `${camada}/${id}: pote`);
    assert.deepEqual(M.fotoDe('fruta', 'Fruta - Morango'), { src: MAPA.base + 'pote-fruta-morango.webp' });
    assert.equal(M.tituloCurto('Escolha o brigadeiro'), 'Brigadeiro');
    assert.equal(M.tituloCurto('Escolha sua fruta'), 'Fruta');
    assert.equal(M.tituloCurto('Toppings'), 'Toppings');
    assert.equal(M.tituloCurto('Escolha'), 'Escolha', 'sem sobrar nada, mantém o rótulo');
    const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
    assert.match(app, /<span class="chip-linha"><span class="chip-sel" aria-hidden="true"><\/span>\$\{priceTag\(o\)\}<\/span>/);
  });

  await t('tamanhoDe: o copo mais perto pelos ml; sem número usa 300', () => {
    assert.equal(M.tamanhoDe('Copo 250ml'), '250');
    assert.equal(M.tamanhoDe('Copo 300ml'), '300');
    assert.equal(M.tamanhoDe('Copo 500 ml'), '500');
    assert.equal(M.tamanhoDe('Copo 400ml'), '300');
    assert.equal(M.tamanhoDe('Copo 1 L'), '500');
    assert.equal(M.tamanhoDe('Copo grande'), '300');
    assert.equal(M.tamanhoDe(null), '300');
  });

  await t('estadoDe: segue a ordem de escolha e ignora tamanho e item sem imagem', () => {
    const product = {
      groups: [{ id: 1, label: 'Escolha o brigadeiro' }, { id: 2, label: 'Escolha o topping' }],
      complements: [
        { id: 10, kind: 'size', name: 'Copo 500ml' },
        { id: 11, groupId: 1, name: 'Brigadeiro de Chocolate' }, { id: 12, groupId: 1, name: 'Brigadeiro de Ninho' },
        { id: 21, groupId: 2, name: 'Topping - Nutella' }, { id: 22, groupId: 2, name: 'Topping - Coisa Nova' }
      ]
    };
    assert.equal(M.eligible(product), true);
    assert.equal(M.eligible({ groups: [{ id: 1, label: 'Escolha o sabor' }] }), false);
    const sel = { size: product.complements[0], extras: { 12: 1, 11: 1, 21: 1, 22: 1 } };
    const e = M.estadoDe(product, sel, { 12: 1, 11: 2, 21: 3, 22: 4 });
    assert.deepEqual(e, { tamanho: '500', brigadeiro: ['ninho', 'chocolate'], recheio: [], fruta: [], topping: ['nutella'] });
  });

  await t('motor: dois andares de baixo para cima (brigadeiro, recheio com brownie embaixo, frutas numa faixa só) e toppings', () => {
    const m = V2._montar(MAPA, { tamanho: '500', brigadeiro: ['ninho', 'chocolate'], recheio: ['kitkat', 'brownie'], fruta: ['uva', 'morango'], topping: ['nutella', 'kinderBueno'] });
    // cada andar leva os dois brigadeiros; recheios dividem a faixa e as peças apoiam direto na de baixo
    assert.deepEqual(m.faixas.map(f => f.chave), ['brig:ninho', 'brig:chocolate', 'rech:brownie+kitkat', 'fruta:uva+morango', 'brig:ninho#2', 'brig:chocolate#2', 'rech:brownie+kitkat#2', 'fruta:uva+morango#2']);
    assert.deepEqual(m.faixas.map(f => f.andar), [1, 1, 1, 1, 2, 2, 2, 2]);
    assert.deepEqual(m.faixas.map(f => f.fundo.id), ['ninho', 'chocolate', 'chocolate', 'chocolate', 'ninho', 'chocolate', 'chocolate', 'chocolate'], 'atrás das peças, o creme logo abaixo delas');
    const meio = m.faixas[3].top, util = m.faixas[0].bot - m.faixas[7].top;
    assert.ok(Math.abs((m.faixas[0].bot - meio) - util / 2) < 1, 'cada andar com metade da altura útil');
    assert.ok(m.faixas.every(f => f.tipo === 'creme' || !f.itens.some(i => i.def.tapete)), 'recheio e fruta sem tapete');
    assert.ok(!/#2/.test(JSON.stringify(m.faixas.filter(f => f.andar === 1).map(f => f.chave))));
    const est = { tamanho: '300', brigadeiro: ['chocolate'], recheio: ['brownie'], fruta: ['morango'] };
    assert.equal(MAPA.variante, undefined, 'variante B fixada: o mapa não tem mais o campo variante');
    assert.equal(V2._montar(MAPA, est).faixas.length, 6, 'dois andares');
    assert.equal(V2._montar(MAPA, Object.assign({ variante: 'c' }, est)).faixas.length, 6, 'campo variante ignorado');
    assert.equal(V2._montar(MAPA, { tamanho: '300', brigadeiro: ['ninho'] }).faixas.length, 1, 'um brigadeiro só: sem emenda de duas faixas iguais');
    for (let i = 1; i < m.faixas.length; i++) assert.ok(m.faixas[i].bot <= m.faixas[i - 1].top + 0.5, 'faixa ' + i + ' acima da anterior');
    assert.deepEqual(m.toppings.map(x => x.id), ['nutella', 'kinderBueno']);
    assert.ok(m.topo.pecas.length > 0, 'peças no topo');
    const p = V2._montar(MAPA, { tamanho: '250', brigadeiro: ['chocolate'] });
    assert.ok(p.cp.altura < m.cp.altura, '250 ml menor que 500 ml');
    assert.equal(V2._montar(MAPA, { tamanho: '300' }).faixas.length, 0, 'copo vazio');
  });

  await t('motor: topo sem Nutella nem Ovomaltine é fechado pelo brigadeiro de cima, como uma calda (só visual)', () => {
    const est = { tamanho: '500', brigadeiro: ['ninho', 'chocolate'], recheio: ['brownie'], fruta: ['morango'] };
    const m = (tp, e) => V2._montar(MAPA, Object.assign({}, e || est, { topping: tp }));
    const caldas = (tp, e) => m(tp, e).topo.caldas.map(c => c.id);
    assert.deepEqual(caldas([]), ['brig-chocolate'], 'sem topping: brigadeiro do andar de cima');
    assert.deepEqual(caldas(['ferrero']), ['brig-chocolate'], 'topping de peça apoia nele');
    assert.deepEqual(caldas([], { tamanho: '300', brigadeiro: ['ninho'] }), ['brig-ninho'], 'um brigadeiro só');
    assert.deepEqual(caldas(['nutella', 'ferrero']), ['nutella'], 'com calda, vale a calda');
    assert.deepEqual(caldas(['ovomaltine']), ['ovomaltine']);
    assert.deepEqual(caldas(['ferrero'], { tamanho: '500', recheio: ['brownie'], fruta: ['morango'] }), [], 'sem brigadeiro: nada');
    assert.deepEqual(m(['ferrero']).toppings.map(x => x.id), ['ferrero'], 'toppings do pedido não mudam');
  });

  await t('motor: quantidade de peças de cada topping (sozinho e combinado)', () => {
    const pecas = (tp, tam) => V2._montar(MAPA, { tamanho: tam || '500', brigadeiro: ['chocolate'], topping: tp }).topo.pecas;
    const conta = (lista) => lista.reduce((o, p) => { o[p.id] = (o[p.id] || 0) + 1; return o; }, {});
    for (const tam of ['250', '500']) {
      assert.deepEqual(conta(pecas(['ferrero'], tam)), { ferrero: 1 }, 'Ferrero: 1 no meio');
      assert.deepEqual(conta(pecas(['oreo'], tam)), { oreo: 1 }, 'Oreo: 1');
      assert.deepEqual(conta(pecas(['brownie'], tam)), { brownie: 1 }, 'brownie: 1 cubo');
      assert.deepEqual(conta(pecas(['nutella', 'kinderBueno'], tam)), { kinderBueno: 1 }, 'Kinder: um trecho só, com 2 gomos unidos');
      assert.deepEqual(conta(pecas(['tubesMorango'], tam)), { tubesMorango: 2 }, 'tubes sozinho: 2');
      assert.deepEqual(conta(pecas(['nutella', 'tubesAvela'], tam)), { tubesAvela: 2 }, 'tubes com calda continua 2');
      assert.deepEqual(conta(pecas(['ferrero', 'oreo'], tam)), { ferrero: 1, oreo: 1 }, 'Ferrero + Oreo');
      assert.deepEqual(conta(pecas(['kinderBueno', 'brownie'], tam)), { kinderBueno: 1, brownie: 1 }, 'Kinder + brownie: continua um só');
    }
    // tubes com outro topping de peça: continuam 2 inteiros (células 0 a 3), espetados
    const tb = pecas(['nutella', 'tubesMorango', 'ferrero']).filter(p => p.id === 'tubesMorango');
    assert.equal(tb.length, 2);
    for (const p of tb) assert.ok(p.idx <= 3 && p.espetado, 'tubes inteiros');
    for (const p of pecas(['tubesMorango'])) assert.ok(p.idx <= 3 && p.espetado, 'sozinho: tubes inteiros em leque');
    // Ferrero e redondinho: mesmo tamanho visível lado a lado (a bolinha ocupa 0,555 e 0,525 da célula da folha)
    const fr = pecas(['ferrero', 'redondinhoTradicional']), visivel = { ferrero: 0.555, redondinhoTradicional: 0.525 };
    assert.ok(Math.abs(fr[0].s * visivel[fr[0].id] - fr[1].s * visivel[fr[1].id]) < 2, 'Ferrero e redondinho iguais');
    // peça única fica no meio (perto do centro da boca)
    const m = V2._montar(MAPA, { tamanho: '500', brigadeiro: ['chocolate'], topping: ['oreo'] });
    assert.ok(Math.abs(m.topo.pecas[0].x - m.g.cx) < m.topo.rx * 0.1, 'Oreo centralizado');
    // duas peças únicas não ficam uma em cima da outra
    const fo = pecas(['ferrero', 'oreo']);
    assert.ok(Math.hypot(fo[0].x - fo[1].x, fo[0].ys - fo[1].ys) > 40, 'Ferrero e Oreo separados');
  });

  await t('CSP: módulos sem innerHTML/eval/estilo inline', () => {
    const js = ['copo-assets-map.js', 'copo-v2.js', 'copo-modal.js'].map(f => semComentarios(fs.readFileSync(path.join(ROOT, 'public/copo', f), 'utf8'))).join('\n');
    const proibido = js.match(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\(\s*'style'|\.style\./);
    assert.equal(proibido, null, 'uso proibido: ' + (proibido && proibido[0]));
    assert.deepEqual(fs.readdirSync(path.join(ROOT, 'public/copo')).sort(), ['copo-assets-map.js', 'copo-modal.js', 'copo-v2.js'], 'só os 3 módulos em public/copo');
  });

  await t('preview antigo removido (V10): sem SVG, sem copo-ao-vivo, sem protótipo público', () => {
    assert.equal(fs.existsSync(path.join(ROOT, 'public/images/copo')), false, 'public/images/copo');
    for (const f of ['public/copo-preview.html', 'public/copo-preview.js', 'public/copo-v2-proto.html']) assert.equal(fs.existsSync(path.join(ROOT, f)), false, f);
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
    const css = fs.readFileSync(path.join(ROOT, 'public/styles.css'), 'utf8');
    assert.doesNotMatch(html + app, /copo-ao-vivo|copo-mapa|CopoAoVivo|CopoMapa/);
    assert.doesNotMatch(css, /\.cv-|cv-foto-oculta/);
  });

  await t('loja: index.html carrega mapa, motor e adaptador antes do app.js; app.js liga o copo só no "Monte seu copo"', () => {
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    const pos = s => html.indexOf(s);
    const a = pos('src="/copo/copo-assets-map.js"'), b = pos('src="/copo/copo-v2.js"'), c = pos('src="/copo/copo-modal.js"'), d = pos('src="/app.js"');
    assert.ok(a > 0 && a < b && b < c && c < d, 'ordem: mapa, motor, adaptador, app.js');
    const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
    assert.match(app, /const comCopo = !!\(window\.CopoModal && CopoModal\.eligible\(activeProduct\)\);/);
    assert.match(app, /if \(comCopo\) pmGroups = CopoModal\.sortGroups\(pmGroups\);/);
    assert.match(app, /copoVivo = CopoModal\.mount\(copoHost, activeProduct, \{ aoFalhar: semCopo \}\)/);
    assert.match(app, /copoVivo\.update\(sel\)/);
    assert.match(app, /modalHooks\['#product-modal'\]/);
    // o desenho nunca entra no preço nem no carrinho
    const total = app.slice(app.indexOf('function pmTotalCents'), app.indexOf('function updatePmTotal'));
    const carrinho = app.slice(app.indexOf('function addToCart'), app.indexOf('function addToCart') + 1500);
    assert.doesNotMatch(total + carrinho, /copo|Copo/);
    const modal = app.slice(app.indexOf('function openProduct'), app.indexOf('function refreshGroup')).replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(modal, /sem custo|grátis/i, 'sem "sem custo"/"grátis" por item no modal do produto');
  });

  await t('Q3: textos das etapas e "Adicionar" com aria-disabled até cumprir os mínimos', () => {
    const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
    // v9 açaí: a dica saiu do template para pmHintTexto(g), que a troca de tamanho também chama
    assert.match(app, /<p class="hint" data-ghint>\$\{pmHintTexto\(g\)\}<\/p>/, 'linha da dica das etapas');
    const ini = app.indexOf('function pmHintTexto(g)');
    assert.ok(ini > 0, 'função da dica das etapas');
    const dica = new Function(app.slice(ini, app.indexOf('\n}', ini) + 2) + '\nreturn pmHintTexto;')();
    assert.equal(dica({ min: 2, max: 2 }), 'Escolha 2 · obrigatório');
    assert.equal(dica({ min: 1, max: 2 }), 'Escolha 1 ou 2 · obrigatório');
    assert.equal(dica({ min: 1, max: 3 }), 'Escolha de 1 a 3 · obrigatório');
    assert.equal(dica({ min: 0, max: 2 }), 'Até 2 · opcional');
    assert.equal(dica({ min: 0, max: 0 }), 'Nenhuma opção disponível agora · pode seguir sem', 'v9: etapa com tudo pausado');
    // v8 R2-09: rótulo só de exibição (o nome cadastrado não muda)
    assert.equal(M.rotulo('Recheio de Pedaços de Oreo'), 'Pedaços de Oreo');
    assert.equal(M.rotulo('Brigadeiro de Chocolate'), 'Chocolate');
    assert.equal(M.rotulo('Topping - Nutella'), 'Nutella');
    assert.equal(M.rotulo('Fruta - Uva'), 'Uva');
    assert.equal(M.rotulo('Recheio de'), 'Recheio de', 'sem sobrar nada, mantém o nome');
    assert.equal(M.rotulo('Brigadeiro redondinho tradicional'), 'Brigadeiro redondinho tradicional');
    const upd = app.slice(app.indexOf('function updatePmTotal'), app.indexOf("modalHooks['#product-modal']"));
    assert.match(upd, /pmGroups\.some\(g => groupCount\(g\) < g\.min\)/);
    assert.match(upd, /add\.setAttribute\('aria-disabled', String\(falta\)\)/);
    const rg = app.slice(app.indexOf('function refreshGroup'), app.indexOf('function pmTotalCents'));
    assert.match(rg, /updatePmTotal\(\);/, 'refreshGroup atualiza o botão');
    const css = fs.readFileSync(path.join(ROOT, 'public/styles.css'), 'utf8');
    assert.match(css, /#pm-add\[aria-disabled="true"\]/);
  });

  console.log(`\n${pass} ok, ${fail} falha(s)`);
  process.exit(fail ? 1 : 0);
})();
