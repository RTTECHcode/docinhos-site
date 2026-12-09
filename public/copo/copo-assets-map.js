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
 *  pote    potinho da opção na bancada (gerado por scripts/copo-arte/potes.js a partir das artes acima).
 *  escorre faixa de calda que escorre pela parede (repetível na horizontal, transparente embaixo).
 *
 * Campos de desenho: cor (cor média, usada se a imagem não carregar e no fio de brilho), brilho (cor do realce),
 * tam (tamanho da peça em unidades do palco: o copo de 500 ml tem 360 de boca), qtd (peças no topo),
 * ocupa (recheio/fruta: fração da célula que a peça ocupa; o motor calcula o tamanho pela altura da fileira), escala
 * (recheio/fruta: ajuste fino do tamanho; padrão 1), giroFaixa (giro máximo das peças na faixa, em radianos; padrão 2.6),
 * pose ('apoiado' = deitada na superfície, padrão; 'espetado' = em pé, enfiada no creme, em leque; 'enfiado' = em
 * pé, quase reta, com a base escondida dentro do creme), giro (rotação base em radianos para deixar a peça da folha
 * em pé ou deitada), giroVar (variação aleatória do giro nas apoiadas; padrão 0.5), semEspelho (não espelhar),
 * celulas (quais células da folha sortear; padrão todas) e comOutros (campos que valem no lugar dos normais quando o
 * copo tem outro topping de peça junto; ex.: peças um pouco menores quando dividem o topo com outro topping).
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
    brigadeiro: {
      chocolate: { nome: 'brigadeiro de chocolate', chaves: ['chocolate', 'tradicional'], pote: 'pote-brigadeiro-chocolate.webp', lado: 'brigadeiro-chocolate-lado.webp', cima: 'brigadeiro-chocolate-cima.webp', cor: '#4a2516', brilho: '#b98364' },
      ninho: { nome: 'brigadeiro de ninho', chaves: ['ninho', 'leite ninho', 'leite em po'], pote: 'pote-brigadeiro-ninho.webp', lado: 'brigadeiro-ninho-lado.webp', cima: 'brigadeiro-ninho-cima.webp', cor: '#f4e7c8', brilho: '#ffffff' },
      kinder: { nome: 'brigadeiro de Kinder', chaves: ['kinder'], pote: 'pote-brigadeiro-kinder.webp', lado: 'brigadeiro-kinder-lado.webp', cima: 'brigadeiro-kinder-cima.webp', cor: '#d3a874', brilho: '#fbe9cf' },
      oreo: { nome: 'brigadeiro de Oreo', chaves: ['oreo'], pote: 'pote-brigadeiro-oreo.webp', lado: 'brigadeiro-oreo-lado.webp', cima: 'brigadeiro-oreo-cima.webp', cor: '#e4dfd6', brilho: '#ffffff' },
      maracuja: { nome: 'brigadeiro de maracujá', chaves: ['maracuja'], pote: 'pote-brigadeiro-maracuja.webp', lado: 'brigadeiro-maracuja-lado.webp', cima: 'brigadeiro-maracuja-cima.webp', cor: '#f2d266', brilho: '#fff8d8' }
    },

    recheio: {
      brownie: { nome: 'brownie', chaves: ['brownie'], pote: 'pote-recheio-brownie.webp', ordem: 0, pecas: P('brownie-pecas.webp'), ocupa: 0.66, cor: '#3a1d10', brilho: '#8a5534' },
      oreo: { nome: 'pedaços de Oreo', chaves: ['oreo', 'pedacos de oreo'], pote: 'pote-recheio-oreo.webp', ordem: 1, pecas: P('oreo-pecas.webp'), ocupa: 0.58, cor: '#1e1817', brilho: '#6a5e5a' },
      kitkat: { nome: 'KitKat', chaves: ['kitkat', 'kit kat'], pote: 'pote-recheio-kitkat.webp', ordem: 1, pecas: P('kitkat-pecas.webp'), ocupa: 0.62, giroFaixa: 1.2, cor: '#5a2e17', brilho: '#a26a40' },
      bis: { nome: 'Bis', chaves: ['bis'], pote: 'pote-recheio-bis.webp', ordem: 1, pecas: P('bis-pecas.webp'), ocupa: 0.52, giroFaixa: 1.2, cor: '#6a3c1f', brilho: '#b07a4a' }
    },

    fruta: {
      morango: { nome: 'morango', chaves: ['morango', 'morangos'], pote: 'pote-fruta-morango.webp', pecas: P('morango-pecas.webp'), ocupa: 0.72, escala: 0.9, giroFaixa: 1.8, cor: '#c81d31', brilho: '#ffb3b8' },
      uva: { nome: 'uva', chaves: ['uva', 'uvas'], pote: 'pote-fruta-uva.webp', pecas: P('uva-pecas.webp'), ocupa: 0.5, escala: 0.85, cor: '#9cbf45', brilho: '#eef7c6' },
      banana: { nome: 'banana', chaves: ['banana', 'bananas'], pote: 'pote-fruta-banana.webp', pecas: P('banana-pecas.webp'), ocupa: 0.72, escala: 0.95, cor: '#efdc95', brilho: '#fffbe6' }
    },

    topping: {
      nutella: { nome: 'Nutella', chaves: ['nutella'], pote: 'pote-topping-nutella.webp', tipo: 'calda', cima: 'calda-nutella-cima.webp', escorre: 'calda-nutella-lado.webp', cor: '#3f1f10', brilho: '#c8957a' },
      ovomaltine: { nome: 'creme de Ovomaltine', chaves: ['ovomaltine'], pote: 'pote-topping-ovomaltine.webp', tipo: 'calda', cima: 'calda-ovomaltine-cima.webp', escorre: 'calda-ovomaltine-lado.webp', cor: '#9b6936', brilho: '#f0d2a8' },
      // Só os ingredientes (sem embalagem). Folhas de tubes: células 0-3 = tubes inteiros, 4-7 = metades quebradas.
      brownie: { nome: 'pedaço de brownie', chaves: ['pedaco de brownie', 'brownie'], pote: 'pote-topping-brownie.webp', tipo: 'peca', pecas: T('topping-brownie-pecas.webp'), tam: 240, qtd: 1, giro: 0.2, giroVar: 0.12, semEspelho: true, cor: '#3a1d10',
        comOutros: { tam: 195 } },
      oreo: { nome: 'biscoito Oreo', chaves: ['biscoito oreo', 'oreo'], pote: 'pote-topping-oreo.webp', tipo: 'peca', pecas: T('topping-oreo-pecas.webp'), tam: 160, qtd: 1, pose: 'enfiado', cor: '#1e1817',
        comOutros: { tam: 135 } },
      ferrero: { nome: 'Ferrero Rocher', chaves: ['ferrero'], pote: 'pote-topping-ferrero.webp', tipo: 'peca', pecas: T('topping-ferrero-pecas.webp'), tam: 210, qtd: 1, cor: '#7a4a22',
        comOutros: { tam: 170 } },
      tubesMorango: { nome: 'Tubes de morango', chaves: ['tubes de morango'], pote: 'pote-topping-tubes-morango.webp', tipo: 'peca', pecas: T('topping-tubes-morango-pecas.webp'), tam: 165, qtd: 2, pose: 'espetado', giro: -0.72, celulas: [0, 1, 2, 3], cor: '#f0b7a8',
        comOutros: { tam: 155 } },
      tubesAvela: { nome: 'Tubes de avelã', chaves: ['tubes de avela', 'tubes'], pote: 'pote-topping-tubes-avela.webp', tipo: 'peca', pecas: T('topping-tubes-avela-pecas.webp'), tam: 165, qtd: 2, pose: 'espetado', giro: -0.72, celulas: [0, 1, 2, 3], cor: '#c99a62',
        comOutros: { tam: 155 } },
      kinderBueno: { nome: 'Kinder Bueno', chaves: ['kinder bueno', 'bueno'], pote: 'pote-topping-kinder-bueno.webp', tipo: 'peca', pecas: T('topping-kinder-bueno-pecas.webp'), tam: 230, qtd: 1, giro: -0.1, giroVar: 0.06, afunda: 0.34, comOutros: { tam: 185 }, cor: '#8a5a32' },
      // v8 (R0-05): bolinhas de brigadeiro sem forminha. "redondinho" sozinho = tradicional. Tam acertado para o mesmo tamanho visível do Ferrero.
      redondinhoTradicional: { nome: 'brigadeiro redondinho tradicional', chaves: ['redondinho tradicional', 'redondinho'], pote: 'pote-topping-redondinho-tradicional.webp', tipo: 'peca', pecas: T('topping-redondinho-tradicional-pecas.webp'),
        tam: 222, qtd: 1, cor: '#4a2414', comOutros: { tam: 180 } },
      redondinhoNinho: { nome: 'brigadeiro redondinho Ninho', chaves: ['redondinho ninho', 'redondinho de ninho'], pote: 'pote-topping-redondinho-ninho.webp', tipo: 'peca', pecas: T('topping-redondinho-ninho-pecas.webp'),
        tam: 222, qtd: 1, cor: '#f3e9d4', comOutros: { tam: 180 } }
    },

    // Copos: altura e boca em unidades do palco (mesma escala para os 3, então o tamanho fica visível).
    copo: {
      '250': { nome: 'copo de 250 ml', chaves: ['250'], altura: 320, boca: 300, fundo: 214 },
      '300': { nome: 'copo de 300 ml', chaves: ['300'], altura: 380, boca: 324, fundo: 226 },
      '500': { nome: 'copo de 500 ml', chaves: ['500'], altura: 470, boca: 360, fundo: 244 }
    }
  };
})(typeof window !== 'undefined' ? window : this);
