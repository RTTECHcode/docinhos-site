-- Estado final do banco (aplicar com node scripts/migracoes/migrate.js). Idempotente e aditivo.
-- ATENÇÃO: migrate.js separa as instruções por ponto e vírgula. Nunca use esse caractere em comentário ou texto.
-- Contém o esquema base, o painel /admin (scripts/migracoes/migrate-admin.js) e o Painel v2 (scripts/migracoes/migrate-2026-11-10-painel-v2.js).

create table if not exists categories (
  id serial primary key,
  name text not null unique,
  sort_order integer not null default 0,
  active boolean not null default true
);
create table if not exists products (
  id serial primary key,
  category_id integer not null references categories(id),
  name text not null,
  description text not null default '',
  price_cents integer,
  image_path text,
  active boolean not null default true,
  sort_order integer not null default 0,
  constraint products_name_unique unique (name)
);
create table if not exists complements (
  id serial primary key,
  name text not null unique,
  price_cents integer not null default 0,
  kind text not null default 'additional',
  active boolean not null default true
);
create table if not exists product_complements (
  product_id integer not null references products(id) on delete cascade,
  complement_id integer not null references complements(id) on delete cascade,
  max_quantity integer not null default 1,
  primary key (product_id, complement_id)
);
create table if not exists product_groups (
  id serial primary key,
  product_id integer not null references products(id) on delete cascade,
  key text not null,
  label text not null,
  min_choices integer not null default 0,
  max_choices integer not null,
  sort_order integer not null default 0,
  unique (product_id, key)
);
alter table product_complements add column if not exists group_id integer references product_groups(id) on delete set null;
-- v9 açaí (migrate-2026-12-11-v9-acai-unico.js): máximo do grupo conforme o tamanho escolhido (complemento kind 'size').
-- Sem linha para o tamanho, vale product_groups.max_choices.
create table if not exists product_group_size_limits (
  group_id integer not null references product_groups(id) on delete cascade,
  size_complement_id integer not null references complements(id) on delete cascade,
  max_choices integer not null check (max_choices >= 0),
  primary key (group_id, size_complement_id)
);
create table if not exists orders (
  id serial primary key,
  code text not null unique,
  customer_name text not null,
  customer_phone text not null,
  delivery_method text not null default 'delivery',
  address text,
  items jsonb not null,
  subtotal_cents integer not null,
  delivery_fee_cents integer not null default 0,
  total_cents integer not null,
  payment_method text,
  payment_id text,
  payment_status text not null default 'pending',
  notes text,
  created_at timestamptz not null default now()
);

-- ---- Painel /admin ----
create table if not exists admin_users (
     id serial primary key,
     username text not null unique,
     password_hash text not null,
     role text not null default 'staff' check (role in ('admin','staff')),
     weak_password boolean not null default false,
     active boolean not null default true,
     created_at timestamptz not null default now(),
     last_login_at timestamptz
   );
alter table admin_users add column if not exists active boolean not null default true;
create table if not exists admin_sessions (
     token_hash text primary key,
     user_id integer not null references admin_users(id) on delete cascade,
     created_at timestamptz not null default now(),
     expires_at timestamptz not null,
     ip text,
     ua text
   );
create index if not exists admin_sessions_user_idx on admin_sessions(user_id);
create index if not exists admin_sessions_exp_idx on admin_sessions(expires_at);
create table if not exists login_attempts (
     id bigserial primary key,
     username text not null,
     ip text,
     ok boolean not null default false,
     at timestamptz not null default now()
   );
create index if not exists login_attempts_user_idx on login_attempts(username, at);
create index if not exists login_attempts_ip_idx on login_attempts(ip, at);
create table if not exists admin_audit (
     id bigserial primary key,
     username text,
     action text not null,
     detail text,
     at timestamptz not null default now()
   );
create index if not exists admin_audit_at_idx on admin_audit(at desc);
create table if not exists images (
     id serial primary key,
     mime text not null,
     data bytea not null,
     created_at timestamptz not null default now()
   );
