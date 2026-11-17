// Migração v5 (B4): promoções por WhatsApp com mensagem livre, no painel (Mais > Cupons e WhatsApp).
//  - whatsapp_templates: modelos de mensagem salvos (nome + texto, com {nome} e {cupom}).
//  - whatsapp_campaigns: campanha salva (mensagem, cupom opcional, público). A lista de clientes é congelada ao criar.
//  - whatsapp_campaign_targets: um registro por cliente da campanha, com a marca de "enviado" (sent_at/sent_by),
//    para retomar em outro aparelho.
// O consentimento NÃO precisa de coluna nova: já existe customers.whatsapp_consent (padrão falso, caixa não pré-marcada no
// cadastro e chave na conta do cliente). Só entra na lista quem tem consentimento ativo e sem opt-out posterior.
// Aditiva e idempotente (create table if not exists). Depende de customers e coupons (migração v4).
// Rodar ANTES do deploy do código v5 (as telas novas leem estas tabelas).
// Uso (banco de desenvolvimento): node -r ./scripts/dev-env.js scripts/migracoes/migrate-2026-11-17-v5-whatsapp.js
// Produção: só com ordem do Renan, com o mesmo script apontando para o banco de produção.
const sql = require('../../api/_lib/db');

(async () => {
  await sql.query(`create table if not exists whatsapp_templates (
     id serial primary key,
     name text not null,
     body text not null,
     created_by text,
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now()
   );`);
  await sql.query(`create table if not exists whatsapp_campaigns (
     id serial primary key,
     name text not null,
     message text not null,
     coupon_id integer references coupons(id) on delete set null,
     coupon_code text,
     audience jsonb not null,
     created_by text,
     created_at timestamptz not null default now()
   );`);
  await sql.query(`create table if not exists whatsapp_campaign_targets (
     campaign_id integer not null references whatsapp_campaigns(id) on delete cascade,
     customer_id integer not null references customers(id) on delete cascade,
     sent_at timestamptz,
     sent_by text,
     primary key (campaign_id, customer_id)
   );`);
  console.log('Pronto: whatsapp_templates, whatsapp_campaigns, whatsapp_campaign_targets');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
