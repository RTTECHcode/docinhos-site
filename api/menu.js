const sql = require('./_lib/db');
const { getStoreState } = require('./_lib/store-hours');
const { getBands, maxKmOf } = require('./_lib/shipping');
const { getRules } = require('./_lib/loyalty');
const club = require('./_lib/club'); // v4 N3: prêmios do Clube (vitrine)
const scheduling = require('./_lib/scheduling'); // v4 N10: encomenda com data marcada
const showcase = require('./_lib/showcase'); // v4 N11: selo "Mais pedido" e prazo de entrega
const { publicInstagramUrl } = require('./_lib/gifts'); // A6-02: link do Instagram (validado)
const { iconInfo } = require('./_lib/category-icons'); // v5: ícone ilustrado da categoria
const { autoPauseReason, sqlFlag } = require('./_lib/pause'); // v9: "Volto logo" automático e categoria pausada
// Produto sem preço e sem tamanho disponível: aparece, mas não pode ir para o carrinho (o pedido recusaria no fim).
const NO_PRICE_LABEL = 'Consulte pelo WhatsApp';
module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido' });
  try {
    // v9: categoria pausada (categories.paused) deixa os produtos dela em "Volto logo"; categoria/produto oculto (active) some.
    const rows = await sql.query(`
      select c.id category_id, c.name category_name, c.sort_order category_order, c.icon category_icon,
             p.id, p.name, p.description, p.price_cents, p.image_path, p.sort_order, p.paused, ${sqlFlag('c', 'paused')} as category_paused
      from categories c join products p on p.category_id = c.id
      where c.active and p.active order by c.sort_order, c.id, p.sort_order, p.name
    `);
    // Ordem dos complementos: tipo, ordem definida no painel (arrastar), nome. A coluna sort_order vem da migração
    // migrate-2026-11-20-copo-v2-ordem.js. Se ela ainda não existe (deploy antes da migração), cai na ordem antiga em vez de derrubar a loja.
    // v9: complemento pausado em todos (complements.active = false) aparece como indisponível, igual ao pausado só no produto.
    const linkCols = `pc.product_id, c.id, c.name, c.price_cents, c.kind, pc.max_quantity, pc.group_id, (pc.paused or not c.active) as paused, ${sqlFlag('pc', 'essential')} as essential`;
    let links;
    try {
    // v10: tamanhos com a mesma ordem no painel saem do mais barato ao mais caro (antes: alfabética, e o padrão podia ser o maior).
      links = await sql.query(`select ${linkCols} from product_complements pc join complements c on c.id = pc.complement_id order by c.kind, pc.sort_order, (case when c.kind = 'size' then c.price_cents end), c.name`);
    } catch (error) {
      if (!error || error.code !== '42703') throw error; // 42703 = coluna inexistente
      links = await sql.query(`select ${linkCols} from product_complements pc join complements c on c.id = pc.complement_id order by c.kind, (case when c.kind = 'size' then c.price_cents end), c.name`);
    }
    // Configurações da loja (painel /painel). Valores padrão se a chave ainda não existir.
    const settingRows = await sql`select key, value from settings where key in ('store_address', 'delivery_fee_cents', 'store_paused', 'store_paused_message', 'instagram_url')`;
    const st = {};
    for (const s of settingRows) st[s.key] = s.value;
    // Estado da loja (horário + fechamento manual) e faixas de frete (públicas, o cliente só vê; o servidor recalcula).
    // Regra de pontos (Ajustes do painel): só para mostrar na loja; o pedido recalcula tudo no servidor.
    const [store, bands, rules, schedCfg, showCfg] = await Promise.all([getStoreState(sql), getBands(sql), getRules(sql), scheduling.getConfig(sql), showcase.getConfig(sql)]);
    const best = await showcase.bestSellers(sql, showCfg);
    const settings = {
      storeAddress: st.store_address || 'Manoel Hare Peralta, 101',
      deliveryFeeCents: Number.parseInt(st.delivery_fee_cents, 10) || 0, // legado: o frete real vem de shipping.bands
      storePaused: !store.open, // compatível com a loja antiga: true quando fechada (horário ou manual)
      storePausedMessage: store.open ? '' : (store.message || ''),
      // A6-02 (v4): link do Instagram dos Ajustes (o mesmo do pós-pagamento). Só https://(www.)instagram.com/...; senão null.
      instagram_url: publicInstagramUrl(st.instagram_url)
    };
    const groupRows = await sql`
      select id, product_id, key, label, min_choices, max_choices
      from product_groups order by product_id, sort_order, id
    `;
    // v9 açaí: limite do grupo por tamanho ({ [id do tamanho]: máximo }). Sem a tabela (antes da migração
    // migrate-2026-12-11-v9-acai-unico.js, erro 42P01), o grupo vai sem maxBySize e vale só o maxChoices.
    let limitRows = [];
    try {
      limitRows = await sql`select group_id, size_complement_id, max_choices from product_group_size_limits`;
    } catch (error) { if (!error || error.code !== '42P01') throw error; }
    const limitsByGroup = {};
    for (const l of limitRows) (limitsByGroup[l.group_id] ||= {})[l.size_complement_id] = l.max_choices;
    const groupsByProduct = {};
    for (const g of groupRows) {
      const group = { id: g.id, key: g.key, label: g.label, minChoices: g.min_choices, maxChoices: g.max_choices };
      if (limitsByGroup[g.id]) group.maxBySize = limitsByGroup[g.id];
      (groupsByProduct[g.product_id] ||= []).push(group);
    }
    const byProduct = {}, linksByProduct = {};
    for (const l of links) {
      (linksByProduct[l.product_id] ||= []).push({ name: l.name, kind: l.kind, group_id: l.group_id, available: !l.paused, essential: l.essential });
      // D5 (v3): complemento pausado aparece com unavailable: true (o pedido continua recusando); antes era escondido.
      const comp = { id: l.id, name: l.name, priceCents: l.price_cents, kind: l.kind, maxQuantity: l.max_quantity, groupId: l.kind === 'size' ? null : l.group_id };
      if (l.paused) comp.unavailable = true;
      (byProduct[l.product_id] ||= []).push(comp);
    }
    const categories = [];
    for (const row of rows) {
      let category = categories.find(item => item.id === row.category_id);
      if (!category) { category = { id: row.category_id, name: row.category_name, icon: iconInfo(row.category_icon), products: [] }; categories.push(category); }
      const product = { id: row.id, name: row.name, description: row.description, priceCents: row.price_cents, imagePath: row.image_path, complements: byProduct[row.id] || [], groups: groupsByProduct[row.id] || [], best_seller: best.has(row.id) };
      // D6 (v3): pausado = só a flag (a etiqueta é fixa, definida pela loja no front). Aparece, mas não pode ser pedido.
      // v9: também em "Volto logo" com a categoria pausada ou sem o essencial (etapa obrigatória vazia / complemento essencial em falta).
      const rawGroups = (groupsByProduct[row.id] || []).map(g => ({ id: g.id, label: g.label, min_choices: g.minChoices }));
      if (row.paused || row.category_paused || autoPauseReason(linksByProduct[row.id], rawGroups)) { product.unavailable = true; product.paused = true; }
      else if (row.price_cents === null && !product.complements.some(c => c.kind === 'size' && !c.unavailable)) { product.unavailable = true; product.label = NO_PRICE_LABEL; }
      category.products.push(product);
    }
    const shipping = { bands, maxKm: maxKmOf(bands), pickupFeeCents: 0 };
    const storeState = { open: store.open, reason: store.reason, reopens_at: store.reopens_at, next_open_at: store.next_open_at, closes_at: store.closes_at, message: store.message };
    const points = { enabled: rules.enabled, pointsPerReal: rules.points_per_real, blockPoints: rules.block_points, blockValueCents: rules.block_value_cents };
    // v4 N3: blockPoints/blockValueCents ficam só por compatibilidade (o desconto por pontos acabou). O Clube é por prêmios:
    // club = { enabled, points_per_real, rewards: [...] } (só prêmios ligados e dentro da janela; o pedido revalida tudo).
    const clubBlock = await club.publicClub(sql, rules);
    // v4 N10/N11: scheduling = { enabled, min_lead_min, max_days, slot_minutes }; prazo médio de entrega em minutos.
    res.status(200).json({
      best_sellers: [...best], // v8 R2-15: ids dos mais pedidos, em ordem de vendas (vazio = sem faixa)
      categories, settings, store: storeState, shipping, points, club: clubBlock,
      scheduling: scheduling.publicBlock(schedCfg), delivery_eta_min: showCfg.delivery_eta_min, delivery_eta_max: showCfg.delivery_eta_max
    });
  } catch (error) { res.status(500).json({ error: 'Não foi possível carregar o cardápio' }); }
};
module.exports.NO_PRICE_LABEL = NO_PRICE_LABEL;
