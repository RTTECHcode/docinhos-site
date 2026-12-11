/* Copo ao vivo v2 no modal do "Monte seu copo": liga o app.js ao motor (copo-v2.js) e ao mapa (copo-assets-map.js).
 *
 * Só desenho. Preço e validação continuam no servidor; nada aqui calcula preço nem bloqueia o pedido.
 * Se o canvas falhar (navegador antigo, erro no desenho), mount() devolve null ou a instância some sozinha e chama
 * aoFalhar(): o app.js mostra de novo a foto do produto e o "Monte seu copo" segue igual (V8).
 *
 * Arquivos, nesta ordem no index.html (antes do app.js): /copo/copo-assets-map.js, /copo/copo-v2.js, /copo/copo-modal.js.
 *
 * API (global CopoModal; no Node, module.exports, para os testes):
 *   CopoModal.eligible(product)                  -> true se o produto tem grupo de brigadeiro
 *   CopoModal.sortGroups(groups, labelOf?)       -> etapas na ordem das camadas (brigadeiro, recheio, fruta, ..., topping)
 *   CopoModal.classifyGroup(label), classifyItem(nome, rotuloDoGrupo), stripPrefix(nome), rotulo(nome) (só exibição)
 *   CopoModal.idDe(camada, nome)                 -> chave do ingrediente no mapa (ou null)
 *   CopoModal.tamanhoDe(nomeDoTamanho)           -> '250' | '300' | '500' (o mais perto pelos ml)
 *   CopoModal.estadoDe(product, sel, ordem?)     -> estado do motor { tamanho, brigadeiro: [], recheio: [], fruta: [], topping: [] }
 *   CopoModal.fotoDe(camada, nome)               -> { src } do potinho da opção (ou null)
 *   CopoModal.tituloCurto(rotuloDoGrupo)         -> "Escolha o brigadeiro" -> "Brigadeiro" (só exibição)
 *   CopoModal.precarregar(product, continuar?)   -> Promise (imagens das opções do produto, uma por vez, ocioso)
 *   CopoModal.mount(container, product, { aoFalhar }) -> { update(sel), destroy(), celebrar() } | null
 *     celebrar(): momento "uau" quando as etapas obrigatórias ficam completas (no-op até o motor ter celebrar())
 *   CopoModal.montarCom(container, product, op, cfg) -> o mesmo desenho com outro mapa (v9: Monte seu açaí)
 */