create table if not exists settings (
     key text primary key,
     value text not null
   );
alter table product_complements add column if not exists paused boolean not null default false;
alter table orders add column if not exists fulfillment_status text not null default 'new';

-- ---- Painel v2 ----
alter table admin_users add column if not exists security_question text;
alter table admin_users add column if not exists security_answer_hash text;
alter table admin_users add column if not exists security_set_at timestamptz;
create table if not exists admin_recovery_codes (
     id serial primary key,
     user_id integer not null references admin_users(id) on delete cascade,
     code_hash text not null,
     used_at timestamptz,
     created_at timestamptz not null default now()
   );
create index if not exists admin_recovery_codes_user_idx on admin_recovery_codes(user_id);
create table if not exists admin_recovery_attempts (
     id bigserial primary key,
     username text not null,
     ip text,
     ok boolean not null default false,
     at timestamptz not null default now()
   );
create index if not exists admin_recovery_attempts_user_idx on admin_recovery_attempts(username, at);
create index if not exists admin_recovery_attempts_ip_idx on admin_recovery_attempts(ip, at);
create table if not exists customers (
     id serial primary key,
     name text not null,
     phone text not null unique,
     email text,
     password_hash text not null,
     security_question text not null,
     security_answer_hash text not null,
     whatsapp_consent boolean not null default false,
     whatsapp_consent_at timestamptz,
     whatsapp_consent_text text,
     whatsapp_consent_version text,
     whatsapp_consent_ip text,
     whatsapp_opt_out_at timestamptz,
     whatsapp_confirmed_at timestamptz,
     birth_day smallint check (birth_day between 1 and 31),
     birth_month smallint check (birth_month between 1 and 12),
     points_locked_until timestamptz,
     active boolean not null default true,
     created_at timestamptz not null default now(),
     last_login_at timestamptz
   );
create unique index if not exists customers_email_uq on customers (lower(email)) where email is not null;
-- (v4 A-01: estas linhas ficavam antes do CREATE de customers e quebravam o schema em banco vazio)
-- v3 D1: endereço do cliente (1 por conta). Preenche o checkout. Migração: scripts/migracoes/migrate-2026-11-10-v3-schema.js
alter table customers add column if not exists address_cep text;
alter table customers add column if not exists address_street text;
alter table customers add column if not exists address_number text;
alter table customers add column if not exists address_complement text;
alter table customers add column if not exists address_district text;
alter table customers add column if not exists address_city text;
create table if not exists customer_sessions (
     token_hash text primary key,
     customer_id integer not null references customers(id) on delete cascade,
     created_at timestamptz not null default now(),
     expires_at timestamptz not null,
     ip text,
     ua text
   );
create index if not exists customer_sessions_customer_idx on customer_sessions(customer_id);
create index if not exists customer_sessions_exp_idx on customer_sessions(expires_at);
create table if not exists customer_login_attempts (
     id bigserial primary key,
     scope text not null check (scope in ('login','recover','register','password')),
     phone text not null,
     ip text,
     ok boolean not null default false,
     at timestamptz not null default now()
   );
create index if not exists customer_login_attempts_phone_idx on customer_login_attempts(scope, phone, at);
create index if not exists customer_login_attempts_ip_idx on customer_login_attempts(scope, ip, at);
create table if not exists customer_consent_events (
     id bigserial primary key,
     customer_id integer not null references customers(id) on delete cascade,
     channel text not null default 'whatsapp' check (channel in ('whatsapp')),
     action text not null check (action in ('opt_in','opt_out','confirm')),
     text_version text,
     source text,
     ip text,
     created_at timestamptz not null default now()
   );
