// Migração v9: "Pedir avaliação" no painel. Guarda quando a loja pediu a avaliação no Google pelo WhatsApp
// (orders.review_requested_at), para o cartão do pedido mostrar "Avaliação pedida em ..." e não mandar de novo sem querer.
// Aditiva e idempotente (add column if not exists, nula). O código tem desvio para o erro 42703 (sem a coluna: o botão
// funciona, só não fica marcado), mas o certo é rodar ANTES de publicar a v9.
// Uso (banco de desenvolvimento): node -r ./scripts/dev-env.js scripts/migracoes/migrate-2026-12-10-v9-pedido-avaliacao.js
// Produção: só com ordem do Renan, com o mesmo script apontando para o banco de produção.
const sql = require('../../api/_lib/db');

(async () => {
  await sql.query('alter table orders add column if not exists review_requested_at timestamptz');
  const [r] = await sql.query(`select count(*)::int as n from information_schema.columns
                                where table_name = 'orders' and column_name = 'review_requested_at'`);
  console.log(r.n === 1 ? 'OK: orders.review_requested_at pronta.' : 'ERRO: coluna não encontrada.');
  if (r.n !== 1) process.exitCode = 1;
})().catch(e => { console.error('Falhou:', e.message); process.exitCode = 1; });