(function (root) {
  'use strict';
  var MAPA = root.COPO_V2_ASSETS || (typeof require === 'function' ? require('./copo-assets-map.js').COPO_V2_ASSETS : null);

  var LAYER_ORDER = ['copo', 'brigadeiro', 'recheio', 'fruta', 'complemento', 'topping'];

  function normalize(s) {
    var t = String(s == null ? '' : s);
    if (t.normalize) t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return t.toLowerCase().replace(/&/g, ' e ').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  // Grupo -> camada. Ordem dos testes importa: "Recheio de brigadeiro" é recheio; "Cobertura" é topping.
  var REGRAS_GRUPO = [
    ['topping', /\b(topping|toppings|cobertura|coberturas|calda|caldas|finalizacao)\b/],
    ['fruta', /\b(fruta|frutas)\b/],
    ['recheio', /\b(recheio|recheios|creme|cremes|mousse|ganache)\b/],
    ['brigadeiro', /\b(brigadeiro|brigadeiros)\b/],
    ['complemento', /\b(complemento|complementos|adicional|adicionais|extra|extras|crocante|crocantes|acompanhamento|acompanhamentos)\b/],
    ['copo', /\b(tamanho|tamanhos|copo|copos)\b/]
  ];
  function classifyGroup(label) {
    var n = normalize(label);
    if (!n) return null;
    for (var i = 0; i < REGRAS_GRUPO.length; i++) if (REGRAS_GRUPO[i][1].test(n)) return REGRAS_GRUPO[i][0];
    return null;
  }
  var PREFIXOS = [
    ['fruta', /^fruta\b/], ['topping', /^(topping|cobertura|calda)\b/], ['recheio', /^recheio\b/],
    ['brigadeiro', /^brigadeiro\b/], ['complemento', /^complemento\b/]
  ];
  function classifyItem(name, groupLabel) {
    var g = classifyGroup(groupLabel);
    if (g && g !== 'copo') return g;
    var n = normalize(name);
    for (var i = 0; i < PREFIXOS.length; i++) if (PREFIXOS[i][1].test(n)) return PREFIXOS[i][0];
    return 'complemento';
  }
  function stripPrefix(name) {
    return String(name == null ? '' : name).replace(/^\s*(fruta|topping|complemento)\s*[-–:]\s*/i, '')
      .replace(/^\s*(brigadeiro|recheio)\s+de\s+/i, '').trim();
  }
  // Só exibição (v8 R2-09): tira o prefixo do nome cadastrado ("Recheio de Bis" -> "Bis", "Topping - Nutella" -> "Nutella").
  // O nome cadastrado e o pedido não mudam. Sem sobrar nada, devolve o nome inteiro.
  function rotulo(name) {
    var o = String(name == null ? '' : name).trim();
    var t = o.replace(/^(fruta|topping|toppings|cobertura|calda|complemento)\s*[-–:]\s*/i, '')
      .replace(/^(brigadeiro|recheio|topping|cobertura|calda)\s+(de|do|da)\s+/i, '').trim();
    if (!t) return o;
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  // Ordena grupos (estável) pela ordem das camadas; grupo não reconhecido fica junto dos complementos.
  function sortGroups(groups, labelOf) {
    labelOf = labelOf || function (g) { return g && g.label; };
    var idx = function (g) {
      var i = LAYER_ORDER.indexOf(classifyGroup(labelOf(g)) || 'complemento');
      return i < 0 ? LAYER_ORDER.indexOf('complemento') : i;
    };
    return (groups || []).map(function (g, i) { return { g: g, i: i, k: idx(g) }; })
      .sort(function (a, b) { return a.k - b.k || a.i - b.i; }).map(function (x) { return x.g; });
  }

  // Nome do item -> chave no mapa: a chave (palavra inteira, plural simples) mais longa que aparece no nome vence.
  function idDe(camada, nome) {
    var grupo = MAPA && MAPA[camada];
    if (!grupo) return null;
    var n = ' ' + normalize(stripPrefix(nome)) + ' ', melhor = null, tam = 0;
    Object.keys(grupo).forEach(function (k) {
      (grupo[k].chaves || []).forEach(function (ch) {
        var c = normalize(ch);
        if (!c || c.length <= tam) return;
        if (n.indexOf(' ' + c + ' ') >= 0 || n.indexOf(' ' + c + 's ') >= 0) { melhor = k; tam = c.length; }
      });
    });
    return melhor;
  }
  function tamanhoDe(sizeName) {
    var copos = MAPA ? Object.keys(MAPA.copo) : [];
    var n = normalize(sizeName).replace(/(\d) (\d)/g, '$1.$2');
    var m = n.match(/(\d+(?:\.\d+)?) ?(ml|l|litro|litros)\b/);
    if (!m || !copos.length) return copos.indexOf('300') >= 0 ? '300' : copos[0] || null;
    var ml = parseFloat(m[1]) * (m[2] === 'ml' ? 1 : 1000);
    return copos.reduce(function (a, b) { return Math.abs(Number(b) - ml) < Math.abs(Number(a) - ml) ? b : a; });
  }
  function eligible(product) {
    return !!(product && (product.groups || []).some(function (g) { return classifyGroup(g.label) === 'brigadeiro'; }));
  }
  function rotulos(product) {
    var r = {};
    ((product && product.groups) || []).forEach(function (g) { r[Number(g.id)] = g.label; });
    return r;
  }
  // Estado do motor a partir da escolha do app.js. ordem: { idComplemento: n } (ordem de escolha; menor = embaixo).
  function estadoDe(product, sel, ordem) {
    var comps = (product && product.complements) || [], labels = rotulos(product), extras = (sel && sel.extras) || {};
    var e = { tamanho: tamanhoDe(sel && sel.size ? sel.size.name : null), brigadeiro: [], recheio: [], fruta: [], topping: [] };
    var ids = Object.keys(extras).filter(function (id) { return extras[id]; }).map(Number);
    ids.sort(function (a, b) { return ((ordem && ordem[a]) || 0) - ((ordem && ordem[b]) || 0) || a - b; });
    ids.forEach(function (id) {
      var c = comps.find(function (x) { return x.id === id; }); if (!c) return;
      var camada = classifyItem(c.name, c.groupId != null ? labels[Number(c.groupId)] : '');
      if (!e[camada]) return;
      var k = idDe(camada, c.name);
      if (k && e[camada].indexOf(k) < 0) e[camada].push(k);
    });
    return e;
  }
  // Só exibição: título curto da etapa na bancada (colunas estreitas). Sem sobrar nada, devolve o rótulo inteiro.
  function tituloCurto(label) {
    var o = String(label == null ? '' : label).trim();
    var t = o.replace(/^escolha\s+(?:(?:os|as|o|a|seus|suas|seu|sua)\s+)?/i, '');
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : o;
  }
  // Potinho da opção na bancada (scripts/copo-arte/potes.js).
  function fotoDe(camada, nome) {
    var id = idDe(camada, nome), d = id && MAPA[camada][id];
    if (!d) return null;
    return d.pote ? { src: MAPA.base + d.pote } : null;
  }

  function itensDoProduto(product) {
    var labels = rotulos(product), out = [];
    ((product && product.complements) || []).forEach(function (c) {
      if (!c || c.kind === 'size' || c.unavailable) return;
      var camada = classifyItem(c.name, c.groupId != null ? labels[Number(c.groupId)] : '');
      var id = idDe(camada, c.name);
      if (id) out.push({ camada: camada, id: id });
    });
    return out;
  }
  function precarregar(product, continuar) {
    if (!root.CopoV2 || !MAPA) return Promise.resolve(0);
    return root.CopoV2.precarregar(MAPA, itensDoProduto(product), continuar);
  }

  function suportado() {
    try {
      var c = document.createElement('canvas');
      return !!(root.CopoV2 && MAPA && c.getContext && c.getContext('2d') && c.toBlob && window.Promise);
    } catch (e) { return false; }
  }
  function el(tag, cls, txt) { var d = document.createElement(tag); if (cls) d.className = cls; if (txt) d.textContent = txt; return d; }

  // cfg (v9): o mesmo desenho serve ao Monte seu açaí (public/acai/acai-modal.js), com outro mapa e outro estado.
  // Sem cfg, é o copo: mapa do copo, estadoDe deste arquivo, textos e evento do funil de sempre.
  var CFG_COPO = { mapa: null, estadoDe: function (p, s, o) { return estadoDe(p, s, o); }, vazio: 'Seu copo, ainda vazio.', aria: 'Desenho do seu copo', evento: 'copo_abriu',
    precarregar: function (p, c) { return precarregar(p, c); } };
  function Instancia(container, product, op, cfg) {
    cfg = cfg || CFG_COPO;
    var vivo = true, primeira = true, ordem = {}, seq = 0, ro = null, rt = 0;
    var raiz = el('div', 'cp');
    var palco = el('div', 'cp-palco');
    var cv = el('canvas', 'cp-canvas');
    var desc = el('p', 'sr-only', cfg.vazio);
    desc.id = 'cp-desc';
    desc.setAttribute('aria-live', 'polite');
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', cfg.aria);
    cv.setAttribute('aria-describedby', 'cp-desc');
    palco.appendChild(cv);
    raiz.appendChild(palco); raiz.appendChild(desc);
    container.appendChild(raiz);
    if (root.Funil && cfg.evento) root.Funil.evento(cfg.evento); // v8 R7: medição anônima

    var copo;
    try { copo = root.CopoV2.criar(cv, { mapa: cfg.mapa || MAPA }); } catch (e) { raiz.remove(); throw e; }

    function falhou() {
      if (!vivo) return;
      destroy();
      if (op && op.aoFalhar) try { op.aoFalhar(); } catch (e) { /* nada */ }
    }
    function update(sel) {
      if (!vivo) return;
      try {
        Object.keys((sel && sel.extras) || {}).forEach(function (id) { if (!ordem[id]) ordem[id] = ++seq; });
        Object.keys(ordem).forEach(function (id) { if (!sel.extras[id]) delete ordem[id]; });
        var animar = !primeira;
        primeira = false;
        copo.definir(cfg.estadoDe(product, sel, ordem), { animar: animar }).then(function () {
          if (!vivo) return;
          var t = copo.descricao();
          if (desc.textContent !== t) desc.textContent = t;
        }).catch(falhou);
      } catch (e) { falhou(); }
    }
    // O tamanho do canvas acompanha o lugar dele (celular x computador, girar a tela).
    if (root.ResizeObserver) {
      ro = new ResizeObserver(function () {
        if (rt) return;
        rt = requestAnimationFrame(function () { rt = 0; if (vivo) try { copo.redimensionar(); } catch (e) { falhou(); } });
      });
      ro.observe(palco);
    }
    // Pré-carrega as outras opções do produto (uma por vez, ocioso) depois da abertura do modal.
    setTimeout(function () { if (vivo) cfg.precarregar(product, function () { return vivo; }); }, 400);

    function destroy() {
      if (!vivo) return;
      vivo = false;
      if (ro) ro.disconnect();
      if (rt) cancelAnimationFrame(rt);
      try { copo.destruir(); } catch (e) { /* nada */ }
      if (raiz.parentNode) raiz.parentNode.removeChild(raiz);
    }
    return {
      update: update, destroy: destroy, _copo: copo,
      celebrar: function () { if (vivo && copo && typeof copo.celebrar === 'function') try { copo.celebrar(); } catch (e) { /* só enfeite */ } }
    };
  }

  var api = {
    LAYER_ORDER: LAYER_ORDER, normalize: normalize, classifyGroup: classifyGroup, classifyItem: classifyItem,
    stripPrefix: stripPrefix, rotulo: rotulo, tituloCurto: tituloCurto, sortGroups: sortGroups, idDe: idDe, tamanhoDe: tamanhoDe, eligible: eligible,
    estadoDe: estadoDe, fotoDe: fotoDe, precarregar: precarregar,
    // v9: desenho ao vivo com outro mapa (Monte seu açaí). cfg = { mapa, estadoDe(product, sel, ordem), precarregar(product, continuar),
    // vazio, aria, evento }. Mesmas garantias do mount: null se o navegador não suporta; aoFalhar() se quebrar depois.
    montarCom: function (container, product, op, cfg) {
      try {
        if (!container || !suportado() || !cfg || !cfg.mapa) return null;
        return Instancia(container, product, op, cfg);
      } catch (e) { return null; }
    },
    mount: function (container, product, op) {
      try {
        if (!container || !suportado() || !eligible(product)) return null;
        return Instancia(container, product, op);
      } catch (e) { return null; }
    }
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CopoModal = api;
})(typeof window !== 'undefined' ? window : this);
