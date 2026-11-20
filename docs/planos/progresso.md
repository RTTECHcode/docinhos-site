# Progresso — Painel Gigi

Retomada: ler este arquivo, continuar da primeira tarefa não concluída. Tarefa em andamento recomeça do início na própria branch.

Status: pendente | andamento | feito | bloqueado

| ID | Status | Branch | Nota |
|---|---|---|---|
| F0 | feito | painel-v2 | skill presente; D2 resolvida; commits locais ok; banco só .env.dev |
| S1-S7 auditoria | feito | — | 13 achados: 2 Altos, 3 Médios, 8 Baixos; produção sem arquivos expostos |
| B2-B5, P1-P2 | feito | a4-fixes-admin, a9-polish | merge; P2 campo texto da pausa entrou na F5 |
| C1, C9 | feito | a6-fix-cart | merge; causa C1: modal fechando cobria tela 300ms; 20/20 taps ok |
| S-fix Crítico/Alto | feito | a2-security | merge em painel-v2 |
| O1-O13 | feito | a2-base | merge; contrato em docs/planos/api-contrato.md; migração só no banco dev |
| R0 | feito | a11-promo-doc | merge; docs/planos/promocoes-whatsapp.md; preços Meta a confirmar |
| K1-K5 | feito | a3-orders | merge; kanban, atividade recente, DG-#### |
| M1-M5 | feito | a5-settings | merge; abas Histórico e Ajustes; pausa em lote com desfazer |
| C2-C8 | feito | a6-store | merge; inclui pedido.html e privacidade.html |
| U1-U6 | feito | a10-account | merge após revisão A1 e correções |
| V1-V3 | feito | a7-design | merge; identidade preservada, contraste AA |
| Acabamento | feito | a9-polish | 4 rodadas; estados, textos, dados pessoais, bugs do QA |
| QA | feito | a8-qa | cerca de 450 checagens; 1 Médio e 2 Baixos corrigidos |
| Re-auditoria | feito | a2-fix-f5 | sem Crítico/Alto; achados corrigidos; ZAP pendente sem Docker/Java |
| Preview | feito | painel-v2 | publicado com F5; usa banco dev |
| Relatório | feito | painel-v2 | docs/planos/relatorio-final.md; aguarda aprovação do Renan |

## v3 — rodada de ajustes

Base: ajustes-v3 criada da painel-v3 (v2.1), que vai para a main.

| ID | Status | Branch | Nota |
|---|---|---|---|
| F0 | feito | ajustes-v3 | docs lidos; branch e seção criadas |
| F1 W1 | feito | v3-a1-webhook | 401 em todo webhook: segredo da Vercel difere do MP |
| F1 W2-W4, W6 | feito | v3-a1-webhook | fbaa7c9; conferência de reserva, back_urls, testes novos |
| F1 W5 | feito | — | Renan rodou conferir-pagamento.js; DG-7747 e DG-5401 aprovados |
| F2 D1-D8 | feito | v3-a2-backend | e429856; 2 migrações rodadas só na dev |
| F3 P1-P6 | feito | v3-a3-admin | ed7dd10; navegador ok; test-admin rerodar com banco parado |
| F3 L1-L8 | feito | v3-a4-loja | 609a508; 90 checagens no navegador ok |
| F4 V1-V7 | feito | v3-a5-design | c1ab0a8; V6 aprovada e aplicada; causa V4: popstate atrasado |
| F5 ressalvas A2 | feito | v3-a2-fix | 1cdb19b; testes ok no dev novo |
| F5 QA W/D/P/L | feito | v3-a6-qa | de5a64a; 14/14 scripts, 28 IDs ok, 1 Baixo corrigido |
| F5 QA V | feito | v3-a6-qa | 1035de3; V1-V7 ok; 20 adições ok em 4 tamanhos |
| F6 Relatório | feito | ajustes-v3 | docs/planos/relatorio-v3.md; aguarda Renan publicar e rodar W5 |

Banco dev trocado em 11/11 (antigo expirou): cópia da produção; migrações v3 rodadas; horários 00:00-23:59 só no dev.

## v4 — clube por itens, cupons, relatórios, mimo e Altos das auditorias

Base: branch v4 criada da main (bff189f). Plano: docs/planos/plano-v4.md. Regras dos agentes: %LOCALAPPDATA%/gigi-tools/REGRAS-V4.md.