create index if not exists customer_consent_events_customer_idx on customer_consent_events(customer_id, created_at);
alter table orders add column if not exists public_code text;
alter table orders add column if not exists tracking_token_hash text;
alter table orders add column if not exists distance_km numeric(7,2);
alter table orders add column if not exists discount_cents integer not null default 0;
alter table orders add column if not exists points_redeemed integer not null default 0;
alter table orders add column if not exists customer_id integer references customers(id) on delete set null;
alter table orders add column if not exists accepted_at timestamptz;
alter table orders add column if not exists preparing_at timestamptz;
alter table orders add column if not exists ready_at timestamptz;
alter table orders add column if not exists awaiting_delivery_at timestamptz;
alter table orders add column if not exists completed_at timestamptz;
alter table orders add column if not exists cancelled_at timestamptz;
alter table orders add column if not exists cancel_reason text;
create index if not exists orders_public_code_idx on orders(public_code, created_at);
create unique index if not exists orders_tracking_token_uq on orders(tracking_token_hash) where tracking_token_hash is not null;
create index if not exists orders_created_idx on orders(created_at desc);
create index if not exists orders_customer_idx on orders(customer_id, created_at desc);
-- 2026-11-10 (scripts/migracoes/migrate-2026-11-10-scopes.js): IP do pedido, para o limite por IP (A1-05)
alter table orders add column if not exists client_ip text;
create index if not exists orders_client_ip_idx on orders (client_ip, created_at) where client_ip is not null;
-- 2026-11-10 (scripts/migracoes/migrate-2026-11-10-order-attempts.js): toda tentativa de pedido (aceita ou recusada), para o limite por IP
create table if not exists order_attempts (
     id bigserial primary key,
     ip text not null,
     at timestamptz not null default now()
   );
create index if not exists order_attempts_ip_idx on order_attempts (ip, at);
-- 2026-11-10 (scripts/migracoes/migrate-2026-11-10-rate-limits.js): consultas por IP e por minuto (acompanhamento do pedido e cotação de frete)
create table if not exists rate_hits (
     scope text not null,
     ip text not null,
     minute timestamptz not null,
     n integer not null default 1,
     primary key (scope, ip, minute)
   );
create index if not exists rate_hits_minute_idx on rate_hits (minute);
create table if not exists loyalty_ledger (
     id bigserial primary key,
     customer_id integer not null references customers(id) on delete cascade,
     order_id integer references orders(id) on delete set null,
     kind text not null check (kind in ('earn','redeem_reserve','redeem_release','redeem_commit','reversal','adjust','reward_reserve','reward_release','reward_commit')),
     points integer not null,
     note text,
     created_at timestamptz not null default now()
   );
create unique index if not exists loyalty_ledger_order_kind_uq on loyalty_ledger(order_id, kind) where order_id is not null;
create index if not exists loyalty_ledger_customer_idx on loyalty_ledger(customer_id, created_at);
alter table products add column if not exists paused boolean not null default false;
-- OBSOLETO (v3 D6): products.pause_label, settings 'default_pause_label', ingredient_pause_batches.pause_label e ingredient_pause_items.prev_pause_label.
-- A etiqueta da pausa agora é fixa (a API só informa paused: true). As colunas e a chave continuam no banco, mas ninguém lê nem grava.
alter table products add column if not exists pause_label text;
-- v9 pausa (scripts/migracoes/migrate-2026-12-10-v9-pausa.js): "Pausar" = "Volto logo" (paused) e "Ocultar do cardápio" = active.
-- categories.paused: os produtos da categoria aparecem com "Volto logo". product_complements.essential: "Se faltar, pausar o produto".
alter table categories add column if not exists paused boolean not null default false;
alter table product_complements add column if not exists essential boolean not null default false;
create table if not exists store_hours (
     id serial primary key,
     weekday smallint not null check (weekday between 0 and 6),
     opens time not null,
     closes time not null,
     check (closes > opens)
   );
create index if not exists store_hours_weekday_idx on store_hours(weekday, opens);
create table if not exists store_state (
     id smallint primary key check (id = 1),
     closed_until timestamptz,
     closed_indefinitely boolean not null default false,
     closed_message text,
     updated_by text,
     updated_at timestamptz not null default now()
   );
