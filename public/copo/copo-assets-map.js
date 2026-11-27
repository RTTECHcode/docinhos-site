/* Copo ao vivo v2: ÚNICO mapeamento ingrediente -> imagens.
 *
 * Trocar uma imagem = substituir o arquivo em /images/copo-v2/ com o mesmo nome (o script scripts/copo-assets.js
 * faz isso a partir das fotos). Nada aqui precisa mudar para trocar foto.
 * Ingrediente novo = uma entrada nova na camada certa (chaves = palavras do nome no cardápio) + os arquivos.
 *
 * Tipos de arquivo:
 *  lado    textura contínua vista de lado (faixa do brigadeiro); repetível nas duas direções.
 *  cima    textura contínua da superfície vista de cima (o motor achata em perspectiva).
 *  pecas   folha de peças soltas em grade: { src, cols, rows } (célula quadrada, peça centrada, fundo transparente).
 *  escorre faixa de calda que escorre pela parede (repetível na horizontal, transparente embaixo).
 *
 * Campos de desenho: cor (cor média, usada se a imagem não carregar e no fio de brilho), brilho (cor do realce),
 * tam (tamanho da peça em unidades do palco: o copo de 500 ml tem 360 de boca), qtd (peças no topo),
 * densidade (recheio/fruta: quantas peças a mais na faixa; padrão 1), tamVar ([mín, máx] da variação de tamanho das
 * peças na faixa; padrão [0.75, 1.15]), giroFaixa (giro máximo das peças na faixa, em radianos; padrão 2.6),
 * pose ('apoiado' = deitada na superfície, padrão; 'espetado' = em pé, enfiada no creme, em leque; 'enfiado' = em
 * pé, quase reta, com a base escondida dentro do creme), giro (rotação base em radianos para deixar a peça da folha
 * em pé ou deitada), giroVar (variação aleatória do giro nas apoiadas; padrão 0.5), semEspelho (não espelhar),
 * celulas (quais células da folha sortear; padrão todas) e comOutros (campos que valem no lugar dos normais quando o
 * copo tem outro topping de peça junto; ex.: tubes vai 4 sozinho e 1 quebrado enfiado no centro com outro topping).
 * Com vários toppings de peça, cada um mantém a própria qtd; as peças únicas ficam nas vagas do centro.
 * Peça única no topo (copo sem outro topping de peça) usa o tam exato, sem sorteio: Ferrero, Oreo e cubo de brownie
 * são o destaque e a parte visível ocupa cerca de 33% da boca (a peça ocupa só parte da célula da folha).
 * Ordem das camadas (baixo -> cima): brigadeiro, recheio (ordem menor embaixo), fruta, topping.
 */