| ID | Status | Branch | Nota |
|---|---|---|---|
| F0 A1 | feito | v4 | 4795c53; 0 Crítico, 2 Altos (S-01, O-01) |
| F0 A5 | feito | v4 | c481d6f; 0 Crítico, 8 Altos (U-01 a U-06, P-01, P-02) |
| F1 | feito | v4 | c481d6f; seção 2 do plano com os 10 Altos e 10 Médios/Baixos que entram |
| F2 A2 | feito | v4-a2 | 89c63af; N1-N11 backend, Altos do A2, push sem dependência; 15 suítes ok; migração v4 rodada só no dev |
| F4 A5 antecipada | feito | v4-a5 | 7a5d893; logo 1,7 MB para 9 KB, OG, CLS 0,47 para 0,00, morango/chocolate, N9, U-11 |
| F3 A4 | feito | v4-a4 | 9e15662; N1-N3, N6-N8, N10, N11, U-01 a U-05, U-08 a U-10, X-01, P-06, P-12; 39 prints |
| F3 A2 extra | feito | v4-a2 | 20e6207; retry_payment, tracking_url, itens/bairro no rastreio, MIME, points_save; 3 colunas novas (migração rodada só no dev) |
| F3 A4 extra | feito | v4-a4 | be37ee2; Gerar novo pagamento (rastreio e checkout), rastreio ?o= com login, F5-S-09, faixa de confiança, aviso de nova aba |
| F3 A3 | feito | v4-a3 | 5972489; N1, N3-N6, N8, N10, N11, U-06 (som, PWA, push), O-01; 44 prints |
| F4 A5 revisão | feito | v4-a5 | 6c46ab2; só CSS: toque 44 px, Quando? em 360, pós-pagamento, foco, barra do Clube; prints "depois" interrompidos por falta de memória (A6 cobre na F5) |
| F5 A1 segurança | feito | v4-a1 | 9f17bb2; 0 Crítico/Alto; 2 Médios (F5-S-01, S-02) e 7 Baixos em seguranca-v4-f5.md |
| F5 A2 correções + F6 Netlify | feito | v4-a2 | 7216106; F5-S-01 a S-08, M1-M6, CSV no adaptador, instagram_url no /api/menu; 22 suítes de banco ok (2 interferências externas repetidas ok) |
| F5 A6 QA etapa 1 | feito | v4-a6 | 6613581; 20 suítes + 2 novas ok, sem bug; colisão com teste alheio (A6-01) repetida ok |
| F5 A6 QA etapa 2 | feito | v4-a6 | 8503dcd; loja 38/38 x3, painel ok, 0 erro de console; só Baixos/Info (A6-02 a A6-07) em qa-v4.md |
| F6 Netlify | em andamento | v4-a2 | código com o A2; URLs, robots/sitemap e analytics com A4/A5 depois; deploy só com o Renan |
| F7 A3 painel | feito | v4-a3 | 2e0e30e; F-01 (prévia quadrada, arrastar/zoom, 800x800 WebP), A6-03/04/05, O-01 63 para 47 px, nova aba; 3 erros 404 de recurso com API moqueada (A6 confere) |
| F7 A4 loja + F6 domínio | feito | v4-a4 | 237e01b; contém v4-a2; junta depois dos testes de banco do A2; Instagram precisa do A2 expor instagram_url no /api/menu |
| F7 A5 visual | feito (7d99226) | v4-a5 | 81cbd6c; contém v4-a4 e v4-a2; fontes locais (CSP sem Google), nova aba, .pay-again, contraste 5,84 |
| F7 limpeza worktrees | bloqueado | — | 22 antigas limpas e contidas na main; a10-account removida pela metade (Permission denied, OneDrive); prune negado pelo classificador; decisão do Renan |
| F7 limpeza final | feito | v4-a7 | fc59d8f; npm test/test:puro, scripts/migracoes (v4-schema AINDA NÃO rodou em produção), README Netlify, A-04, O-03 (dry-run), Instagram da API |
| F7 regressão final | feito | v4-a6b | 0b57ffb; 24 suítes ok (test-admin velho corrigido), navegador 27/27 em 360 e 1366, 0 Crítico/Alto/Médio |
| F8 | feito | v4 | relatorio-v4.md; preview da branch v4 publicado na Vercel (banco dev); main intocada |

Pendências do A5 para a F3: A4 aplica morango/chocolate no Quem somos, faixa de confiança, P-06, P-12. Fora da faixa de todos (vão para o A4 na F3): vercel.json e raiz de public/ (P-04 cache do menu, P-05 cache de estáticos, P-07 fontes locais + CSP, P-09 robots/sitemap, P-10 404, manifest da loja).

