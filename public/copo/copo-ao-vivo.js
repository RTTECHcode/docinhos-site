/* Copo ao vivo (v5 B3): o cliente vê o "Monte seu copo" sendo montado enquanto escolhe as opções.
 *
 * Só desenho. Preço e validação continuam no servidor; nada aqui calcula preço nem bloqueia o pedido.
 * Se qualquer coisa falhar (erro, navegador antigo, CSS ou SVG que não carregou), o módulo some em silêncio e o
 * "Monte seu copo" funciona como antes: toda a API pública está dentro de try/catch e mount() devolve null.
 *
 * Arquivos: /copo/copo-mapa.js (antes deste), /copo/copo-ao-vivo.js, /copo/copo-ao-vivo.css, /images/copo/*.svg.
 *
 * API (global, sem módulos ES):
 *   CopoAoVivo.mount(container, product)  -> instância | null
 *       Cria o desenho dentro de `container` (product = activeProduct do app.js; usado só para pré-carregar os SVG).
 *   instância.update({ sizeName, items: [{ id, name, groupLabel }] })
 *       Estado atual completo. A ordem de escolha é guardada pelo próprio módulo (item novo vai por cima dos já
 *       escolhidos da mesma camada), então a ordem do array não importa.
 *   instância.destroy()
 *   CopoAoVivo.fromSelection(product, sel) -> { sizeName, items }   (lê sel.size e sel.extras do app.js)
 *   CopoAoVivo.eligible(product)          -> true se o produto tem grupo de brigadeiro (o "Monte seu copo")
 *   CopoAoVivo.LAYER_ORDER, CopoAoVivo.classifyGroup(label), CopoAoVivo.sortGroups(groups, labelOf?)
 *
 * Integração na V3 (public/app.js e public/index.html):
 *  1. index.html: <link rel="stylesheet" href="/copo/copo-ao-vivo.css"> depois de /styles.css, e antes de app.js:
 *       <script src="/copo/copo-mapa.js" defer></script><script src="/copo/copo-ao-vivo.js" defer></script>
 *  2. app.js, variável no topo junto de `let activeProduct = null;`:   let copoVivo = null;
 *  3. openProduct(): logo no início, `if (copoVivo) { copoVivo.destroy(); copoVivo = null; }`.
 *     Etapas na ordem das camadas (recheio antes da fruta): depois de montar `pmGroups`, se
 *     `window.CopoAoVivo && CopoAoVivo.eligible(activeProduct)`, faça `pmGroups = CopoAoVivo.sortGroups(pmGroups);`
 *     (estável; grupo desconhecido fica junto dos complementos, antes do topping).
 *     No template, um lugar para o desenho, ex. logo depois de .pm-photo: `<div class="pm-copo" id="pm-copo"></div>`
 *     (ou no lugar da foto). Depois do innerHTML e antes de updatePmTotal():
 *       const host = document.querySelector('#pm-copo');
 *       if (host && window.CopoAoVivo && CopoAoVivo.eligible(activeProduct)) copoVivo = CopoAoVivo.mount(host, activeProduct);
 *  4. updatePmTotal() (já roda na abertura e a cada escolha de tamanho, grupo e +/−), no fim:
 *       if (copoVivo && activeProduct) copoVivo.update(CopoAoVivo.fromSelection(activeProduct, sel));
 *  5. Ao fechar o modal do produto, em modalHooks (o hook precisa de open e close):
 *       '#product-modal': { open() {}, close() { ... destroy() depois da animação de fechar ... } }
 *     destroy() tira o desenho do DOM e libera os timers; o próximo openProduct() também destrói.
 *  Feito na V3 (v5): app.js (copoVivo, openProduct, updatePmTotal, modalHooks['#product-modal']), index.html e
 *  styles.css (.pm-copo: grudado no topo do painel, compacto, no lugar da foto; #pm-copo vazio some e a foto volta).
 *  O desenho é aria-hidden; a lista "Seu copo: ..." (aria-live polite) vem junto.
 */
