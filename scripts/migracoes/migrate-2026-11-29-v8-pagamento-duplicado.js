// Migração v8 (R6-03): pagamento duplicado. Segunda cobrança aprovada no mesmo pedido não troca mais o payment_id em
// silêncio; o id do pagamento extra fica em orders.duplicate_payment_ids e o card do painel mostra
// "Pagamento duplicado: conferir e estornar no Mercado Pago". Estornado no Mercado Pago, o id sai da lista.
// Aditiva e idempotente (add column if not exists, padrão vazio). O código tem desvio para o erro 42703 (sem a coluna:
// webhook e painel seguem funcionando, só sem o aviso no card), mas o certo é rodar ANTES de publicar a v8.
// Uso (banco de desenvolvimento): node -r ./scripts/dev-env.js scripts/migracoes/migrate-2026-11-29-v8-pagamento-duplicado.js
// Produção: só com ordem do Renan, com o mesmo script apontando para o banco de produção.
const sql = require('../../api/_lib/db');

(async () => {
  await sql.query(`alter table orders add column if not exists duplicate_payment_ids text[] not null default '{}'`);
  const [r] = await sql.query(`select count(*)::int as n from information_schema.columns
                                where table_name = 'orders' and column_name = 'duplicate_payment_ids'`);
  console.log(r.n === 1 ? 'OK: orders.duplicate_payment_ids pronta.' : 'ERRO: coluna não encontrada.');
  if (r.n !== 1) process.exitCode = 1;
})().catch(e => { console.error('Falhou:', e.message); process.exitCode = 1; });