create table if not exists geocode_cache (
     addr_key text primary key,
     lat double precision not null,
     lon double precision not null,
     display text,
     created_at timestamptz not null default now()
   );
-- v3 D3: cache de CEP -> endereço (ViaCEP). Só CEP encontrado, expira em 90 dias (lido em api/_lib/shipping.js lookupCep)
create table if not exists cep_cache (
     cep text primary key,
     logradouro text not null default '',
     bairro text not null default '',
     localidade text not null default '',
     uf text not null default '',
     created_at timestamptz not null default now()
   );
create table if not exists route_cache (
     origin text not null,
     dest text not null,
     km numeric(7,2) not null,
     created_at timestamptz not null default now(),
     primary key (origin, dest)
   );
-- OBSOLETO (v4 N4): ingredient_synonyms não é mais lida nem gravada (a busca da pausa normaliza o termo e procura no nome, complemento e descrição).
-- A tabela e as linhas continuam no banco, sem uso.
create table if not exists ingredient_synonyms (
     id serial primary key,
     canonical text not null,
     synonym text not null,
     canonical_norm text not null,
     synonym_norm text not null,
     unique (canonical_norm, synonym_norm)
   );
insert into ingredient_synonyms (canonical, synonym, canonical_norm, synonym_norm) values
     ('oreo', 'biscoito oreo', 'oreo', 'biscoito oreo'),
     ('morango', 'morangos', 'morango', 'morangos')
   on conflict (canonical_norm, synonym_norm) do nothing;
create table if not exists ingredient_pause_batches (
     id serial primary key,
     term text not null,
     term_norm text not null,
     pause_label text,
     created_by text,
     created_at timestamptz not null default now(),
     released_at timestamptz,
     released_by text
   );
create index if not exists ingredient_pause_batches_open_idx on ingredient_pause_batches (term_norm) where released_at is null;
create table if not exists ingredient_pause_items (
     id serial primary key,
     batch_id integer not null references ingredient_pause_batches(id) on delete cascade,
     product_id integer not null references products(id) on delete cascade,
     complement_id integer references complements(id) on delete cascade,
     changed boolean not null default true,
     prev_pause_label text
   );
create index if not exists ingredient_pause_items_batch_idx on ingredient_pause_items (batch_id);
create index if not exists ingredient_pause_items_product_idx on ingredient_pause_items (product_id, complement_id);
-- (v3 D6) a chave 'default_pause_label' não é mais criada nem lida (obsoleta).
insert into settings (key, value) values ('shipping_bands', '[{"max_km":3,"fee_cents":600},{"max_km":6,"fee_cents":900},{"max_km":10,"fee_cents":1400}]') on conflict (key) do nothing;
insert into settings (key, value) values ('store_origin_address', 'Rua Manoel Hare Peralta, 101, Ayrosa, Osasco, SP') on conflict (key) do nothing;

-- ---- v4 (scripts/migracoes/migrate-2026-11-12-v4-schema.js) ----
-- Clube de pontos por itens (N3). Custo em pontos por prêmio. Produto com grupo de escolha obrigatória não pode ser prêmio (regra da API).
create table if not exists club_rewards (
     id serial primary key,
     product_id integer not null references products(id) on delete cascade,
     size_complement_id integer references complements(id) on delete cascade,
     points_cost integer not null check (points_cost > 0),
     max_per_order integer not null default 1 check (max_per_order >= 1),
     active boolean not null default true,
     starts_at timestamptz,
     ends_at timestamptz,
     sort_order integer not null default 0,
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now()
   );