(function () {
  'use strict';
  var M = window.CopoMapa;
  var NS = 'http://www.w3.org/2000/svg';
  var XLINK = 'http://www.w3.org/1999/xlink';
  var BASE = '/images/copo/';

  // Geometria, em unidades do "miolo" do copo (caixa interna 160 x 292; a borda fica 82 abaixo do topo dessa caixa).
  var W = 160, H = 292, CHEIO = 204; // CHEIO: altura máxima das camadas (a borda está em 210)
  var ALTURA = { brig: 36, creme: 32, calda: 48 }; // altura do elemento por tipo (o pedaço usa a da camada)
  var CAMADA = {
    brigadeiro: { passo: 33, alturaPedaco: 34 },
    recheio: { passo: 26, alturaPedaco: 32 },
    fruta: { passo: 22, alturaPedaco: 30 },
    complemento: { passo: 15, alturaPedaco: 24 }
  };
  var GENERICO_TIPO = { brig: 'brig-generico', creme: 'creme-generico', pedaco: 'pedaco-generico', calda: 'calda-generica', peca: null };
  var SAIDA_MS = 340;

  // ---------- Carregamento dos SVG (viram <symbol> num <svg> escondido, reaproveitados com <use>) ----------
  var TAGS = { g: 1, path: 1, circle: 1, ellipse: 1, rect: 1, line: 1, polygon: 1, polyline: 1 };
  var ATTRS = /^(d|cx|cy|r|rx|ry|x|y|x1|y1|x2|y2|width|height|points|fill|fill-opacity|fill-rule|stroke|stroke-width|stroke-opacity|stroke-linecap|stroke-linejoin|stroke-dasharray|stroke-dashoffset|opacity|transform)$/;
  var cache = {};
  var defs = null;

  function defsSvg() {
    if (defs && defs.isConnected) return defs;
    defs = document.createElementNS(NS, 'svg');
    defs.setAttribute('class', 'cv-defs');
    defs.setAttribute('aria-hidden', 'true');
    defs.setAttribute('focusable', 'false');
    defs.setAttribute('width', '0');
    defs.setAttribute('height', '0');
    defs.style.setProperty('position', 'absolute');
    defs.style.setProperty('overflow', 'hidden');
    document.body.appendChild(defs);
    // símbolos já carregados por outra instância (ex.: o <svg> anterior saiu do DOM) voltam para o novo
    for (var k in cache) if (cache[k].sym) defs.appendChild(cache[k].sym);
    return defs;
  }
  // Copia só elementos e atributos de desenho (o arquivo é nosso, mas trocar o SVG não deve abrir brecha).
  function copiar(src, dst) {
    for (var c = src.firstChild; c; c = c.nextSibling) {
      if (c.nodeType !== 1 || !TAGS[c.localName]) continue;
      var el = document.createElementNS(NS, c.localName);
      for (var i = 0; i < c.attributes.length; i++) {
        var a = c.attributes[i];
        if (ATTRS.test(a.name) && !/url\(|script:/i.test(a.value)) el.setAttribute(a.name, a.value);
      }
      copiar(c, el);
      dst.appendChild(el);
    }
  }
  // Promise<boolean>: true quando o símbolo #cv-a-<arte> está pronto.
  function carregar(arte) {
    if (!arte) return Promise.resolve(false);
    if (cache[arte]) return cache[arte].p;
    var entry = { sym: null, p: null };
    cache[arte] = entry;
    entry.p = fetch(BASE + arte + '.svg', { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('svg ' + r.status); return r.text(); })
      .then(function (txt) {
        var doc = new DOMParser().parseFromString(txt, 'image/svg+xml');
        var root = doc.documentElement;
        if (!root || root.localName !== 'svg' || doc.getElementsByTagName('parsererror').length) throw new Error('svg inválido');
        var sym = document.createElementNS(NS, 'symbol');
        sym.setAttribute('id', 'cv-a-' + arte);
        sym.setAttribute('viewBox', root.getAttribute('viewBox') || '0 0 100 100');
        copiar(root, sym);
        entry.sym = sym;
        defsSvg().appendChild(sym);
        return true;
      })
      .catch(function () { return false; });
    return entry.p;
  }
  // Arte pedida ou, se falhar, a genérica do mesmo tipo. Promise<{ arte, generico } | null>.
  function carregarComReserva(info) {
    return carregar(info.arte).then(function (ok) {
      if (ok) return { arte: info.arte, generico: info.generico };
      var g = GENERICO_TIPO[info.tipo];
      if (!g || g === info.arte) return null;
      return carregar(g).then(function (ok2) { return ok2 ? { arte: g, generico: true } : null; });
    });
  }

  // ---------- Pedacinhos de DOM ----------
  function svgUse(arte, viewBox, cls) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', cls);
    s.setAttribute('viewBox', viewBox);
    s.setAttribute('preserveAspectRatio', 'none');
    s.setAttribute('focusable', 'false');
    var u = document.createElementNS(NS, 'use');
    u.setAttribute('href', '#cv-a-' + arte);
    u.setAttributeNS(XLINK, 'xlink:href', '#cv-a-' + arte);
    s.appendChild(u);
    return s;
  }
  function div(cls) { var d = document.createElement('div'); d.className = cls; return d; }
  function pct(n) { return (Math.round(n * 1000) / 1000) + '%'; }
  function rng(seed) { var s = (seed * 9301 + 49297) % 233280 || 1; return function () { s = (s * 9301 + 49297) % 233280; return s / 233280; }; }
  // requestIdleCallback quando houver (Safari não tem): devolve um cancelador.
  function ocioso(fn) {
    if (window.requestIdleCallback) { var id = requestIdleCallback(fn, { timeout: 1200 }); return function () { cancelIdleCallback(id); }; }
    var t = setTimeout(fn, 60);
    return function () { clearTimeout(t); };
  }
  function reduzido() { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }

  function suportado() {
    return !!(window.fetch && window.Promise && window.DOMParser && document.createElementNS && document.body &&
      window.CSS && CSS.supports && CSS.supports('--cv', '0') &&
      (CSS.supports('clip-path', 'polygon(0 0, 1px 0, 0 1px)') || CSS.supports('-webkit-clip-path', 'polygon(0 0, 1px 0, 0 1px)')) &&
      'classList' in document.documentElement && M && M.lookup);
  }

  // ---------- Instância ----------
  function Copo(container, product) {
    this.vivo = true;
    this.itens = {};      // chave -> camada desenhada
    this.seq = 0;
    this.timers = [];
    this.tamanho = undefined;
    this.texto = '';

    var root = div('cv');
    var vis = div('cv-vis');
    vis.setAttribute('aria-hidden', 'true');
    var stage = div('cv-stage');
    var cup = div('cv-cup cv-novo cv-sem-tamanho');
    var fundo = svgUse(M.COPO.fundo, M.VIEWBOX.copo, 'cv-copo cv-fundo');
    var dentro = div('cv-dentro');
    var frente = svgUse(M.COPO.frente, M.VIEWBOX.copo, 'cv-copo cv-frente');
    cup.appendChild(fundo); cup.appendChild(dentro); cup.appendChild(frente);
    stage.appendChild(cup);
    var ml = div('cv-ml');
    vis.appendChild(stage); vis.appendChild(ml);
    var txt = document.createElement('p');
    txt.className = 'cv-txt';
    txt.setAttribute('aria-live', 'polite');
    root.appendChild(vis); root.appendChild(txt);
    container.appendChild(root);
    try {
      this.montar(root, vis, cup, dentro, ml, txt, product);
    } catch (e) {
      if (root.parentNode) root.parentNode.removeChild(root);
      throw e;
    }
  }

  Copo.prototype.montar = function (root, vis, cup, dentro, ml, txt, product) {
    // Sem o CSS do módulo, o desenho ficaria enorme: desiste (só nesta checagem há leitura de estilo).
    if (getComputedStyle(root).getPropertyValue('--cv-ok').trim() !== '1') throw new Error('css');

    this.root = root; this.vis = vis; this.cup = cup; this.dentro = dentro; this.ml = ml; this.txt = txt;
    var self = this;
    Promise.all([carregar(M.COPO.fundo), carregar(M.COPO.frente)]).then(function (r) {
      if (!r[0] || !r[1]) self.vis.classList.add('cv-off'); // sem copo, fica só a lista em texto
    });
    this.preCarregar(product);
    this.aplicar({ sizeName: null, items: [] });
    // Com o desenho montado, a foto do produto some (o copo fica no lugar dela). Antes era um seletor
    // #product-modal-body:has(.pm-copo .cv) no styles.css, reavaliado a cada camada que entra ou sai (B-03).
    // A classe vai na própria .pm-photo, que o openProduct recria a cada abertura; destroy() tira.
    var pai = root.parentNode && root.parentNode.parentNode;
    this.foto = pai && pai.querySelector ? pai.querySelector('.pm-photo') : null;
    if (this.foto) this.foto.classList.add('cv-foto-oculta');
  };

  Copo.prototype.preCarregar = function (product) {
    var comps = (product && product.complements) || [];
    var labels = {};
    ((product && product.groups) || []).forEach(function (g) { labels[Number(g.id)] = g.label; });
    var artes = {};
    comps.forEach(function (c) {
      if (!c || c.kind === 'size') return;
      var info = M.lookup(M.classifyItem(c.name, labels[Number(c.groupId)]), c.name);
      artes[info.arte] = 1;
      if (info.base) artes['creme-generico'] = 1;
    });
    // Uma arte por vez, quando o navegador está ocioso (B-03: as ~20 de uma vez davam uma tarefa longa de ~60 ms com
    // CPU 4x). Começa depois da abertura do modal, para não disputar com ela. Escolher um item carrega a arte na hora.
    var fila = Object.keys(artes), self = this;
    function proxima() {
      self.ocioso = null;
      if (!self.vivo || !fila.length) return;
      carregar(fila.shift()).then(function () { if (self.vivo) self.ocioso = ocioso(proxima); });
    }
    this.timers.push(setTimeout(function () { if (self.vivo) self.ocioso = ocioso(proxima); }, 350));
  };

  // Chamado a cada escolha (updatePmTotal). O desenho é feito no quadro seguinte ao clique (B-03): o quadro do clique
  // fica só com o que o app.js muda (chip, total), e várias chamadas seguidas viram uma só.
  Copo.prototype.update = function (state) {
    if (!this.vivo) return;
    // a primeira (na abertura do modal, logo depois do mount) é na hora: o copo já abre no tamanho certo, sem transição
    if (!this.aberto) { this.aberto = true; this.aplicar(state); return; }
    this.pendente = state || {};
    if (this.agendado) return;
    var self = this;
    this.agendado = true;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        self.agendado = false;
        var st = self.pendente;
        self.pendente = null;
        if (!self.vivo || !st) return;
        try { self.aplicar(st); } catch (e) { if (self.falhou) self.falhou(); }
      });
    });
  };

  Copo.prototype.aplicar = function (state) {
    if (!this.vivo) return;
    state = state || {};
    var items = Array.isArray(state.items) ? state.items : [];
    this.tam(state.sizeName == null ? null : String(state.sizeName));
    var vistos = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || it.name == null) continue;
      var k = 'i' + (it.id != null ? it.id : M.normalize(it.name));
      if (vistos[k]) continue;
      vistos[k] = 1;
      if (!this.itens[k]) this.criar(k, it);
    }
    for (var key in this.itens) if (!vistos[key]) this.tirar(key);
    this.arrumar();
    this.escrever();
  };

  Copo.prototype.tam = function (nome) {
    if (nome === this.tamanho) return;
    this.tamanho = nome;
    var s = nome ? M.sizeScale(nome) : 0.9;
    this.cup.style.setProperty('transform', 'scale(' + s + ')');
    this.cup.classList.toggle('cv-sem-tamanho', !nome);
    this.ml.textContent = nome ? (M.sizeLabel(nome) || nome) : '';
    var cup = this.cup;
    if (cup.classList.contains('cv-novo')) {
      // primeira vez: sem transição (o copo já abre no tamanho certo)
      requestAnimationFrame(function () { requestAnimationFrame(function () { cup.classList.remove('cv-novo'); }); });
    }
  };

  Copo.prototype.criar = function (k, it) {
    var camada = M.classifyItem(it.name, it.groupLabel);
    var info = M.lookup(camada, it.name);
    var cfg = CAMADA[camada] || CAMADA.complemento;
    var altura = info.tipo === 'pedaco' ? cfg.alturaPedaco
      : info.tipo === 'peca' ? Math.round(info.tam * W / 100 * 48 / 60) + 4
      : ALTURA[info.tipo] || 32;
    var outer = div('cv-l cv-t-' + info.tipo);
    outer.style.setProperty('height', pct(altura / H * 100));
    var e = { k: k, seq: ++this.seq, nome: String(it.name), camada: camada, info: info, altura: altura, outer: outer, inner: null };
    this.itens[k] = e;
    this.dentro.appendChild(outer);
    var self = this;
    carregarComReserva(info).then(function (r) {
      if (!r || !self.vivo || self.itens[k] !== e) return;
      var base = info.base ? carregar('creme-generico') : Promise.resolve(false);
      return base.then(function (temBase) {
        if (!self.vivo || self.itens[k] !== e) return;
        e.inner = self.desenhar(e, r, temBase);
        outer.appendChild(e.inner);
      });
    }).catch(function () { /* desenho é opcional */ });
  };

  // Monta o conteúdo de uma camada. A animação de entrada começa quando ele entra no DOM.
  // Peças e base animam numa <div> em volta do <svg> (B-03): animação em elemento SVG não vai para o compositor e
  // recalculava estilo e repintava a cada quadro; na <div>, transform e opacity rodam fora do thread principal.
  Copo.prototype.desenhar = function (e, r, temBase) {
    var info = e.info, tipo = info.tipo;
    var inner = div('cv-li cv-a-' + tipo);
    if (r.generico) inner.style.setProperty('color', info.cor || M.PALETA[0]);
    if (tipo === 'brig' || tipo === 'creme' || tipo === 'calda') {
      inner.appendChild(svgUse(r.arte, M.VIEWBOX[tipo], 'cv-s'));
      return inner;
    }
    var vb = M.VIEWBOX[r.arte === GENERICO_TIPO.pedaco || tipo === 'pedaco' ? 'pedaco' : 'peca'];
    if (tipo === 'pedaco' && temBase) {
      var b = div('cv-base');
      b.appendChild(svgUse('creme-generico', M.VIEWBOX.creme, 'cv-s'));
      b.style.setProperty('color', info.base);
      inner.appendChild(b);
    }
    var qtd = Math.max(1, Math.min(6, info.qtd || 4));
    var tam = info.tam || 20;
    var lado = tam * W / 100;                          // largura da peça em unidades
    var altPeca = tipo === 'peca' ? lado * 48 / 60 : lado;
    var rand = rng(e.seq * 7 + e.nome.length);
    for (var i = 0; i < qtd; i++) {
      var p = div('cv-pc');
      p.appendChild(svgUse(r.arte, vb, 'cv-s'));
      var cx;
      if (tipo === 'peca') cx = qtd === 1 ? 50 : 32 + 36 * i / (qtd - 1);
      else cx = 20 + 60 * (qtd === 1 ? 0.5 : i / (qtd - 1)) + (rand() - 0.5) * 8;
      var baixo = tipo === 'peca' ? 0 : (i % 2 ? 0.34 : 0.04) * e.altura + rand() * 3;
      p.style.setProperty('left', pct(cx - tam / 2));
      p.style.setProperty('width', pct(tam));
      p.style.setProperty('height', pct(altPeca / e.altura * 100));
      p.style.setProperty('bottom', pct(baixo / e.altura * 100));
      var rot = tipo === 'peca' ? (rand() - 0.5) * 14 : (rand() - 0.5) * 50;
      p.style.setProperty('--r', rot.toFixed(1) + 'deg');
      p.style.setProperty('--r0', (rot + (rand() - 0.5) * 90).toFixed(1) + 'deg');
      p.style.setProperty('--d', (i * 0.07).toFixed(2) + 's');
      inner.appendChild(p);
    }
    return inner;
  };

  Copo.prototype.tirar = function (k) {
    var e = this.itens[k];
    delete this.itens[k];
    if (!e) return;
    var outer = e.outer;
    if (reduzido() || !e.inner) { if (outer.parentNode) outer.parentNode.removeChild(outer); return; }
    outer.classList.add('cv-saindo');
    e.inner.classList.add('cv-sai');
    this.timers.push(setTimeout(function () { if (outer.parentNode) outer.parentNode.removeChild(outer); }, SAIDA_MS));
  };

  // Empilha as camadas: brigadeiro, recheio, fruta, complemento (ordem de escolha dentro de cada uma); topping por cima.
  Copo.prototype.arrumar = function () {
    var ordem = M.LAYER_ORDER;
    var lista = [], tops = [];
    for (var k in this.itens) (this.itens[k].camada === 'topping' ? tops : lista).push(this.itens[k]);
    lista.sort(function (a, b) { return ordem.indexOf(a.camada) - ordem.indexOf(b.camada) || a.seq - b.seq; });
    tops.sort(function (a, b) { return (a.info.tipo === 'peca') - (b.info.tipo === 'peca') || a.seq - b.seq; });

    var y = 0, bases = [];
    for (var i = 0; i < lista.length; i++) {
      bases.push(y);
      y += (CAMADA[lista[i].camada] || CAMADA.complemento).passo;
    }
    var ultimo = lista[lista.length - 1];
    var sobra = ultimo ? ultimo.altura - (CAMADA[ultimo.camada] || CAMADA.complemento).passo : 0;
    var f = 1;
    if (y + sobra > CHEIO && y > 0) f = (CHEIO - sobra) / y; // copo cheio: as camadas se apertam um pouco
    var topo = ultimo ? bases[bases.length - 1] * f + ultimo.altura : 0;
    var z = 1;
    for (i = 0; i < lista.length; i++) this.por(lista[i], bases[i] * f, z++);

    var caldas = 0, pecas = tops.filter(function (t) { return t.info.tipo === 'peca'; });
    for (i = 0; i < tops.length; i++) {
      var t = tops[i];
      if (t.info.tipo === 'peca') {
        var n = pecas.indexOf(t);
        t.desvio = pecas.length > 1 ? (n / (pecas.length - 1) - 0.5) * 44 : 0; // lado a lado
        this.por(t, Math.max(0, topo - 8 + caldas * 5) + n * 3, z++);
      } else {
        this.por(t, Math.max(0, topo + 6 + caldas * 7 - t.altura), z++);
        caldas++;
      }
    }
  };

  Copo.prototype.por = function (e, base, z) {
    var ty = -(base / e.altura) * 100;
    e.outer.style.setProperty('transform', 'translate3d(' + (e.desvio || 0) + '%,' + (Math.round(ty * 100) / 100) + '%,0)');
    e.outer.style.setProperty('z-index', String(z));
  };

  Copo.prototype.escrever = function () {
    var porCamada = {}, k;
    var lista = [];
    for (k in this.itens) lista.push(this.itens[k]);
    lista.sort(function (a, b) { return a.seq - b.seq; });
    lista.forEach(function (e) { (porCamada[e.camada] = porCamada[e.camada] || []).push(M.stripPrefix(e.nome) || e.nome); });
    var partes = [];
    M.LAYER_ORDER.forEach(function (c) {
      var ns = porCamada[c];
      if (!ns || !ns.length) return;
      var rot = (M.NOMES_CAMADA[c] || c).toLowerCase() + (ns.length > 1 ? 's' : '');
      var nomes = ns.length > 1 ? ns.slice(0, -1).join(', ') + ' e ' + ns[ns.length - 1] : ns[0];
      partes.push(rot + ' ' + nomes);
    });
    var ml = this.tamanho ? (M.sizeLabel(this.tamanho) || this.tamanho) : '';
    var s = 'Seu copo' + (ml ? ' de ' + ml : '') + ': ' + (partes.length ? partes.join('; ') : 'vazio por enquanto') + '.';
    if (s !== this.texto) { this.texto = s; this.txt.textContent = s; }
  };

  Copo.prototype.destroy = function () {
    this.vivo = false;
    this.timers.forEach(clearTimeout);
    this.timers = [];
    if (this.ocioso) { this.ocioso(); this.ocioso = null; }
    this.pendente = null;
    this.itens = {};
    if (this.root && this.root.parentNode) this.root.parentNode.removeChild(this.root);
    if (this.foto) { this.foto.classList.remove('cv-foto-oculta'); this.foto = null; }
  };

  // ---------- API pública (falha em silêncio) ----------
  function proteger(inst) {
    var morto = false;
    function falhou() {
      morto = true;
      try { inst.destroy(); } catch (e) { /* nada */ }
    }
    inst.falhou = falhou; // erro no desenho adiado (requestAnimationFrame) também derruba em silêncio
    return {
      update: function (state) { if (morto) return; try { inst.update(state); } catch (e) { falhou(); } },
      destroy: function () { if (morto) return; morto = true; try { inst.destroy(); } catch (e) { /* nada */ } }
    };
  }

  function fromSelection(product, sel) {
    var comps = (product && product.complements) || [];
    var labels = {};
    ((product && product.groups) || []).forEach(function (g) { labels[Number(g.id)] = g.label; });
    var items = [];
    var extras = (sel && sel.extras) || {};
    Object.keys(extras).forEach(function (id) {
      if (!extras[id]) return;
      var c = comps.find(function (x) { return x.id === Number(id); });
      if (c) items.push({ id: c.id, name: c.name, groupLabel: c.groupId != null ? labels[Number(c.groupId)] || '' : '' });
    });
    return { sizeName: sel && sel.size ? sel.size.name : null, items: items };
  }

  window.CopoAoVivo = {
    LAYER_ORDER: M ? M.LAYER_ORDER.slice() : [],
    classifyGroup: function (label) { try { return M.classifyGroup(label); } catch (e) { return null; } },
    sortGroups: function (groups, labelOf) { try { return M.sortGroups(groups, labelOf); } catch (e) { return groups; } },
    eligible: function (product) {
      try {
        return !!(product && (product.groups || []).some(function (g) { return M.classifyGroup(g.label) === 'brigadeiro'; }));
      } catch (e) { return false; }
    },
    fromSelection: function (product, sel) {
      try { return fromSelection(product, sel); } catch (e) { return { sizeName: null, items: [] }; }
    },
    mount: function (container, product) {
      try {
        if (!container || !suportado()) return null;
        return proteger(new Copo(container, product));
      } catch (e) {
        return null;
      }
    }
  };
})();
