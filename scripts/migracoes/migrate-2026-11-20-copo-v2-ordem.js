// Migração v5 (copo-v2): ordem dos complementos de cada produto, definida no painel (arrastar).
//  - product_complements.sort_order (inteiro, padrão 0). A loja passa a ordenar os complementos por: tipo, ordem, nome.
//  - Preenchimento inicial: para cada produto que ainda NÃO tem ordem (todos os vínculos com 0), grava a posição que o
//    vínculo já tinha na loja (tipo, nome). Assim nada muda de lugar até alguém arrastar no painel.
//    Produto que já teve a ordem mexida no painel (algum vínculo com ordem > 0) não é tocado. Rodar de novo não altera nada.
//  - categories.sort_order, products.sort_order e product_groups.sort_order já existiam: nada a criar.
// Rodar ANTES do deploy do código novo (o painel e a rota reorder leem product_complements.sort_order).
// O /api/menu tem um desvio: sem a coluna ele ainda funciona (com a ordem antiga). O painel (catálogo) e a rota reorder precisam da coluna.
// Uso (banco de desenvolvimento): node -r ./scripts/dev-env.js scripts/migracoes/migrate-2026-11-20-copo-v2-ordem.js
// Produção: só com ordem do Renan, com o mesmo script apontando para o banco de produção.
const sql = require('../../api/_lib/db');

(async () => {
  await sql.query('alter table product_complements add column if not exists sort_order integer not null default 0');
  console.log('Pronto: product_complements.sort_order');
  const done = await sql.query(`
    update product_complements pc set sort_order = r.pos
      from (select pc2.product_id, pc2.complement_id, (row_number() over (partition by pc2.product_id order by c.kind, c.name) - 1)::int as pos
              from product_complements pc2 join complements c on c.id = pc2.complement_id) r
     where pc.product_id = r.product_id and pc.complement_id = r.complement_id
       and pc.product_id in (select product_id from product_complements group by product_id having max(sort_order) = 0)
       and pc.sort_order <> r.pos
    returning pc.product_id`);
  console.log(`Ordem inicial gravada em ${done.length} vínculo(s) (${new Set(done.map(r => r.product_id)).size} produto(s)).`);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
