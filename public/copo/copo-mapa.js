/* Copo ao vivo (v5 B3): mapeamento nome do item -> ilustração.
 *
 * Arquivo separado de propósito: para trocar o visual (ex.: rodada "confeitaria fina"), basta mexer aqui e/ou trocar os
 * SVG em /images/copo/. Nada aqui calcula preço nem valida pedido; é só desenho.
 *
 * Como o casamento funciona:
 *  1. Cada item entra numa CAMADA (ver LAYER_ORDER), decidida pelo rótulo do grupo (classifyGroup) e, se o grupo não
 *     disser nada, pelo prefixo do nome ("Fruta - ", "Topping - ", "Recheio de ", "Brigadeiro de ").
 *  2. Dentro da camada, o nome é normalizado (minúsculo, sem acento) e comparado com as `chaves` de MAPA[camada], em
 *     ordem: a primeira regra que casar vence. Cada chave casa como palavra (ou palavras) inteira, aceitando plural
 *     simples ("confete" casa "Confetes"). Ponha as regras mais específicas antes ("kinder bueno" antes de "kinder").
 *  3. Sem regra: usa GENERICO[camada], com cor tirada da PALETA pelo nome (sempre a mesma cor para o mesmo nome).
 *
 * Tipos de ilustração (o tipo define o viewBox que o arquivo SVG precisa ter; o teste confere):
 *  - 'brig'   faixa de brigadeiro 160x36 (creme + bolinhas), ocupa a largura do copo;
 *  - 'creme'  faixa cremosa 160x32;
 *  - 'pedaco' peça 40x40 repetida `qtd` vezes, caindo uma a uma; `base` (cor) desenha um creme por baixo;
 *  - 'calda'  topping que escorre, 160x48;
 *  - 'peca'   peça de topping 60x48 espetada por cima (`qtd` 1 ou 2).
 *
 * Regras para os SVG (o módulo copia só isto; o resto é ignorado): elementos g, path, circle, ellipse, rect, line,
 * polygon, polyline; atributos de geometria, fill/stroke/opacity e transform. Sem <text>, sem id, sem gradiente,
 * sem nome de marca. "currentColor" recebe a cor do item (usado nos genéricos e nas bases).
 */
