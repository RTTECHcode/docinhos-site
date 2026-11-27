/* Copo ao vivo v2: motor em <canvas> 2D (sem biblioteca).
 *
 * Uso:
 *   var copo = CopoV2.criar(canvas, { mapa: window.COPO_V2_ASSETS });
 *   copo.definir({ tamanho: '500', brigadeiro: ['ninho', 'chocolate'], recheio: ['brownie', 'kitkat'],
 *                  fruta: ['morango', 'uva'], topping: ['nutella', 'ferrero'] }, { animar: true });
 *   copo.descricao()            -> "Seu copo de 500 ml: ..."
 *   copo.foto({ logo, arroba }) -> Promise<Blob> PNG 1080x1350 para Instagram
 *
 * Desenho em "unidades do palco" (PALCO_W x PALCO_H), escalado para o tamanho do canvas e o devicePixelRatio.
 * Camadas (baixo -> cima): brigadeiro(s) -> recheio(s) -> fruta(s, misturadas numa faixa só) -> topping(s) no topo.
 * Cada camada é uma faixa que preenche a largura interna do copo; as alturas dividem o copo (sempre cheio).
 *
 * Recheio e fruta (v7): a faixa é cheia de pedaços soltos (tamanho, giro e posição variados, encavalados como montado
 * à mão) sobre o creme do brigadeiro. Cada ingrediente aparece numa versão só: as peças da sua folha (sem tapete).
 *
 * Desempenho: parado, nada roda. Numa mudança, cada faixa é pré-renderizada em canvas fora da tela (preenchimento,
 * decoração e superfície) e a animação só compõe esses canvas + o que está caindo; vidro de trás e da frente
 * ficam em cache por tamanho. requestAnimationFrame só durante a animação.
 */
