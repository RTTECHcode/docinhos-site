# scripts/migracoes

Scripts de uso único. Ficam aqui como histórico; não apague. Todos são aditivos e idempotentes.
Uso no banco de desenvolvimento: `node -r ./scripts/dev-env.js scripts/migracoes/<arquivo>.js`.
Estado final do banco: `scripts/schema.sql`.

## AINDA NÃO RODOU EM PRODUÇÃO

| Script | O que faz |
|---|---|
| `migrate-2026-11-17-v5-whatsapp.js` | Promoções por WhatsApp no painel: `whatsapp_templates`, `whatsapp_campaigns`, `whatsapp_campaign_targets`. Rodar ANTES de publicar o código da v5-ajustes. |
| `migrate-2026-11-20-copo-v2-ordem.js` | Coluna `product_complements.sort_order` (ordem dos complementos no painel e na loja) e preenchimento inicial por tipo e nome. Aditiva e idempotente. Rodar ANTES de publicar o código do arrastar para reordenar: o painel (`catalog` e `reorder`) precisa da coluna; a loja (`/api/menu`) tem desvio e continua funcionando sem ela. |
| `migrate-2026-12-10-v9-nutella-primeiro.js` | v9: "Topping - Nutella" vira a 1ª opção da etapa topping do Monte seu copo (só os vínculos do grupo topping trocam de posição; os demais toppings mantêm a ordem relativa; açaí não é tocado). Idempotente; `--simular` só mostra o antes x depois. Rodar DEPOIS de `migrate-2026-11-20-copo-v2-ordem.js` (precisa da coluna `sort_order`). |
| `migrate-2026-11-29-v8-pagamento-duplicado.js` | v8 R6-03: coluna `orders.duplicate_payment_ids text[]` (cobrança aprovada a mais no mesmo pedido; o card do painel avisa para estornar). Aditiva e idempotente. Rodar ANTES de publicar a v8; sem ela o código segue funcionando, só sem o aviso no card. |
| `migrate-2026-12-10-v9-pausa.js` | v9 pausa: colunas `categories.paused` (categoria pausada mostra os produtos com "Volto logo") e `product_complements.essential` ("Se faltar, pausar o produto"); marca como essenciais os complementos com "Brownie" no recheio e no topping do Monte seu copo. Aditiva e idempotente; `--simular` só mostra. Rodar ANTES de publicar a v9-pausa (a loja lê as colunas com desvio e não cai sem elas, mas pausar categoria e marcar essencial no painel precisam delas). Rodou no banco de teste em 10/12. |
| `migrate-2026-12-10-v9-acai-nutella-primeiro.js` | v9 Monte seu açaí: Nutella como 1ª opção dos complementos do açaí (só `product_complements.sort_order` dos produtos com Nutella no grupo `complementos`; os outros seguem na ordem em que estavam). Idempotente; `--simular` mostra o antes x depois. Já rodou no banco de TESTE em 10/12/2026. Rodar na produção junto com a publicação da v9 (sem ela a loja funciona, só abre na etapa da Banana). |
| `migrate-2026-12-11-v9-acai-unico.js` | v9 Monte seu açaí: o açaí passa a ser UM produto (`Açaí - Monte seu copo`) com os dois tamanhos em botões (300 ml R$ 15,00 e 500 ml +R$ 5,00) e um grupo `complementos` cujo máximo depende do tamanho (3 e 5), pela tabela nova `product_group_size_limits`. Vincula os 12 complementos na ordem das etapas (Nutella 1ª; tubes sim, Ferrero e redondinhos não), põe a Nutella a R$ 4,00 em TODOS os produtos, esconde os dois produtos antigos (`active = false`, sem apagar: os pedidos antigos apontam para eles) e corrige nomes do cardápio (espaço duplo, `Tamanho familia`, `Monte Seu Copo`). Aditiva e idempotente; `--simular` só mostra. Rodar ANTES de publicar a v9 (sem a tabela a loja não cai, mas vale só o máximo do grupo, sem o limite por tamanho). Rodou no banco de teste em 11/12. |

`migrate-2026-11-12-v4-club-seed.js` (prêmios de teste do Clube) é só para o banco de desenvolvimento e recusa rodar fora dele. Nunca rodar em produção.

## Já rodaram em produção (segundo os relatórios)

- `migrate-2026-11-12-v4-schema.js`: rodada pelo Renan em 15/11/2026.
- `migrate-2026-11-17-v5-category-icon.js`: rodada pelo Renan em 17/11/2026.

| Script | O que faz |
|---|---|
| `migrate-2026-11-10-painel-v2.js` | Painel v2 (código curto DG-####, status, etc.). Relatório final: passo 4. |
| `migrate-2026-11-10-scopes.js` | Amplia os escopos de `customer_login_attempts` (login, recover, register). |
| `migrate-2026-11-10-order-attempts.js` | Tabela `order_attempts` (limite de pedidos por IP). |
| `migrate-2026-11-10-v3-schema.js` | Endereço do cliente e `cep_cache` (v3). Confirmado no relatório v3. |
| `migrate-2026-11-10-v3-categoria-familia.js` | Renomeia a categoria para "Para família". Confirmado no relatório v3. |
| `conferir-pagamento.js` | Conferência manual de pagamento no Mercado Pago. O Renan já rodou (F1 W5). Pode ser usado de novo. |

## Sem registro de execução em produção nos documentos

Confira no banco antes de rodar; todos são idempotentes. O estado final deles já está em `scripts/schema.sql`.

| Script | O que faz |
|---|---|
| `migrate.js` | Aplica o `schema.sql` inteiro. |
| `migrate-admin.js` | Tabelas do painel /admin (usuários). |
| `migrate-2026-11-10-rate-limits.js` | Tabela `rate_hits` (limite por IP do acompanhamento e da cotação de frete). |
| `migrate-2026-11-10-public-code-backfill.js` | Preenche `public_code` dos pedidos antigos. |

`seed.js` e `catalog.js` ficaram em `scripts/` (usados por `npm run seed` e por testes).
| `migrate-2026-11-29-v8-funnel.js` | Tabela `funnel_events` (funil anônimo). Rodar ANTES de publicar o código da v8. |
| `migrate-2026-11-29-v8-precos.js` | Novos preços dos adicionais do Monte seu copo e dois toppings "Brigadeiro redondinho". Idempotente; `--simular` só mostra o antes x depois. |
| `migrate-2026-12-10-v9-pedido-avaliacao.js` | Coluna `orders.review_requested_at` ("Pedir avaliação" no painel). Rodar ANTES de publicar a v9. |