Domínio docinhosdagigioz.com.br registrado em 14/11/2026 (vence 14/11/2027), ainda sem apontar.

Para a F7 (achados do A5 na F4): placeholder da busca do painel cortado em 360 ao lado de "Ativar som" (A3); faixa O-01 alta demais no celular (A3); cartão "Frete" sozinho na faixa de confiança em 2 colunas (A4); links de nova aba sem aviso (A3/A4).

Dev: shipping_bands ausente (teste interrompido apagou; vale a faixa padrão do código). Conferir na produção antes do deploy se existe ajuste salvo.
Para a F7 (do A4): aviso de nova aba em privacidade.html e experimental.html (A5); revisar visual do .pay-again (A5); script v4-a4 antigo do U-08 clica no botão antigo "Tentar pagar de novo".
Dev: sobram 2 pedidos e 1 cliente ZZ-a5 de 13/11 (do A5); apagar na F7.
Migração v4 RODADA na produção pelo Renan em 15/11 (28 itens ok); limpar-ip-antigo --aplicar rodado (0 linhas). Antes do merge na main: Renan cadastra SITE_URL=https://docinhos-site.vercel.app na Vercel (senão o MP volta para o domínio que ainda não aponta). Analytics: CSP precisa de static.cloudflareinsights.com (script-src) e cloudflareinsights.com (connect-src).
Relatório: depois do merge na main, a Vercel publica canonical/og apontando para o domínio; apontar o DNS logo. Imagens de /images com cache de 30 dias (trocar foto estática = nome novo). Cardápio com cache de 60 s.
Números (preço, total, pontos, contadores, timer) em Fredoka 600, aprovado pelo Renan em 15/11 a pedido da Gigi; títulos seguem na Bagel Fat One (v4-a5).
Interferência: às 05:06-05:10 UTC de 15/11 algum test-admin-painel alheio fechou a loja do dev até 05:08 e não restaurou; o A2 restaurou o store_state.
Caminhos novos: scripts/migracoes/migrate-2026-11-12-v4-schema.js e scripts/migracoes/conferir-pagamento.js. A-06 (escrita na leitura do saldo de pontos) fica para a v5.

## v5 — ajustes da loja, copo ao vivo e WhatsApp no painel

Base: branch v5-ajustes criada da main (3658e32). Orquestrador A0; agentes B1-B5 em worktree próprio em /c/dev/wt/v5-bN; merges feitos pelo A0.
Repositório oficial desde 17/11: C:devdocinhos-site (clone do GitHub). A cópia em OneDrive/RTTECH/Projetos/docinhos-site travou (arquivos só na nuvem) e não deve ser usada.

| ID | Status | Branch | Nota |
|---|---|---|---|
| V0 Instagram | feito | v5-ajustes | f8f68f7; link com ?mdxt/?igsh/# vira só o perfil (gifts.js e whatsapp.js); teste em test-v4-f5-pure.js |
| V0 rascunho A0 | feito | v5-a0-rascunho | 953ae35; base do B1/B2 |
| V1 B3 módulo | feito | v5-b3 | d9c685a, juntado em 04ad9be; public/copo/*, public/images/copo/*.svg (43), test-v5-copo nos puros (a3af42e) |
| V1 B1 loja | feito | v5-b1 | d2a5313, juntado em abf0d15; T1 faixa 2 pílulas, T2 Instagram abaixo do WhatsApp, T3 popup de horários, T4 Volto logo, T5 sem Pedidos recentes para logado |
| V1 B4 painel | feito | v5-b4 | 51857a9, juntado em 6af8652; A1 campanhas/modelos de WhatsApp (wa.me, enviado no servidor), A2 Clube só em Mais; migração v5-whatsapp rodada só no dev (Renan roda na produção antes do deploy); test-v5-whatsapp 19/19 |
| V2 B2 carrinho/frete | feito | v5-b2 | e5d8305 + a75253f, juntado em abad9cd; F1-F4; frete em uma linha no resumo; test-order-handler (banco) ajustado, QA roda |
| V3 B3 integração | feito | v5-b3 | 6c4ee4f, juntado em 809c598; copo sticky no modal, foto some quando o copo monta, etapas brigadeiro > recheio > fruta > topping; demo removida do deploy; test-v5-copo 16 ok |
| V4 B5 QA | feito | v5-b5 | 52811ff, juntado em aa6c521; checklist 20/20; suíte completa 26/27 (test-v3-backend caiu por rede, passou na repetição); achados 0 Crítico, 0 Alto, 1 Médio (B-01 troca rápida de aba no painel, já existia na main), 4 Baixos; correções B-01/B-02 com B4 e B-03 com B3 em andamento |
| V4 correções B-01/B-02 | feito | v5-b4 | e2f86bb, juntado em c0e118f; troca rápida de aba no painel; modelos de teste apagados do dev |
| V4 correção B-03 | parcial | v5-b3 | 929880c, juntado em 30bb5bf; copo mais leve (p95 49 > 42 ms, máx 176 > 85 ms em CPU 4x); meta 20 ms não atingida, resto do custo é das animações do app |
| V5 relatório | feito | v5-ajustes | docs/planos/relatorio-v5.md; falta só o Renan: migração v5-whatsapp na produção, merge na main e push |

Retomada (se a sessão cair): ver git log da v5-ajustes e das branches v5-b*; worktrees em /c/dev/wt; prints em %LOCALAPPDATA%/gigi-tools/v5/b*/.