(function (root) {
  'use strict';

  // Ordem canônica das camadas, de baixo para cima. 'copo' é o tamanho.
  var LAYER_ORDER = ['copo', 'brigadeiro', 'recheio', 'fruta', 'complemento', 'topping'];

  var NOMES_CAMADA = {
    copo: 'Copo', brigadeiro: 'Brigadeiro', recheio: 'Recheio', fruta: 'Fruta', complemento: 'Complemento', topping: 'Topping'
  };

  // viewBox exigido por tipo de ilustração.
  var VIEWBOX = { copo: '0 0 200 240', brig: '0 0 160 36', creme: '0 0 160 32', pedaco: '0 0 40 40', calda: '0 0 160 48', peca: '0 0 60 48' };

  // Cores para itens sem ilustração (paleta da loja + tons de doce).
  var PALETA = ['#c93a51', '#ff7ab3', '#e9b949', '#9c2a40', '#f4a3bd', '#8a5a3c', '#d9825b'];

  function normalize(s) {
    var t = String(s == null ? '' : s);
    if (t.normalize) t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return t.toLowerCase()
      .replace(/&/g, ' e ').replace(/[^a-z0-9]+/g, ' ').trim();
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
  // Rótulo do grupo -> chave da camada, ou null se não reconhecer.
  function classifyGroup(label) {
    var n = normalize(label);
    if (!n) return null;
    for (var i = 0; i < REGRAS_GRUPO.length; i++) if (REGRAS_GRUPO[i][1].test(n)) return REGRAS_GRUPO[i][0];
    return null;
  }

  // Prefixos do nome do item (quando o grupo não diz a camada).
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

  // Nome sem o prefixo da camada (para exibir e para casar): "Topping - Nutella" -> "Nutella".
  function stripPrefix(name) {
    return String(name == null ? '' : name).replace(/^\s*(fruta|topping|complemento)\s*[-–:]\s*/i, '')
      .replace(/^\s*(brigadeiro|recheio)\s+de\s+/i, '').trim();
  }

  // ---------- Mapa: camada -> regras { chaves, arte, tipo, ... } ----------
  // Cremes usados como base sob pedaços.
  var BASE_NINHO = '#f3e0a0', BASE_BRANCA = '#f4eee4';
  var MAPA = {
    brigadeiro: [
      { chaves: ['ninho', 'leite em po', 'leite ninho', 'branco', 'coco', 'beijinho'], arte: 'brig-branco', tipo: 'brig' },
      { chaves: ['bicho de pe', 'morango', 'rosa', 'cereja'], arte: 'brig-bicho-de-pe', tipo: 'brig' },
      { chaves: ['kinder', 'avela', 'nutella', 'ao leite', 'ferrero'], arte: 'brig-avela-leite', tipo: 'brig' },
      { chaves: ['oreo', 'biscoito', 'cookies', 'negresco'], arte: 'brig-biscoito', tipo: 'brig' },
      { chaves: ['maracuja', 'limao', 'abacaxi'], arte: 'brig-maracuja', tipo: 'brig' },
      { chaves: ['chocolate', 'tradicional', 'preto', 'meio amargo', 'granulado', 'brigadeiro'], arte: 'brig-chocolate', tipo: 'brig' }
    ],
    recheio: [
      { chaves: ['brownie'], arte: 'brownie-cubo', tipo: 'pedaco', qtd: 5, tam: 26, base: BASE_NINHO },
      { chaves: ['oreo', 'biscoito', 'cookies', 'negresco'], arte: 'biscoito-preto-pedaco', tipo: 'pedaco', qtd: 5, tam: 22, base: BASE_BRANCA },
      { chaves: ['kitkat', 'kit kat', 'wafer'], arte: 'wafer-chocolate', tipo: 'pedaco', qtd: 4, tam: 24, base: BASE_NINHO },
      { chaves: ['bis'], arte: 'wafer-mini', tipo: 'pedaco', qtd: 5, tam: 20, base: BASE_NINHO },
      { chaves: ['nutella', 'avela'], arte: 'creme-avela', tipo: 'creme' },
      { chaves: ['maracuja'], arte: 'creme-maracuja', tipo: 'creme' },
      { chaves: ['ovomaltine', 'malte', 'maltado'], arte: 'creme-maltado', tipo: 'creme' },
      { chaves: ['leite condensado', 'doce de leite'], arte: 'creme-leite', tipo: 'creme' },
      { chaves: ['morango', 'frutas vermelhas'], arte: 'creme-morango', tipo: 'creme' },
      { chaves: ['chocolate', 'brigadeiro', 'ganache'], arte: 'creme-avela', tipo: 'creme' },
      { chaves: ['ninho', 'leite em po', 'leite', 'creme', 'branco', 'baunilha'], arte: 'creme-claro', tipo: 'creme' }
    ],
    fruta: [
      { chaves: ['morango', 'morangos'], arte: 'morango-metade', tipo: 'pedaco', qtd: 4, tam: 24, base: BASE_NINHO },
      { chaves: ['banana', 'bananas'], arte: 'banana-rodela', tipo: 'pedaco', qtd: 4, tam: 24, base: BASE_NINHO },
      { chaves: ['uva', 'uvas'], arte: 'uva-metade', tipo: 'pedaco', qtd: 4, tam: 22, base: BASE_NINHO }
    ],
    complemento: [
      { chaves: ['kinder bueno', 'kinder', 'bueno'], arte: 'barra-avela', tipo: 'pedaco', qtd: 4, tam: 20 },
      { chaves: ['kitkat', 'kit kat', 'wafer'], arte: 'wafer-chocolate', tipo: 'pedaco', qtd: 4, tam: 20 },
      { chaves: ['bis'], arte: 'wafer-mini', tipo: 'pedaco', qtd: 5, tam: 17 },
      { chaves: ['oreo', 'biscoito', 'cookies', 'negresco'], arte: 'biscoito-preto-pedaco', tipo: 'pedaco', qtd: 5, tam: 18 },
      { chaves: ['confete', 'confetes', 'm e m', 'disqueti', 'granulado colorido'], arte: 'confete', tipo: 'pedaco', qtd: 5, tam: 17 },
      { chaves: ['creme de ovomaltine', 'creme maltado'], arte: 'creme-maltado', tipo: 'creme' },
      { chaves: ['ovomaltine', 'malte', 'maltado', 'flocos'], arte: 'flocos-maltados', tipo: 'pedaco', qtd: 5, tam: 17 },
      { chaves: ['pacoca', 'pacoquita', 'amendoim'], arte: 'pacoca', tipo: 'pedaco', qtd: 4, tam: 18 },
      { chaves: ['granola', 'aveia'], arte: 'granola', tipo: 'pedaco', qtd: 5, tam: 17 },
      { chaves: ['leite em po', 'ninho em po'], arte: 'po-branco', tipo: 'pedaco', qtd: 3, tam: 22 },
      { chaves: ['leite condensado'], arte: 'creme-leite', tipo: 'creme' },
      { chaves: ['nutella', 'creme de avela'], arte: 'creme-avela', tipo: 'creme' },
      { chaves: ['brownie'], arte: 'brownie-cubo', tipo: 'pedaco', qtd: 4, tam: 20 },
      { chaves: ['morango', 'morangos'], arte: 'morango-metade', tipo: 'pedaco', qtd: 4, tam: 20 },
      { chaves: ['banana', 'bananas'], arte: 'banana-rodela', tipo: 'pedaco', qtd: 4, tam: 20 },
      { chaves: ['uva', 'uvas'], arte: 'uva-metade', tipo: 'pedaco', qtd: 4, tam: 18 }
    ],
    topping: [
      { chaves: ['pedaco de brownie', 'brownie'], arte: 'brownie-fatia', tipo: 'peca', qtd: 1, tam: 52 },
      { chaves: ['biscoito oreo', 'oreo', 'biscoito', 'cookie', 'cookies'], arte: 'biscoito-preto-inteiro', tipo: 'peca', qtd: 1, tam: 46 },
      { chaves: ['ferrero rocher', 'ferrero', 'bombom'], arte: 'bombom-avela', tipo: 'peca', qtd: 2, tam: 34 },
      { chaves: ['kinder bueno', 'kinder', 'bueno'], arte: 'barra-avela-topo', tipo: 'peca', qtd: 1, tam: 48 },
      { chaves: ['tubes de morango', 'canudo de morango', 'canudinho de morango'], arte: 'canudo-morango', tipo: 'peca', qtd: 1, tam: 44 },
      { chaves: ['tubes', 'tubes de avela', 'canudo', 'canudinho', 'wafer'], arte: 'canudo-avela', tipo: 'peca', qtd: 1, tam: 44 },
      { chaves: ['nutella', 'avela'], arte: 'calda-avela', tipo: 'calda' },
      { chaves: ['ovomaltine', 'malte', 'maltado'], arte: 'calda-maltada', tipo: 'calda' },
      { chaves: ['morango', 'frutas vermelhas'], arte: 'calda-morango', tipo: 'calda' },
      { chaves: ['leite condensado', 'leite', 'ninho', 'branco'], arte: 'calda-leite', tipo: 'calda' },
      { chaves: ['chocolate', 'brigadeiro', 'ganache'], arte: 'calda-chocolate', tipo: 'calda' }
    ]
  };

  // Visual genérico por camada (cor vem de currentColor).
  var GENERICO = {
    brigadeiro: { arte: 'brig-generico', tipo: 'brig' },
    recheio: { arte: 'creme-generico', tipo: 'creme' },
    fruta: { arte: 'fruta-generica', tipo: 'pedaco', qtd: 4, tam: 22, base: BASE_NINHO },
    complemento: { arte: 'pedaco-generico', tipo: 'pedaco', qtd: 4, tam: 17 },
    topping: { arte: 'calda-generica', tipo: 'calda' }
  };

  // Desenho do copo (fundo atrás das camadas, frente por cima).
  var COPO = { fundo: 'copo-fundo', frente: 'copo-frente' };

  var reCache = {};
  function chaveRegex(k) {
    var n = normalize(k);
    if (!reCache[n]) reCache[n] = new RegExp('(^| )' + n.replace(/ /g, ' ') + '(s|es)?( |$)');
    return reCache[n];
  }
  function corDoNome(nome) {
    var n = normalize(nome), h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) | 0;
    return PALETA[Math.abs(h) % PALETA.length];
  }
  function copia(o) { var r = {}; for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k]; return r; }

  // Ilustração de um item: { camada, arte, tipo, qtd?, tam?, base?, cor?, generico }.
  function lookup(layer, name) {
    var camada = MAPA[layer] || GENERICO[layer] ? layer : 'complemento';
    var n = normalize(stripPrefix(name)) || normalize(name);
    var regras = MAPA[camada] || [];
    for (var i = 0; i < regras.length; i++) {
      for (var j = 0; j < regras[i].chaves.length; j++) {
        if (chaveRegex(regras[i].chaves[j]).test(n)) {
          var r = copia(regras[i]); delete r.chaves; r.camada = camada; r.generico = false; return r;
        }
      }
    }
    var g = copia(GENERICO[camada]); g.camada = camada; g.generico = true; g.cor = corDoNome(name); return g;
  }

  // Escala do copo pelo número de ml no nome (300 ml visivelmente menor que 500 ml). Sem número: 0.9.
  function sizeScale(sizeName) {
    var n = normalize(sizeName).replace(/(\d) (\d)/g, '$1.$2');
    var m = n.match(/(\d+(?:\.\d+)?) ?(ml|l|litro|litros)\b/);
    if (!m) return 0.9;
    var ml = parseFloat(m[1]) * (m[2] === 'ml' ? 1 : 1000);
    if (!(ml > 0)) return 0.9;
    return Math.max(0.6, Math.min(1.08, 0.5 + ml / 1000));
  }
  function sizeLabel(sizeName) {
    var n = normalize(sizeName).replace(/(\d) (\d)/g, '$1.$2');
    var m = n.match(/(\d+(?:\.\d+)?) ?(ml|l|litro|litros)\b/);
    if (!m) return '';
    return m[2] === 'ml' ? m[1] + ' ml' : String(m[1]).replace('.', ',') + ' L';
  }

  // Ordena grupos (estável) pela ordem das camadas; grupo não reconhecido fica junto dos complementos.
  function sortGroups(groups, labelOf) {
    labelOf = labelOf || function (g) { return g && g.label; };
    var idx = function (g) {
      var c = classifyGroup(labelOf(g));
      var i = LAYER_ORDER.indexOf(c || 'complemento');
      return i < 0 ? LAYER_ORDER.indexOf('complemento') : i;
    };
    return (groups || []).map(function (g, i) { return { g: g, i: i, k: idx(g) }; })
      .sort(function (a, b) { return a.k - b.k || a.i - b.i; }).map(function (x) { return x.g; });
  }

  // Todas as artes citadas (o teste confere que cada uma tem arquivo).
  function allArts() {
    var s = {};
    s[COPO.fundo] = 'copo'; s[COPO.frente] = 'copo';
    for (var c in MAPA) MAPA[c].forEach(function (r) { s[r.arte] = r.tipo; });
    for (var g in GENERICO) s[GENERICO[g].arte] = GENERICO[g].tipo;
    return s;
  }

  var api = {
    LAYER_ORDER: LAYER_ORDER, NOMES_CAMADA: NOMES_CAMADA, VIEWBOX: VIEWBOX, MAPA: MAPA, GENERICO: GENERICO, COPO: COPO,
    PALETA: PALETA, normalize: normalize, classifyGroup: classifyGroup, classifyItem: classifyItem, stripPrefix: stripPrefix,
    lookup: lookup, sizeScale: sizeScale, sizeLabel: sizeLabel, sortGroups: sortGroups, allArts: allArts
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CopoMapa = api;
})(this);
