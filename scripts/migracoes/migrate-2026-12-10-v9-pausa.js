// Migração v9 (pausa): "Pausar" no painel = "Volto logo"; "Ocultar do cardápio" continua sendo a coluna active.
//   1) categories.paused: categoria pausada mostra os produtos dela com "Volto logo" (não some do cardápio).
//   2) product_complements.essential: "Se faltar, pausar o produto". Complemento essencial indisponível põe o produto
//      inteiro em "Volto logo", mesmo que a etapa dele seja opcional.
//   3) Marca como essenciais, no Monte seu copo (produto com etapa de brigadeiro), os complementos com "Brownie" no nome
//      que estão nas etapas de recheio ou topping (pedido do dono: "sem brownie também pausa").
// Aditiva e idempotente: colunas com "if not exists"; vínculo já essencial é pulado. Imprime o antes x depois.
// Uso (dev):            node -r ./scripts/dev-env.js scripts/migracoes/migrate-2026-12-10-v9-pausa.js [--simular]
// Uso (produção, só na publicação, com ordem do Renan): set -a && . ./.env && set +a && node scripts/migracoes/migrate-2026-12-10-v9-pausa.js
// --simular: só mostra o que seria feito, sem gravar nada.
const sql = require('../../api/_lib/db');
const simular = process.argv.includes('--simular');

async function hasColumn(table, column) {
  const r = await sql.query('select 1 from information_schema.columns where table_name = $1 and column_name = $2', [table, column]);
  return r.length > 0;
}

(async () => {
  console.log(simular ? '== SIMULAÇÃO (nada é gravado) ==' : '== APLICANDO ==');
  for (const [table, column] of [['categories', 'paused'], ['product_complements', 'essential']]) {
    if (await hasColumn(table, column)) { console.log(`  == ${table}.${column}: já existe`); continue; }
    console.log(`  criar ${table}.${column} boolean not null default false`);
    if (!simular) await sql.query(`alter table ${table} add column if not exists ${column} boolean not null default false`);
  }

  // Vínculos do Monte seu copo com "brownie" no nome, nas etapas de recheio ou topping.
  const alvo = await sql.query(
    `select pc.product_id, pc.complement_id, p.name as produto, c.name as complemento, g.label as etapa,
            coalesce((to_jsonb(pc) ->> 'essential')::boolean, false) as essential
       from product_complements pc
       join products p on p.id = pc.product_id
       join complements c on c.id = pc.complement_id
       join product_groups g on g.id = pc.group_id
      where c.name ilike '%brownie%'
        and (g.key ilike '%recheio%' or g.key ilike '%topping%' or g.label ilike '%recheio%' or g.label ilike '%topping%')
        and exists (select 1 from product_groups b where b.product_id = pc.product_id and (b.key ilike '%brigadeiro%' or b.label ilike '%brigadeiro%'))
      order by pc.product_id, c.name`);
  if (!alvo.length) console.log('  ?? nenhum complemento com "Brownie" no recheio/topping do Monte seu copo');
  for (const r of alvo) {
    const desc = `${r.complemento} (${r.etapa}) em "${r.produto}"`;
    if (r.essential) { console.log(`  == essencial: ${desc} (já está)`); continue; }
    console.log(`  marcar essencial: ${desc}`);
    if (!simular) await sql.query('update product_complements set essential = true where product_id = $1 and complement_id = $2', [r.product_id, r.complement_id]);
  }
  console.log('Pronto.');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
