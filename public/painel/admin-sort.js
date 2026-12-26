'use strict';
/* Arrastar para reordenar (painel). JS puro, sem biblioteca: Pointer Events (toque, caneta e mouse) por uma ALÇA.
   - A alça (DG.dragHandle) tem touch-action: none, então arrastar por ela não rola a página; o resto do cartão rola normalmente.
   - Alternativas sem arrastar: teclado (setas, Home/End na alça) e botões "Subir" / "Descer" (um toque na alça abre).
   - Atualização otimista: o item já aparece no lugar novo; se o servidor recusar, a lista volta ao estado anterior.
   - Dado do servidor só entra na tela por textContent (sem HTML montado em texto). */
(function () {
  const DG = window.DG;
  const { el } = DG;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const MOVE_PX = 5;      // abaixo disso o gesto é um toque, não um arrasto
  const EDGE_PX = 80;     // perto da borda da tela/da folha a lista rola sozinha
  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Região "ao vivo" para leitores de tela (posição nova depois de mover).
  function announce(text) {
    let live = document.getElementById('sort-live');
    if (!live) { live = el('div', { id: 'sort-live', class: 'sr-only', role: 'status', 'aria-live': 'polite' }); document.body.append(live); }
    live.textContent = '';
    setTimeout(() => { live.textContent = text; }, 30);
  }

  /* Modo "Organizar" (v10): as alças ficam escondidas e sem efeito até alguém tocar em "Organizar ordem". Assim um toque
     ou arrasto sem querer na lista não muda a ordem da loja. Vale para todas as listas da tela; "Concluir" sai do modo. */
  const toggles = new Set();
  DG.sortMode = false;
  function setSortMode(on) {
    DG.sortMode = !!on;
    document.body.classList.toggle('sort-mode', DG.sortMode);
    if (!DG.sortMode) document.querySelectorAll('.sort-moves').forEach(p => { p.hidden = true; });
    document.querySelectorAll('.drag-handle[aria-expanded="true"]').forEach(h => h.setAttribute('aria-expanded', 'false'));
    for (const t of [...toggles]) { if (!t.isConnected) { toggles.delete(t); continue; } t.paint(); }
    announce(DG.sortMode ? 'Modo organizar ligado: arraste as alças de pontinhos.' : 'Ordem salva. Modo organizar desligado.');
  }
  // Botão "Organizar ordem" / "Concluir" e a dica (a dica só aparece com o modo ligado).
  DG.sortToggle = hint => {
    const btn = el('button', { class: 'btn small sort-toggle', type: 'button', on: { click: () => setSortMode(!DG.sortMode) } });
    const tip = el('p', { class: 'muted small sort-hint-text', text: hint });
    const box = el('div', { class: 'sort-hint' }, btn, tip);
    box.paint = () => {
      btn.textContent = DG.sortMode ? 'Concluir' : 'Organizar ordem';
      btn.classList.toggle('primary', DG.sortMode);
      btn.setAttribute('aria-pressed', String(DG.sortMode));
      tip.hidden = !DG.sortMode;
    };
    box.paint();
    toggles.add(box);
    return box;
  };

  // Botão-alça (seis pontinhos). label = nome do item, para o leitor de tela.
  DG.dragHandle = label => {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    for (const cx of [7, 13]) for (const cy of [4, 10, 16]) {
      const c = document.createElementNS(SVG_NS, 'circle');
      c.setAttribute('cx', cx); c.setAttribute('cy', cy); c.setAttribute('r', 1.8); svg.append(c);
    }
    return el('button', {
      class: 'drag-handle', type: 'button', title: 'Arraste para mudar a ordem', 'data-name': label, 'aria-expanded': 'false',
      'aria-label': 'Mudar a ordem de ' + label + '. Arraste, toque para abrir Subir e Descer, ou use as setas do teclado.'
    }, svg);
  };

  const scrollerOf = node => {
    for (let n = node.parentElement; n; n = n.parentElement) {
      const o = getComputedStyle(n).overflowY;
      if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight) return n;
    }
    return null; // a própria página
  };

  /* DG.sortable(list, { item, apply, save })
     list   : elemento cujos filhos diretos são os itens (cada um com data-sort-id e uma alça .drag-handle).
     item   : seletor dos itens (padrão '[data-sort-id]').
     apply(ids)   : atualiza o modelo local para a ordem `ids` (síncrono, otimista; também é chamado para voltar atrás).
     save(ids)    : grava no servidor; deve devolver uma Promise de true (ok) ou false (falhou; a mensagem de erro já foi mostrada).
     Pedidos em sequência são unidos: só a ordem mais recente vai ao servidor depois do que estiver em andamento. */
  DG.sortable = function (list, opts) {
    const sel = opts.item || '[data-sort-id]';
    const items = () => [...list.children].filter(n => n.matches(sel));
    const idOf = n => Number(n.dataset.sortId);
    const ids = () => items().map(idOf);
    const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    let confirmed = ids(), latest = confirmed, wanted = null, busy = false;
    let drag = null;

    function place(order) { // põe os itens do DOM na ordem `order`
      const byId = new Map(items().map(n => [idOf(n), n]));
      for (const id of order) { const n = byId.get(id); if (n) list.append(n); }
      refreshMoves();
    }
    async function flush() {
      busy = true;
      while (wanted && !same(wanted, confirmed)) {
        const target = wanted; wanted = null;
        let ok = false;
        try { ok = !!(await opts.save(target)); } catch { ok = false; }
        if (ok) confirmed = target;
        else { wanted = null; latest = confirmed; opts.apply(confirmed); place(confirmed); announce('Não foi possível salvar a nova ordem. A lista voltou como estava.'); break; }
      }
      busy = false;
    }
    function commit(item) {
      const now = ids();
      if (same(now, latest)) return;
      opts.apply(now);
      wanted = latest = now;
      if (item) { item.classList.remove('just-moved'); void item.offsetWidth; item.classList.add('just-moved'); }
      if (!busy) flush();
    }

    // ---- Subir / Descer (um toque na alça abre; também é o caminho para leitor de tela e para quem não consegue arrastar) ----
    function moveBy(item, delta) {
      const all = items(), i = all.indexOf(item), j = i + delta;
      if (j < 0 || j >= all.length) return false;
      flip(all[j], () => { if (delta < 0) list.insertBefore(item, all[j]); else list.insertBefore(all[j], item); });
      refreshMoves();
      announce(`${nameOf(item)}: posição ${j + 1} de ${all.length}.`);
      commit(item);
      return true;
    }
    const nameOf = item => { const h = item.querySelector('.drag-handle'); return (h && h.dataset.name) || 'Item'; };
    function movesPanel(item) {
      let p = item.querySelector(':scope > .sort-moves');
      if (p) return p;
      const name = nameOf(item);
      p = el('div', { class: 'sort-moves', role: 'group', 'aria-label': 'Mover ' + name },
        el('button', { class: 'btn small', type: 'button', 'data-dir': '-1', text: 'Subir', 'aria-label': 'Subir ' + name, on: { click: () => moveBy(item, -1) } }),
        el('button', { class: 'btn small', type: 'button', 'data-dir': '1', text: 'Descer', 'aria-label': 'Descer ' + name, on: { click: () => moveBy(item, 1) } }));
      item.append(p);
      return p;
    }
    function refreshMoves() {
      const all = items();
      all.forEach((n, i) => {
        const p = n.querySelector(':scope > .sort-moves');
        if (!p) return;
        p.querySelector('[data-dir="-1"]').disabled = i === 0;
        p.querySelector('[data-dir="1"]').disabled = i === all.length - 1;
      });
    }
    function toggleMoves(item, handle) {
      let p = item.querySelector(':scope > .sort-moves');
      if (p) p.hidden = !p.hidden; else p = movesPanel(item);
      handle.setAttribute('aria-expanded', String(!p.hidden));
      refreshMoves();
    }

    // Animação suave do vizinho que muda de lugar (FLIP).
    function flip(node, change) {
      const before = node.getBoundingClientRect().top;
      change();
      if (reduced() || !node.animate) return;
      const delta = before - node.getBoundingClientRect().top;
      if (delta) node.animate([{ transform: `translateY(${delta}px)` }, { transform: 'none' }], { duration: 140, easing: 'ease-out' });
    }

    // ---- arrasto ----
    function position() {
      const d = drag;
      const item = d.item;
      item.style.transform = '';
      let top = d.y - d.grab;
      for (let guard = 0; guard < 200; guard++) { // troca de lugar com o vizinho cujo meio foi passado
        const r = item.getBoundingClientRect();
        const center = top + r.height / 2;
        const prev = item.previousElementSibling, next = item.nextElementSibling;
        if (prev && prev.matches(sel)) {
          const pr = prev.getBoundingClientRect();
          if (center < pr.top + pr.height / 2) { flip(prev, () => list.insertBefore(item, prev)); continue; }
        }
        if (next && next.matches(sel)) {
          const nr = next.getBoundingClientRect();
          if (center > nr.top + nr.height / 2) { flip(next, () => list.insertBefore(item, next.nextElementSibling)); continue; }
        }
        break;
      }
      item.style.transform = `translateY(${top - item.getBoundingClientRect().top}px)`;
    }
    function autoscroll() {
      const d = drag;
      if (!d || !d.active) return;
      const box = d.scroller ? d.scroller.getBoundingClientRect() : { top: 72, bottom: window.innerHeight - 64 };
      let v = 0;
      if (d.y < box.top + EDGE_PX) v = -Math.ceil((box.top + EDGE_PX - d.y) / 6);
      else if (d.y > box.bottom - EDGE_PX) v = Math.ceil((d.y - (box.bottom - EDGE_PX)) / 6);
      v = Math.max(-22, Math.min(22, v));
      if (v) { if (d.scroller) d.scroller.scrollTop += v; else window.scrollBy(0, v); position(); }
      d.raf = requestAnimationFrame(autoscroll);
    }
    function finish(handle, ok) {
      const d = drag;
      if (!d) return;
      drag = null;
      cancelAnimationFrame(d.raf);
      try { handle.releasePointerCapture(d.pointerId); } catch { /* já solto */ }
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('keydown', onEsc, true);
      if (!d.active) { if (ok) toggleMoves(d.item, handle); return; } // toque sem arrastar
      d.item.style.transform = '';
      d.item.classList.remove('is-dragging');
      list.classList.remove('is-sorting');
      if (!ok) { place(d.startOrder); return; }
      announce(`${nameOf(d.item)}: posição ${ids().indexOf(idOf(d.item)) + 1} de ${items().length}.`);
      commit(d.item);
    }
    const onMove = e => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      drag.y = e.clientY;
      if (!drag.active) {
        if (Math.abs(e.clientY - drag.startY) < MOVE_PX && Math.abs(e.clientX - drag.startX) < MOVE_PX) return;
        drag.active = true;
        drag.item.classList.add('is-dragging'); list.classList.add('is-sorting');
        drag.item.querySelectorAll(':scope > .sort-moves').forEach(p => { p.hidden = true; });
        drag.handle.setAttribute('aria-expanded', 'false');
        drag.raf = requestAnimationFrame(autoscroll);
      }
      e.preventDefault();
      position();
    };
    const onUp = e => { if (drag && e.pointerId === drag.pointerId) finish(drag.handle, true); };
    const onCancel = e => { if (drag && e.pointerId === drag.pointerId) finish(drag.handle, false); };
    const onEsc = e => { if (drag && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(drag.handle, false); } };

    list.addEventListener('pointerdown', e => {
      const handle = e.target.closest && e.target.closest('.drag-handle');
      if (!handle || !DG.sortMode || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const item = handle.closest(sel);
      if (!item || item.parentElement !== list) return;
      const r = item.getBoundingClientRect();
      drag = { item, handle, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, y: e.clientY, grab: e.clientY - r.top, active: false, raf: 0, scroller: scrollerOf(list), startOrder: ids() };
      try { handle.setPointerCapture(e.pointerId); } catch { /* sem captura */ }
      // No documento, não na alça: ao mudar o item de lugar no DOM o navegador solta a captura do ponteiro e a alça deixaria de receber os eventos.
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onCancel);
      document.addEventListener('keydown', onEsc, true);
    });
    // Teclado na alça: setas movem, Home/End vão ao começo/fim. Enter/Espaço (click) abrem Subir/Descer.
    list.addEventListener('keydown', e => {
      const handle = e.target.closest && e.target.closest('.drag-handle');
      if (!handle || !DG.sortMode || e.altKey || e.ctrlKey || e.metaKey) return;
      const item = handle.closest(sel);
      if (!item) return;
      const all = items(), i = all.indexOf(item);
      let to = null;
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') to = i - 1;
      else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') to = i + 1;
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = all.length - 1;
      else return;
      e.preventDefault();
      if (to < 0 || to >= all.length || to === i) return;
      if (to < i) list.insertBefore(item, all[to]); else list.insertBefore(item, all[to].nextElementSibling);
      refreshMoves();
      handle.focus();
      item.scrollIntoView({ block: 'nearest' });
      announce(`${nameOf(item)}: posição ${to + 1} de ${all.length}.`);
      commit(item);
    });
    // O click do teclado/leitor de tela (Enter, Espaço) numa alça: abre Subir/Descer. O toque do dedo/mouse é tratado no pointerup.
    list.addEventListener('click', e => {
      const handle = e.target.closest && e.target.closest('.drag-handle');
      if (!handle || !DG.sortMode || e.detail !== 0) return; // detail 0 = ativado por teclado/tecnologia assistiva
      const item = handle.closest(sel);
      if (item) toggleMoves(item, handle);
    });
    return { ids, destroy() { /* os ouvintes vivem no próprio elemento da lista */ } };
  };
})();
