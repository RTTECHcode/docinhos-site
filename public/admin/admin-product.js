'use strict';
/* Editor de produto (folha): dados, foto, complementos vinculados e grupos.
   CSP: img-src só permite 'self' e data:, então a prévia da foto usa data: URL (nunca blob:). */
(function () {
  const DG = window.DG;
  const { el } = DG;
  const MAX_SIDE = 1000;
  const MAX_BYTES = 2000000;
  const CROP_OUT = 800;

  function readAsDataUrl(blobOrFile) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
      fr.readAsDataURL(blobOrFile);
    });
  }
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Esse arquivo não parece ser uma imagem válida.'));
      img.src = src;
    });
  }
  function toBlob(canvas, type, quality) {
    return new Promise(resolve => canvas.toBlob(resolve, type, quality));
  }
  // Comprime o canvas: WebP, ou JPEG se o navegador não gerar WebP. Confere o limite de 2 MB.
  async function finishCanvas(canvas, quality) {
    let blob = await toBlob(canvas, 'image/webp', quality);
    if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', quality);
    if (!blob) throw new Error('Não foi possível processar a imagem.');
    if (blob.size > MAX_BYTES) throw new Error('A imagem ficou maior que 2 MB. Escolha outra foto.');
    const dataUrl = await readAsDataUrl(blob);
    return { dataUrl, base64: dataUrl.slice(dataUrl.indexOf(',') + 1) };
  }
  DG.loadPhoto = async function (file) {
    if (!file || !/^image\//.test(file.type)) throw new Error('Escolha um arquivo de imagem.');
    return loadImage(await readAsDataUrl(file));
  };
  // Foto inteira: lado maior 1000 px, WebP/JPEG 0,82 (comportamento antigo, sem corte).
  DG.prepareImage = async function (fileOrImg) {
    const img = fileOrImg instanceof HTMLImageElement ? fileOrImg : await DG.loadPhoto(fileOrImg);
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return finishCanvas(canvas, 0.82);
  };
  // F-01: recorte quadrado 800x800, WebP/JPEG 0,85. view = { cx, cy, side } em pixels da foto original.
  DG.prepareCropped = async function (img, view) {
    const canvas = document.createElement('canvas');
    canvas.width = CROP_OUT; canvas.height = CROP_OUT;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CROP_OUT, CROP_OUT);
    ctx.drawImage(img, view.cx - view.side / 2, view.cy - view.side / 2, view.side, view.side, 0, 0, CROP_OUT, CROP_OUT);
    return finishCanvas(canvas, 0.85);
  };

  // F-01: prévia quadrada (formato do cartão do cardápio), centrada, com arrastar e zoom (dedo, mouse, roda, controle e setas).
  // Resolve { mode: 'crop', view } | { mode: 'full' } | null (cancelou).
  DG.frameImage = function (img) {
    return new Promise(resolve => {
      const w = img.naturalWidth, h = img.naturalHeight, minSide = Math.min(w, h);
      const v = { cx: w / 2, cy: h / 2, z: 1 }; // z = 1 mostra o maior quadrado possível; 4 = zoom máximo
      const Z_MAX = 4;
      const pic = el('img', { src: img.src, alt: '', draggable: 'false' });
      pic.style.width = w + 'px'; pic.style.height = h + 'px';
      const stage = el('div', { class: 'crop-stage', tabindex: '0', role: 'group', 'aria-label': 'Prévia do enquadramento. Arraste a foto para mover; use as setas do teclado para mover e + e - para o zoom.' }, pic);
      const zoom = el('input', { type: 'range', min: '1', max: String(Z_MAX), step: '0.01', value: '1', 'aria-label': 'Zoom da foto' });
      const size = () => stage.clientWidth || 300;
      const clamp = () => {
        v.z = Math.min(Z_MAX, Math.max(1, v.z));
        const half = minSide / v.z / 2;
        v.cx = Math.min(w - half, Math.max(half, v.cx));
        v.cy = Math.min(h - half, Math.max(half, v.cy));
      };
      const paint = () => {
        clamp();
        const S = size(), side = minSide / v.z, s = S / side;
        pic.style.transform = 'translate(' + (S / 2 - v.cx * s) + 'px,' + (S / 2 - v.cy * s) + 'px) scale(' + s + ')';
        zoom.value = String(v.z);
      };
      const pts = new Map();
      let last = null;
      const gesture = () => {
        const a = [...pts.values()];
        return a.length === 1 ? { x: a[0].x, y: a[0].y, d: 0 } : { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) };
      };
      stage.addEventListener('pointerdown', e => {
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        try { stage.setPointerCapture(e.pointerId); } catch { /* sem captura */ }
        last = gesture(); stage.classList.add('dragging');
      });
      stage.addEventListener('pointermove', e => {
        if (!pts.has(e.pointerId)) return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const g = gesture(), s = size() / (minSide / v.z);
        if (last) {
          v.cx -= (g.x - last.x) / s; v.cy -= (g.y - last.y) / s;
          if (pts.size > 1 && last.d > 0 && g.d > 0) v.z *= g.d / last.d;
        }
        last = g; paint();
      });
      const up = e => { pts.delete(e.pointerId); last = pts.size ? gesture() : null; if (!pts.size) stage.classList.remove('dragging'); };
      stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
      stage.addEventListener('wheel', e => { e.preventDefault(); v.z *= Math.exp(-e.deltaY * 0.0015); paint(); }, { passive: false });
      stage.addEventListener('keydown', e => {
        const step = minSide / v.z * 0.05;
        if (e.key === 'ArrowLeft') v.cx -= step; else if (e.key === 'ArrowRight') v.cx += step;
        else if (e.key === 'ArrowUp') v.cy -= step; else if (e.key === 'ArrowDown') v.cy += step;
        else if (e.key === '+' || e.key === '=') v.z *= 1.1; else if (e.key === '-') v.z /= 1.1;
        else return;
        e.preventDefault(); paint();
      });
      zoom.addEventListener('input', () => { v.z = Number(zoom.value) || 1; paint(); });
      DG.sheet('Enquadrar foto', (body, close) => {
        const done = r => { resolve(r); close(); };
        body.append(
          el('p', { class: 'muted small wrap', text: 'O cardápio mostra a foto num quadrado. Arraste para mover e use o zoom para escolher o que aparece.' }),
          stage,
          el('label', { class: 'field' }, el('span', { text: 'Zoom' }), zoom),
          el('button', { class: 'btn primary block', type: 'button', text: 'Usar este enquadramento', on: { click: () => done({ mode: 'crop', view: { cx: v.cx, cy: v.cy, side: minSide / v.z } }) } }),
          el('button', { class: 'btn block', type: 'button', text: 'Usar a foto inteira', on: { click: () => done({ mode: 'full' }) } }),
          el('button', { class: 'btn block', type: 'button', text: 'Cancelar', on: { click: () => done(null) } }));
        requestAnimationFrame(paint);
      }, () => resolve(null));
    });
  };

  function photoBox(product, onChange) {
    const box = el('div', { class: 'card stack' });
    const input = el('input', { type: 'file', accept: 'image/*', hidden: true });
    const paint = () => {
      const preview = product.image_path
        ? el('img', { class: 'preview', src: product.image_path, alt: 'Foto de ' + product.name })
        : el('p', { class: 'muted', text: 'Sem foto.' });
      box.replaceChildren(el('strong', { text: 'Foto' }), preview, input,
        el('div', { class: 'grid2' },
          el('button', { class: 'btn', type: 'button', text: product.image_path ? 'Trocar foto' : 'Enviar foto', on: { click: () => input.click() } }),
          product.image_path ? el('button', { class: 'btn danger', type: 'button', text: 'Remover foto', on: { click: async () => {
            if (!(await DG.confirm('Remover a foto deste produto?', 'Remover', true))) return;
            if (await DG.run(() => DG.api('product_image_remove', { body: { product_id: product.id } }), 'Foto removida.')) { product.image_path = null; paint(); onChange(); }
          } } }) : null));
    };
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      let img;
      try { img = await DG.loadPhoto(file); } catch (e) { DG.toast(e.message, true); return; }
      const choice = await DG.frameImage(img);
      if (!choice) return;
      const r = await DG.run(async () => {
        const prepared = choice.mode === 'crop' ? await DG.prepareCropped(img, choice.view) : await DG.prepareImage(img);
        const res = await DG.api('product_image', { body: { product_id: product.id, data: prepared.base64 } });
        return { res, prepared };
      }, 'Foto salva.');
      if (r) { product.image_path = r.res.image_path; paint(); onChange(); }
    });
    paint();
    return box;
  }

  function linksBox(product, catalog) {
    const box = el('div', { class: 'stack' });
    const linksSec = el('div', {});  // complementos, agrupados por grupo de escolha (arrastar dentro de cada grupo)
    const groupsSec = el('div', {}); // grupos de escolha (arrastar para trocar a ordem)
    // B4: a API pode devolver os vínculos em qualquer ordem física. Dentro de cada seção a ordem é a do painel (sort_order); no
    // empate vale a ordem em que o complemento apareceu pela primeira vez, para a lista não "pular".
    const seen = new Map();
    const byPos = (a, b) => (a.sort_order || 0) - (b.sort_order || 0) || seen.get(a.complement_id) - seen.get(b.complement_id);
    const myGroups = () => catalog.groups.filter(g => g.product_id === product.id).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const comp = id => catalog.complements.find(c => c.id === id);
    // v9 açaí: máximo do grupo por tamanho (catalog.size_limits). Texto curto na lista, ex.: " (Açaí 300ml: até 3 · Açaí 500ml: até 5)".
    const mySizes = () => catalog.links.filter(l => l.product_id === product.id).map(l => comp(l.complement_id)).filter(c => c && c.kind === 'size');
    const sizeLimit = (g, s) => (catalog.size_limits || []).find(x => x.group_id === g.id && x.size_complement_id === s.id);
    const limitsText = g => {
      const parts = mySizes().map(s => { const l = sizeLimit(g, s); return l ? s.name + ': até ' + l.max_choices : null; }).filter(Boolean);
      return parts.length ? ' (' + parts.join(' · ') + ')' : '';
    };
    const saveOrder = body => DG.run(() => DG.api('reorder', { body }), 'Ordem salva.').then(r => !!r);

    function linkRow(l, c, withHandle) {
      return el('div', { class: 'card', 'data-sort-id': c.id }, el('div', { class: 'row between' },
        withHandle ? DG.dragHandle(c.name) : null,
        el('button', { class: 'item-btn grow', type: 'button', on: { click: () => editLink(l, c) } },
          el('strong', { class: 'wrap', text: c.name }),
          el('p', { class: 'muted small', text: (c.kind === 'size' ? 'Tamanho' : 'Adicional') + ' - ' + DG.money(c.price_cents) + (c.kind === 'additional' ? ' - até ' + l.max_quantity : '') }),
          // v9: pausado em todos (complemento desligado na aba Complementos/Pausa) = "Indisponível" na loja, mesmo com o vínculo ligado.
          !c.active ? el('p', { class: 'a5-warn small', text: 'Pausado em todos os produtos: aparece como "Indisponível" na loja.' }) : null,
          l.essential ? el('p', { class: 'muted small', text: 'Essencial: se faltar, o produto fica em "Volto logo".' }) : null),
        DG.switchEl(!l.paused, 'Complemento ' + c.name + ' neste produto', async next => {
          return !!(await DG.run(() => DG.api('link_toggle', { body: { product_id: product.id, complement_id: c.id, paused: !next } }), c.name + (next ? ' disponível de novo' : ' pausado') + ' neste produto')) && ((l.paused = !next), true);
        })));
    }
    // Uma seção = um escopo de ordem no servidor (tamanhos, um grupo, ou os sem grupo). Arrastar vale só dentro dela.
    function linkSection(title, hint, rows, scope) {
      const many = rows.length > 1;
      const list = el('div', { class: 'sort-list' }, ...rows.map(({ l, c }) => linkRow(l, c, many)));
      if (many) {
        DG.sortable(list, {
          apply: ids => ids.forEach((cid, i) => { const l = catalog.links.find(x => x.product_id === product.id && x.complement_id === cid); if (l) l.sort_order = i; }),
          save: ids => saveOrder({ type: 'links', product_id: product.id, ...scope, ids })
        });
      }
      return [el('div', { class: 'sub-title' }, el('span', { class: 'wrap', text: title }), hint ? el('span', { class: 'muted small', text: hint }) : null),
        rows.length ? list : el('p', { class: 'muted small', text: 'Nenhum complemento aqui.' })];
    }
    const paintLinks = () => {
      const links = catalog.links.filter(l => l.product_id === product.id);
      links.forEach(l => { if (!seen.has(l.complement_id)) seen.set(l.complement_id, seen.size); });
      links.sort(byPos);
      const rows = links.map(l => ({ l, c: comp(l.complement_id) })).filter(x => x.c);
      const groups = myGroups();
      const sections = [];
      const sizes = rows.filter(x => x.c.kind === 'size');
      if (sizes.length) sections.push(...linkSection('Tamanhos', 'escolha 1 na loja', sizes, { scope: 'sizes' }));
      for (const g of groups) {
        sections.push(...linkSection(g.label, 'escolher de ' + g.min_choices + ' a ' + g.max_choices + limitsText(g), rows.filter(x => x.c.kind !== 'size' && x.l.group_id === g.id), { scope: 'group', group_id: g.id }));
      }
      const loose = rows.filter(x => x.c.kind !== 'size' && !groups.some(g => g.id === x.l.group_id));
      if (loose.length) sections.push(...linkSection('Sem grupo', 'aparecem soltos, com + e -', loose, { scope: 'ungrouped' }));
      const any = rows.length > 0;
      linksSec.replaceChildren(
        el('h3', { class: 'section-title', text: 'Complementos deste produto' }),
        any ? el('p', { class: 'muted small sort-hint', text: 'Separados por grupo de escolha. Para mudar a ordem dentro de um grupo, arraste a alça de pontinhos (um toque nela abre Subir e Descer). A loja mostra nessa ordem.' }) : null,
        ...(any ? sections : [DG.empty('Nenhum complemento vinculado.')]),
        el('button', { class: 'btn block', type: 'button', text: 'Vincular complemento', on: { click: addLink } }));
    };
    const paintGroups = () => {
      const groups = myGroups();
      const many = groups.length > 1;
      const list = el('div', { class: 'sort-list' }, ...groups.map(g => el('div', { class: 'card', 'data-sort-id': g.id }, el('div', { class: 'row between' },
        many ? DG.dragHandle(g.label) : null,
        el('button', { class: 'item-btn grow', type: 'button', on: { click: () => editGroup(g) } },
          el('strong', { class: 'wrap', text: g.label }), el('p', { class: 'muted small', text: 'Escolher de ' + g.min_choices + ' a ' + g.max_choices + limitsText(g) + ' - chave: ' + g.key }))))));
      if (many) {
        DG.sortable(list, {
          // a ordem dos grupos também manda na lista de complementos acima: repinta só aquela parte
          apply: ids => { ids.forEach((gid, i) => { const g = catalog.groups.find(x => x.id === gid); if (g) g.sort_order = i; }); paintLinksKeepScroll(); },
          save: ids => saveOrder({ type: 'groups', product_id: product.id, ids })
        });
      }
      groupsSec.replaceChildren(
        el('h3', { class: 'section-title', text: 'Grupos de escolha' }),
        many ? el('p', { class: 'muted small sort-hint', text: 'Arraste a alça para mudar a ordem dos grupos na loja.' }) : null,
        ...(groups.length ? [list] : [DG.empty('Nenhum grupo de escolha.')]),
        el('button', { class: 'btn block', type: 'button', text: 'Novo grupo', on: { click: () => editGroup(null) } }));
    };
    const keepScroll = fn => {
      const sc = box.closest('.sheet');
      const top = sc ? sc.scrollTop : 0;
      fn();
      if (sc) sc.scrollTop = top;
    };
    const paintLinksKeepScroll = () => keepScroll(paintLinks);
    const paint = () => { paintLinks(); paintGroups(); };
    box.append(linksSec, groupsSec);
    // Repinta mantendo a posição de rolagem do pop-up (B4).
    const paintKeepScroll = () => {
      const sc = box.closest('.sheet');
      const top = sc ? sc.scrollTop : 0;
      paint();
      if (sc) sc.scrollTop = top;
    };
    const refresh = async () => { await DG.loadCatalog(); Object.assign(catalog, DG.state.catalog); paintKeepScroll(); };

    function addLink() {
      const linked = new Set(catalog.links.filter(l => l.product_id === product.id).map(l => l.complement_id));
      const free = catalog.complements.filter(c => !linked.has(c.id));
      DG.sheet('Vincular complemento', (body, close) => {
        const search = el('input', { class: 'search', type: 'search', placeholder: 'Buscar complemento', maxlength: 60, 'aria-label': 'Buscar complemento' });
        const list = el('div', { class: 'stack' });
        const paintList = () => {
          const term = search.value.trim().toLowerCase();
          const shown = free.filter(c => !term || c.name.toLowerCase().includes(term)).slice(0, 40);
          list.replaceChildren(...(shown.length ? shown.map(c => el('button', { class: 'card item-btn', type: 'button', on: { click: async () => {
            if (await DG.run(() => DG.api('link_save', { body: { product_id: product.id, complement_id: c.id, max_quantity: 1 } }), 'Vinculado.')) { close(); refresh(); }
          } } }, el('strong', { class: 'wrap', text: c.name }), el('p', { class: 'muted small', text: (c.kind === 'size' ? 'Tamanho' : 'Adicional') + ' - ' + DG.money(c.price_cents) }))) : [DG.empty('Nada encontrado.')]));
        };
        search.addEventListener('input', paintList);
        paintList();
        body.append(search, list);
      });
    }

    function editLink(l, c) {
      const groups = catalog.groups.filter(g => g.product_id === product.id);
      DG.sheet(c.name, (body, close) => {
        const maxQ = el('input', { type: 'number', inputmode: 'numeric', min: 1, max: 50, value: String(l.max_quantity) });
        const group = el('select', {}, el('option', { value: '', text: 'Sem grupo' }), ...groups.map(g => el('option', { value: String(g.id), text: g.label })));
        group.value = l.group_id ? String(l.group_id) : '';
        // v9: essencial = "Se faltar, pausar o produto" (vale mesmo em etapa opcional).
        const essential = el('input', { type: 'checkbox' });
        essential.checked = !!l.essential;
        body.append(
          c.kind === 'additional' ? el('label', { class: 'field row' }, essential, el('span', {}, el('strong', { text: 'Se faltar, pausar o produto' }),
            el('br', {}), el('span', { class: 'muted small', text: 'Quando este complemento estiver indisponível, o produto inteiro aparece com "Volto logo".' }))) : null,
          c.kind === 'additional' ? el('label', { class: 'field' }, el('span', { text: 'Quantidade máxima' }), maxQ) : null,
          c.kind === 'additional' ? el('label', { class: 'field' }, el('span', { text: 'Grupo' }), group) : null,
          el('button', { class: 'btn primary block', type: 'button', text: 'Salvar', on: { click: async () => {
            const payload = { product_id: product.id, complement_id: c.id, paused: l.paused, max_quantity: Number(maxQ.value) || 1, group_id: group.value ? Number(group.value) : null };
            if (c.kind === 'additional') payload.essential = essential.checked;
            // B4: atualização otimista. Fecha e repinta na hora; se o servidor recusar, volta ao valor anterior e mostra o erro.
            const prev = { max_quantity: l.max_quantity, group_id: l.group_id, sort_order: l.sort_order, essential: l.essential };
            l.max_quantity = payload.max_quantity; l.group_id = payload.group_id;
            if ('essential' in payload) l.essential = payload.essential;
            // trocou de grupo: o servidor põe o complemento no fim da lista do produto (aqui também, até o refresh)
            if (prev.group_id !== payload.group_id) l.sort_order = Math.max(-1, ...catalog.links.filter(x => x.product_id === product.id).map(x => x.sort_order || 0)) + 1;
            close(); paintKeepScroll();
            if (await DG.run(() => DG.api('link_save', { body: payload }), 'Salvo.')) refresh();
            else { Object.assign(l, prev); paintKeepScroll(); }
          } } }),
          el('button', { class: 'btn danger block', type: 'button', text: 'Desvincular', on: { click: async () => {
            if (!(await DG.confirm('Desvincular ' + c.name + ' deste produto?', 'Desvincular', true))) return;
            if (await DG.run(() => DG.api('link_delete', { body: { product_id: product.id, complement_id: c.id } }), 'Desvinculado.')) { close(); refresh(); }
          } } }));
      });
    }

    function editGroup(g) {
      const groups = myGroups();
      DG.sheet(g ? 'Editar grupo' : 'Novo grupo', (body, close) => {
        const label = el('input', { type: 'text', maxlength: 80, value: g ? g.label : '' });
        const min = el('input', { type: 'number', inputmode: 'numeric', min: 0, max: 50, value: String(g ? g.min_choices : 0) });
        const max = el('input', { type: 'number', inputmode: 'numeric', min: 1, max: 50, value: String(g ? g.max_choices : 1) });
        const order = el('input', { type: 'number', inputmode: 'numeric', min: 0, value: String(g ? g.sort_order : Math.max(-1, ...groups.map(x => x.sort_order)) + 1) });
        // v9 açaí: máximo próprio de cada tamanho do produto (vazio = vale o Máximo do grupo). Só ao editar um grupo existente.
        const sizeInputs = g ? mySizes().map(s => {
          const l = sizeLimit(g, s);
          return { s, input: el('input', { type: 'number', inputmode: 'numeric', min: 0, max: 50, placeholder: 'igual ao Máximo', value: l ? String(l.max_choices) : '' }) };
        }) : [];
        // v8 R5-18: a chave técnica não aparece mais: é gerada do título ao criar e não muda ao editar. O servidor valida de novo.
        const slug = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 34) || 'grupo';
        const newKey = () => {
          const used = new Set(groups.map(x => x.key));
          const base = slug(label.value);
          let k = base, n = 2;
          while (used.has(k)) k = base + '-' + n++;
          return k;
        };
        const problem = el('p', { class: 'error', role: 'alert', hidden: true });
        const save = el('button', { class: 'btn primary block', type: 'button', text: 'Salvar', on: { click: async () => {
          const payload = { label: label.value.trim(), key: g ? g.key : newKey(), min_choices: Number(min.value), max_choices: Number(max.value), sort_order: Number(order.value) };
          if (g) payload.id = g.id; else payload.product_id = product.id;
          if (sizeInputs.length) payload.size_limits = sizeInputs.map(x => ({ size_id: x.s.id, max_choices: x.input.value === '' ? null : Number(x.input.value) }));
          if (await DG.run(() => DG.api('group_save', { body: payload }), 'Grupo salvo.')) { close(); refresh(); }
        } } });
        const check = () => {
          const a = Number(min.value), b = Number(max.value);
          let msg = '';
          if (!label.value.trim()) msg = 'Escreva o título do grupo.';
          else if (min.value === '' || max.value === '' || !Number.isInteger(a) || !Number.isInteger(b)) msg = 'Mínimo e máximo precisam ser números inteiros.';
          else if (b < 1) msg = 'O máximo precisa ser pelo menos 1.';
          else if (a < 0) msg = 'O mínimo não pode ser negativo.';
          else if (a > b) msg = 'O mínimo não pode ser maior que o máximo.';
          else {
            const ruim = sizeInputs.find(x => x.input.value !== '' && (!Number.isInteger(Number(x.input.value)) || Number(x.input.value) < a || Number(x.input.value) > 50));
            if (ruim) msg = 'O máximo de ' + ruim.s.name + ' precisa ser um número inteiro de ' + a + ' a 50 (ou vazio).';
          }
          problem.textContent = msg; problem.hidden = !msg;
          save.disabled = !!msg;
        };
        [label, min, max, ...sizeInputs.map(x => x.input)].forEach(i => i.addEventListener('input', check));
        body.append(
          el('label', { class: 'field' }, el('span', { text: 'Título (ex.: Escolha 2 recheios)' }), label),
          el('div', { class: 'grid2' }, el('label', { class: 'field' }, el('span', { text: 'Mínimo' }), min), el('label', { class: 'field' }, el('span', { text: 'Máximo' }), max)),
          sizeInputs.length ? el('div', { class: 'stack' },
            el('p', { class: 'muted small', text: 'Máximo por tamanho (opcional). Vazio = vale o Máximo acima. Ex.: açaí de 300 ml até 3, de 500 ml até 5.' }),
            el('div', { class: 'grid2' }, ...sizeInputs.map(x => el('label', { class: 'field' }, el('span', { text: x.s.name }), x.input)))) : null,
          problem,
          el('label', { class: 'field' }, el('span', { text: 'Ordem' }), order),
          save,
          g ? el('button', { class: 'btn danger block', type: 'button', text: 'Excluir grupo', on: { click: async () => {
            if (!(await DG.confirm('Excluir o grupo "' + g.label + '"? Os complementos ficam sem grupo.', 'Excluir', true))) return;
            if (await DG.run(() => DG.api('group_delete', { body: { id: g.id } }), 'Grupo excluído.')) { close(); refresh(); }
          } } }) : null);
        check();
      });
    }
    paint();
    return box;
  }

  // Abre o editor. product = null cria um novo (defaultCategoryId opcional).
  DG.openProduct = function (productIn, catalog, defaultCategoryId, onDone) {
    const isNew = !productIn;
    const product = productIn ? { ...productIn } : { id: null, name: '', description: '', price_cents: null, category_id: defaultCategoryId || (catalog.categories[0] || {}).id, sort_order: 0, active: true, image_path: null };
    // Produto novo vai para o fim da categoria (a ordem da loja é a do painel; depois dá para arrastar).
    if (isNew) product.sort_order = Math.max(-1, ...catalog.products.filter(x => x.category_id === product.category_id).map(x => x.sort_order || 0)) + 1;
    let changed = false;
    const syncCatalog = patch => { const cur = catalog.products.find(x => x.id === product.id); if (cur) Object.assign(cur, patch); };
    DG.sheet(isNew ? 'Novo produto' : 'Editar produto', (body, close) => {
      const name = el('input', { type: 'text', maxlength: 120, value: product.name });
      const desc = el('textarea', { maxlength: 500 });
      desc.value = product.description || '';
      const price = el('input', { type: 'text', inputmode: 'decimal', placeholder: 'ex.: 12,50', value: DG.moneyInput(product.price_cents) });
      const cat = el('select', {}, ...catalog.categories.map(c => el('option', { value: String(c.id), text: c.name + (c.paused ? ' (pausada)' : '') + (c.active ? '' : ' (oculta)') })));
      cat.value = String(product.category_id);
      const order = el('input', { type: 'number', inputmode: 'numeric', min: 0, value: String(product.sort_order) });
      // P2 / B2: produto novo leva "active" no Criar. Produto existente chama product_toggle na hora (a API já suporta) e o
      // "Salvar alterações" NÃO reenvia "active", então um valor antigo do modal nunca reativa um item pausado.
      // Produto ativo precisa de preço ou de pelo menos um tamanho vinculado (senão a loja não tem o que cobrar).
      const hasSizes = () => !isNew && catalog.links.some(l => l.product_id === product.id && (catalog.complements.find(c => c.id === l.complement_id) || {}).kind === 'size');
      const NO_PRICE_MSG = isNew
        ? 'Informe o preço. Se o produto vai ter tamanhos, desligue "Disponível no cardápio", crie o item e vincule os tamanhos antes de ativar.'
        : 'Este produto está sem preço e sem tamanhos. Informe o preço ou vincule um tamanho antes de deixá-lo disponível.';
      const priceMissing = () => { const p = DG.parseMoney(price.value); return (p === null || Number.isNaN(p)) && !hasSizes(); };
      // v9: "Ocultar do cardápio" (active) é para item que saiu de vez: some da loja.
      const active = DG.switchEl(product.active, 'Produto ' + (product.name || 'novo') + ' visível no cardápio', async next => {
        if (next && priceMissing()) { DG.toast(NO_PRICE_MSG, true); return false; }
        if (isNew) { product.active = next; return true; }
        const r = await DG.run(() => DG.api('product_toggle', { body: { id: product.id, active: next } }), product.name + (next ? ' de volta ao cardápio' : ' oculto do cardápio'));
        if (!r) return false;
        product.active = next; syncCatalog({ active: next }); changed = true;
        return true;
      });
      // v9: "Pausar" (paused) = "Volto logo": o item continua na loja, no fim da categoria, sem poder ser pedido.
      const forSale = DG.switchEl(!product.paused, 'Produto ' + (product.name || 'novo') + ' à venda', async next => {
        const r = await DG.run(() => DG.api('product_pause', { body: { id: product.id, paused: !next } }), product.name + (next ? ' à venda de novo' : ' pausado: aparece com "Volto logo"'));
        if (!r) return false;
        product.paused = !next; syncCatalog({ paused: !next }); changed = true;
        return true;
      });
      const catNow = catalog.categories.find(c => c.id === product.category_id) || {};
      const autoNote = isNew ? null
        : catNow.paused ? el('p', { class: 'a5-warn small', role: 'status', text: 'A categoria "' + catNow.name + '" está pausada: este produto aparece com "Volto logo".' })
        : product.auto_pause ? el('p', { class: 'a5-warn small', role: 'status', text: 'Em "Volto logo" automático: ' + product.auto_pause + '. Volta sozinho quando o complemento voltar.' })
        : null;
      const saveBtn = el('button', { class: 'btn primary block', type: 'button', text: isNew ? 'Criar item' : 'Salvar alterações' });
      saveBtn.addEventListener('click', async () => {
        const cents = DG.parseMoney(price.value);
        if (Number.isNaN(cents)) { DG.toast('Preço inválido. Use o formato 12,50.', true); return; }
        if (product.active && priceMissing()) { DG.toast(NO_PRICE_MSG, true); return; }
        const payload = { name: name.value, description: desc.value, price_cents: cents, category_id: Number(cat.value), sort_order: Number(order.value) || 0 };
        if (isNew) payload.active = product.active; else payload.id = product.id;
        saveBtn.disabled = true;
        const r = await DG.run(() => DG.api('product_save', { body: payload }), isNew ? 'Item criado.' : 'Produto salvo.');
        saveBtn.disabled = false;
        if (!r) return;
        changed = true;
        Object.assign(product, r.product);
        if (isNew) { await DG.loadCatalog(); Object.assign(catalog, DG.state.catalog); close(); DG.openProduct(product, catalog, null, onDone); return; }
        syncCatalog(r.product); // a lista atrás do pop-up já usa os dados novos
        close();                // fecha com animação; onClose chama onDone e a lista é repintada na hora
      });
      const fields = [
        el('label', { class: 'field' }, el('span', { text: 'Nome' }), name),
        el('label', { class: 'field' }, el('span', { text: 'Descrição' }), desc),
        el('div', { class: 'grid2' }, el('label', { class: 'field' }, el('span', { text: 'Preço (R$)' }), price), el('label', { class: 'field' }, el('span', { text: 'Ordem' }), order)),
        el('label', { class: 'field' }, el('span', { text: 'Categoria' }), cat),
        isNew ? null : el('div', { class: 'card row between' }, el('div', {}, el('strong', { text: 'À venda' }), el('p', { class: 'muted small', text: 'Desligue para pausar: aparece com "Volto logo" e não pode ser pedido.' })), forSale),
        autoNote,
        el('div', { class: 'card row between' }, el('div', {}, el('strong', { text: 'Mostrar no cardápio' }), el('p', { class: 'muted small', text: 'Desligue para ocultar de vez (item que saiu do cardápio): some da loja.' })), active)];
      if (isNew) {
        // P1: "Criar item" no topo, visível sem rolar.
        body.append(saveBtn, ...fields.filter(Boolean), el('p', { class: 'muted small', text: 'Depois de criar, você poderá enviar a foto e vincular complementos.' }));
      } else {
        // P1: "Salvar alterações" logo depois do bloco da foto.
        body.append(...fields.filter(Boolean), photoBox(product, () => { changed = true; syncCatalog({ image_path: product.image_path }); }), saveBtn, linksBox(product, catalog),
          el('button', { class: 'btn danger block', type: 'button', text: 'Excluir produto', on: { click: async () => {
            if (!(await DG.confirm('Excluir "' + product.name + '" de vez? Pedidos antigos não são afetados.', 'Excluir', true))) return;
            if (await DG.run(() => DG.api('product_delete', { body: { id: product.id } }), 'Produto excluído.')) { changed = true; close(); }
          } } }));
      }
    }, () => { if (changed && onDone) onDone(); });
  };
})();
