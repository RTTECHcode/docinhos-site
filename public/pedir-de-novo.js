/* v9 "Pedir de novo": remonta os itens de um pedido anterior com o cardápio ATUAL (/api/menu).
   Entrada: a lista "reorder" que o servidor manda na conta (/api/customer?a=orders) e no acompanhamento (/api/order-status):
   [{ product_id, name, qty, size_id, size, extras: [{ id, name, qty }] }]. Pedidos antigos não têm ids de tamanho e
   adicionais: aí a busca é pelo nome, dentro do mesmo produto.
   Regras: preço sempre o de agora (o servidor recalcula de novo no checkout); produto, tamanho ou adicional pausado ou
   removido não entra; se faltar uma escolha obrigatória do "Monte seu copo" (ex.: o brigadeiro escolhido acabou), o item
   inteiro fica de fora para a cliente montar de novo. Devolve os itens no formato do carrinho (app.js) e o que ficou de fora.
   Função pura: usada pelo app.js (navegador) e pelo teste (Node). */
(function (root) {
  'use strict';
  const QTY_MAX = 20; // o mesmo limite do carrinho (CART_QTY_MAX no app.js) e do servidor (MAX_ITEM_QTY em api/order.js)
  const norm = s => String(s == null ? '' : s).trim().toLowerCase();
  const posInt = v => (Number.isInteger(v) && v > 0 ? v : 0);

  function findProduct(menu, id) {
    for (const c of Array.isArray(menu) ? menu : []) for (const p of (c && c.products) || []) if (p && p.id === id) return p;
    return null;
  }
  // Pelo id (pedido novo) ou, sem id, pelo nome (pedido antigo), sempre entre os complementos do próprio produto.
  function findComp(list, id, name) {
    if (posInt(id)) return list.find(c => c.id === id) || null;
    const n = norm(name);
    return n ? list.find(c => norm(c.name) === n) || null : null;
  }

  function montar(reorder, menu) {
    const items = [], fora = [];
    for (const r of Array.isArray(reorder) ? reorder.slice(0, 30) : []) {
      if (!r || typeof r !== 'object') continue;
      const qty = Math.min(posInt(r.qty) || 1, QTY_MAX);
      const p = findProduct(menu, r.product_id);
      const nome = String((p && p.name) || r.name || 'Item');
      if (!p || p.unavailable) { fora.push(nome); continue; }
      const comps = Array.isArray(p.complements) ? p.complements : [];
      const sizes = comps.filter(c => c.kind === 'size');
      let size = null;
      if (sizes.length) {
        size = findComp(sizes, r.size_id, r.size);
        if (!size || size.unavailable) { fora.push(nome + (r.size ? ` (${r.size})` : '')); continue; }
      }
      if (p.priceCents == null && !size) { fora.push(nome); continue; }
      const loose = comps.filter(c => c.kind !== 'size');
      const extras = [], semExtra = [];
      for (const e of Array.isArray(r.extras) ? r.extras : []) {
        if (!e || typeof e !== 'object') continue;
        const c = findComp(loose, e.id, e.name);
        if (c && extras.some(x => x.id === c.id)) continue; // repetido: conta uma vez só
        if (!c || c.unavailable) { semExtra.push(String(e.name || (c && c.name) || 'adicional')); continue; }
        const q = Math.min(posInt(e.qty) || 1, posInt(c.maxQuantity) || 1);
        extras.push({ id: c.id, name: c.name, qty: q, priceCents: c.priceCents || 0 });
      }
      // Grupos de escolha (mesma conta do app.js ao abrir o produto): pausado não conta para o limite nem para o mínimo.
      let falta = '';
      for (const g of Array.isArray(p.groups) ? p.groups : []) {
        const opts = loose.filter(c => c.groupId != null && Number(c.groupId) === Number(g.id));
        if (!opts.length) continue;
        const free = opts.filter(c => !c.unavailable).length;
        const max = Number(g.maxChoices) > 0 ? Math.min(Number(g.maxChoices), free) : free;
        const min = Math.min(Math.max(0, Number(g.minChoices) || 0), max);
        const total = extras.filter(x => opts.some(o => o.id === x.id)).reduce((s, x) => s + x.qty, 0);
        if (total < min || total > max) { falta = String(g.label || ''); break; }
      }
      if (falta) { fora.push(nome + (semExtra.length ? ` (${semExtra.join(', ')})` : '')); continue; }
      for (const s of semExtra) fora.push(`${s} (${nome})`);
      const unitTotal = (p.priceCents || 0) + (size ? size.priceCents || 0 : 0) + extras.reduce((s, x) => s + x.priceCents * x.qty, 0);
      items.push({
        productId: p.id, name: p.name,
        size: size ? { id: size.id, name: size.name, priceCents: size.priceCents || 0 } : null,
        extras, unitTotal, qty
      });
    }
    return { items, fora };
  }

  // Aviso curto para o carrinho. '' quando nada ficou de fora.
  function aviso(fora, adicionados) {
    const lista = [...new Set((fora || []).filter(Boolean))];
    if (!lista.length) return '';
    const txt = lista.slice(0, 6).join(', ') + (lista.length > 6 ? ` e mais ${lista.length - 6}` : '');
    return adicionados ? `Ficou de fora (indisponível agora): ${txt}.` : `Nenhum item deste pedido está disponível agora: ${txt}.`;
  }

  const api = { montar, aviso, QTY_MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DGPedirDeNovo = api;
})(typeof window !== 'undefined' ? window : globalThis);
