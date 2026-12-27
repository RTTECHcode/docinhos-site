/* Monte seu açaí (v9) no modal do produto: mesma bancada e mesmo desenho ao vivo do "Monte seu copo".
 *
 * Só exibição. Preço e validação continuam no servidor, com o grupo único "complementos" do produto (0 a 3 no 300 ml,
 * 0 a 5 no 500 ml). A bancada divide esse grupo em etapas (frutas, crocantes, coberturas) só na tela: cada etapa é um
 * grupo "virtual" que aponta para o mesmo limite total (pool); o pedido manda os mesmos ids de sempre.
 * As etapas seguem a ordem do painel (a etapa do 1º complemento abre primeiro); dentro dela, a ordem do painel também.
 * O desenho usa o motor do copo (public/copo/copo-v2.js) com o mapa do açaí (public/acai/acai-assets-map.js), pelo
 * CopoModal.montarCom. Se o canvas falhar, mount() devolve null e o modal segue com a foto, em lista (como antes).
 *
 * Arquivos, nesta ordem no index.html (depois do /copo/copo-modal.js e antes do app.js): /acai/acai-assets-map.js, /acai/acai-modal.js.
 *
 * API (global AcaiModal; no Node, module.exports, para os testes):
 *   AcaiModal.eligible(product)          -> true para produto de açaí com grupo de escolha (e que não é o Monte seu copo)
 *   AcaiModal.dividir(grupos)            -> grupos do app.js ({ id, label, min, max, opts }) com o grupo opcional dividido em etapas
 *   AcaiModal.classifyItem(nome)         -> 'fruta' | 'recheio' | 'topping' | 'outros' (etapa e camada do desenho)
 *   AcaiModal.idDe(camada, nome), fotoDe(camada, nome), tituloCurto(rotulo), tamanhoDe(nomeComMl)
 *   AcaiModal.estadoDe(product, sel, ordem?) -> estado do motor { tamanho, brigadeiro: ['acai'], recheio, fruta, topping }
 *   AcaiModal.mount(container, product, { aoFalhar }) -> { update(sel), destroy(), celebrar() } | null
 */
