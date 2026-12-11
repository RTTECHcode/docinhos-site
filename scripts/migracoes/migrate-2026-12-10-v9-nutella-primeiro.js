// Migração v9: "Topping - Nutella" passa a ser a 1ª opção da etapa topping do Monte seu copo (pedido do dono).
// A loja ordena os complementos por: tipo, product_complements.sort_order, nome (api/menu.js). O catalog.js só vale ao
// CRIAR o vínculo, então a ordem do banco (e o que a Gigi arrastou no painel) precisa deste ajuste.
//  - Produtos afetados: os que têm grupo "topping" com o vínculo "Topping - Nutella" nele (o Monte seu copo).
//    O açaí não tem grupo "topping" e não é tocado.
//  - Só os vínculos do grupo topping mudam: as posições (sort_order) que eles já ocupam são redistribuídas com a Nutella
//    na primeira e os demais na mesma ordem relativa de antes. Brigadeiro, fruta, recheio e tamanhos não mudam.
//  - Idempotente: se a Nutella já é a 1ª do grupo, nada é gravado.
//  - Se houver empate de sort_order dentro do grupo (ordem decidida pelo nome), o produto é pulado e listado:
//    arraste no painel e rode de novo.
// Depende da coluna product_complements.sort_order: rodar DEPOIS de migrate-2026-11-20-copo-v2-ordem.js.
// Uso (dev):            node -r ./scripts/dev-env.js scripts/migracoes/migrate-2026-12-10-v9-nutella-primeiro.js [--simular]
// Uso (produção, só na publicação, com ordem do Renan): set -a && . ./.env && set +a && node scripts/migracoes/migrate-2026-12-10-v9-nutella-primeiro.js
// --simular: só mostra o antes x depois, sem gravar.
const sql = require('../../api/_lib/db');
const simular = process.argv.includes('--simular');
const NUTELLA = 'Topping - Nutella';
const GRUPO = 'topping';

(async () => {
  console.log(simular ? '== SIMULAÇÃO (nada é gravado) ==' : '== APLICANDO ==');
  const produtos = await sql.query(
    `select distinct p.id, p.name from product_complements pc
       join products p on p.id = pc.product_id
       join complements c on c.id = pc.complement_id
       join product_groups pg on pg.id = pc.group_id
      where pg.key = $1 and c.name = $2 order by p.id`, [GRUPO, NUTELLA]);
  if (!produtos.length) console.log(`Nenhum produto com "${NUTELLA}" no grupo "${GRUPO}".`);
  const pulados = [];
  for (const p of produtos) {
    // ordem atual do grupo, igual à da loja (tipo, ordem, nome)
    const linhas = await sql.query(
      `select pc.complement_id, c.name, c.kind, pc.sort_order from product_complements pc
         join complements c on c.id = pc.complement_id
         join product_groups pg on pg.id = pc.group_id
        where pc.product_id = $1 and pg.key = $2
        order by c.kind, pc.sort_order, c.name`, [p.id, GRUPO]);
    const nomes = linhas.map(l => l.name);
    if (linhas[0].name === NUTELLA) { console.log(`  == #${p.id} ${p.name}: Nutella já é a 1ª`); continue; }
    const slots = linhas.map(l => l.sort_order);
    if (new Set(linhas.map(l => l.kind)).size > 1 || slots.some((s, i) => i && s <= slots[i - 1])) {
      pulados.push(`#${p.id} ${p.name} (ordem com empate ou tipos diferentes: ${JSON.stringify(slots)})`);
      console.log(`  ?? #${p.id} ${p.name}: pulado`); continue;
    }
    const nova = [linhas.find(l => l.name === NUTELLA), ...linhas.filter(l => l.name !== NUTELLA)];
    console.log(`  #${p.id} ${p.name}:\n    antes:  ${nomes.join(' | ')}\n    depois: ${nova.map(l => l.name).join(' | ')}`);
    const mudar = nova.map((l, i) => ({ id: l.complement_id, de: l.sort_order, para: slots[i] })).filter(x => x.de !== x.para);
    if (simular || !mudar.length) continue;
    // um único update (atômico) para o produto
    await sql.query(
      `update product_complements pc set sort_order = v.para
         from (select unnest($2::int[]) as cid, unnest($3::int[]) as para) v
        where pc.product_id = $1 and pc.complement_id = v.cid`,
      [p.id, mudar.map(x => x.id), mudar.map(x => x.para)]);
    console.log(`    gravado: ${mudar.length} vínculo(s)`);
  }
  if (pulados.length) console.log('PULADOS:\n  - ' + pulados.join('\n  - '));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
