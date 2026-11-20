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
 *   CopoModal.classifyGroup(label), classifyItem(nome, rotuloDoGrupo), stripPrefix(nome)
 *   CopoModal.idDe(camada, nome)                 -> chave do ingrediente no mapa (ou null)
 *   CopoModal.tamanhoDe(nomeDoTamanho)           -> '250' | '300' | '500' (o mais perto pelos ml)
 *   CopoModal.estadoDe(product, sel, ordem?)     -> estado do motor { tamanho, brigadeiro: [], recheio: [], fruta: [], topping: [] }
 *   CopoModal.fotoDe(camada, nome)               -> { src, folha } da miniatura da opção (ou null)
 *   CopoModal.precarregar(product, continuar?)   -> Promise (imagens das opções do produto, uma por vez, ocioso)
 *   CopoModal.mount(container, product, { aoFalhar }) -> { update(sel), destroy() } | null
 */
(function (root) {
  'use strict';
  var MAPA = root.COPO_V2_ASSETS || (typeof require === 'function' ? require('./copo-assets-map.js').COPO_V2_ASSETS : null);
  var LOGO = '/images/branding/logo.webp';
  var ARQUIVO = 'meu-copo-docinhos-da-gigi.png';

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
  // Miniatura da opção (V7): textura quadrada (brigadeiro visto de cima, tapete do recheio/fruta, calda) ou 1ª peça da folha.
  function fotoDe(camada, nome) {
    var id = idDe(camada, nome), d = id && MAPA[camada][id];
    if (!d) return null;
    var src = d.cima || d.tapete;
    if (src) return { src: MAPA.base + src, folha: null };
    if (d.pecas) return { src: MAPA.base + d.pecas.src, folha: d.pecas.cols + 'x' + d.pecas.rows };
    return null;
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

  function Instancia(container, product, op) {
    var vivo = true, primeira = true, ordem = {}, seq = 0, ro = null, rt = 0;
    var raiz = el('div', 'cp');
    var palco = el('div', 'cp-palco');
    var cv = el('canvas', 'cp-canvas');
    var desc = el('p', 'sr-only', 'Seu copo, ainda vazio.');
    desc.id = 'cp-desc';
    desc.setAttribute('aria-live', 'polite');
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', 'Desenho do seu copo');
    cv.setAttribute('aria-describedby', 'cp-desc');
    var salvar = el('button', 'cp-salvar', 'Salvar foto do meu copo');
    salvar.type = 'button';
    palco.appendChild(cv);
    raiz.appendChild(palco); raiz.appendChild(salvar); raiz.appendChild(desc);
    container.appendChild(raiz);

    var copo;
    try { copo = root.CopoV2.criar(cv, { mapa: MAPA }); } catch (e) { raiz.remove(); throw e; }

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
        copo.definir(estadoDe(product, sel, ordem), { animar: animar }).then(function () {
          if (!vivo) return;
          var t = copo.descricao();
          if (desc.textContent !== t) desc.textContent = t;
        }).catch(falhou);
      } catch (e) { falhou(); }
    }
    // V9: foto 1080x1350 (formato do feed do Instagram). No celular abre o "Compartilhar" do sistema (dá para salvar
    // nas fotos ou mandar direto); onde não houver, baixa o arquivo.
    function baixar(blob) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = ARQUIVO;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    }
    salvar.addEventListener('click', function () {
      if (!vivo) return;
      salvar.disabled = true;
      copo.foto({ logo: LOGO }).then(function (blob) {
        if (!blob) throw new Error('foto');
        var arq = null;
        try { arq = new File([blob], ARQUIVO, { type: 'image/png' }); } catch (e) { arq = null; }
        var toque = root.matchMedia && root.matchMedia('(pointer: coarse)').matches;
        if (toque && arq && navigator.canShare && navigator.share && navigator.canShare({ files: [arq] })) {
          return navigator.share({ files: [arq], title: 'Meu copo da Docinhos da Gigi' }).catch(function (e) {
            if (!e || e.name !== 'AbortError') baixar(blob); // cancelou: não faz nada
          });
        }
        baixar(blob);
      }).catch(function () { /* sem foto: o copo continua */ }).then(function () { salvar.disabled = false; });
    });
    // O tamanho do canvas acompanha o lugar dele (celular x computador, girar a tela).
    if (root.ResizeObserver) {
      ro = new ResizeObserver(function () {
        if (rt) return;
        rt = requestAnimationFrame(function () { rt = 0; if (vivo) try { copo.redimensionar(); } catch (e) { falhou(); } });
      });
      ro.observe(palco);
    }
    // Pré-carrega as outras opções do produto (uma por vez, ocioso) depois da abertura do modal.
    setTimeout(function () { if (vivo) precarregar(product, function () { return vivo; }); }, 400);

    function destroy() {
      if (!vivo) return;
      vivo = false;
      if (ro) ro.disconnect();
      if (rt) cancelAnimationFrame(rt);
      try { copo.destruir(); } catch (e) { /* nada */ }
      if (raiz.parentNode) raiz.parentNode.removeChild(raiz);
    }
    return { update: update, destroy: destroy, _copo: copo };
  }

  var api = {
    LAYER_ORDER: LAYER_ORDER, normalize: normalize, classifyGroup: classifyGroup, classifyItem: classifyItem,
    stripPrefix: stripPrefix, sortGroups: sortGroups, idDe: idDe, tamanhoDe: tamanhoDe, eligible: eligible,
    estadoDe: estadoDe, fotoDe: fotoDe, precarregar: precarregar,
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
