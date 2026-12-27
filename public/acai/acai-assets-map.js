/* Monte seu açaí (v9): mapeamento ingrediente -> imagens, no MESMO formato do mapa do copo (public/copo/copo-assets-map.js),
 * para o mesmo motor desenhar (public/copo/copo-v2.js). Ver os campos lá.
 *
 * O açaí é a base (camada "brigadeiro" do motor: creme que enche o copo, sempre presente). Os complementos entram nas
 * outras camadas: frutas (fruta), crocantes (recheio: peças em faixa, dois andares), meio (v10: leite condensado e pós,
 * faixa fina entre o açaí) e coberturas (topping: caldas que cobrem o topo). Frutas, Nutella e creme de Ovomaltine reaproveitam as artes do copo (pasta copo-v2); o resto fica em
 * public/images/acai/ (gerado por scripts/copo-arte/gerar.js e potes.js). Por isso base = '/images/' e cada arquivo leva
 * a pasta no nome.
 *
 * etapas: como a bancada divide o grupo único "complementos" (só exibição; o limite continua o do grupo, no total).
 *   Cada etapa junta os itens de uma camada. A ordem das etapas na tela segue a ordem do painel (a etapa do 1º
 *   complemento abre primeiro; v9: Nutella em 1º -> Coberturas); a lista abaixo só desempata. Item que não casa com nada
 *   do mapa vai para a etapa "outros" (sem potinho e sem desenho).
 * pecasNoTopo: sem cobertura, o topo mostra as peças da última faixa (frutas/crocantes) em vez de um montinho de açaí.
 */
