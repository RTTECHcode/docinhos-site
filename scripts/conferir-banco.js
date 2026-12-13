// Diz se a DATABASE_URL atual aponta para o banco de PRODUCAO ou para o de TESTE.
// Marcadores: a tabela product_group_size_limits e a coluna categories.paused existem
// so onde as migracoes da v9 ja rodaram (banco de teste, em 10 e 11/12/2026).
// Uso: node scripts/conferir-banco.js   (com DATABASE_URL no ambiente)
const { neon } = require('@neondatabase/serverless');

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL nao esta definida nesta janela.');
  const sql = neon(process.env.DATABASE_URL);
  const [r] = await sql.query(
    `select current_database() as banco,
            (select count(*) from orders)::int as pedidos,
            (select count(*) from information_schema.tables
              where table_name = 'product_group_size_limits')::int as tabela_limites,
            (select count(*) from information_schema.columns
              where table_name = 'categories' and column_name = 'paused')::int as coluna_paused`
  );
  const jaRodou = r.tabela_limites > 0 || r.coluna_paused > 0;
  console.log('banco:           ' + r.banco);
  console.log('pedidos:         ' + r.pedidos);
  console.log('tabela_limites:  ' + r.tabela_limites);
  console.log('coluna_paused:   ' + r.coluna_paused);
  console.log('');
  console.log(jaRodou
    ? 'TESTE (ou producao ja migrada). NAO siga as migracoes sem conferir.'
    : 'PRODUCAO (as migracoes da v9 ainda nao rodaram aqui). Pode seguir.');
}

main().catch(e => { console.error('ERRO: ' + e.message); process.exit(1); });
