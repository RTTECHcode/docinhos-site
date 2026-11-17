// Testes sem banco do "Copo ao vivo" (v5 B3): mapeamento, camadas, tamanhos e os SVG em public/images/copo.
// node scripts/test-v5-copo.js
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
const M = require('../public/copo/copo-mapa.js');
const catalog = require('./catalog.js');
const DIR = path.join(ROOT, 'public/images/copo');
// Nomes de marca que não podem aparecer dentro das ilustrações (nem no nome do arquivo).
const MARCAS = /\b(bis|kit ?kat|oreo|nutella|kinder|bueno|ferrero|rocher|ovomaltine|m ?& ?m|m&amp;m|pacoquita|laka|tubes|negresco|nestle|ninho|lacta|garoto|hershey'?s?)\b/i;
const TAGS_OK = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polygon', 'polyline']);

(async () => {
  await t('LAYER_ORDER: copo, brigadeiro, recheio, fruta, complemento, topping', () => {
    assert.deepEqual(M.LAYER_ORDER, ['copo', 'brigadeiro', 'recheio', 'fruta', 'complemento', 'topping']);
  });

  await t('classifyGroup: rótulos reais do catálogo e variações (acento, maiúscula, plural)', () => {
    const casos = {
      'Escolha o brigadeiro': 'brigadeiro', 'Escolha sua fruta': 'fruta', 'Escolha o recheio': 'recheio',
      'Escolha o topping': 'topping', 'Escolha seus complementos': 'complemento', 'Escolha o tamanho': 'copo',
      'BRIGADEIROS': 'brigadeiro', 'Frutas': 'fruta', 'Recheios': 'recheio', 'Coberturas': 'topping', 'Calda': 'topping',
      'Adicionais': 'complemento', 'Recheio de brigadeiro': 'recheio', 'Finalização': 'topping', 'Crocantes': 'complemento'
    };
    for (const [label, esperado] of Object.entries(casos)) assert.equal(M.classifyGroup(label), esperado, label);
    for (const x of ['', null, undefined, 'Escolha', 'Bebidas']) assert.equal(M.classifyGroup(x), null, String(x));
  });

  await t('classifyItem: sem grupo, usa o prefixo do nome; resto é complemento', () => {
    assert.equal(M.classifyItem('Fruta - Uva', ''), 'fruta');
    assert.equal(M.classifyItem('Topping - Nutella', null), 'topping');
    assert.equal(M.classifyItem('Recheio de Bis', undefined), 'recheio');
    assert.equal(M.classifyItem('Brigadeiro de Ninho', 'Grupo X'), 'brigadeiro');
    assert.equal(M.classifyItem('Paçoca', ''), 'complemento');
    assert.equal(M.classifyItem('Nutella', 'Escolha o topping'), 'topping', 'o grupo manda');
  });

  await t('mapeamento por palavra-chave, com e sem acento, maiúscula ou minúscula', () => {
    const casos = [
      ['brigadeiro', 'Brigadeiro de Chocolate', 'brig-chocolate'], ['brigadeiro', 'Brigadeiro de Ninho', 'brig-branco'],
      ['brigadeiro', 'BRIGADEIRO DE NINHO', 'brig-branco'], ['brigadeiro', 'Brigadeiro de Bicho de Pé', 'brig-bicho-de-pe'],
      ['brigadeiro', 'brigadeiro de bicho de pe', 'brig-bicho-de-pe'], ['brigadeiro', 'Brigadeiro tradicional', 'brig-chocolate'],
      ['brigadeiro', 'Brigadeiro de Kinder', 'brig-avela-leite'], ['brigadeiro', 'Brigadeiro de Oreo', 'brig-biscoito'],
      ['recheio', 'Recheio de Brownie', 'brownie-cubo'], ['recheio', 'Recheio de Maracujá', 'creme-maracuja'],
      ['recheio', 'Recheio de maracuja', 'creme-maracuja'], ['recheio', 'Recheio de Nutella', 'creme-avela'],
      ['recheio', 'Recheio de Ninho', 'creme-claro'], ['recheio', 'Recheio de Pedaços de Oreo', 'biscoito-preto-pedaco'],
      ['recheio', 'Recheio de Kitkat', 'wafer-chocolate'], ['recheio', 'Recheio de Bis', 'wafer-mini'],
      ['fruta', 'Fruta - Morango', 'morango-metade'], ['fruta', 'Fruta - Banana', 'banana-rodela'], ['fruta', 'Fruta - Uva', 'uva-metade'],
      ['complemento', 'Paçoca', 'pacoca'], ['complemento', 'pacoca', 'pacoca'], ['complemento', 'Confetes (tipo M&M)', 'confete'],
      ['complemento', 'KitKat', 'wafer-chocolate'], ['complemento', 'Kit Kat', 'wafer-chocolate'], ['complemento', 'Bis', 'wafer-mini'],
      ['complemento', 'Oreo', 'biscoito-preto-pedaco'], ['complemento', 'Ovomaltine em pó', 'flocos-maltados'],
      ['complemento', 'Creme de Ovomaltine', 'creme-maltado'], ['complemento', 'Kinder', 'barra-avela'], ['complemento', 'Granola', 'granola'],
      ['complemento', 'Leite em Pó', 'po-branco'], ['complemento', 'Leite Condensado', 'creme-leite'],
      ['topping', 'Topping - Nutella', 'calda-avela'], ['topping', 'Topping - Creme de Ovomaltine', 'calda-maltada'],
      ['topping', 'Topping - Pedaço de Brownie', 'brownie-fatia'], ['topping', 'Topping - Biscoito Oreo', 'biscoito-preto-inteiro'],
      ['topping', 'Topping - Ferrero Rocher', 'bombom-avela'], ['topping', 'Topping - Tubes de Morango', 'canudo-morango'],
      ['topping', 'Topping - Tubes de Avelã', 'canudo-avela'], ['topping', 'Topping - Tubes de Avela', 'canudo-avela'],
      ['topping', 'Topping - Kinder Bueno', 'barra-avela-topo']
    ];
    for (const [camada, nome, arte] of casos) {
      const r = M.lookup(camada, nome);
      assert.equal(r.arte, arte, `${camada}/${nome}`);
      assert.equal(r.generico, false, nome);
      assert.equal(r.camada, camada);
    }
  });

  await t('palavra inteira: "Biscoito" não vira "Bis"; plural simples casa', () => {
    assert.equal(M.lookup('complemento', 'Biscoito').arte, 'biscoito-preto-pedaco');
    assert.equal(M.lookup('complemento', 'Bisnaguinha').generico, true);
    assert.equal(M.lookup('fruta', 'Morangos picados').arte, 'morango-metade');
  });

  await t('fallback genérico: sem ilustração usa o visual genérico da camada, com cor estável da paleta', () => {
    const casos = { brigadeiro: 'brig-generico', recheio: 'creme-generico', fruta: 'fruta-generica', complemento: 'pedaco-generico', topping: 'calda-generica' };
    for (const [camada, arte] of Object.entries(casos)) {
      const r = M.lookup(camada, 'Item Inventado Xyz');
      assert.equal(r.arte, arte, camada);
      assert.equal(r.generico, true);
      assert.ok(M.PALETA.includes(r.cor), r.cor);
    }
    assert.equal(M.lookup('complemento', 'Castanha').cor, M.lookup('complemento', 'castanha').cor, 'mesma cor para o mesmo nome');
    assert.equal(M.lookup('camada-que-nao-existe', 'Oreo').camada, 'complemento');
    assert.equal(M.lookup('complemento', '').generico, true);
    assert.equal(M.lookup('complemento', null).generico, true);
  });

  await t('catálogo real: todo item do "Monte seu copo" tem ilustração própria e cai na camada do seu grupo', () => {
    const grupos = catalog.productGroups.filter(g => /Monte/.test(g[0]) && /Copo|copo/.test(g[0]) && g[1] !== 'complementos');
    assert.ok(grupos.length >= 4);
    const rotulo = Object.fromEntries(grupos.map(g => [g[1], g[2]]));
    const itens = catalog.productComplements.filter(c => c[0] === grupos[0][0] && c[3]);
    assert.ok(itens.length >= 15);
    for (const [, nome, , chave] of itens) {
      const camada = M.classifyItem(nome, rotulo[chave]);
      assert.equal(camada, chave, nome);
      assert.equal(M.lookup(camada, nome).generico, false, 'sem ilustração: ' + nome);
    }
    const acai = catalog.productComplements.filter(c => c[3] === 'complementos').map(c => c[1]);
    for (const nome of acai) assert.ok(M.lookup('complemento', nome), nome);
  });

  await t('sortGroups: ordem do banco (brigadeiro, fruta, recheio, topping) vira a das camadas; estável; desconhecido junto dos complementos', () => {
    const g = l => ({ label: l });
    const ordem = M.sortGroups([g('Escolha o brigadeiro'), g('Escolha sua fruta'), g('Escolha o recheio'), g('Escolha o topping'), g('Outra coisa'), g('Escolha seus complementos')]).map(x => x.label);
    assert.deepEqual(ordem, ['Escolha o brigadeiro', 'Escolha o recheio', 'Escolha sua fruta', 'Outra coisa', 'Escolha seus complementos', 'Escolha o topping']);
    assert.deepEqual(M.sortGroups([]), []);
    assert.deepEqual(M.sortGroups(null), []);
    const custom = M.sortGroups([{ t: 'Topping' }, { t: 'Fruta' }], x => x.t).map(x => x.t);
    assert.deepEqual(custom, ['Fruta', 'Topping']);
  });

  await t('sizeScale: 300 ml visivelmente menor que 500 ml; interpola pelos ml; sem número usa 0.9', () => {
    const s = n => M.sizeScale(n);
    assert.ok(s('Copo 500ml') - s('Copo 300ml') >= 0.15, '300 x 500');
    assert.ok(s('Copo 250ml') < s('Copo 300ml'));
    assert.ok(s('Copo 400 ml') > s('Copo 300ml') && s('Copo 400 ml') < s('Copo 500ml'), 'interpola');
    assert.equal(s('Copo 500ml'), 1);
    assert.equal(s('Copo grande'), 0.9);
    assert.equal(s(null), 0.9);
    assert.ok(s('Copo 1L') <= 1.08 && s('Copo 50ml') >= 0.6, 'limites');
    assert.equal(M.sizeLabel('Copo 300ml'), '300 ml');
    assert.equal(M.sizeLabel('Copo 1,5 L'), '1,5 L');
    assert.equal(M.sizeLabel('Copo grande'), '');
  });

  await t('stripPrefix: tira "Fruta - ", "Topping - ", "Brigadeiro de ", "Recheio de "', () => {
    assert.equal(M.stripPrefix('Fruta - Morango'), 'Morango');
    assert.equal(M.stripPrefix('Topping - Kinder Bueno'), 'Kinder Bueno');
    assert.equal(M.stripPrefix('Recheio de Pedaços de Oreo'), 'Pedaços de Oreo');
    assert.equal(M.stripPrefix('Brigadeiro de Ninho'), 'Ninho');
    assert.equal(M.stripPrefix('Paçoca'), 'Paçoca');
  });

  const artes = M.allArts();
  await t('todo SVG referenciado existe, é SVG válido, tem o viewBox do seu tipo e só usa elementos permitidos', () => {
    assert.ok(Object.keys(artes).length >= 30);
    for (const [arte, tipo] of Object.entries(artes)) {
      const file = path.join(DIR, arte + '.svg');
      assert.ok(fs.existsSync(file), 'falta ' + file);
      const src = fs.readFileSync(file, 'utf8');
      assert.match(src, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[^"]+">[\s\S]*<\/svg>\s*$/, arte + ' não é SVG');
      assert.equal(src.match(/viewBox="([^"]+)"/)[1], M.VIEWBOX[tipo], arte + ': viewBox do tipo ' + tipo);
      const semComentario = src.replace(/<!--[\s\S]*?-->/g, '');
      // tags bem aninhadas e só da lista permitida
      const pilha = [];
      for (const m of semComentario.matchAll(/<(\/?)([a-zA-Z]+)\b[^>]*?(\/?)>/g)) {
        const [, fecha, tag, auto] = m;
        assert.ok(TAGS_OK.has(tag), `${arte}: <${tag}> não permitido`);
        if (fecha) assert.equal(pilha.pop(), tag, `${arte}: </${tag}> fora de ordem`);
        else if (!auto) pilha.push(tag);
      }
      assert.equal(pilha.length, 0, arte + ': tag sem fechar');
      assert.doesNotMatch(src, /<text|<script|<style|<image|<foreignObject|\sid=|\sstyle=|\son[a-z]+=|url\(|href=/i, arte + ': conteúdo proibido');
    }
  });

  await t('nenhum SVG (nem nome de arquivo) tem texto ou nome de marca', () => {
    const files = fs.readdirSync(DIR);
    for (const f of files) {
      assert.doesNotMatch(f.replace(/-/g, ' '), MARCAS, 'nome de arquivo com marca: ' + f);
      const src = fs.readFileSync(path.join(DIR, f), 'utf8');
      const m = src.match(MARCAS);
      assert.equal(m, null, `${f}: "${m && m[0]}"`);
    }
  });

  await t('sem arquivo órfão em public/images/copo (tudo que está lá é usado pelo mapa)', () => {
    const files = fs.readdirSync(DIR).filter(f => f.endsWith('.svg')).map(f => f.replace(/\.svg$/, ''));
    for (const f of files) assert.ok(artes[f], 'órfão: ' + f);
    assert.deepEqual(fs.readdirSync(DIR).filter(f => !f.endsWith('.svg')), [], 'só .svg na pasta');
  });

  await t('CSP: módulo sem innerHTML/eval/estilo inline; sem demo pública em public/copo', () => {
    const js = ['copo-ao-vivo.js', 'copo-mapa.js'].map(f => fs.readFileSync(path.join(ROOT, 'public/copo', f), 'utf8')).join('\n')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); // sem comentários
    const proibido = js.match(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\(\s*'style'/);
    assert.equal(proibido, null, 'uso proibido: ' + (proibido && proibido[0]));
    assert.deepEqual(fs.readdirSync(path.join(ROOT, 'public/copo')).sort(), ['copo-ao-vivo.css', 'copo-ao-vivo.js', 'copo-mapa.js']);
  });

  await t('loja: index.html carrega o módulo antes do app.js e o app.js liga o copo só no "Monte seu copo"', () => {
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    const pos = s => html.indexOf(s);
    assert.ok(pos('href="/styles.css"') >= 0 && pos('href="/copo/copo-ao-vivo.css"') > pos('href="/styles.css"'), 'CSS do copo depois de styles.css');
    assert.ok(pos('src="/copo/copo-mapa.js"') > 0 && pos('src="/copo/copo-mapa.js"') < pos('src="/copo/copo-ao-vivo.js"'), 'mapa antes do módulo');
    assert.ok(pos('src="/copo/copo-ao-vivo.js"') < pos('src="/app.js"'), 'módulo antes do app.js');
    const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
    assert.match(app, /const comCopo = !!\(window\.CopoAoVivo && CopoAoVivo\.eligible\(activeProduct\)\);/);
    assert.match(app, /if \(comCopo\) pmGroups = CopoAoVivo\.sortGroups\(pmGroups\);/);
    assert.match(app, /copoVivo = CopoAoVivo\.mount\(copoHost, activeProduct\)/);
    assert.match(app, /copoVivo\.update\(CopoAoVivo\.fromSelection\(activeProduct, sel\)\)/);
    assert.match(app, /modalHooks\['#product-modal'\]/);
    // o desenho nunca entra no preço nem no carrinho
    const total = app.slice(app.indexOf('function pmTotalCents'), app.indexOf('function updatePmTotal'));
    const carrinho = app.slice(app.indexOf('function addToCart'), app.indexOf('function addToCart') + 1500);
    assert.doesNotMatch(total + carrinho, /copo|Copo/);
    const modal = app.slice(app.indexOf('function openProduct'), app.indexOf('function refreshGroup')).replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(modal, /sem custo|grátis/i, 'sem "sem custo"/"grátis" por item no modal do produto (v5 B2)');
  });

  await t('CSS: só transform/opacity nas animações e respeita prefers-reduced-motion', () => {
    const css = fs.readFileSync(path.join(ROOT, 'public/copo/copo-ao-vivo.css'), 'utf8');
    for (const kf of css.matchAll(/@keyframes\s+[\w-]+\s*\{([\s\S]*?\})\s*\}/g)) {
      for (const p of kf[1].matchAll(/([a-z-]+)\s*:/g)) assert.ok(['transform', 'opacity'].includes(p[1]), 'keyframe anima ' + p[1]);
    }
    for (const tr of css.matchAll(/transition:\s*([^;]+);/g)) {
      if (tr[1].trim() === 'none') continue;
      for (const parte of tr[1].split(/,(?![^(]*\))/)) assert.match(parte.trim(), /^(transform|opacity)\s/, 'transição de ' + parte);
    }
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none/);
    assert.match(css, /--cv-ok: 1/);
  });

  console.log(`\n${pass} ok, ${fail} falha(s)`);
  process.exit(fail ? 1 : 0);
})();