(function (root) {
  'use strict';
  var P = function (src, cols, rows) { return { src: src, cols: cols || 5, rows: rows || 2 }; };
  var T = function (src) { return { src: src, cols: 4, rows: 2 }; };

  root.ACAI_ASSETS = {
    base: '/images/',
    camadas: ['brigadeiro', 'meio', 'recheio', 'fruta', 'topping'],
    pecasNoTopo: true,
    etapas: [
      { camada: 'fruta', label: 'Escolha as frutas' },
      { camada: 'recheio', label: 'Escolha os crocantes' },
      { camada: 'meio', label: 'Escolha o que vai no meio do açaí' },
      { camada: 'topping', label: 'Escolha as coberturas' },
      { camada: 'outros', label: 'Outros complementos' }
    ],
    brigadeiro: {
      acai: { nome: 'açaí', chaves: ['acai'], lado: 'acai/acai-lado.webp', cima: 'acai/acai-cima.webp', cor: '#4a1744', brilho: '#b47ba8' }
    },
    recheio: {
      granola: { nome: 'granola', chaves: ['granola'], pote: 'acai/pote-recheio-granola.webp', pecas: P('acai/granola-pecas.webp'), ocupa: 0.66, cor: '#b98546', brilho: '#ead1a0' },
      pacoca: { nome: 'paçoca', chaves: ['pacoca', 'pacoquita'], pote: 'acai/pote-recheio-pacoca.webp', pecas: P('acai/pacoca-pecas.webp'), ocupa: 0.58, cor: '#d6a964', brilho: '#f4dfb4' },
      confete: { nome: 'confetes', chaves: ['confete', 'confeti'], pote: 'acai/pote-recheio-confete.webp', pecas: P('acai/confete-pecas.webp'), ocupa: 0.5, escala: 0.8, corPote: '#f6eee2', cor: '#d8282f', brilho: '#ffd7d0' }
    },
    fruta: {
      banana: { nome: 'banana', chaves: ['banana', 'bananas'], pote: 'copo-v2/pote-fruta-banana.webp', pecas: P('copo-v2/banana-pecas.webp'), ocupa: 0.72, escala: 0.95, cor: '#efdc95', brilho: '#fffbe6' },
      uva: { nome: 'uva', chaves: ['uva', 'uvas'], pote: 'copo-v2/pote-fruta-uva.webp', pecas: P('copo-v2/uva-pecas.webp'), ocupa: 0.5, escala: 0.85, cor: '#9cbf45', brilho: '#eef7c6' },
      morango: { nome: 'morango', chaves: ['morango', 'morangos'], pote: 'copo-v2/pote-fruta-morango.webp', pecas: P('copo-v2/morango-pecas.webp'), ocupa: 0.72, escala: 0.9, giroFaixa: 1.8, cor: '#c81d31', brilho: '#ffb3b8' }
    },
    // v10: vão NO MEIO do copo, entre o açaí (como a Gigi monta), não por cima: cada um vira uma faixa fina dentro do açaí,
    // vista pela parede (lado = textura da faixa). Não usam escorrido nem montinho de cobertura.
    meio: {
      leiteCondensado: { nome: 'leite condensado', chaves: ['leite condensado'], pote: 'acai/pote-topping-leite-condensado.webp', lado: 'acai/calda-leite-condensado-cima.webp', cor: '#f3e8cb', brilho: '#ffffff' },
      leiteEmPo: { nome: 'leite em pó', chaves: ['leite em po', 'leite ninho'], pote: 'acai/pote-topping-leite-em-po.webp', lado: 'acai/po-leite-cima.webp', cor: '#f6efe0', brilho: '#ffffff' },
      ovomaltinePo: { nome: 'Ovomaltine em pó', chaves: ['ovomaltine em po'], pote: 'acai/pote-topping-ovomaltine-po.webp', lado: 'acai/po-ovomaltine-cima.webp', cor: '#ad7744', brilho: '#f2d5a8' }
    },
    topping: {
      nutella: { nome: 'Nutella', chaves: ['nutella'], pote: 'copo-v2/pote-topping-nutella.webp', tipo: 'calda', cima: 'copo-v2/calda-nutella-cima.webp', escorre: 'copo-v2/calda-nutella-lado.webp', cor: '#3f1f10', brilho: '#c8957a' },
      ovomaltine: { nome: 'creme de Ovomaltine', chaves: ['creme de ovomaltine', 'ovomaltine'], pote: 'copo-v2/pote-topping-ovomaltine.webp', tipo: 'calda', cima: 'copo-v2/calda-ovomaltine-cima.webp', escorre: 'copo-v2/calda-ovomaltine-lado.webp', cor: '#9b6936', brilho: '#f0d2a8' },
      // v9: tubes também no açaí (mesmas artes do copo). São peças em pé, enfiadas no creme do topo, por isso
      // ficam nesta camada e não na dos crocantes da fileira (granola, paçoca, confetes).
      tubesMorango: { nome: 'Tubes de morango', chaves: ['tubes de morango'], pote: 'copo-v2/pote-topping-tubes-morango.webp', tipo: 'peca', pecas: T('copo-v2/topping-tubes-morango-pecas.webp'), tam: 165, qtd: 2, pose: 'espetado', giro: -0.72, celulas: [0, 1, 2, 3], cor: '#f0b7a8',
        comOutros: { tam: 155 } },
      tubesAvela: { nome: 'Tubes de avelã', chaves: ['tubes de avela', 'tubes'], pote: 'copo-v2/pote-topping-tubes-avela.webp', tipo: 'peca', pecas: T('copo-v2/topping-tubes-avela-pecas.webp'), tam: 165, qtd: 2, pose: 'espetado', giro: -0.72, celulas: [0, 1, 2, 3], cor: '#c99a62',
        comOutros: { tam: 155 } }
    },
    // Mesma escala do copo: o de 500 ml é visivelmente maior.
    copo: {
      '300': { nome: 'açaí de 300 ml', chaves: ['300'], altura: 380, boca: 324, fundo: 226 },
      '500': { nome: 'açaí de 500 ml', chaves: ['500'], altura: 470, boca: 360, fundo: 244 }
    }
  };
})(typeof window !== 'undefined' ? window : this);