create index if not exists club_rewards_active_idx on club_rewards (active, sort_order);
-- Cupons (N6)
create table if not exists coupons (
     id serial primary key,
     code text not null unique check (code ~ '^[A-Z0-9-]{3,20}$'),
     kind text not null check (kind in ('percent', 'fixed')),
     value integer not null check (value > 0),
     min_order_cents integer not null default 0 check (min_order_cents >= 0),
     starts_at timestamptz,
     expires_at timestamptz,
     max_uses integer check (max_uses is null or max_uses > 0),
     max_uses_per_customer integer check (max_uses_per_customer is null or max_uses_per_customer > 0),
     active boolean not null default true,
     stacks_with_club boolean not null default false,
     note text,
     created_by text,
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now()
   );
alter table orders add column if not exists club_points integer not null default 0;
alter table orders add column if not exists coupon_id integer references coupons(id) on delete set null;
alter table orders add column if not exists coupon_code text;
alter table orders add column if not exists coupon_discount_cents integer not null default 0;
create table if not exists coupon_redemptions (
     id bigserial primary key,
     coupon_id integer not null references coupons(id) on delete cascade,
     order_id integer not null unique references orders(id) on delete cascade,
     customer_id integer references customers(id) on delete set null,
     phone_key text not null,
     status text not null check (status in ('reserved', 'committed', 'released')),
     discount_cents integer not null default 0,
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now()
   );
create index if not exists coupon_redemptions_coupon_idx on coupon_redemptions (coupon_id, status, phone_key);
create table if not exists coupon_campaigns (
     id serial primary key,
     coupon_id integer not null references coupons(id) on delete cascade,
     audience jsonb not null,
     created_by text,
     created_at timestamptz not null default now()
   );
create table if not exists coupon_campaign_targets (
     campaign_id integer not null references coupon_campaigns(id) on delete cascade,
     customer_id integer not null references customers(id) on delete cascade,
     sent_at timestamptz,
     sent_by text,
     primary key (campaign_id, customer_id)
   );
-- Mimo da avaliação no Google (N8): no máximo 1 pendente por telefone (phone_key = telefone sem 55, só dígitos)
create table if not exists review_gifts (
     id serial primary key,
     phone_key text not null,
     customer_id integer references customers(id) on delete set null,
     granted_order_id integer references orders(id) on delete set null,
     after_order_id integer,
     label text not null default '1 brigadeirinho',
     granted_by text not null,
     granted_at timestamptz not null default now(),
     delivered_order_id integer references orders(id) on delete set null,
     delivered_at timestamptz,
     cancelled_at timestamptz,
     cancelled_by text
   );
create unique index if not exists review_gifts_pending_uq on review_gifts (phone_key) where delivered_at is null and cancelled_at is null;
-- Relatórios (N5, A-09): só pedidos pagos contam como venda
create index if not exists orders_paid_created_idx on orders (created_at) where payment_status = 'approved';
-- Pix guardado para reabrir a tela de pagamento (U-01). Apagado quando o pagamento sai de pendente.
alter table orders add column if not exists pix_qr_code text;
alter table orders add column if not exists pix_qr_base64 text;
alter table orders add column if not exists pix_expires_at timestamptz;
-- Avisos do Mercado Pago recebidos pelo webhook (O-01): aceitos e recusados (401). Sem segredo e sem dado pessoal.
create table if not exists webhook_events (
     id bigserial primary key,
     at timestamptz not null default now(),
     outcome text not null check (outcome in ('accepted', 'unauthorized')),
     detail text
   );
create index if not exists webhook_events_outcome_at_idx on webhook_events (outcome, at desc);
-- Web Push do painel (U-06): aparelhos do admin que recebem o aviso de pedido pago. Sem dado de cliente.
create table if not exists admin_push_subscriptions (
     id bigserial primary key,
     username text not null,
     endpoint text not null unique,
     p256dh text not null,
     auth text not null,
     user_agent text,
     created_at timestamptz not null default now(),
     last_ok_at timestamptz,
     fail_count integer not null default 0,
     last_error text
   );
