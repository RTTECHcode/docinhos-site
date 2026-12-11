/* v9: adicionais de um item agrupados pela etapa de montagem do copo, na ordem das camadas (Brigadeiro, Recheio, Fruta,
 * Complementos, Topping), sem o prefixo repetido no nome ("Topping - Nutella" -> "Nutella"). Só exibição: nada aqui muda
 * o pedido, o preço ou o que vai para o servidor. Usado no carrinho (app.js), no acompanhamento (pedido.js) e no painel.
 *
 * API (global CopoEtapas; no Node, module.exports, para os testes):
 *   CopoEtapas.agrupar(extras, etapaDe?) -> [{ etapa, titulo, itens: ['Chocolate', 'Ninho x2'] }] ou null
 *     extras: nomes como gravados no pedido ("Topping - Nutella x2") ou { name, qty } do carrinho.
 *     etapaDe(nome): etapa pelo grupo do cardápio, quando se sabe ('brigadeiro' | 'recheio' | 'fruta' | 'complemento' |
 *     'topping' | null). Sem resposta, vale o prefixo do nome ("Fruta - Uva", "Recheio de Bis").
 *     null = nenhum adicional de copo (açaí, por exemplo): quem chama mostra a lista simples, como antes.
 *   CopoEtapas.etapaDoGrupo(rotuloOuChave) -> etapa do grupo ("Escolha sua fruta" -> 'fruta'; não reconhecido -> null)
 */
(function (root) {
  'use strict';
  var ORDEM = ['brigadeiro', 'recheio', 'fruta', 'complemento', 'topping'];
  var TITULO = { brigadeiro: 'Brigadeiro', recheio: 'Recheio', fruta: 'Fruta', complemento: 'Complementos', topping: 'Topping' };
  var COPO = { brigadeiro: 1, recheio: 1, fruta: 1, topping: 1 };

  function normalize(s) {
    var t = String(s == null ? '' : s);
    if (t.normalize) t = t.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  // Mesma ordem de teste do copo-modal.js: "Recheio de brigadeiro" é recheio; "Cobertura" é topping.
  var GRUPOS = [
    ['topping', /\b(topping|toppings|cobertura|coberturas|calda|caldas|finalizacao)\b/],
    ['fruta', /\b(fruta|frutas)\b/],
    ['recheio', /\b(recheio|recheios|creme|cremes|mousse|ganache)\b/],
    ['brigadeiro', /\b(brigadeiro|brigadeiros)\b/],
    ['complemento', /\b(complemento|complementos|adicional|adicionais|extra|extras|crocante|crocantes|acompanhamento|acompanhamentos)\b/]
  ];
  function etapaDoGrupo(label) {
    var n = normalize(label);
    for (var i = 0; n && i < GRUPOS.length; i++) if (GRUPOS[i][1].test(n)) return GRUPOS[i][0];
    return null;
  }
  // Pelo nome cadastrado. "Brigadeiro redondinho" (sem "de") não é a camada de brigadeiro: fica sem etapa.
  var PREFIXOS = [
    ['fruta', /^fruta\s*[-–:]/i],
    ['topping', /^(topping|toppings|cobertura|calda)(\s*[-–:]|\s+(de|do|da)\s)/i],
    ['recheio', /^recheio(\s*[-–:]|\s+(de|do|da)\s)/i],
    ['brigadeiro', /^brigadeiro(\s*[-–:]|\s+(de|do|da)\s)/i]
  ];
  function etapaDoNome(name) {
    var t = String(name == null ? '' : name).trim();
    for (var i = 0; i < PREFIXOS.length; i++) if (PREFIXOS[i][1].test(t)) return PREFIXOS[i][0];
    return null;
  }
  // "Recheio de Bis" -> "Bis", "Topping - Nutella" -> "Nutella". Sem sobrar nada, devolve o nome inteiro.
  function rotulo(name) {
    var o = String(name == null ? '' : name).trim();
    var t = o.replace(/^(fruta|topping|toppings|cobertura|calda|complemento)\s*[-–:]\s*/i, '')
      .replace(/^(brigadeiro|recheio|topping|cobertura|calda)\s+(de|do|da)\s+/i, '').trim();
    if (!t) return o;
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  function agrupar(extras, etapaDe) {
    var porEtapa = {}, temCopo = false;
    (Array.isArray(extras) ? extras : []).forEach(function (x) {
      var raw = String((x && typeof x === 'object' ? x.name : x) || '').trim();
      if (!raw) return;
      var qty = x && typeof x === 'object' && Number(x.qty) > 1 ? ' ×' + Number(x.qty) : '';
      var m = !qty && /^(.*\S) x(\d{1,2})$/.exec(raw); // "Nutella x2" (gravado assim no pedido quando qty > 1)
      var nome = m ? m[1] : raw;
      if (m) qty = ' ×' + m[2];
      var e = (etapaDe && etapaDe(nome)) || etapaDoNome(nome) || 'complemento';
      if (ORDEM.indexOf(e) < 0) e = 'complemento';
      if (COPO[e]) temCopo = true;
      (porEtapa[e] = porEtapa[e] || []).push(rotulo(nome) + qty);
    });
    if (!temCopo) return null;
    return ORDEM.filter(function (e) { return porEtapa[e]; }).map(function (e) { return { etapa: e, titulo: TITULO[e], itens: porEtapa[e] }; });
  }

  var api = { agrupar: agrupar, etapaDoGrupo: etapaDoGrupo, etapaDoNome: etapaDoNome, rotulo: rotulo };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CopoEtapas = api;
})(typeof window !== 'undefined' ? window : this);