(function (root) {
  'use strict';
  var P = function (src, cols, rows) { return { src: src, cols: cols || 5, rows: rows || 2 }; };
  var T = function (src) { return { src: src, cols: 4, rows: 2 }; };

  root.COPO_V2_ASSETS = {
    base: '/images/copo-v2/',
    camadas: ['brigadeiro', 'recheio', 'fruta', 'topping'],
    // Visual das camadas (v7, para o Renan escolher): 'a' dois andares limpos, 'b' (padrão) dois andares mínimos (quase só a
    // cor, poucas peças grandes), 'c' um andar só. Os parâmetros de cada uma ficam em VARIANTES, no copo-v2.js.
    // Para comparar sem mexer aqui: ?variante=b na URL.
    variante: 'b',

    brigadeiro: {
      chocolate: { nome: 'brigadeiro de chocolate', chaves: ['chocolate', 'tradicional'], lado: 'brigadeiro-chocolate-lado.webp', cima: 'brigadeiro-chocolate-cima.webp', cor: '#4a2516', brilho: '#b98364' },
      ninho: { nome: 'brigadeiro de ninho', chaves: ['ninho', 'leite ninho', 'leite em po'], lado: 'brigadeiro-ninho-lado.webp', cima: 'brigadeiro-ninho-cima.webp', cor: '#f4e7c8', brilho: '#ffffff' },
      kinder: { nome: 'brigadeiro de Kinder', chaves: ['kinder'], lado: 'brigadeiro-kinder-lado.webp', cima: 'brigadeiro-kinder-cima.webp', cor: '#d3a874', brilho: '#fbe9cf' },
      oreo: { nome: 'brigadeiro de Oreo', chaves: ['oreo'], lado: 'brigadeiro-oreo-lado.webp', cima: 'brigadeiro-oreo-cima.webp', cor: '#e4dfd6', brilho: '#ffffff' },
      maracuja: { nome: 'brigadeiro de maracujá', chaves: ['maracuja'], lado: 'brigadeiro-maracuja-lado.webp', cima: 'brigadeiro-maracuja-cima.webp', cor: '#f2d266', brilho: '#fff8d8' }
    },

    recheio: {
      brownie: { nome: 'brownie', chaves: ['brownie'], ordem: 0, pecas: P('brownie-pecas.webp'), tam: 50, tamVar: [0.5, 1.45], cor: '#3a1d10', brilho: '#8a5534' },
      oreo: { nome: 'pedaços de Oreo', chaves: ['oreo', 'pedacos de oreo'], ordem: 1, pecas: P('oreo-pecas.webp'), tam: 50, densidade: 2.6, tamVar: [0.6, 1.25], cor: '#1e1817', brilho: '#6a5e5a' },
      kitkat: { nome: 'KitKat', chaves: ['kitkat', 'kit kat'], ordem: 1, pecas: P('kitkat-pecas.webp'), tam: 54, cor: '#5a2e17', brilho: '#a26a40' },
      bis: { nome: 'Bis', chaves: ['bis'], ordem: 1, pecas: P('bis-pecas.webp'), tam: 46, cor: '#6a3c1f', brilho: '#b07a4a' }
    },

    fruta: {
      morango: { nome: 'morango', chaves: ['morango', 'morangos'], pecas: P('morango-pecas.webp'), tam: 50, giroFaixa: 1.6, cor: '#c81d31', brilho: '#ffb3b8' },
      uva: { nome: 'uva', chaves: ['uva', 'uvas'], pecas: P('uva-pecas.webp'), tam: 54, cor: '#9cbf45', brilho: '#eef7c6' },
      banana: { nome: 'banana', chaves: ['banana', 'bananas'], pecas: P('banana-pecas.webp'), tam: 50, cor: '#efdc95', brilho: '#fffbe6' }
    },

    topping: {
      nutella: { nome: 'Nutella', chaves: ['nutella'], tipo: 'calda', cima: 'calda-nutella-cima.webp', escorre: 'calda-nutella-lado.webp', cor: '#3f1f10', brilho: '#c8957a' },
      ovomaltine: { nome: 'creme de Ovomaltine', chaves: ['ovomaltine'], tipo: 'calda', cima: 'calda-ovomaltine-cima.webp', escorre: 'calda-ovomaltine-lado.webp', cor: '#9b6936', brilho: '#f0d2a8' },
      // Só os ingredientes (sem embalagem). Folhas de tubes: células 0-3 = tubes inteiros, 4-7 = metades quebradas.
      brownie: { nome: 'pedaço de brownie', chaves: ['pedaco de brownie', 'brownie'], tipo: 'peca', pecas: T('topping-brownie-pecas.webp'), tam: 240, qtd: 1, giro: 0.2, giroVar: 0.12, semEspelho: true, cor: '#3a1d10',
        comOutros: { tam: 195 } },
      oreo: { nome: 'biscoito Oreo', chaves: ['biscoito oreo', 'oreo'], tipo: 'peca', pecas: T('topping-oreo-pecas.webp'), tam: 160, qtd: 1, pose: 'enfiado', cor: '#1e1817',
        comOutros: { tam: 135 } },
      ferrero: { nome: 'Ferrero Rocher', chaves: ['ferrero'], tipo: 'peca', pecas: T('topping-ferrero-pecas.webp'), tam: 210, qtd: 1, cor: '#7a4a22',
        comOutros: { tam: 170 } },
      tubesMorango: { nome: 'Tubes de morango', chaves: ['tubes de morango'], tipo: 'peca', pecas: T('topping-tubes-morango-pecas.webp'), tam: 150, qtd: 4, pose: 'espetado', giro: -0.72, celulas: [0, 1, 2, 3], cor: '#f0b7a8',
        comOutros: { qtd: 1, pose: 'enfiado', giro: 0, celulas: [4, 5, 6, 7], tam: 130 } },
      tubesAvela: { nome: 'Tubes de avelã', chaves: ['tubes de avela', 'tubes'], tipo: 'peca', pecas: T('topping-tubes-avela-pecas.webp'), tam: 150, qtd: 4, pose: 'espetado', giro: -0.72, celulas: [0, 1, 2, 3], cor: '#c99a62',
        comOutros: { qtd: 1, pose: 'enfiado', giro: 0, celulas: [4, 5, 6, 7], tam: 130 } },
      kinderBueno: { nome: 'Kinder Bueno', chaves: ['kinder bueno', 'bueno'], tipo: 'peca', pecas: T('topping-kinder-bueno-pecas.webp'), tam: 230, qtd: 1, giro: -0.22, giroVar: 0.16, comOutros: { tam: 185 }, cor: '#8a5a32' }
    },

    // Copos: altura e boca em unidades do palco (mesma escala para os 3, então o tamanho fica visível).
    copo: {
      '250': { nome: 'copo de 250 ml', chaves: ['250'], altura: 320, boca: 300, fundo: 214 },
      '300': { nome: 'copo de 300 ml', chaves: ['300'], altura: 380, boca: 324, fundo: 226 },
      '500': { nome: 'copo de 500 ml', chaves: ['500'], altura: 470, boca: 360, fundo: 244 }
    }
  };
})(typeof window !== 'undefined' ? window : this);