create index if not exists admin_push_subscriptions_user_idx on admin_push_subscriptions (username);
-- Quando o aviso de pedido pago foi enviado (U-06): garante um aviso só por pedido.
alter table orders add column if not exists push_notified_at timestamptz;
-- Encomenda com data marcada (N10): null = o quanto antes. Índice parcial para contar as vagas de cada janela.
alter table orders add column if not exists scheduled_for timestamptz;
create index if not exists orders_scheduled_for_idx on orders (scheduled_for) where scheduled_for is not null;
-- Novo pagamento do mesmo pedido (F3, retry_payment): quando foi gerado. Aviso não aprovado de pagamento mais antigo é ignorado.
alter table orders add column if not exists payment_attempt_at timestamptz;
-- Bairro e cidade do CEP (ViaCEP, no servidor) para o rastreio resumido (F3). Sem rua, número ou complemento.
alter table orders add column if not exists address_district text;
alter table orders add column if not exists address_city text;
-- Chaves opcionais em settings: 'google_review_url' (ausente = link padrão, vazia = bloco de avaliação desligado, só https://)
-- e 'instagram_url' (ausente ou vazia = sem botão do Instagram no pós-pagamento, só https://).

-- v5: ícone ilustrado da categoria (chave da lista em api/_lib/category-icons.js, arquivo public/images/icones/CHAVE.svg).
-- Nulo = categoria sem ícone.
alter table categories add column if not exists icon text;

-- v5 (copo-v2): ordem dos complementos dentro de cada produto, definida no painel (arrastar). Loja ordena por tipo, ordem, nome.
-- Migração: scripts/migracoes/migrate-2026-11-20-copo-v2-ordem.js (preenche a ordem atual por tipo e nome).
alter table product_complements add column if not exists sort_order integer not null default 0;

-- v5 B4: promoções por WhatsApp com mensagem livre (modelos, campanhas e lista de envio). Sem API paga: a Gigi abre o wa.me e marca como enviado.
create table if not exists whatsapp_templates (
     id serial primary key,
     name text not null,
     body text not null,
     created_by text,
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now()
   );
create table if not exists whatsapp_campaigns (
     id serial primary key,
     name text not null,
     message text not null,
     coupon_id integer references coupons(id) on delete set null,
     coupon_code text,
     audience jsonb not null,
     created_by text,
     created_at timestamptz not null default now()
   );
create table if not exists whatsapp_campaign_targets (
     campaign_id integer not null references whatsapp_campaigns(id) on delete cascade,
     customer_id integer not null references customers(id) on delete cascade,
     sent_at timestamptz,
     sent_by text,
     primary key (campaign_id, customer_id)
   );

-- v8 R7: medição anônima do funil (sem IP nem dado pessoal). Migração: migrate-2026-11-29-v8-funnel.js
create table if not exists funnel_events (
  id bigserial primary key,
  evento text not null,
  momento timestamptz not null default now(),
  sessao text,
  utm_source text,
  contexto text,
  ref text
);
create index if not exists funnel_events_momento_idx on funnel_events (momento, evento);
create unique index if not exists funnel_events_ref_uniq on funnel_events (ref) where ref is not null;

-- v8 R6-03: pagamentos aprovados a mais no mesmo pedido (cobrança dupla). O pedido segue com o 1º, e o painel avisa para
-- estornar. Migração: scripts/migracoes/migrate-2026-11-29-v8-pagamento-duplicado.js
alter table orders add column if not exists duplicate_payment_ids text[] not null default '{}';

-- v9: quando a loja pediu a avaliação no Google pelo WhatsApp ("Pedir avaliação" no painel). Nulo = ainda não pediu.
-- Migração: scripts/migracoes/migrate-2026-12-10-v9-pedido-avaliacao.js
alter table orders add column if not exists review_requested_at timestamptz;

-- v10: quando o pedido pago foi enviado ao WhatsApp da Gigi pelo servidor (CallMeBot). Nulo = ainda não enviado.
-- Migração: scripts/migracoes/migrate-2026-12-25-v10-whatsapp-gigi.js
alter table orders add column if not exists gigi_whatsapp_at timestamptz;
