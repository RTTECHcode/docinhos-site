# scripts/migracoes

Scripts de uso único. Ficam aqui como histórico; não apague. Todos são aditivos e idempotentes.
Uso no banco de desenvolvimento: `node -r ./scripts/dev-env.js scripts/migracoes/<arquivo>.js`.
Estado final do banco: `scripts/schema.sql`.

Em produção não existe `.env` nesta máquina: as credenciais vivem no painel da Netlify e no Neon. Para rodar
em produção, defina `$env:DATABASE_URL = '<string>'` numa janela do PowerShell (uma linha de comando por vez;
colar várias de uma vez gruda as linhas) e `Remove-Item Env:DATABASE_URL` no fim. `scripts/conferir-banco.js`
diz se a janela está apontando para produção ou para o banco de teste.

## AINDA NÃO RODOU EM PRODUÇÃO

- `migrate-2026-12-25-v10-whatsapp-gigi.js`: coluna `orders.gigi_whatsapp_at` (aviso de pedido pago no WhatsApp da Gigi, uma vez por pedido). Rodar antes de cadastrar `GREENAPI_ID_INSTANCE` e `GREENAPI_TOKEN`; sem ela o aviso não é enviado.

Em 12/12/2026 o Renan aplicou em produção as 11 anteriores (lista abaixo).

`migrate-2026-11-12-v4-club-seed.js` (prêmios de teste do Clube) é só para o banco de desenvolvimento e recusa rodar fora dele. Nunca rodar em produção.

## Rodaram em produção em 12/12/2026 (v5, v8 e v9), nesta ordem

A ordem importa: `migrate-2026-11-20-copo-v2-ordem.js` cria `product_complements.sort_order` e tem de vir
antes das duas migrações da Nutella e do `migrate-2026-11-29-v8-precos.js`, que leem essa coluna.
`migrate-2026-11-18-v5-brigadeiro-maracuja.js` tem de vir antes do `v8-precos`, que procura o complemento pelo nome.

| # | Script | O que faz |
|---|---|---|
| 1 | `migrate-2026-11-17-v5-whatsapp.js` | Promoções por WhatsApp no painel: `whatsapp_templates`, `whatsapp_campaigns`, `whatsapp_campaign_targets`. |
| 2 | `migrate-2026-11-18-v5-brigadeiro-maracuja.js` | v5: cria o complemento "Brigadeiro de Maracujá" (R$ 0,00) e liga ao grupo `brigadeiro` de cada "Monte seu copo". Não altera nada que já exista. |
| 3 | `migrate-2026-11-20-copo-v2-ordem.js` | Coluna `product_complements.sort_order` (ordem dos complementos no painel e na loja) e preenchimento inicial por tipo e nome. O painel (`catalog` e `reorder`) precisa da coluna; a loja (`/api/menu`) tem desvio e funciona sem ela. |
| 4 | `migrate-2026-11-29-v8-funnel.js` | Tabela `funnel_events` (funil anônimo). |
| 5 | `migrate-2026-11-29-v8-pagamento-duplicado.js` | v8 R6-03: coluna `orders.duplicate_payment_ids text[]` (cobrança aprovada a mais no mesmo pedido; o card do painel avisa para estornar). |
| 6 | `migrate-2026-11-29-v8-precos.js` | Novos preços dos adicionais do Monte seu copo e dois toppings "Brigadeiro redondinho". Idempotente; `--simular` só mostra o antes x depois. Precisa de `sort_order` (item 3) e do Maracujá (item 2). |
| 7 | `migrate-2026-12-10-v9-pedido-avaliacao.js` | Coluna `orders.review_requested_at` ("Pedir avaliação" no painel). |
| 8 | `migrate-2026-12-10-v9-pausa.js` | v9 pausa: colunas `categories.paused` (categoria pausada mostra os produtos com "Volto logo") e `product_complements.essential` ("Se faltar, pausar o produto"); marca como essenciais os complementos com "Brownie" no recheio e no topping do Monte seu copo. `--simular` só mostra. |
| 9 | `migrate-2026-12-11-v9-acai-unico.js` | v9 Monte seu açaí: o açaí passa a ser UM produto (`Açaí - Monte seu copo`) com os dois tamanhos em botões (300 ml R$ 15,00 e 500 ml +R$ 5,00) e um grupo `complementos` cujo máximo depende do tamanho (3 e 5), pela tabela nova `product_group_size_limits`. Vincula os 12 complementos na ordem das etapas (Nutella 1ª; tubes sim, Ferrero e redondinhos não), põe a Nutella a R$ 4,00 em TODOS os produtos, esconde os dois produtos antigos (`active = false`, sem apagar: os pedidos antigos apontam para eles) e corrige nomes do cardápio (espaço duplo, `Tamanho familia`, `Monte Seu Copo`). `--simular` só mostra. Em produção o produto novo ficou com o id 233; os antigos são 93 e 94. |
| 10 | `migrate-2026-12-10-v9-nutella-primeiro.js` | v9: "Topping - Nutella" vira a 1ª opção da etapa topping do Monte seu copo (só os vínculos do grupo topping trocam de posição; os demais toppings mantêm a ordem relativa; açaí não é tocado). `--simular` só mostra. |
| 11 | `migrate-2026-12-10-v9-acai-nutella-primeiro.js` | v9 Monte seu açaí: Nutella como 1ª opção dos complementos do açaí (só `product_complements.sort_order` dos produtos com Nutella no grupo `complementos`). `--simular` só mostra. Depois do item 9 não há nada a mexer no produto novo: ele já nasce nessa ordem. |

## Rodaram em produção antes disso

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