(function (root) {
  'use strict';
  var MAPA = root.ACAI_ASSETS || (typeof require === 'function' ? require('./acai-assets-map.js').ACAI_ASSETS : null);
  var CM = root.CopoModal || (typeof require === 'function' ? require('../copo/copo-modal.js') : null);
  var CAMADAS = ['fruta', 'recheio', 'meio', 'topping'];

  function normalize(s) { return CM.normalize(s); }

  // Nome do item -> chave no mapa (a chave mais longa que aparece no nome vence; plural simples). Igual ao copo.
  function idDe(camada, nome) {
    var grupo = MAPA && MAPA[camada];
    if (!grupo) return null;
    var n = ' ' + normalize(CM.stripPrefix(nome)) + ' ', melhor = null, tam = 0;
    Object.keys(grupo).forEach(function (k) {
      (grupo[k].chaves || []).forEach(function (ch) {
        var c = normalize(ch);
        if (!c || c.length <= tam) return;
        if (n.indexOf(' ' + c + ' ') >= 0 || n.indexOf(' ' + c + 's ') >= 0) { melhor = k; tam = c.length; }
      });
    });
    return melhor;
  }
  // Camada do item: onde a chave mais longa casa ("Ovomaltine em pó" é cobertura em pó, não o creme).
  function classifyItem(nome) {
    var melhor = 'outros', tam = 0;
    CAMADAS.forEach(function (c) {
      var id = idDe(c, nome); if (!id) return;
      var n = ' ' + normalize(CM.stripPrefix(nome)) + ' ';
      (MAPA[c][id].chaves || []).forEach(function (ch) {
        var k = normalize(ch);
        if (k.length > tam && (n.indexOf(' ' + k + ' ') >= 0 || n.indexOf(' ' + k + 's ') >= 0)) { melhor = c; tam = k.length; }
      });
    });
    return melhor;
  }
  function fotoDe(camada, nome) {
    var id = idDe(camada, nome), d = id && MAPA[camada][id];
    return d && d.pote ? { src: MAPA.base + d.pote } : null;
  }
  function tamanhoDe(nome) {
    var copos = Object.keys(MAPA.copo), m = normalize(nome || '').match(/(\d+) ?ml\b/);
    if (!m) return copos.indexOf('300') >= 0 ? '300' : copos[0];
    var ml = Number(m[1]);
    return copos.reduce(function (a, b) { return Math.abs(Number(b) - ml) < Math.abs(Number(a) - ml) ? b : a; });
  }
  function eligible(product) {
    if (!product || !MAPA || !CM || CM.eligible(product)) return false;
    return /(^| )acai( |$)/.test(normalize(product.name)) && (product.groups || []).length > 0;
  }

  // Divide cada grupo opcional (mínimo 0) em etapas pela camada dos itens. Grupo com mínimo, ou com itens de uma camada
  // só, fica como está. As etapas de um grupo dividem o mesmo limite (pool.max): o app.js confere o total.
  function dividir(groups) {
    var out = [];
    (groups || []).forEach(function (g) {
      if (!g || g.min > 0 || !g.opts || !g.opts.length) { out.push(g); return; }
      var por = {};
      g.opts.forEach(function (o) { var c = classifyItem(o.name); (por[c] = por[c] || []).push(o); });
      // Ordem das etapas = ordem do painel: a etapa do 1º complemento vem primeiro (v9: Nutella em 1º -> abre em
      // Coberturas). Empate (não acontece: cada item é de uma etapa só) segue a ordem do mapa.
      var pos = function (e) { return g.opts.indexOf(por[e.camada][0]); };
      var etapas = MAPA.etapas.filter(function (e) { return por[e.camada]; })
        .map(function (e, i) { return { e: e, i: i }; })
        .sort(function (a, b) { return pos(a.e) - pos(b.e) || a.i - b.i; }).map(function (x) { return x.e; });
      if (etapas.length < 2) { out.push(g); return; }
      var pool = { id: g.id, label: g.label, max: g.max, grupos: [] };
      etapas.forEach(function (e, k) {
        var opts = por[e.camada], livres = opts.filter(function (o) { return !o.unavailable; }).length;
        var v = { id: -(Math.abs(Number(g.id)) * 10 + k + 1), label: e.label, min: 0, max: Math.min(g.max, livres), opts: opts, pool: pool, camada: e.camada };
        pool.grupos.push(v); out.push(v);
      });
    });
    return out;
  }

  function estadoDe(product, sel, ordem) {
    var comps = (product && product.complements) || [], extras = (sel && sel.extras) || {};
    // v9 açaí único: o tamanho vem do complemento escolhido ("Açaí 500ml"); o nome do produto é só o recurso
    // para os produtos antigos, de um tamanho só ("Açaí 300ml - Monte Seu Copo").
    var nomeTam = (sel && sel.size && sel.size.name) || (product && product.name);
    var e = { tamanho: tamanhoDe(nomeTam), brigadeiro: ['acai'], meio: [], recheio: [], fruta: [], topping: [] };
    var ids = Object.keys(extras).filter(function (id) { return extras[id]; }).map(Number);
    ids.sort(function (a, b) { return ((ordem && ordem[a]) || 0) - ((ordem && ordem[b]) || 0) || a - b; });
    ids.forEach(function (id) {
      var c = comps.find(function (x) { return x.id === id; }); if (!c) return;
      var camada = classifyItem(c.name); if (!e[camada]) return;
      var k = idDe(camada, c.name);
      if (k && e[camada].indexOf(k) < 0) e[camada].push(k);
    });
    return e;
  }
  function precarregar(product, continuar) {
    if (!root.CopoV2) return Promise.resolve(0);
    var itens = [{ camada: 'brigadeiro', id: 'acai' }];
    ((product && product.complements) || []).forEach(function (c) {
      if (!c || c.unavailable) return;
      var camada = classifyItem(c.name), id = camada !== 'outros' && idDe(camada, c.name);
      if (id) itens.push({ camada: camada, id: id });
    });
    return root.CopoV2.precarregar(MAPA, itens, continuar);
  }

  var api = {
    eligible: eligible, dividir: dividir, classifyItem: classifyItem, idDe: idDe, fotoDe: fotoDe, tamanhoDe: tamanhoDe,
    tituloCurto: function (l) { return CM.tituloCurto(l); }, estadoDe: estadoDe, precarregar: precarregar,
    mount: function (container, product, op) {
      if (!CM || !CM.montarCom || !eligible(product)) return null;
      return CM.montarCom(container, product, op, {
        mapa: MAPA, estadoDe: estadoDe, precarregar: precarregar,
        vazio: 'Seu açaí, ainda sem complementos.', aria: 'Desenho do seu açaí', evento: null
      });
    }
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AcaiModal = api;
})(typeof window !== 'undefined' ? window : this);
