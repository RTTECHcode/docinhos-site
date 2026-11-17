// Demonstração do copo ao vivo: produto falso no mesmo formato do app (complements, groups, sel.size, sel.extras).
(function () {
  'use strict';
  var nomes = {
    size: ['Copo 300ml', 'Copo 500ml'],
    // ordem "do banco" (como hoje): a demo reordena com CopoAoVivo.sortGroups, como a V3 fará
    grupos: [
      ['Escolha o brigadeiro', ['Brigadeiro de Chocolate', 'Brigadeiro de Ninho', 'Brigadeiro de Bicho de Pé', 'Brigadeiro de Kinder', 'Brigadeiro de Oreo', 'Brigadeiro de Pistache']],
      ['Escolha sua fruta', ['Fruta - Morango', 'Fruta - Banana', 'Fruta - Uva', 'Fruta - Kiwi']],
      ['Escolha o recheio', ['Recheio de Brownie', 'Recheio de Ninho', 'Recheio de Nutella', 'Recheio de Maracujá', 'Recheio de Pedaços de Oreo', 'Recheio de Kitkat', 'Recheio de Bis']],
      ['Escolha o topping', ['Topping - Nutella', 'Topping - Creme de Ovomaltine', 'Topping - Pedaço de Brownie', 'Topping - Biscoito Oreo', 'Topping - Ferrero Rocher', 'Topping - Tubes de Morango', 'Topping - Tubes de Avelã', 'Topping - Kinder Bueno', 'Topping - Calda de Caramelo']],
      ['Complementos', ['Bis', 'KitKat', 'Oreo', 'Confetes (tipo M&M)', 'Ovomaltine em pó', 'Kinder', 'Paçoca', 'Granola', 'Leite em Pó', 'Castanha de caju']]
    ]
  };
  var id = 1;
  var product = { id: 99, name: 'Monte seu copo', complements: [], groups: [] };
  nomes.size.forEach(function (n) { product.complements.push({ id: id++, name: n, kind: 'size', priceCents: 0, groupId: null }); });
  nomes.grupos.forEach(function (g, gi) {
    product.groups.push({ id: gi + 1, label: g[0], minChoices: 0, maxChoices: 2 });
    g[1].forEach(function (n) { product.complements.push({ id: id++, name: n, kind: 'additional', priceCents: 0, groupId: gi + 1 }); });
  });

  var sel = { size: product.complements[0], extras: {} };
  var form = document.getElementById('opcoes');
  var grupos = window.CopoAoVivo ? window.CopoAoVivo.sortGroups(product.groups) : product.groups;

  function chip(type, name, value, label, checked) {
    var l = document.createElement('label');
    l.className = 'chip';
    var i = document.createElement('input');
    i.type = type; i.name = name; i.value = String(value); i.checked = !!checked;
    var s = document.createElement('span');
    s.textContent = label;
    l.appendChild(i); l.appendChild(s);
    return l;
  }
  function fieldset(titulo, hint) {
    var f = document.createElement('fieldset');
    var lg = document.createElement('legend'); lg.textContent = titulo;
    var p = document.createElement('p'); p.className = 'hint'; p.textContent = hint;
    var c = document.createElement('div'); c.className = 'chips';
    f.appendChild(lg); f.appendChild(p); f.appendChild(c);
    form.appendChild(f);
    return c;
  }
  var cs = fieldset('Escolha o tamanho', 'Escolha 1 opção');
  product.complements.filter(function (c) { return c.kind === 'size'; }).forEach(function (c, i) {
    cs.appendChild(chip('radio', 'tamanho', c.id, c.name, i === 0));
  });
  grupos.forEach(function (g) {
    var c = fieldset(g.label, 'Escolha até ' + g.maxChoices);
    c.parentNode.dataset.gid = g.id;
    product.complements.filter(function (x) { return x.groupId === g.id; }).forEach(function (x) {
      c.appendChild(chip('checkbox', 'g' + g.id, x.id, x.name.replace(/^(Fruta|Topping) - /, ''), false));
    });
  });

  var copo = window.CopoAoVivo ? window.CopoAoVivo.mount(document.getElementById('copo-host'), product) : null;
  function sync() { if (copo) copo.update(window.CopoAoVivo.fromSelection(product, sel)); }

  form.addEventListener('change', function (e) {
    var t = e.target;
    var c = product.complements.find(function (x) { return x.id === Number(t.value); });
    if (!c) return;
    if (t.type === 'radio') sel.size = c;
    else if (t.checked) sel.extras[c.id] = 1;
    else delete sel.extras[c.id];
    // limite de 2 por grupo (só na demo; no app quem cuida é o app.js e o servidor)
    var fs = t.closest('fieldset');
    if (t.type === 'checkbox' && fs) {
      var boxes = fs.querySelectorAll('input[type=checkbox]');
      var n = 0;
      boxes.forEach(function (b) { if (b.checked) n++; });
      boxes.forEach(function (b) { b.disabled = !b.checked && n >= 2; });
    }
    sync();
  });
  sync();
  window.demoCopo = { product: product, sel: sel }; // para os testes no navegador
})();
