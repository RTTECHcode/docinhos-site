// Migração v5: "Brigadeiro de Maracujá" no grupo de brigadeiros do "Monte seu copo".
//  - Cria o complemento (só se não existir) e liga ao grupo "brigadeiro" de cada produto "Monte seu copo" da categoria
//    "Copos da felicidade" (só se ainda não estiver ligado). Não altera preço nem nada que já exista; rodar de novo não muda nada.
//  - Sem custo extra (tabela de preços da v8). Rodar ANTES de migrate-2026-11-20-copo-v2-ordem.js, que grava a ordem dos itens.
// Uso (banco de desenvolvimento): node -r ./scripts/dev-env.js scripts/migracoes/migrate-2026-11-18-v5-brigadeiro-maracuja.js
// Produção: só com ordem do Renan, com o mesmo script apontando para o banco de produção.
const sql = require('../../api/_lib/db');

const NOME = 'Brigadeiro de Maracujá';
const PRECO_CENTS = 0;

(async () => {
  await sql.query(
    `insert into complements (name, price_cents, kind) values ($1, $2, 'additional') on conflict (name) do nothing`,
    [NOME, PRECO_CENTS]
  );
  const ligados = await sql.query(
    `insert into product_complements (product_id, complement_id, max_quantity, group_id)
       select p.id, c.id, 1, g.id
       from products p
       join product_groups g on g.product_id = p.id and g.key = 'brigadeiro'
       join complements c on c.name = $1
       where p.name ~* 'monte' and p.name ~* 'copo'
       on conflict (product_id, complement_id) do nothing
       returning product_id`,
    [NOME]
  );
  console.log(`Pronto: "${NOME}" existe e foi ligado a ${ligados.length} produto(s) novo(s).`);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