## copo-v2 — Copo ao vivo v2 (canvas)

Base: branch copo-v2 criada da v5-ajustes (preview anterior comitado em 413bcda como ponto de partida; não aprovado pelo Renan). Orquestrador A0; agentes C1 (motor/arte), C2 (regras de quantidade), C3 (QA), C4 (protótipo Rive, branch copo-v2-rive). Worktrees em /c/dev/wt/copo-v2-*.

| Fase | Status | Nota |
|---|---|---|
| K0 branch e progresso | feito | copo-v2 criada |
| K1 protótipo canvas (C1) x Rive (C4) + C2 em paralelo | em andamento | comparação lado a lado para o Renan escolher |
| K2 animações e integração + Q1-Q5 | aguardando decisão do Renan | |
| K3 QA (C3) | pendente | |
| K4 relatório | pendente | |

### copo-v2 — andamento K1
- C4 (Rive): cena montada e medida só na CLI; sem .riv no navegador (exige rive login/--publish). Commit 1229963 na branch copo-v2-rive. Runtime ~1,38 MB transferido; precisa mudar CSP.
- C1 (canvas): protótipo do copo cheio pronto (b212568, 85da01c na branch worktree-agent-a4376e78ed27fa3ee). 34 WebP = 620 KB; JS 12,8 KB gzip; CPU 4x celular: média 6,4 ms, p95 12 ms. Aguarda escolha do Renan para o merge.
- C2 (regras): feito e juntado na copo-v2. Painel já tinha mín/máx por grupo; valores aplicados no banco dev (brigadeiro 1-2, fruta 0-2, recheio 2-2, topping 0-2). Servidor: mínimo = min(mín, opções disponíveis). test-order-pricing 43 ok; suíte completa 25/25. Pendente para app.js (K2): textos "Escolha 1 ou 2"/"Até 2, opcional" e botão Adicionar desabilitado até cumprir mínimos.

### copo-v2 — decisão e retomada (19/11)
- Renan escolheu CANVAS na K1. Rive fica para o futuro (branch copo-v2-rive, 1229963). ffmpeg do Playwright liberado.
- Juntados na copo-v2: C2 (3977426) e C1 K1 (2a3ec5e).
- K2 em andamento: C1 (worktree .claude/worktrees/agent-a4376e78ed27fa3ee) faz V1-V11 + ajustes de app.js do C2 (hint das etapas e botão Adicionar desabilitado até mínimos). Depois: K3 QA (C3, docs/planos/qa-copo-v2.md) e K4 (docs/planos/relatorio-copo-v2.md com passos de produção: mín/máx dos grupos no painel, descrição do produto, deploy do servidor).
- Se a sessão cair: git log da copo-v2 e do worktree do C1; prints em %LOCALAPPDATA%/gigi-tools/copo-v2/.

### copo-v2 — K3/K4 (20/11)
- K3 QA (C3): V 9 OK/2 PARCIAL, Q 5 OK; achados A0 crítico, A1/A2 altos, M1-M3 médios corrigidos pelo C1 (66d0eba..a82739b), juntados em 5bc2206. test:puro 8/8.
- K4: docs/planos/relatorio-copo-v2.md entregue. Falta o Renan: revisar, ajustar painel de produção, merge, push e deploy.
