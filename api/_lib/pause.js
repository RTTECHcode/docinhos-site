// v9 pausa: "Volto logo" automático do produto (função pura, sem banco). Usada pela loja (/api/menu), pelo pedido
// (/api/order) e pelo painel (catálogo), para os três darem sempre a mesma resposta.
//
// O produto entra em "Volto logo" sozinho quando:
//   (a) uma etapa obrigatória (min_choices > 0) tem opções, mas nenhuma disponível; ou
//   (b) um complemento marcado como essencial no vínculo ("Se faltar, pausar o produto") está indisponível,
//       mesmo que a etapa dele seja opcional (pedido do dono: "sem brownie também pausa").
// "Indisponível" = vínculo pausado neste produto ou complemento pausado em todos os produtos (complements.active = false).
//
// links:  [{ name, kind, group_id, available, essential }] (só os vínculos deste produto)
// groups: [{ id, label, min_choices }]                     (só as etapas deste produto)
// Devolve o motivo em português (para o painel) ou null.
function autoPauseReason(links, groups) {
  const list = Array.isArray(links) ? links : [];
  const off = list.find(l => l && l.essential && !l.available);
  if (off) return `"${off.name}" está em falta (marcado como essencial)`;
  for (const g of Array.isArray(groups) ? groups : []) {
    if (!g || !(Number(g.min_choices) > 0)) continue;
    const opts = list.filter(l => l && l.kind !== 'size' && l.group_id != null && Number(l.group_id) === Number(g.id));
    if (opts.length && !opts.some(l => l.available)) return `nenhuma opção disponível em "${g.label}" (etapa obrigatória)`;
  }
  return null;
}

// Coluna booleana lida de um jeito que funciona antes e depois da migração v9 (coluna ausente vira false), para a loja
// não cair se o código for publicado antes de scripts/migracoes/migrate-2026-12-10-v9-pausa.js. Ex.: sqlFlag('c', 'paused').
const sqlFlag = (alias, column) => `coalesce((to_jsonb(${alias}) ->> '${column}')::boolean, false)`;

module.exports = { autoPauseReason, sqlFlag };
