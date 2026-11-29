// Migração v8 (R7): tabela funnel_events, medição anônima do funil da loja.
// Guarda só: nome do evento (lista fixa), momento, sessão anônima aleatória do navegador, utm_source (lista fixa) e um
// campo curto de contexto. SEM IP, nome, telefone, e-mail, endereço ou id de cliente.
// O evento "pago" é gravado pelo servidor; a coluna ref (hash curto do pedido) só existe para ele não repetir e não
// permite achar o pedido nem o cliente.
// Idempotente e só aditiva. Rodar ANTES de publicar o código v8 (a rota de eventos e o syncPayment gravam na tabela;
// sem ela a rota responde 200 e ignora, e o syncPayment engole o erro, então a loja não quebra, mas os eventos se perdem).
// Uso (dev): node -r ./scripts/dev-env.js scripts/migracoes/migrate-2026-11-29-v8-funnel.js
// Uso (produção, só com ordem do Renan): set -a && . ./.env && set +a && node scripts/migracoes/migrate-2026-11-29-v8-funnel.js
const sql = require('../../api/_lib/db');

(async () => {
  await sql.query(`create table if not exists funnel_events (
     id bigserial primary key,
     evento text not null,
     momento timestamptz not null default now(),
     sessao text,
     utm_source text,
     contexto text,
     ref text
   )`);
  await sql.query('create index if not exists funnel_events_momento_idx on funnel_events (momento, evento)');
  await sql.query('create unique index if not exists funnel_events_ref_uniq on funnel_events (ref) where ref is not null');
  // Escopo novo do limite de taxa não exige migração (rate_hits.scope é texto livre; a lista fica em rate-limit.js).
  console.log('Tabela funnel_events pronta');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
