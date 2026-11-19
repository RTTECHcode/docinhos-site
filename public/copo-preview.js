/* Preview do "Monte seu copo" em estilo palco. Dados de exemplo (espelham scripts/catalog.js); nada vai ao servidor. */
(function () {
  'use strict';
  var M = window.CopoMapa, C = window.CopoAoVivo;
  var $ = function (id) { return document.getElementById(id); };
  var GRUPOS = [
    { id: 1, key: 'brigadeiro', label: 'Escolha o brigadeiro', titulo: 'Escolha o brigadeiro', max: 2, opts: [['Brigadeiro de Chocolate', 0], ['Brigadeiro de Ninho', 0], ['Brigadeiro de Kinder', 199], ['Brigadeiro de Oreo', 100], ['Brigadeiro de Maracujá', 100]] },
    { id: 2, key: 'recheio', label: 'Escolha o recheio', titulo: 'Agora o recheio', max: 2, opts: [['Recheio de Brownie', 0], ['Recheio de Pedaços de Oreo', 100], ['Recheio de Kitkat', 199], ['Recheio de Bis', 100]] },
    { id: 3, key: 'fruta', label: 'Escolha sua fruta', titulo: 'Quer fruta?', max: 2, opts: [['Fruta - Banana', 0], ['Fruta - Uva', 0], ['Fruta - Morango', 0]] },
    { id: 4, key: 'topping', label: 'Escolha o topping', titulo: 'Finalize com o topping', max: 2, opts: [['Topping - Pedaço de Brownie', 0], ['Topping - Nutella', 299], ['Topping - Creme de Ovomaltine', 199], ['Topping - Biscoito Oreo', 100], ['Topping - Ferrero Rocher', 299], ['Topping - Tubes de Morango', 100], ['Topping - Tubes de Avelã', 100], ['Topping - Kinder Bueno', 299]] }
  ];
  var TAMANHOS = ['Copo 250ml', 'Copo 300ml', 'Copo 500ml'];

  var id = 0, comps = [], groups = [];
  TAMANHOS.forEach(function (n) { comps.push({ id: ++id, name: n, kind: 'size' }); });
  var tamIds = comps.slice();
  GRUPOS.forEach(function (g) {
    groups.push({ id: g.id, label: g.label });
    g.opts = g.opts.map(function (o) { var c = { id: ++id, name: o[0], kind: 'additional', groupId: g.id, preco: o[1] }; comps.push(c); return c; });
  });
  var product = { complements: comps, groups: groups };
  var sel = { size: tamIds[2], extras: {} };
  var etapa = 0, copo = null;

  function conta(g) { return g.opts.reduce(function (n, o) { return n + (sel.extras[o.id] ? 1 : 0); }, 0); }
  function sync() { if (copo) copo.update(C.fromSelection(product, sel)); }
  function brl(c) { return 'R$ ' + (c / 100).toFixed(2).replace('.', ','); }

  function etapas() {
    var el = $('etapas'); el.textContent = '';
    GRUPOS.forEach(function (g, i) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'pv-etapa'; b.setAttribute('aria-pressed', String(i === etapa));
      b.textContent = g.key[0].toUpperCase() + g.key.slice(1);
      var n = document.createElement('span'); n.className = 'n'; n.textContent = conta(g) + '/' + g.max; b.appendChild(n);
      b.onclick = function () { etapa = i; render(); };
      el.appendChild(b);
    });
  }
  function arco() {
    var g = GRUPOS[etapa], el = $('arco'); el.textContent = '';
    $('titulo').textContent = g.label;
    $('hint').textContent = 'Escolha até ' + g.max;
    g.opts.forEach(function (o, i) {
      var info = M.lookup(g.key, o.name);
      var b = document.createElement('button');
      var on = !!sel.extras[o.id];
      b.type = 'button'; b.className = 'pv-card'; b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-disabled', String(!on && conta(g) >= g.max));
      b.setAttribute('aria-label', M.stripPrefix(o.name));
      var arte = document.createElement('span'); arte.className = 'arte';
      var img = document.createElement('img');
      img.src = '/images/copo/' + info.arte + '.svg'; img.alt = '';
      if (info.tipo === 'brig' || info.tipo === 'creme' || info.tipo === 'calda') img.className = 'faixa';
      arte.appendChild(img); b.appendChild(arte);
      var nome = document.createElement('span'); nome.className = 'nome'; nome.textContent = M.stripPrefix(o.name); b.appendChild(nome);
      if (o.preco) { var p = document.createElement('span'); p.className = 'preco'; p.textContent = '+ ' + brl(o.preco); b.appendChild(p); }
      b.onclick = function () {
        if (sel.extras[o.id]) delete sel.extras[o.id];
        else if (conta(g) < g.max) sel.extras[o.id] = 1;
        else return;
        render(true);
      };
      el.appendChild(b);
    });
  }
  function tamanhos() {
    var el = $('tamanhos'); el.textContent = '';
    tamIds.forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'pv-size'; b.textContent = t.name.replace('Copo ', '');
      b.setAttribute('aria-pressed', String(sel.size === t));
      b.onclick = function () { sel.size = t; tamanhos(); sync(); };
      el.appendChild(b);
    });
  }
  function total() {
    var t = 1800 + (sel.size === tamIds[1] ? 300 : sel.size === tamIds[2] ? 1700 : 0);
    comps.forEach(function (c) { if (sel.extras[c.id]) t += c.preco || 0; });
    $('add').textContent = 'Adicionar – ' + brl(t);
  }
  function render(soSync) { etapas(); arco(); total(); sync(); }

  copo = C.mount($('copo'), product);
  if (!copo) $('copo').textContent = 'Seu navegador não suporta o desenho do copo.';
  if (/[?&]demo/.test(location.search)) { // só para teste visual: já vem com itens escolhidos
    var por = function (nome) { comps.forEach(function (c) { if (c.name === nome) sel.extras[c.id] = 1; }); };
    ['Brigadeiro de Chocolate', 'Brigadeiro de Maracujá', 'Recheio de Brownie', 'Fruta - Morango', 'Topping - Pedaço de Brownie'].forEach(por);
  }
  tamanhos(); render();
})();
