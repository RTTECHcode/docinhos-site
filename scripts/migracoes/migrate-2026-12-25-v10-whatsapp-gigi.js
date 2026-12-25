// Migração v10: aviso de pedido pago no WhatsApp da Gigi (api/_lib/whatsapp-gigi.js). Guarda quando o pedido foi enviado
// (orders.gigi_whatsapp_at), para mandar UMA vez por pedido. Aditiva e idempotente (add column if not exists, nula).
// Sem a coluna o aviso não é enviado (o resto da loja funciona normalmente). Rodar ANTES de cadastrar CALLMEBOT_*.
// Uso (banco de desenvolvimento): node -r ./scripts/dev-env.js scripts/migracoes/migrate-2026-12-25-v10-whatsapp-gigi.js
// Produção: só com ordem do Renan, com o mesmo script apontando para o banco de produção.
const sql = require('../../api/_lib/db');

(async () => {
  await sql.query('alter table orders add column if not exists gigi_whatsapp_at timestamptz');
  const [r] = await sql.query(`select count(*)::int as n from information_schema.columns
                                where table_name = 'orders' and column_name = 'gigi_whatsapp_at'`);
  console.log(r.n === 1 ? 'OK: orders.gigi_whatsapp_at pronta.' : 'ERRO: coluna não encontrada.');
  if (r.n !== 1) process.exitCode = 1;
})().catch(e => { console.error('Falhou:', e.message); process.exitCode = 1; });
