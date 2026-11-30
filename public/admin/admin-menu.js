'use strict';
/* Aba Cardápio: categorias, produtos e complementos (CRUD). O editor de produto fica em admin-product.js. */
(function () {
  const DG = window.DG;
  const { el } = DG;
  const st = { sub: 'products', search: '', catFilter: '' };

  function initials(name) { return String(name).trim().slice(0, 1).toUpperCase() || '?'; }

  // B2: toda leitura/gravação do estado de um produto passa por current(), que acha o objeto VIVO em catalog.products pelo id.
  // Antes, as linhas guardavam o objeto antigo; depois de um refresh do catálogo (ex.: vincular complemento) a lista repintada
  // mostrava o valor velho e o modal abria com active velho, e "Salvar" reativava o item.
  let toggling = 0, epoch = 0; // evita que um catálogo buscado antes de um toggle sobrescreva o estado novo
  const current = (catalog, p) => catalog.products.find(x => x.id === p.id) || p;

  // Ordem por arrastar: grava no servidor (rota reorder). Enquanto grava, o refresh do catálogo não sobrescreve o estado local.
  async function saveOrder(body) {
    toggling++;
    try {
      const ok = !!(await DG.run(() => DG.api('reorder', { body }), 'Ordem salva.'));
      if (ok) epoch++;
      return ok;
    } finally { toggling--; }
  }
  // Atualiza o modelo local (otimista, e também para voltar atrás se o servidor recusar): sort_order = posição na lista.
  const byOrder = (a, b) => a.sort_order - b.sort_order || String(a.name).localeCompare(String(b.name), 'pt-BR');
  function applyOrder(list, ids) {
    ids.forEach((id, i) => { const x = list.find(r => r.id === id); if (x) x.sort_order = i; });
    list.sort(byOrder);
  }

  // v8 R2-20: produto pausado desce para o fim da lista. Repinta um instante depois do toggle (o botão termina de animar antes).
  let repaintTimer = null;
  function repaintSoon(reload) {
    clearTimeout(repaintTimer);
    repaintTimer = setTimeout(function again() { if (toggling > 0) { repaintTimer = setTimeout(again, 400); return; } reload(); }, 700);
  }
  // Lista completa de ids da categoria na nova ordem. A tela só mostra (e arrasta) os ATIVOS; os pausados ficam nas posições
  // que já tinham, então o servidor sempre recebe todos os produtos da categoria, sem perder nem embaralhar nenhum.
  function fullOrder(catalog, categoryId, shownIds) {
    const cur = catalog.products.filter(p => p.category_id === categoryId).sort(byOrder);
    const shown = new Set(shownIds), queue = shownIds.slice();
    return cur.map(p => (shown.has(p.id) ? queue.shift() : p.id));
  }

  function productRow(p0, catalog, reload, handle, showCat) {
    const p = current(catalog, p0);
    const thumb = p.image_path ? el('img', { class: 'thumb', src: p.image_path, alt: '', loading: 'lazy' }) : el('div', { class: 'thumb empty', text: initials(p.name), 'aria-hidden': 'true' });
    return el('div', { class: 'card', 'data-sort-id': p.id }, el('div', { class: 'row' },
      handle ? DG.dragHandle(p.name) : null,
      el('button', { class: 'item-btn grow row', type: 'button', on: { click: () => DG.openProduct(current(catalog, p), catalog, null, reload) } },
        thumb,
        el('span', { class: 'grow' }, el('strong', { class: 'wrap', text: p.name }), el('p', { class: 'muted small', text: DG.money(p.price_cents) + (p.active ? '' : ' - pausado') + (showCat ? ' - ' + ((catalog.categories.find(c => c.id === p.category_id) || {}).name || '') : '') }))),
      DG.switchEl(p.active, 'Produto ' + p.name + ' ativo', async next => {
        toggling++;
        try {
          const ok = !!(await DG.run(() => DG.api('product_toggle', { body: { id: p.id, active: next } }), p.name + (next ? ' disponível de novo' : ' pausado')));
          if (ok) { current(catalog, p).active = next; p.active = next; epoch++; repaintSoon(reload); }
          return ok;
        } finally { toggling--; }
      })));
  }

  function productsView(box, catalog, reload) {
    const search = el('input', { class: 'search', type: 'search', placeholder: 'Buscar produto', maxlength: 60, value: st.search, 'aria-label': 'Buscar produto' });
    const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por categoria' });
    const list = el('div', {});
    const paint = () => {
      const term = st.search.trim().toLowerCase();
      chips.replaceChildren(...[{ id: '', name: 'Todas' }, ...catalog.categories].map(c => el('button', {
        class: 'chip', type: 'button', text: c.name, 'aria-pressed': String(String(c.id) === st.catFilter),
        on: { click: () => { st.catFilter = String(c.id); paint(); } }
      })));
      const items = catalog.products.filter(p => (!st.catFilter || String(p.category_id) === st.catFilter) && (!term || p.name.toLowerCase().includes(term)));
      const out = [];
      let anySortable = false;
      for (const c of catalog.categories) {
        const inCat = items.filter(p => p.category_id === c.id && p.active);
        if (!inCat.length) continue;
        // Alça só com a lista de ativos da categoria inteira na tela (sem busca). Pausados ficam no fim da lista, fora do arrastar.
        const total = catalog.products.filter(p => p.category_id === c.id && p.active).length;
        const sortable = !term && inCat.length > 1 && inCat.length === total;
        const rows = el('div', { class: 'sort-list' }, ...inCat.map(p => productRow(p, catalog, afterEdit, sortable)));
        if (sortable) {
          anySortable = true;
          DG.sortable(rows, { apply: ids => applyOrder(catalog.products, fullOrder(catalog, c.id, ids)), save: ids => saveOrder({ type: 'products', category_id: c.id, ids: fullOrder(catalog, c.id, ids) }) });
        }
        out.push(el('h3', { class: 'section-title', text: c.name + (c.active ? '' : ' (pausada)') }), rows);
      }
      if (anySortable) out.unshift(el('p', { class: 'muted small sort-hint', text: 'Para mudar a ordem, arraste a alça de pontinhos de cada produto (um toque nela abre Subir e Descer). A loja mostra nessa ordem.' }));
      // v8 R2-20: aviso no topo e todos os pausados juntos no fim.
      const pausedAll = catalog.products.filter(p => !p.active).length;
      const paused = items.filter(p => !p.active).sort((a, b) => (a.category_id - b.category_id) || byOrder(a, b));
      if (pausedAll) out.unshift(el('p', { class: 'a5-warn pause-note', role: 'status', text: pausedAll === 1 ? '1 produto pausado (fica no fim da lista).' : pausedAll + ' produtos pausados (ficam no fim da lista).' }));
      if (paused.length) out.push(el('h3', { class: 'section-title', text: 'Pausados' }), el('div', {}, ...paused.map(p => productRow(p, catalog, afterEdit, false, true))));
      list.replaceChildren(...(out.length ? out : [DG.empty('Nenhum produto encontrado.')]));
    };
    search.addEventListener('input', () => { st.search = search.value; paint(); });
    paint();
    // B5: depois de salvar/fechar o pop-up, repinta na hora com os dados já atualizados e confirma com o servidor em seguida
    // (sem recarregar a aba, sem perder a rolagem).
    async function afterEdit() {
      paint();
      const e0 = epoch;
      try {
        const fresh = await DG.api('catalog');
        if (toggling === 0 && e0 === epoch && st.sub === 'products' && box.isConnected) { DG.state.catalog = fresh; Object.assign(catalog, fresh); paint(); }
      } catch { /* a lista local já está certa; o próximo carregamento corrige */ }
    }
    box.replaceChildren(search, chips, list,
      el('button', { class: 'btn primary block', type: 'button', text: 'Novo produto', on: { click: () => DG.openProduct(null, catalog, st.catFilter ? Number(st.catFilter) : null, afterEdit) } }));
  }

  // v5: ícones que a categoria pode ter (vêm do catalog: { key, label, src, anim }).
  const iconOf = (catalog, key) => (catalog.category_icons || []).find(i => i.key === key) || null;
  const iconImg = (icon, size) => icon ? el('img', { class: 'cat-ico', src: icon.src, alt: '', width: size, height: size }) : null;

  // v5: grade de ícones; "Sem ícone" limpa. Mostra o ícone animado na hora em que é escolhido.
  function iconPicker(catalog, state) {
    const icons = catalog.category_icons || [];
    const grid = el('div', { class: 'icon-pick', role: 'group', 'aria-label': 'Ícone da categoria' });
    const paint = () => grid.replaceChildren(
      ...[{ key: null, label: 'Sem ícone' }, ...icons].map(i => el('button', {
        type: 'button', class: 'icon-opt' + (i.key ? ' anim-' + i.anim : ''), 'aria-pressed': String(state.icon === i.key), title: i.label,
        on: { click: () => { state.icon = i.key; paint(); } }
      }, i.key ? iconImg(i, 36) : el('span', { class: 'icon-none', 'aria-hidden': 'true', text: '–' }), el('span', { class: 'small', text: i.label }))));
    paint();
    return grid;
  }

  function editCategory(c, reload, catalog) {
    DG.sheet(c ? 'Editar categoria' : 'Nova categoria', (body, close) => {
      const name = el('input', { type: 'text', maxlength: 60, value: c ? c.name : '' });
      const order = el('input', { type: 'number', inputmode: 'numeric', min: 0, value: String(c ? c.sort_order : Math.max(-1, ...catalog.categories.map(x => x.sort_order)) + 1) });
      const state = { active: c ? c.active : true, icon: c && iconOf(catalog, c.icon) ? c.icon : null };
      body.append(
        el('label', { class: 'field' }, el('span', { text: 'Nome' }), name),
        el('div', { class: 'field' }, el('span', { text: 'Ícone (aparece animado na loja)' }), iconPicker(catalog, state)),
        el('label', { class: 'field' }, el('span', { text: 'Ordem (menor aparece primeiro)' }), order),
        el('div', { class: 'card row between' }, el('strong', { text: 'Visível no cardápio' }), DG.switchEl(state.active, 'Categoria visível', async next => { state.active = next; return true; })),
        el('button', { class: 'btn primary block', type: 'button', text: 'Salvar', on: { click: async () => {
          const payload = { name: name.value, sort_order: Number(order.value) || 0, active: state.active, icon: state.icon };
          if (c) payload.id = c.id;
          if (await DG.run(() => DG.api('category_save', { body: payload }), 'Categoria salva.')) { close(); reload(); }
        } } }));
    });
  }

  function categoriesView(box, catalog, reload) {
    const many = catalog.categories.length > 1;
    const rows = el('div', { class: 'sort-list' }, ...catalog.categories.map(c => {
      const count = catalog.products.filter(p => p.category_id === c.id).length;
      return el('div', { class: 'card', 'data-sort-id': c.id }, el('div', { class: 'row' },
        many ? DG.dragHandle(c.name) : null,
        iconImg(iconOf(catalog, c.icon), 32),
        el('button', { class: 'item-btn grow', type: 'button', on: { click: () => editCategory(c, reload, catalog) } },
          el('strong', { class: 'wrap', text: c.name }), el('p', { class: 'muted small', text: count + ' produto(s)' + (c.active ? '' : ' - pausada') })),
        DG.switchEl(c.active, 'Categoria ' + c.name + ' visível', async next => !!(await DG.run(() => DG.api('category_save', { body: { id: c.id, active: next } }), 'Categoria ' + c.name + (next ? ' visível de novo' : ' pausada'))) && ((c.active = next), true))));
    }));
    if (many) DG.sortable(rows, { apply: ids => applyOrder(catalog.categories, ids), save: ids => saveOrder({ type: 'categories', ids }) });
    box.replaceChildren(many ? el('p', { class: 'muted small sort-hint', text: 'Para mudar a ordem, arraste a alça de pontinhos de cada categoria (um toque nela abre Subir e Descer). A loja mostra nessa ordem.' }) : null,
      rows, el('button', { class: 'btn primary block', type: 'button', text: 'Nova categoria', on: { click: () => editCategory(null, reload, catalog) } }));
  }

  function editComplement(c, reload) {
    DG.sheet(c ? 'Editar complemento' : 'Novo complemento', (body, close) => {
      const name = el('input', { type: 'text', maxlength: 80, value: c ? c.name : '' });
      const price = el('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00', value: DG.moneyInput(c ? c.price_cents : 0) });
      const kind = el('select', {}, el('option', { value: 'additional', text: 'Adicional' }), el('option', { value: 'size', text: 'Tamanho' }));
      kind.value = c ? c.kind : 'additional';
      const state = { active: c ? c.active : true };
      body.append(
        el('label', { class: 'field' }, el('span', { text: 'Nome' }), name),
        el('div', { class: 'grid2' }, el('label', { class: 'field' }, el('span', { text: 'Preço (R$)' }), price), el('label', { class: 'field' }, el('span', { text: 'Tipo' }), kind)),
        el('div', { class: 'card row between' }, el('strong', { text: 'Disponível' }), DG.switchEl(state.active, 'Complemento disponível', async next => { state.active = next; return true; })),
        el('button', { class: 'btn primary block', type: 'button', text: 'Salvar', on: { click: async () => {
          const cents = DG.parseMoney(price.value);
          if (Number.isNaN(cents)) { DG.toast('Preço inválido. Use o formato 2,50.', true); return; }
          const payload = { name: name.value, price_cents: cents === null ? 0 : cents, kind: kind.value, active: state.active };
          if (c) payload.id = c.id;
          if (await DG.run(() => DG.api('complement_save', { body: payload }), 'Complemento salvo.')) { close(); reload(); }
        } } }),
        c ? el('button', { class: 'btn danger block', type: 'button', text: 'Excluir complemento', on: { click: async () => {
          if (!(await DG.confirm('Excluir "' + c.name + '" de todos os produtos?', 'Excluir', true))) return;
          if (await DG.run(() => DG.api('complement_delete', { body: { id: c.id } }), 'Complemento excluído.')) { close(); reload(); }
        } } }) : null);
    });
  }

  function complementsView(box, catalog, reload) {
    const search = el('input', { class: 'search', type: 'search', placeholder: 'Buscar complemento', maxlength: 60, 'aria-label': 'Buscar complemento' });
    const list = el('div', {});
    const paint = () => {
      const term = search.value.trim().toLowerCase();
      const items = catalog.complements.filter(c => !term || c.name.toLowerCase().includes(term));
      list.replaceChildren(...(items.length ? items.map(c => el('div', { class: 'card' }, el('div', { class: 'row' },
        el('button', { class: 'item-btn grow', type: 'button', on: { click: () => editComplement(c, reload) } },
          el('strong', { class: 'wrap', text: c.name }), el('p', { class: 'muted small', text: (c.kind === 'size' ? 'Tamanho' : 'Adicional') + ' - ' + DG.money(c.price_cents) + ' - em ' + c.uses + ' produto(s)' })),
        DG.switchEl(c.active, 'Complemento ' + c.name + ' disponível', next => DG.toggleComplement(c, next))))) : [DG.empty('Nenhum complemento encontrado.')]));
    };
    search.addEventListener('input', paint);
    paint();
    box.replaceChildren(search, list, el('button', { class: 'btn primary block', type: 'button', text: 'Novo complemento', on: { click: () => editComplement(null, reload) } }));
  }

  DG.tabs.menu = {
    async render(view) {
      const catalog = await DG.loadCatalog();
      DG.setStoreBadge(catalog.settings.storePaused);
      const box = el('div', {});
      const seg = el('div', { class: 'chips', role: 'group', 'aria-label': 'Seção do cardápio' });
      const reload = () => DG.reload();
      const paint = () => {
        seg.replaceChildren(...[['products', 'Produtos'], ['categories', 'Categorias'], ['complements', 'Complementos']].map(([k, label]) => el('button', {
          class: 'chip', type: 'button', text: label, 'aria-pressed': String(st.sub === k), on: { click: () => { st.sub = k; paint(); } }
        })));
        if (st.sub === 'products') productsView(box, catalog, reload);
        else if (st.sub === 'categories') categoriesView(box, catalog, reload);
        else complementsView(box, catalog, reload);
      };
      view.replaceChildren(seg, box);
      paint();
    }
  };
})();