(function (root) {
  'use strict';

  var PALCO_W = 440, PALCO_H = 640, BASE_Y = 600;
  var K = 0.14;          // achatamento da elipse (perspectiva levemente de cima)
  var PAREDE = 5;        // espessura da parede do copo
  var FUNDO = 12;        // espessura do fundo
  var TEX = 0.5;         // unidades por pixel de textura (as texturas são 2x)
  var DUR = 520;         // ms de cada animação
  var FUNDO_NEUTRO = '#c9ae8c'; // fundo das peças de recheio/fruta enquanto não há brigadeiro

  // Variantes do visual das camadas (v7). O mapa escolhe (variante), a URL pode trocar (?variante=b).
  //  andares  1 ou 2 (2 = brigadeiros, recheios e frutas duas vezes, como o copo é montado)
  //  brig2    espessura do brigadeiro do 2º andar (o recheio e a fruta do 2º andar compensam: o andar fica com ~metade)
  //  passo    espaço entre peças na faixa, em fração do tamanho da peça (maior = menos peças)
  //  densMax  teto da densidade do mapa (Oreo: densidade 2.6 em c; menos peças em a e b)
  //  escPeca  escala das peças da faixa;  corte  fração das menores que some (menos peça pequena solta)
  //  escMin   menor escala das peças em faixa baixa (copo pequeno, 2 andares)
  //  desce    quanto as peças passam da borda de baixo da faixa, afundando na camada de baixo (fração da peça):
  //           quebra a linha reta entre as faixas
  //  sombra   opacidade da sombra de cada peça;  vaos  escurecido do creme entre as peças
  //  tinta    cor do ingrediente por cima do creme, no fundo da faixa (b: a faixa lê pela cor; só faixa de 1 item)
  //  fio      fio de brilho na borda de cima do creme: 'todos', 'primeiro' (só a 1ª fronteira) ou 'nenhum'
  //  ondaVar  ondulações diferentes em cada fronteira (amplitude e frequência sorteadas)
  //  escorre  comprimento do escorrido da calda pela parede (cobre o andar de cima)
  var VARIANTES = {
    a: { id: 'a', andares: 2, brig2: 0.6, passo: 0.6, densMax: 1.5, escPeca: 1.7, escMin: 0.8, desce: 0.3, corte: 0.3, sombra: 0.22, vaos: 0.07, tinta: 0, fio: 'primeiro', ondaVar: true, escorre: 1.5 },
    b: { id: 'b', andares: 2, brig2: 0.6, passo: 1.1, densMax: 1, escPeca: 1.9, escMin: 0.9, desce: 0.3, corte: 0.4, sombra: 0.16, vaos: 0, tinta: 0.35, fio: 'nenhum', ondaVar: true, escorre: 1.5 },
    c: { id: 'c', andares: 1, brig2: 1, passo: 0.44, densMax: 99, escPeca: 1, escMin: 0.6, desce: 0, corte: 0, sombra: 0.45, vaos: 0.18, tinta: 0, fio: 'todos', ondaVar: false, escorre: 1 }
  };
  function varianteDe(mapa, estado) {
    var q = '';
    try { q = (/[?&]variante=([abc])\b/.exec(root.location.search) || [])[1] || ''; } catch (e) { /* sem location (node) */ }
    return VARIANTES[estado.variante] || VARIANTES[q] || VARIANTES[mapa.variante] || VARIANTES.a;
  }

  // ---------- utilidades ----------
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0; var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function bounce(t) { // queda com leve quique
    if (t < 0.72) { var u = t / 0.72; return u * u; }
    var v = (t - 0.86) / 0.14; return 1 - 0.06 * (1 - v * v);
  }
  function normalize(s) {
    var t = String(s == null ? '' : s);
    if (t.normalize) t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function hexRgb(c) { c = String(c || '#888').replace('#', ''); return [parseInt(c.substr(0, 2), 16), parseInt(c.substr(2, 2), 16), parseInt(c.substr(4, 2), 16)]; }
  function rgba(c, a) { var v = hexRgb(c); return 'rgba(' + v[0] + ',' + v[1] + ',' + v[2] + ',' + a + ')'; }
  function canvas(w, h) {
    var c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c;
  }
  var FILTRO_OK = (function () { try { return 'filter' in document.createElement('canvas').getContext('2d'); } catch (e) { return false; } })();

  // ---------- imagens ----------
  // Cache por URL, compartilhado entre instâncias: o pré-carregamento (CopoV2.precarregar) e o próximo modal reaproveitam.
  var CACHE = {};
  function Imagens(base) {
    function carregar(src) {
      if (!src) return Promise.resolve(null);
      var url = base + src;
      if (CACHE[url]) return CACHE[url].p;
      var e = { img: null, sombra: null };
      e.p = new Promise(function (res) {
        var im = new Image();
        im.decoding = 'async';
        im.onload = function () {
          // decodifica fora do primeiro quadro em que a imagem aparece (evita o pico na 1ª vez)
          var pronto = function () { e.img = im; res(e); };
          if (im.decode) im.decode().then(pronto, pronto); else pronto();
        };
        im.onerror = function () { res(e); };
        im.src = url;
      });
      CACHE[url] = e;
      return e.p;
    }
    function get(src) { var e = src && CACHE[base + src]; return e && e.img ? e : null; }
    // Silhueta desfocada da folha de peças (sombra pronta, desenhada com alpha). Feita em meia resolução: é borrada
    // de qualquer jeito, e assim custa 1/4 (e.sombraF = escala da sombra em relação à folha).
    function sombra(src) {
      var e = get(src); if (!e) return null;
      if (!e.sombra) {
        var f = 0.5, c = canvas(e.img.width * f, e.img.height * f), x = c.getContext('2d');
        if (FILTRO_OK) x.filter = 'blur(2.5px)';
        x.drawImage(e.img, 0, 0, c.width, c.height);
        x.filter = 'none'; x.globalCompositeOperation = 'source-in'; x.fillStyle = '#1a0a04'; x.fillRect(0, 0, c.width, c.height);
        e.sombra = c; e.sombraF = c.width / e.img.width;
      }
      return e.sombra;
    }
    // Pontos opacos de cada célula da folha (grade 24x24, coordenadas -0.5..0.5), para achar a silhueta da peça.
    // Lê a folha inteira de uma vez, num canvas de leitura (willReadFrequently: sem ida e volta à GPU por célula).
    function pontos(ref, idx) {
      var e = ref && get(ref.src); if (!e) return null;
      var n = ref.cols * ref.rows, i = idx % n;
      if (e.pts) return e.pts[i] || [];
      var R = 24, W = R * ref.cols, H = R * ref.rows, c = canvas(W, H), x, d;
      e.pts = [];
      try {
        x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(e.img, 0, 0, W, H);
        d = x.getImageData(0, 0, W, H).data;
      } catch (er) { return []; }
      for (var k = 0; k < n; k++) {
        var cx0 = (k % ref.cols) * R, cy0 = ((k / ref.cols) | 0) * R, out = [];
        for (var yy = 0; yy < R; yy++) for (var xx = 0; xx < R; xx++) if (d[((cy0 + yy) * W + cx0 + xx) * 4 + 3] > 100) out.push([(xx + 0.5) / R - 0.5, (yy + 0.5) / R - 0.5]);
        e.pts[k] = out;
      }
      return e.pts[i];
    }
    return { carregar: carregar, get: get, sombra: sombra, pontos: pontos };
  }

  // ---------- geometria do copo ----------
  function geometria(cp) {
    var g = { cx: PALCO_W / 2, yB: BASE_Y, yR: BASE_Y - cp.altura, topo: cp.boca / 2, base: cp.fundo / 2 };
    g.hw = function (y) { return g.base + (g.topo - g.base) * (g.yB - y) / (g.yB - g.yR); }; // meia largura externa
    g.ihw = function (y) { return g.hw(y) - PAREDE; };
    g.rimRy = g.topo * K;
    g.yBi = g.yB - FUNDO;                         // centro da elipse do fundo interno
    g.cheio = g.yR + g.rimRy * 0.25 + 2;          // nível da superfície com o copo cheio
    // frente da elipse no nível L (y da borda vista pela parede)
    g.frente = function (L, x) { var rx = g.ihw(L), d = (x - g.cx) / rx; return L + (Math.abs(d) < 1 ? rx * K * Math.sqrt(1 - d * d) : 0); };
    return g;
  }
  function pathInterior(ctx, g, topoY) {
    ctx.beginPath();
    if (topoY === 'aro') ctx.ellipse(g.cx, g.yR, g.ihw(g.yR), g.ihw(g.yR) * K, 0, Math.PI * 2, Math.PI, true);
    else { var yt = topoY == null ? g.yR - 400 : topoY; ctx.moveTo(g.cx - g.ihw(g.yR), yt); }
    ctx.lineTo(g.cx - g.ihw(g.yR), g.yR);
    ctx.lineTo(g.cx - g.ihw(g.yBi), g.yBi);
    ctx.ellipse(g.cx, g.yBi, g.ihw(g.yBi), g.ihw(g.yBi) * K, 0, Math.PI, 0, true);
    ctx.lineTo(g.cx + g.ihw(g.yR), g.yR);
    if (topoY !== 'aro') ctx.lineTo(g.cx + g.ihw(g.yR), yt);
    ctx.closePath();
  }

  // ---------- montagem (estado -> camadas) ----------
  function achar(mapa, camada, id) {
    var grupo = mapa[camada] || {};
    if (grupo[id]) return { id: id, def: grupo[id] };
    var n = normalize(id), melhor = null, tam = 0;
    Object.keys(grupo).forEach(function (k) {
      (grupo[k].chaves || []).forEach(function (ch) {
        var c = normalize(ch);
        if (c && (' ' + n + ' ').indexOf(' ' + c + ' ') >= 0 && c.length > tam) { melhor = k; tam = c.length; }
      });
    });
    return melhor ? { id: melhor, def: grupo[melhor] } : null;
  }

  function montar(mapa, estado) {
    var cp = mapa.copo[estado.tamanho] || mapa.copo['300'];
    var g = geometria(cp);
    var faixas = [];
    function lista(camada) { return (estado[camada] || []).map(function (id) { return achar(mapa, camada, id); }).filter(Boolean); }
    lista('brigadeiro').forEach(function (it) { faixas.push({ chave: 'brig:' + it.id, tipo: 'creme', itens: [it], peso: 1 }); });
    lista('recheio').sort(function (a, b) { return (a.def.ordem || 0) - (b.def.ordem || 0); })
      .forEach(function (it) { faixas.push({ chave: 'rech:' + it.id, tipo: 'pecas', itens: [it], peso: 0.95 }); });
    var fr = lista('fruta');
    if (fr.length) faixas.push({ chave: 'fruta:' + fr.map(function (f) { return f.id; }).join('+'), tipo: 'pecas', itens: fr, peso: fr.length > 1 ? 1.15 : 1 });
    var tops = lista('topping');
    // v7: dois andares com as mesmas escolhas (brigadeiros, recheios, frutas, de novo, e por fim o topping), como o copo
    // é montado de verdade. Cada andar ocupa cerca de metade da altura útil (mesmos pesos). As faixas do 2º andar têm
    // chave própria ('#2'): a semente muda (outra arrumação das peças) e as transições tratam cada faixa sozinha.
    var V = varianteDe(mapa, estado), n1 = faixas.length;
    faixas.forEach(function (f) { f.andar = 1; });
    // andar de uma faixa só (só um brigadeiro, por exemplo): repetir daria duas faixas iguais com uma emenda no meio
    if (V.andares === 2 && n1 > 1) {
      // 2º andar: brigadeiro mais fino (V.brig2); recheio e fruta crescem na mesma conta, e o andar fica com ~metade
      var p1 = 0, pc = 0, pp = 0;
      faixas.forEach(function (f) { p1 += f.peso; if (f.tipo === 'creme') pc += f.peso * V.brig2; else pp += f.peso; });
      var kp = pp ? (p1 - pc) / pp : 1;
      for (var a2 = 0; a2 < n1; a2++) {
        var o = faixas[a2];
        faixas.push({ chave: o.chave + '#2', tipo: o.tipo, itens: o.itens, andar: 2,
          peso: o.tipo === 'creme' ? o.peso * (pp ? V.brig2 : 1) : o.peso * kp });
      }
    }

    // níveis: faixas dividem do fundo até o nível cheio
    var total = faixas.reduce(function (s, f) { return s + f.peso; }, 0);
    var y = g.yBi, alturaUtil = g.yBi - g.cheio;
    faixas.forEach(function (f, i) {
      f.bot = y; f.top = i === faixas.length - 1 ? g.cheio : y - alturaUtil * f.peso / total; y = f.top;
      f.semente = hash(f.chave);
      f.onda = { a: f.tipo === 'creme' ? 5 : 2.5, f1: 0.03 + (f.semente % 7) * 0.003, p1: (f.semente % 100) / 16, p2: (f.semente % 37) / 6 };
      if (V.ondaVar) {   // cada fronteira com a sua ondulação: nada de linhas paralelas iguais entre os andares
        f.onda.a *= 0.45 + ((f.semente >>> 5) % 12) / 9;
        f.onda.f1 = 0.018 + ((f.semente >>> 9) % 11) * 0.004;
      }
      f.v = V;
      f.i = i;
    });
    var nivel = faixas.length ? g.cheio : g.yBi;
    var brig0 = lista('brigadeiro')[0];
    // fundo atrás das peças de recheio/fruta: o creme do 1º brigadeiro (sem brigadeiro ainda, uma cor neutra)
    var m = { g: g, faixas: faixas, nivel: nivel, toppings: tops, cp: cp, estado: estado, v: V, fundo: brig0 ? brig0.def : null, fundoId: brig0 ? brig0.id : '' };
    // v7: cada ingrediente aparece numa versão só (as peças da folha). Sem peças soltas na fronteira entre faixas;
    // a faixa de cima mostra as mesmas peças vistas de cima na superfície.
    faixas.forEach(function (f, i) { f.pecasBorda = { dono: null, lista: [] }; f.pecasSup = i === faixas.length - 1 ? pecasDaSuperficie(m, f) : []; });
    m.topo = planejarToppings(m);
    return m;
  }

  function onda(f, x) { var o = f.onda; return o.a * (Math.sin(x * o.f1 + o.p1) * 0.65 + Math.sin(x * o.f1 * 2.7 + o.p2) * 0.35); }
  function curva(g, f, L, x) { return g.frente(L, x) + (f ? onda(f, x) : 0); }

  // Tamanho médio e densidade das peças de uma faixa (mapa: tam, densidade).
  function medidaPecas(f) {
    var base = 0, dens = 0;
    f.itens.forEach(function (it) { base += it.def.tam || 48; dens += it.def.densidade || 1; });
    return { base: base / f.itens.length, dens: dens / f.itens.length };
  }
  function novaPeca(r, d, esc, x, y, extra, corte) {
    var tv = d.tamVar || [0.75, 1.15], t0 = tv[0] + (tv[1] - tv[0]) * (corte || 0);   // corte: sem as menores
    var p = { src: d.pecas, idx: (r() * 1000) | 0, x: x, y: y, s: (d.tam || 48) * esc * (t0 + r() * (tv[1] - t0)),
      rot: (r() - 0.5) * (d.giroFaixa || 2.6), flip: r() < 0.5 ? -1 : 1 };
    for (var k in extra) p[k] = extra[k];
    return p;
  }

  // Peças que enchem uma faixa de recheio/fruta, vista pela parede (v7, sem tapete): grade solta com sorteio de
  // ingrediente, tamanho, giro e posição; as peças se encavalam e o creme aparece em alguns vãos. Frutas misturadas
  // entram intercaladas. Cada peça segue a curva da faixa (frente da elipse + onda) na sua coluna.
  function pecasDaFaixa(g, f) {
    if (f.tipo !== 'pecas') return [];
    var r = rng(f.semente ^ 0x2c1b), mp = medidaPecas(f), alt = f.bot - f.top, V = f.v || VARIANTES.c;
    var esc = clamp(alt / (mp.base * 1.1), V.escMin, 1) * V.escPeca; // faixa baixa (2 andares, copo pequeno): peças menores
    var passo = mp.base * esc * V.passo / Math.sqrt(Math.min(mp.dens, V.densMax)), out = [];
    var x0 = g.cx - g.topo - passo * 0.4, x1 = g.cx + g.topo + passo * 0.4;
    var linhas = Math.max(1, Math.round(alt / (passo * 0.72)));
    for (var lin = -1; lin <= linhas; lin++) {
      for (var x = x0 + (lin & 1) * passo * 0.5; x < x1; x += passo) {
        if (r() < 0.05) continue;                                // alguns vãos mostram o creme
        var d = f.itens[(r() * f.itens.length) | 0].def;
        var xx = x + (r() - 0.5) * passo * 0.9, u = (lin + 0.5 + (r() - 0.5) * 0.8) / linhas;
        var yy = lerp(curva(g, f, f.top, xx), curva(g, f, f.bot, xx), u);
        out.push(novaPeca(r, d, esc, xx, yy, { z: r() }, V.corte));
      }
    }
    // ordem de desenho: de cima para baixo, com sorteio (encavaladas, não em fileiras)
    out.sort(function (a, b) { return (a.y + a.z * passo) - (b.y + b.z * passo); });
    return out;
  }

  // As mesmas peças vistas de cima na superfície da faixa mais alta (achatadas), cobrindo a elipse.
  function pecasDaSuperficie(m, f) {
    if (f.tipo !== 'pecas') return [];
    var g = m.g, r = rng(f.semente ^ 0x5bd1), L = f.top, rx = g.ihw(L), ry = rx * K, out = [];
    var V = f.v || VARIANTES.c, rel = 0.44 / V.passo;
    var mp = medidaPecas(f), n = Math.round(Math.PI * rx * ry * 1.7 * Math.min(mp.dens, V.densMax) * rel * rel / (0.3 * mp.base * mp.base));
    for (var i = 0; i < n; i++) {
      var a = r() * Math.PI * 2, dd = Math.sqrt(r()) * 0.94, u = Math.cos(a) * dd, v = Math.sin(a) * dd;
      var d = f.itens[(r() * f.itens.length) | 0].def;
      var p = novaPeca(r, d, (0.88 + v * 0.1) * V.escPeca, 0, 0, { achata: 0.82 }, V.corte);
      var lim = Math.max(0.3, 1 - p.s * 0.5 / rx);              // peça grande não passa da boca
      u *= lim; v *= lim; p.x = g.cx + u * rx;
      p.y = L + v * ry - p.s * 0.12;
      out.push(p);
    }
    out.sort(function (a, c) { return a.y - c.y; });
    return out;
  }

  // Definição do topping valendo para este copo: com outro topping de peça junto, os campos de def.comOutros
  // (mapa) substituem os normais. É o único ponto onde essa regra entra no motor.
  function defEfetiva(def, comOutros) {
    if (!comOutros || !def.comOutros) return def;
    var d = {}, k;
    for (k in def) if (k !== 'comOutros') d[k] = def[k];
    for (k in def.comOutros) d[k] = def.comOutros[k];
    return d;
  }

  // Toppings: caldas (poça + escorrido) e peças apoiadas/espetadas/enfiadas, todas na mesma superfície.
  function planejarToppings(m) {
    var g = m.g, L = m.nivel, rx = g.ihw(L), ry = rx * K;
    var caldas = m.toppings.filter(function (t) { return t.def.tipo === 'calda'; });
    var pecasT = m.toppings.filter(function (t) { return t.def.tipo !== 'calda'; });
    var pecas = [];
    if (pecasT.length) {
      var r = rng(hash(pecasT.map(function (p) { return p.id; }).join('+')));
      // Cada topping mantém a própria quantidade (qtd do mapa). Com outro topping de peça no copo, valem os campos de
      // "comOutros" do mapa (ex.: tubes: 4 em leque sozinho, 1 quebrado e enfiado no centro com outro topping).
      var lista = [];
      pecasT.forEach(function (it) {
        var d = defEfetiva(it.def, pecasT.length > 1);
        for (var q = 0; q < (d.qtd || 1); q++) lista.push({ it: it, d: d });
      });
      var n = lista.length, slots;
      if (pecasT.length === 1) {
        // um tipo só: peça única no meio (um pouco para trás); várias em leque/espalhadas como antes
        slots = n === 1 ? [[0.04, -0.1]]
          : n === 2 ? [[-0.3, -0.12], [0.32, 0.02]]
          : n === 3 ? [[-0.42, -0.25], [0.42, -0.4], [0.02, 0.28]]
          : n === 4 ? [[-0.5, -0.32], [0.48, -0.42], [-0.18, 0.3], [0.36, 0.28]]
            : [[-0.55, -0.2], [0.05, -0.5], [0.55, -0.25], [-0.25, 0.35], [0.32, 0.38]];
      } else {
        // vários tipos: vagas do centro para fora; as peças únicas (qtd 1) ficam com as do centro, sem se encavalar
        slots = n === 2 ? [[-0.34, -0.2], [0.38, 0.1]]
          : n === 3 ? [[0, -0.24], [-0.56, 0.1], [0.56, 0.02]]
          : n === 4 ? [[-0.14, -0.3], [0.22, 0.2], [-0.54, 0.08], [0.56, -0.12]]
            : [[0.02, -0.14], [-0.5, -0.3], [0.48, -0.38], [-0.26, 0.34], [0.32, 0.36], [0.04, -0.55]];
        lista.sort(function (a, b) { return (a.d.qtd || 1) - (b.d.qtd || 1); });
      }
      lista.slice(0, slots.length).forEach(function (o, i) {
        var sl = slots[i], it = o.it, d = o.d;
        // copo menor, topping proporcional (e cabe no enquadramento do copo: ver enquadre)
        // peça única: tam exato (é o destaque do topo); várias: leve variação e as de trás um pouco menores
        var jit = (0.9 + r() * 0.15) * (0.9 + sl[1] * 0.15);
        var s = (d.tam || 90) * (n === 1 ? 1 : jit) * Math.min(1, m.cp.boca / 360);
        var espetado = d.pose === 'espetado', enfiado = d.pose === 'enfiado';
        var monte = caldas.length ? (1 - Math.min(1, Math.hypot(sl[0] / 0.7, sl[1]))) * ry * 0.9 + 3 : 0;
        var x = g.cx + sl[0] * rx, ys = L + sl[1] * ry * 1.7 - monte;
        // espetado: em pé, inclinado para fora (leque); enfiado: em pé, quase reto, com a base escondida no creme;
        // apoiado: deitado com giro pequeno.
        var rot = (d.giro || 0) + (espetado ? sl[0] * 0.6 + (r() - 0.5) * 0.15 : enfiado ? (r() - 0.5) * 0.12 : (r() - 0.5) * (d.giroVar != null ? d.giroVar : 0.5));
        var cel = d.celulas, idx = cel ? cel[(r() * cel.length) | 0] : (r() * 1000) | 0;
        pecas.push({ id: it.id, src: d.pecas, idx: idx, x: x, ys: ys, y: ys - s * (espetado || enfiado ? 0.36 : 0.27), s: s,
          rot: rot, flip: espetado || enfiado || d.semEspelho ? 1 : (r() < 0.5 ? -1 : 1), espetado: espetado, enfiado: enfiado });
      });
      pecas.sort(function (a, b) { return a.ys - b.ys; });
    }
    return { L: L, rx: rx, ry: ry, caldas: caldas, pecas: pecas };
  }

  // Assenta cada peça do topo pela silhueta real (alfa da célula): a parte de baixo afunda um pouco na superfície,
  // em vez de usar o quadrado da célula (a peça ocupa só parte dela e ficava flutuando).
  function assentarToppings(m, imgs) {
    m.topo.pecas.forEach(function (p) {
      var pts = imgs.pontos(p.src, p.idx); if (!pts || !pts.length) return;
      var sn = Math.sin(p.rot), cs = Math.cos(p.rot), a = p.achata || 1, mn = 1e9, mx = -1e9;
      pts.forEach(function (q) { var y = (q[0] * p.flip * sn + q[1] * a * cs) * p.s; if (y < mn) mn = y; if (y > mx) mx = y; });
      // enfiado: a base some no creme (o desenho corta na superfície, ver toppingsPecas)
      p.y = p.ys + (mx - mn) * (p.enfiado ? 0.3 : p.espetado ? 0.3 : 0.18) - mx;
    });
  }

  // ---------- desenho (unidades do palco; ctx já escalado) ----------
  function Desenho(imgs, mapa) {
    var padroes = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
    function padrao(ctx, src) {
      var e = imgs.get(src); if (!e) return null;
      var porCtx = padroes && padroes.get(ctx);
      if (!porCtx) { porCtx = {}; if (padroes) padroes.set(ctx, porCtx); }
      if (!porCtx[src]) porCtx[src] = ctx.createPattern(e.img, 'repeat');
      return porCtx[src];
    }
    function preencher(ctx, src, cor, ox, oy, sx, sy) {
      var p = padrao(ctx, src);
      if (p && p.setTransform && typeof DOMMatrix !== 'undefined') {
        p.setTransform(new DOMMatrix().translate(ox, oy).scale(sx || TEX, sy || TEX));
        ctx.fillStyle = p;
      } else ctx.fillStyle = cor;
      ctx.fill();
    }
    function peca(ctx, p, sombra, extra) {
      var e = imgs.get(p.src && p.src.src); if (!e) return;
      var cols = p.src.cols, rows = p.src.rows, n = cols * rows, i = p.idx % n;
      var cw = e.img.width / cols, ch = e.img.height / rows, sx = (i % cols) * cw, sy = ((i / cols) | 0) * ch;
      ctx.save();
      ctx.translate(p.x + (extra ? extra.dx : 0), p.y + (extra ? extra.dy : 0));
      ctx.rotate(p.rot + (extra ? extra.rot : 0));
      ctx.scale(p.flip, p.achata || 1);
      var s = p.s;
      if (sombra) {
        var sh = imgs.sombra(p.src.src);
        var f = e.sombraF || 1;
        var al = sombra === true ? 0.45 : sombra;                   // número = opacidade (variante)
        if (sh) { ctx.globalAlpha *= al; ctx.drawImage(sh, sx * f, sy * f, cw * f, ch * f, -s / 2 + 2, -s / 2 + 4, s, s); ctx.globalAlpha /= al; }
      }
      ctx.drawImage(e.img, sx, sy, cw, ch, -s / 2, -s / 2, s, s);
      ctx.restore();
    }

    function faixaPath(ctx, g, f, baixo, topoL, botL, desce) {
      var x0 = g.cx - g.topo - 10, x1 = g.cx + g.topo + 10, x;
      ctx.beginPath();
      ctx.moveTo(x0, curva(g, f, topoL, x0));
      for (x = x0 + 6; x <= x1; x += 6) ctx.lineTo(x, curva(g, f, topoL, x));
      if (baixo) for (x = x1; x >= x0; x -= 6) ctx.lineTo(x, curva(g, baixo, botL, x) + 1.5 + (desce || 0));
      else { ctx.lineTo(x1, g.yB + 40); ctx.lineTo(x0, g.yB + 40); }
      ctx.closePath();
    }

    // Preenchimento da faixa: creme = textura contínua; recheio/fruta (v7) = creme do brigadeiro + peças soltas.
    function faixaFill(ctx, m, f, baixo) {
      var g = m.g, r = rng(f.semente);
      faixaPath(ctx, g, f, baixo, f.top, f.bot);
      var a = f.itens[0].def, ox = r() * 400, oy = r() * 400;
      if (f.tipo === 'creme') preencher(ctx, a.lado, a.cor, ox, oy);
      else {
        if (m.fundo) preencher(ctx, m.fundo.lado, m.fundo.cor, ox, oy); else { ctx.fillStyle = FUNDO_NEUTRO; ctx.fill(); }
        if (m.v.tinta && f.itens.length === 1) { ctx.globalAlpha = m.v.tinta; ctx.fillStyle = a.cor; ctx.fill(); ctx.globalAlpha = 1; }
        if (m.v.vaos) { ctx.fillStyle = 'rgba(30,12,4,' + m.v.vaos + ')'; ctx.fill(); }   // vãos mais fundos: as peças saltam
        ctx.save(); faixaPath(ctx, g, f, baixo, f.top, f.bot, medidaPecas(f).base * m.v.desce); ctx.clip();
        var lst = pecasDaFaixa(g, f);
        for (var z = 0; z < lst.length; z++) peca(ctx, lst[z], m.v.sombra);
        ctx.restore();
      }
      // fio de brilho na borda de cima de creme (não na superfície)
      var fio = m.v.fio === 'todos' || (m.v.fio === 'primeiro' && f.i === 0);
      if (fio && f.tipo === 'creme' && f.i < m.faixas.length - 1) {
        ctx.save(); faixaPath(ctx, g, f, baixo, f.top, f.bot); ctx.clip();
        ctx.beginPath();
        for (var xx = g.cx - g.topo; xx <= g.cx + g.topo; xx += 6) { var yy = curva(g, f, f.top, xx) + 3.5; if (xx === g.cx - g.topo) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy); }
        ctx.strokeStyle = rgba(a.brilho, 0.55); ctx.lineWidth = 2.2; ctx.stroke();
        ctx.translate(0, 5); ctx.strokeStyle = 'rgba(0,0,0,0.10)'; ctx.lineWidth = 4; ctx.stroke();
        ctx.restore();
      }
    }

    function faixaDeco(ctx, m, f, extra) {
      var lst = f.pecasBorda.lista;
      for (var i = 0; i < lst.length; i++) peca(ctx, lst[i], true, extra && extra(i, lst[i]));
    }

    // Superfície (vista de cima) da faixa mais alta.
    function superficie(ctx, m, f) {
      var g = m.g, L = f.top, rx = g.ihw(L), ry = rx * K, a = f.itens[0].def;
      ctx.save();
      ctx.beginPath(); ctx.ellipse(g.cx, L, rx + 1, ry + 1, 0, 0, Math.PI * 2);
      if (f.tipo === 'creme') {
        preencher(ctx, a.cima, a.cor, g.cx, L, TEX, TEX * 0.42);
        ctx.clip();
        // montinho central de colher
        ctx.beginPath(); ctx.ellipse(g.cx - rx * 0.08, L - ry * 0.25, rx * 0.62, ry * 0.75, -0.05, 0, Math.PI * 2);
        preencher(ctx, a.cima, a.cor, g.cx + 40, L, TEX, TEX * 0.42);
        ctx.strokeStyle = rgba(a.brilho, 0.5); ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(g.cx - rx * 0.08, L - ry * 0.25, rx * 0.62, ry * 0.75, -0.05, Math.PI * 1.05, Math.PI * 1.75); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(g.cx - rx * 0.1, L - ry * 0.32, rx * 0.3, ry * 0.36, 0, Math.PI * 1.1, Math.PI * 1.8); ctx.stroke();
      } else if (m.fundo) {
        preencher(ctx, m.fundo.cima, m.fundo.cor, g.cx, L, TEX, TEX * 0.42);
        if (m.v.tinta && f.itens.length === 1) { ctx.globalAlpha = m.v.tinta; ctx.fillStyle = a.cor; ctx.fill(); ctx.globalAlpha = 1; }
        if (m.v.vaos) { ctx.fillStyle = 'rgba(30,12,4,' + (m.v.vaos * 0.9) + ')'; ctx.fill(); }
      } else { ctx.fillStyle = FUNDO_NEUTRO; ctx.fill(); }
      ctx.restore();
      // sombra no fundo da superfície (perto da parede de trás)
      ctx.save(); ctx.beginPath(); ctx.ellipse(g.cx, L, rx + 1, ry + 1, 0, 0, Math.PI * 2); ctx.clip();
      var gr = ctx.createLinearGradient(0, L - ry, 0, L + ry);
      gr.addColorStop(0, 'rgba(0,0,0,0.28)'); gr.addColorStop(0.45, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.06)');
      ctx.fillStyle = gr; ctx.fillRect(g.cx - rx - 2, L - ry - 2, rx * 2 + 4, ry * 2 + 4);
      ctx.restore();
      for (var i = 0; i < f.pecasSup.length; i++) peca(ctx, f.pecasSup[i], m.v.sombra);
    }

    // Calda: poça na superfície + escorrido pela parede (por dentro do vidro).
    function caldas(ctx, m, prog) {
      var t = m.topo, g = m.g, L = t.L;
      t.caldas.forEach(function (c, ci) {
        var k = prog ? prog('calda:' + c.id) : 1; if (k <= 0) return;
        var d = c.def, r = rng(hash(c.id));
        // escorrido: fatias verticais da faixa "escorre" seguindo a frente da elipse
        var e = imgs.get(d.escorre);
        if (e) {
          ctx.save(); pathInterior(ctx, g); ctx.clip();
          var W = e.img.width, H = e.img.height, passo = 8, sw = passo / TEX, alt = H * TEX * (t.caldas.length > 1 ? 0.5 : 0.58) * m.v.escorre;
          var off = Math.round(r() * (W / sw)) * sw;
          var x0 = g.cx - t.rx - 2, i = 0;
          for (var x = x0; x < g.cx + t.rx + 2; x += passo, i++) {
            if (t.caldas.length > 1 && ((i >> 2) % 2) !== ci) continue;
            var sx = (off + i * sw) % W;
            ctx.drawImage(e.img, sx, 0, sw, H * k, x, g.frente(L, x) - 7, passo + 0.6, alt * k);
          }
          ctx.restore();
        }
        // poça
        ctx.save();
        ctx.beginPath();
        var n = 40, rr = (ci ? 0.62 : 1) * k;
        for (var j = 0; j <= n; j++) {
          var a = j / n * Math.PI * 2, w = 1 + (ci ? 0.08 : 0.03) * Math.sin(a * 5 + ci * 2);
          var px = g.cx + Math.cos(a) * t.rx * rr * w, py = L - 3 - ci * 6 + Math.sin(a) * t.ry * rr * w * 1.05 - (Math.sin(a) < 0 ? 0 : 0);
          if (j) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        ctx.closePath();
        preencher(ctx, d.cima, d.cor, g.cx + ci * 50, L, TEX, TEX * 0.42);
        // montinho: segunda elipse mais alta (cobertura acima do aro)
        ctx.beginPath(); ctx.ellipse(g.cx - t.rx * 0.04, L - 3 - t.ry * 0.55 - ci * 6, t.rx * 0.7 * rr, t.ry * 1.05 * rr, 0, 0, Math.PI * 2);
        preencher(ctx, d.cima, d.cor, g.cx + 31 + ci * 50, L - 9, TEX, TEX * 0.42);
        var dg = ctx.createLinearGradient(0, L - t.ry * 1.8, 0, L + t.ry);
        dg.addColorStop(0, 'rgba(255,255,255,0.16)'); dg.addColorStop(0.6, 'rgba(0,0,0,0)'); dg.addColorStop(1, 'rgba(0,0,0,0.18)');
        ctx.fillStyle = dg; ctx.fill();
        // reflexo de brilho no montinho
        var hy = L - 3 - t.ry * 0.55 - ci * 6;
        ctx.save(); ctx.lineCap = 'round';
        ctx.strokeStyle = rgba(d.brilho, 0.35); ctx.lineWidth = 7;
        ctx.beginPath(); ctx.ellipse(g.cx - t.rx * 0.04, hy, t.rx * 0.6 * rr, t.ry * 0.8 * rr, 0, Math.PI * 1.12, Math.PI * 1.55); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.ellipse(g.cx - t.rx * 0.04, hy, t.rx * 0.6 * rr, t.ry * 0.8 * rr, 0, Math.PI * 1.18, Math.PI * 1.45); ctx.stroke();
        // (v7: sem o fio branco na frente da poça; ele caía abaixo do aro, sobre o escorrido e a faixa de cima)
        ctx.restore();
        ctx.beginPath();
        for (var j2 = 0; j2 <= n; j2++) {
          var a2 = j2 / n * Math.PI * 2, w2 = 1 + (ci ? 0.08 : 0.03) * Math.sin(a2 * 5 + ci * 2);
          var px2 = g.cx + Math.cos(a2) * t.rx * rr * w2, py2 = L - 3 - ci * 6 + Math.sin(a2) * t.ry * rr * w2 * 1.05;
          if (j2) ctx.lineTo(px2, py2); else ctx.moveTo(px2, py2);
        }
        ctx.ellipse(g.cx - t.rx * 0.04, L - 3 - t.ry * 0.55 - ci * 6, t.rx * 0.7 * rr, t.ry * 1.05 * rr, 0, 0, Math.PI * 2);
        ctx.clip();
        ctx.strokeStyle = rgba(d.brilho, 0.45); ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(g.cx - t.rx * 0.15, L - 4, t.rx * 0.55 * rr, t.ry * 0.5 * rr, 0, Math.PI * 1.08, Math.PI * 1.7); ctx.stroke();
        var gl = ctx.createRadialGradient(g.cx - t.rx * 0.3, L - t.ry * 0.3, 1, g.cx - t.rx * 0.3, L - t.ry * 0.3, t.rx * 0.35);
        gl.addColorStop(0, 'rgba(255,255,255,0.35)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gl; ctx.fillRect(g.cx - t.rx, L - t.ry * 2, t.rx * 2, t.ry * 3);
        ctx.restore();
      });
    }
    function toppingsPecas(ctx, m, prog) {
      var t = m.topo;
      t.pecas.forEach(function (p) {
        var k = prog ? prog('peca:' + p.id) : 1; if (k <= 0) return;
        var ctxAlpha = ctx.globalAlpha;
        // sombra de contato na superfície
        var cy = p.ys + 2;
        var gr = ctx.createRadialGradient(p.x, cy, 1, p.x, cy, p.s * 0.45);
        gr.addColorStop(0, 'rgba(30,12,4,0.35)'); gr.addColorStop(1, 'rgba(30,12,4,0)');
        ctx.save(); ctx.globalAlpha = ctxAlpha * clamp((k - 0.6) / 0.4, 0, 1); ctx.translate(p.x, cy); ctx.scale(1, 0.32); ctx.translate(-p.x, -cy);
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(p.x, cy, p.s * 0.45, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        var dy = -(1 - bounce(k)) * (p.y + 160);
        if (p.enfiado) {
          // só o que fica acima do creme aparece: tudo acima da superfície + a meia-elipse da frente do furo
          ctx.save(); ctx.beginPath();
          ctx.rect(p.x - p.s, p.ys - p.s * 2, p.s * 2, p.s * 2);
          ctx.ellipse(p.x, p.ys - 0.5, p.s * 0.3, p.s * 0.07, 0, 0, Math.PI);
          ctx.clip();
        }
        peca(ctx, p, k >= 1, { dx: 0, dy: dy, rot: (1 - k) * 0.8 });
        if (p.enfiado) {
          ctx.restore();
          // beirinha de creme em volta da peça, na frente (só depois de pousar)
          if (k >= 1) {
            ctx.save(); ctx.globalAlpha = ctxAlpha * 0.55;
            ctx.beginPath(); ctx.ellipse(p.x, p.ys + p.s * 0.02, p.s * 0.16, p.s * 0.035, 0, 0.15, Math.PI - 0.15);
            ctx.strokeStyle = 'rgba(40,16,6,0.9)'; ctx.lineWidth = Math.max(1, p.s * 0.025); ctx.stroke(); ctx.restore();
          }
        }
      });
    }

    // Vidro de trás + sombra no chão (cache por tamanho).
    function vidroTras(ctx, g) {
      var sg = ctx.createRadialGradient(g.cx, g.yB + 2, 4, g.cx, g.yB + 2, g.base * 1.6);
      sg.addColorStop(0, 'rgba(70,30,40,0.28)'); sg.addColorStop(0.6, 'rgba(70,30,40,0.10)'); sg.addColorStop(1, 'rgba(70,30,40,0)');
      ctx.save(); ctx.translate(g.cx, g.yB + 2); ctx.scale(1, 0.22); ctx.translate(-g.cx, -(g.yB + 2));
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(g.cx, g.yB + 2, g.base * 1.6, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      // corpo (vidro levemente leitoso)
      ctx.beginPath();
      ctx.moveTo(g.cx - g.topo, g.yR); ctx.lineTo(g.cx - g.base, g.yB);
      ctx.ellipse(g.cx, g.yB, g.base, g.base * K, 0, Math.PI, 0, true);
      ctx.lineTo(g.cx + g.topo, g.yR);
      ctx.ellipse(g.cx, g.yR, g.topo, g.rimRy, 0, 0, Math.PI, true);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fill();
      // aro de trás
      ctx.beginPath(); ctx.ellipse(g.cx, g.yR, g.topo - 1.5, g.rimRy - 1, 0, Math.PI, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(120,110,130,0.25)'; ctx.lineWidth = 1; ctx.stroke();
    }
    // Vidro da frente: sombreamento cilíndrico, reflexos, paredes, aro e fundo grosso.
    function vidroFrente(ctx, g) {
      ctx.save(); pathInterior(ctx, g, 'aro'); ctx.clip();
      var w = g.topo, gr = ctx.createLinearGradient(g.cx - w, 0, g.cx + w, 0);
      gr.addColorStop(0, 'rgba(20,8,10,0.42)'); gr.addColorStop(0.1, 'rgba(20,8,10,0.12)'); gr.addColorStop(0.22, 'rgba(255,255,255,0.05)');
      gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(0.82, 'rgba(20,8,10,0.06)'); gr.addColorStop(0.95, 'rgba(20,8,10,0.3)'); gr.addColorStop(1, 'rgba(20,8,10,0.45)');
      ctx.fillStyle = gr; ctx.fillRect(g.cx - w - 5, g.yR - 100, w * 2 + 10, g.yB - g.yR + 140);
      ctx.restore();
      // reflexos verticais (seguem a inclinação da parede)
      function faixa(fr, larg, a0) {
        var y0 = g.yR + 14, y1 = g.yB - 22;
        var xa = g.cx - g.hw(y0) + (g.hw(y0) * 2) * fr, xb = g.cx - g.hw(y1) + (g.hw(y1) * 2) * fr;
        var lg = ctx.createLinearGradient(0, y0, 0, y1);
        lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.12, 'rgba(255,255,255,' + a0 + ')'); lg.addColorStop(0.7, 'rgba(255,255,255,' + (a0 * 0.8) + ')'); lg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = lg; ctx.beginPath(); ctx.moveTo(xa, y0); ctx.lineTo(xa + larg, y0); ctx.lineTo(xb + larg * 0.8, y1); ctx.lineTo(xb, y1); ctx.closePath(); ctx.fill();
      }
      faixa(0.07, 16, 0.32); faixa(0.155, 5, 0.55); faixa(0.86, 9, 0.22); faixa(0.93, 3, 0.45);
      // paredes
      ctx.lineCap = 'round';
      [[-1], [1]].forEach(function (s) {
        ctx.beginPath(); ctx.moveTo(g.cx + s[0] * g.topo, g.yR); ctx.lineTo(g.cx + s[0] * g.base, g.yB);
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2.2; ctx.stroke();
        ctx.strokeStyle = 'rgba(90,70,90,0.35)'; ctx.lineWidth = 0.8; ctx.stroke();
      });
      // fundo grosso
      ctx.beginPath(); ctx.ellipse(g.cx, g.yB, g.base, g.base * K, 0, 0, Math.PI);
      ctx.lineTo(g.cx - g.ihw(g.yBi), g.yBi); ctx.ellipse(g.cx, g.yBi, g.ihw(g.yBi), g.ihw(g.yBi) * K, 0, Math.PI, 0, true); ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fill();
      ctx.beginPath(); ctx.ellipse(g.cx, g.yB, g.base, g.base * K, 0, 0.05, Math.PI - 0.05);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(90,70,90,0.3)'; ctx.lineWidth = 1; ctx.stroke();
      // aro da frente (borda enrolada)
      ctx.beginPath(); ctx.ellipse(g.cx, g.yR, g.topo + 1, g.rimRy + 1, 0, 0, Math.PI);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 4.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(110,90,110,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(g.cx, g.yR + 2.6, g.topo + 1, g.rimRy + 1, 0, 0.02, Math.PI - 0.02); ctx.stroke();
      // v7: a metade de trás do aro fica só no vidro de trás (vidroTras). Desenhada aqui, ela passava por cima do
      // montinho de calda e dos toppings como uma linha branca cortando o topo.
    }

    return { faixaFill: faixaFill, faixaDeco: faixaDeco, superficie: superficie, caldas: caldas, toppingsPecas: toppingsPecas,
      vidroTras: vidroTras, vidroFrente: vidroFrente, peca: peca, curva: curva };
  }

  // ---------- motor ----------
  // Enquadramento (K3, M1): a parte do palco que aparece no canvas. Em vez do palco inteiro (o copo de 250 ml ficava
  // com metade da altura vazia), mostra o copo com folga só para os toppings em cima e a sombra embaixo. Para o
  // tamanho continuar perceptível, o enquadramento de um copo menor nunca fica abaixo de 75% do maior.
  // v7: folga do topo maior (era 100) para a peça única do topo, que agora é grande, caber no quadro.
  var RESERVA_TOPO = 135, RESERVA_BASE = 22, FOLGA_LADO = 30, MIN_REL = 0.75;
  function enquadre(mapa, cp) {
    var copos = (mapa && mapa.copo) || {}, maxH = 0, maxW = 0;
    Object.keys(copos).forEach(function (k) {
      maxH = Math.max(maxH, copos[k].altura + RESERVA_TOPO + RESERVA_BASE);
      maxW = Math.max(maxW, copos[k].boca + FOLGA_LADO * 2);
    });
    if (!cp) return { x0: 0, y0: 0, w: PALCO_W, h: PALCO_H };
    var h = Math.max(cp.altura + RESERVA_TOPO + RESERVA_BASE, maxH * MIN_REL);
    var w = Math.max(cp.boca + FOLGA_LADO * 2, maxW * MIN_REL);
    return { x0: PALCO_W / 2 - w / 2, y0: BASE_Y + RESERVA_BASE - h, w: w, h: h };
  }

  function criar(cv, opcoes) {
    opcoes = opcoes || {};
    var mapa = opcoes.mapa || root.COPO_V2_ASSETS;
    var ctx = cv.getContext('2d');
    if (!ctx || !mapa) throw new Error('canvas indisponível');
    var imgs = Imagens(opcoes.base || mapa.base);
    var D = Desenho(imgs, mapa);
    var reduz = opcoes.reduzirMovimento != null ? opcoes.reduzirMovimento
      : !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var vista = null, atual = null, cacheVidro = {}, sprites = {}, anim = null, raf = 0, versao = 0;
    var medidor = null;

    function medir(cp) {
      // até 2x: em tela 3x a diferença quase não aparece (texturas de foto) e cada troca custa ~40% menos
      var dpr = Math.min(root.devicePixelRatio || 1, opcoes.dprMax || 2);
      var r = cv.getBoundingClientRect(), w = Math.max(1, r.width), h = Math.max(1, r.height);
      var q = enquadre(mapa, cp || (atual && atual.cp));
      var s = Math.min(w / q.w, h / q.h);
      var W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      var v = { k: s * dpr, ox: ((w - q.w * s) / 2 - q.x0 * s) * dpr, oy: ((h - q.h * s) / 2 - q.y0 * s) * dpr, W: W, H: H };
      var mudou = !vista || v.k !== vista.k || v.W !== vista.W || v.H !== vista.H || v.ox !== vista.ox || v.oy !== vista.oy;
      vista = v;
      if (mudou) { cacheVidro = {}; sprites = {}; }
      return v;
    }
    function aplicar(c, v) { c.setTransform(v.k, 0, 0, v.k, v.ox, v.oy); }

    function vidro(lado, m) {
      var chave = lado + m.cp.altura;
      if (!cacheVidro[chave]) {
        var c = canvas(vista.W, vista.H), x = c.getContext('2d'); aplicar(x, vista);
        if (lado === 't') D.vidroTras(x, m.g); else D.vidroFrente(x, m.g);
        cacheVidro[chave] = c;
      }
      return cacheVidro[chave];
    }

    // Pré-render de uma faixa: preenchimento, peças da borda, superfície (cada uma num canvas recortado).
    function spriteFaixa(m, f, baixo) {
      var g = m.g, margem = 70;
      var y0 = f.top - g.ihw(f.top) * K - margem, y1 = f.bot + g.ihw(f.bot) * K + margem;
      var x0 = g.cx - g.topo - 12, w = g.topo * 2 + 24;
      function novo(desenhar) {
        var c = canvas(w * vista.k, (y1 - y0) * vista.k), x = c.getContext('2d');
        x.setTransform(vista.k, 0, 0, vista.k, -x0 * vista.k, -y0 * vista.k);
        x.save(); pathInterior(x, g); x.clip(); desenhar(x); x.restore();
        return c;
      }
      var sp = { x0: x0, y0: y0, y1: y1, w: w, top: f.top, bot: f.bot };
      sp.fill = novo(function (x) { D.faixaFill(x, m, f, baixo); });
      sp.deco = f.pecasBorda.lista.length ? novo(function (x) { D.faixaDeco(x, m, f); }) : null;
      if (f.i === m.faixas.length - 1) {
        var ys0 = f.top - 140, ys1 = f.top + g.ihw(f.top) * K + 40;
        var c = canvas(w * vista.k, (ys1 - ys0) * vista.k), x = c.getContext('2d');
        x.setTransform(vista.k, 0, 0, vista.k, -x0 * vista.k, -ys0 * vista.k);
        x.save(); pathInterior(x, g, g.yR - 300); x.clip(); D.superficie(x, m, f); x.restore();
        sp.sup = c; sp.sy0 = ys0; sp.sy1 = ys1;
      }
      return sp;
    }
    // Reaproveita o sprite da faixa que não mudou (mesmos níveis, vizinha de baixo e peças da borda): trocar só o
    // topping, por exemplo, não redesenha nenhuma faixa.
    function assinatura(m, f, i) {
      var b = m.faixas[i - 1], l = f.pecasBorda.lista, p = l[0], s = f.pecasSup, q = s[0];
      return [f.chave, f.semente, f.top, f.bot, m.v.id, f.tipo === 'pecas' ? m.fundoId : '', b ? b.chave + ':' + b.top : '', i === m.faixas.length - 1 ? 1 : 0, m.cp.altura,
        f.pecasBorda.dono || '', l.length, p ? p.x.toFixed(1) + ',' + p.y.toFixed(1) : '',
        s.length, q ? q.x.toFixed(1) + ',' + q.y.toFixed(1) : ''].join('|');
    }
    function spritesDe(m, velhos) {
      var out = {};
      m.faixas.forEach(function (f, i) {
        var sig = assinatura(m, f, i), v = velhos && velhos[f.chave];
        if (v && v.sig === sig) { out[f.chave] = v; return; }
        out[f.chave] = spriteFaixa(m, f, m.faixas[i - 1]);
        out[f.chave].dono = f.pecasBorda.dono;
        out[f.chave].sig = sig;
      });
      return out;
    }

    // Desenha um sprite mapeando seus níveis (top/bot) para níveis atuais.
    function desenharSprite(c, sp, img, topAgora, botAgora, alpha, dy) {
      if (!img) return;
      var esc = (botAgora - topAgora) / ((sp.bot - sp.top) || 1);
      var ya = topAgora + (sp.y0 - sp.top) * esc + (dy || 0), yb = topAgora + (sp.y1 - sp.top) * esc + (dy || 0);
      c.globalAlpha = alpha == null ? 1 : alpha;
      c.drawImage(img, sp.x0, ya, sp.w, yb - ya);
      c.globalAlpha = 1;
    }

    function quadro(agora) {
      var m = atual; if (!m || !vista) return;
      var v = vista, c = ctx;
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, v.W, v.H);
      c.drawImage(vidro('t', m), 0, 0);
      aplicar(c, v);
      var a = anim, t = 1;
      if (a) t = clamp((agora - a.inicio) / a.dur, 0, 1);
      var e = easeInOut(t);
      var g = m.g;

      c.save(); pathInterior(c, g, g.yR - 300); c.clip();
      // faixas que saem: sobem e somem
      if (a) a.saem.forEach(function (s) {
        desenharSprite(c, s.sp, s.sp.fill, s.sp.top, s.sp.bot, 1 - e, -70 * e);
        desenharSprite(c, s.sp, s.sp.deco, s.sp.top, s.sp.bot, 1 - e, -70 * e);
      });
      // níveis atuais (interpolados)
      var niveis = m.faixas.map(function (f) {
        var de = a && a.antes[f.chave];
        if (!de) return { top: f.top, bot: f.bot };
        return { top: lerp(de.top, f.top, e), bot: lerp(de.bot, f.bot, e) };
      });
      var entrando = a ? a.entram : {};
      m.faixas.forEach(function (f, i) {
        var sp = sprites[f.chave], n = niveis[i];
        if (entrando[f.chave]) {
          // enche de baixo para cima (despejar / acomodar)
          var nivel = lerp(n.bot, n.top, easeOut(clamp(t * 1.25, 0, 1)));
          c.save();
          c.beginPath();
          var x0 = g.cx - g.topo - 12;
          c.moveTo(x0, nivel); for (var x = x0; x <= g.cx + g.topo + 12; x += 8) c.lineTo(x, g.frente(nivel, x) + Math.sin(x * 0.05 + t * 9) * 3);
          c.lineTo(g.cx + g.topo + 12, g.yB + 40); c.lineTo(x0, g.yB + 40); c.closePath(); c.clip();
          desenharSprite(c, sp, sp.fill, n.top, n.bot);
          c.restore();
          if (f.tipo === 'creme' && t < 0.8) { // fio de brigadeiro caindo
            var d = f.itens[0].def, larg = 14 * (1 - t * 0.6);
            var lg = c.createLinearGradient(g.cx - larg, 0, g.cx + larg, 0);
            lg.addColorStop(0, d.cor); lg.addColorStop(0.35, rgba(d.brilho, 0.9)); lg.addColorStop(0.6, d.cor); lg.addColorStop(1, d.cor);
            c.fillStyle = lg; c.globalAlpha = clamp((0.8 - t) * 5, 0, 1);
            c.beginPath(); c.moveTo(g.cx + 8 - larg / 2, g.yR - 300); c.lineTo(g.cx + 8 + larg / 2, g.yR - 300);
            c.lineTo(g.cx + 8 + larg * 0.6, nivel + 6); c.lineTo(g.cx + 8 - larg * 0.6, nivel + 6); c.closePath(); c.fill();
            c.globalAlpha = 1;
          }
        } else desenharSprite(c, sp, sp.fill, n.top, n.bot);
      });
      m.faixas.forEach(function (f, i) {
        var sp = sprites[f.chave], n = niveis[i];
        var donoEntrando = sp.dono && entrando[sp.dono];
        if (donoEntrando && sp.deco) {
          // peças da borda caem uma a uma (ao vivo), depois o sprite assume
          var lst = f.pecasBorda.lista, esc = (n.bot - n.top) / ((f.bot - f.top) || 1);
          for (var k = 0; k < lst.length; k++) {
            var p = lst[k], atraso = (k / lst.length) * 0.45, u = clamp((t - atraso) / 0.55, 0, 1);
            if (u <= 0) continue;
            var ya = n.top + (p.y - f.top) * esc;
            D.peca(c, p, false, { dx: 0, dy: (ya - p.y) - (1 - bounce(u)) * (ya - g.yR + 220), rot: (1 - u) * 1.5 });
          }
        } else desenharSprite(c, sp, sp.deco, n.top, n.bot);
        if (sp.sup) {
          var al = entrando[f.chave] ? clamp((t - 0.55) / 0.45, 0, 1) : 1;
          var esc2 = 1, ys = n.top - f.top;
          if (al > 0) { c.globalAlpha = al; c.drawImage(sp.sup, sp.x0, sp.sy0 + ys, sp.w, (sp.sy1 - sp.sy0) * esc2); c.globalAlpha = 1; }
        }
      });
      c.restore();

      // toppings (ao vivo: poucos elementos)
      var prog = null;
      if (a) prog = function (id) { return a.topEntram[id] ? clamp(t * 1.1, 0, 1) : 1; };
      if (a) a.topSaem.forEach(function (s) {
        c.save(); c.globalAlpha = 1 - e; c.translate(0, -60 * e);
        if (s.tipo === 'calda') D.caldas(c, s.m, function (id) { return id === 'calda:' + s.id ? 1 : 0; });
        else D.toppingsPecas(c, s.m, function (id) { return id === 'peca:' + s.id ? 1 : 0; });
        c.restore();
      });
      D.caldas(c, m, prog);
      D.toppingsPecas(c, m, prog);

      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(vidro('f', m), 0, 0);
      if (medidor) medidor(agora);
    }

    function laco(agora) {
      raf = 0;
      quadro(agora);
      if (anim && agora - anim.inicio < anim.dur) raf = root.requestAnimationFrame(laco);
      else if (anim) { anim = null; quadro(agora); if (opcoes.aoTerminar) opcoes.aoTerminar(); }
    }

    function srcs(m) {
      var l = [];
      // v7: recheio e fruta são só peças (folha); o fundo delas é o creme do brigadeiro (já está nas faixas creme)
      m.faixas.forEach(function (f) { f.itens.forEach(function (it) { var d = it.def; l.push(d.lado, d.cima, d.pecas && d.pecas.src); }); });
      if (m.fundo) l.push(m.fundo.lado, m.fundo.cima);
      m.toppings.forEach(function (it) { var d = it.def; l.push(d.cima, d.escorre, d.pecas && d.pecas.src); });
      return l.filter(Boolean);
    }

    function definir(estado, op) {
      op = op || {};
      var minha = ++versao;
      var novo = montar(mapa, estado);
      return Promise.all(srcs(novo).map(imgs.carregar)).then(function () {
        if (minha !== versao) return;
        assentarToppings(novo, imgs);
        if (raf) { root.cancelAnimationFrame(raf); raf = 0; }
        medir(novo.cp);
        var velho = atual; // animação interrompida: a nova começa do estado final da anterior
        anim = null;
        var spVelhos = sprites;
        sprites = spritesDe(novo, spVelhos);
        var animar = op.animar && !reduz && velho && velho.cp === novo.cp;
        if (animar) {
          var antes = {}, entram = {}, saem = [], topEntram = {}, topSaem = [];
          velho.faixas.forEach(function (f) { antes[f.chave] = { top: f.top, bot: f.bot }; });
          novo.faixas.forEach(function (f) { if (!antes[f.chave]) entram[f.chave] = true; });
          velho.faixas.forEach(function (f) { if (!sprites[f.chave] && spVelhos[f.chave]) saem.push({ sp: spVelhos[f.chave] }); });
          var tv = {}; velho.toppings.forEach(function (x) { tv[x.id] = x; });
          var tn = {}; novo.toppings.forEach(function (x) { tn[x.id] = x; });
          novo.toppings.forEach(function (x) { if (!tv[x.id]) topEntram[(x.def.tipo === 'calda' ? 'calda:' : 'peca:') + x.id] = true; });
          velho.toppings.forEach(function (x) { if (!tn[x.id]) topSaem.push({ id: x.id, tipo: x.def.tipo, m: velho }); });
          // mudança de layout dos toppings (ex.: 1 -> 2 peças) também cai de novo
          if (Object.keys(topEntram).length && novo.topo.pecas.length) novo.topo.pecas.forEach(function (p) { topEntram['peca:' + p.id] = true; });
          var temAlgo = Object.keys(entram).length || saem.length || Object.keys(topEntram).length || topSaem.length;
          var mudouNivel = novo.faixas.some(function (f) { var a0 = antes[f.chave]; return a0 && (a0.top !== f.top || a0.bot !== f.bot); });
          if (temAlgo || mudouNivel) anim = { inicio: performance.now(), dur: op.dur || DUR, antes: antes, entram: entram, saem: saem, topEntram: topEntram, topSaem: topSaem };
        }
        atual = novo;
        if (anim) raf = root.requestAnimationFrame(laco); else quadro(performance.now());
      });
    }

    function descricao() {
      var m = atual; if (!m) return '';
      var nomes = [];
      m.faixas.forEach(function (f) { if (f.andar === 2) return; var n = f.itens.map(function (i) { return i.def.nome; }); nomes.push(n.length > 1 ? n.slice(0, -1).join(', ') + ' e ' + n[n.length - 1] : n[0]); });
      var tops = m.toppings.map(function (t) { return t.def.nome; });
      var s = 'Seu ' + m.cp.nome;
      if (!nomes.length && !tops.length) return s + ', ainda vazio.';
      s += ': ' + (nomes.length ? nomes.join(', ') : 'sem camadas');
      if (tops.length) s += ', com ' + (tops.length > 1 ? tops.slice(0, -1).join(', ') + ' e ' + tops[tops.length - 1] : tops[0]) + ' por cima';
      return s + '.';
    }

    // Foto 1080x1350 (4:5) com fundo da loja, logo e @.
    function foto(op) {
      op = op || {};
      var m = atual; if (!m) return Promise.reject(new Error('copo vazio'));
      var W = 1080, H = 1350, c = canvas(W, H), x = c.getContext('2d');
      var bg = x.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#ffe3ec'); bg.addColorStop(1, '#ffc7d8');
      x.fillStyle = bg; x.fillRect(0, 0, W, H);
      // B1: copo grande entre a logo (topo, até 190 px) e o @ (rodapé, a partir de ~1250 px)
      var q = enquadre(mapa, m.cp), Y0 = 200, Y1 = H - 110;
      var k = Math.min(W * 0.92 / q.w, (Y1 - Y0) / q.h);
      var v = { k: k, ox: (W - q.w * k) / 2 - q.x0 * k, oy: Y0 + (Y1 - Y0 - q.h * k) / 2 - q.y0 * k, W: W, H: H };
      x.setTransform(v.k, 0, 0, v.k, v.ox, v.oy);
      D.vidroTras(x, m.g);
      x.save(); pathInterior(x, m.g, m.g.yR - 300); x.clip();
      m.faixas.forEach(function (f, i) { x.save(); pathInterior(x, m.g); x.clip(); D.faixaFill(x, m, f, m.faixas[i - 1]); x.restore(); });
      m.faixas.forEach(function (f) { x.save(); pathInterior(x, m.g); x.clip(); D.faixaDeco(x, m, f); x.restore(); });
      var topo = m.faixas[m.faixas.length - 1]; if (topo) D.superficie(x, m, topo);
      x.restore();
      D.caldas(x, m); D.toppingsPecas(x, m); D.vidroFrente(x, m.g);
      x.setTransform(1, 0, 0, 1, 0, 0);
      var fonte = op.fonte || 'Fredoka, system-ui, sans-serif';
      x.fillStyle = '#9c2a40'; x.textAlign = 'center';
      x.font = '600 46px ' + fonte; x.fillText(op.arroba || '@docinhosdagigioz', W / 2, H - 60);
      var desenhaLogo = function (img) {
        if (img) { var s = 150; x.save(); x.beginPath(); x.arc(W / 2, 40 + s / 2, s / 2, 0, Math.PI * 2); x.clip(); x.drawImage(img, W / 2 - s / 2, 40, s, s); x.restore(); }
        return new Promise(function (res) { c.toBlob(res, 'image/png'); });
      };
      if (!op.logo) return desenhaLogo(null);
      return new Promise(function (res) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = op.logo; }).then(desenhaLogo);
    }

    function redimensionar() { if (!atual) return; medir(); sprites = spritesDe(atual); quadro(performance.now()); }

    return {
      definir: definir,
      descricao: descricao,
      foto: foto,
      redimensionar: redimensionar,
      animando: function () { return !!anim; },
      destruir: function () { versao++; if (raf) root.cancelAnimationFrame(raf); raf = 0; anim = null; atual = null; sprites = {}; cacheVidro = {}; },
      medidor: function (fn) { medidor = fn; },
      _montar: function (e) { return montar(mapa, e); }
    };
  }

  // Pré-carregamento leve: uma imagem por vez, com o navegador ocioso; já decodifica e prepara sombra e silhueta das
  // folhas de peças (o que dava o pico de ~180 ms na 1ª aparição). itens = [{ camada, id }] (null = o mapa todo).
  // continuar() opcional: devolve false para parar (ex.: modal fechou).
  function precarregar(mapa, itens, continuar) {
    mapa = mapa || root.COPO_V2_ASSETS;
    if (!mapa || typeof Image === 'undefined') return Promise.resolve(0);
    var imgs = Imagens(mapa.base), fila = [], vistos = {};
    if (!itens) { itens = []; mapa.camadas.forEach(function (c) { Object.keys(mapa[c] || {}).forEach(function (id) { itens.push({ camada: c, id: id }); }); }); }
    itens.forEach(function (it) {
      var d = mapa[it.camada] && mapa[it.camada][it.id]; if (!d) return;
      [d.lado, d.cima, d.escorre].forEach(function (s) { if (s && !vistos[s]) { vistos[s] = 1; fila.push({ src: s }); } });
      if (d.pecas && !vistos[d.pecas.src]) { vistos[d.pecas.src] = 1; fila.push({ src: d.pecas.src, folha: d.pecas }); }
    });
    var ocioso = root.requestIdleCallback ? function (fn) { root.requestIdleCallback(fn, { timeout: 800 }); } : function (fn) { setTimeout(fn, 30); };
    var n = 0;
    return new Promise(function (res) {
      function proxima() {
        if (!fila.length || (continuar && !continuar())) { res(n); return; }
        var it = fila.shift();
        imgs.carregar(it.src).then(function () {
          ocioso(function () {
            try {
              if (it.folha && imgs.get(it.src)) {
                imgs.sombra(it.src);
                imgs.pontos(it.folha, 0); // lê a folha inteira de uma vez
              }
            } catch (e) { /* só aquecimento */ }
            n++; proxima();
          });
        });
      }
      proxima();
    });
  }

  root.CopoV2 = { criar: criar, precarregar: precarregar, PALCO_W: PALCO_W, PALCO_H: PALCO_H, _montar: montar };
})(typeof window !== 'undefined' ? window : this);
