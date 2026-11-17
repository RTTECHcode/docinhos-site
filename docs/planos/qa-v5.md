# QA independente da v5 (agente B5)

Data: 17/11/2026. Branch `v5-b5` (a partir de `v5-ajustes`, cbc7776). Banco de dev, servidor local na porta 3415, Edge headless com playwright-core.
Nada foi corrigido no produto: só testes e este relatório. Os scripts de teste estão em `%LOCALAPPDATA%/gigi-tools/v5/b5/` (common.js, b1.js a b4.js, setup.js, b3c11.js, b3z.js, a2.js, a2b.js, mod.js) e os prints na mesma pasta.

Convenção de prints: `b1-*` (loja/topo/popup), `b2-*` (carrinho/checkout), `b3-*` (copo), `b4-*` (painel), todos em `%LOCALAPPDATA%/gigi-tools/v5/b5/`. Larguras 360, 390 e 1366, visitante e logado.

## Resumo

- Checklist: T1-T5, F1-F4, C1-C11 e A1-A2 passaram (ver evidências abaixo). Nenhum item do pedido original falhou.
- Console: 0 erros e 0 violações de CSP em todas as telas testadas da loja e do painel. Única exceção esperada: o painel faz uma checagem de sessão antes do login que responde 401 e o navegador registra "Failed to load resource ... 401" (ver achado B-04).
- Achados: 0 Crítico, 0 Alto, 1 Médio, 3 Baixo (abaixo).
- Suítes: puros 8/8; completa 26/27 na 1ª rodada, e o único FAIL (test-v3-backend, queda de rede com o banco) passou na repetição. test-order-handler e test-v5-whatsapp passaram. Nenhuma regressão da v5.

## Checklist

### B1, loja

| ID | Resultado | Evidência |
|---|---|---|
| T1 | passou | Faixa do topo só com "Hoje HH:MM às HH:MM" e "Entrega 30 a 50 min" (em 360/390/1366, visitante e logado). `b1-topo-360-visit.png`, `b1-topo-1366-logado.png`. |
| T2 | passou | Botão "Visite nosso Instagram" logo abaixo do WhatsApp (topo do IG a 10 px do fim do WhatsApp, dentro de `.hero`). Link limpo, `?mdxt=x&igsh=y#z` (usa só o perfil, sem rastreio), sem link (escondido) e link inválido `http://evil.com/x` (escondido). `b1-topo-ig-rastreio-*.png`, `b1-topo-ig-nenhum-*.png`. |
| T3 | passou | `#store-badge` é `<button aria-haspopup=dialog>`; pop-up com 7 dias, "(hoje)" em destaque. Testado: loja aberta, fechada sem agendamento (botão "Ver o cardápio"), fechada com agendamento (botão "Agendar meu pedido"), dia com 2 turnos ("09:00 às 12:00 e 14:00 às 23:30"), fechada com turnos. Esc fecha e o foco volta ao botão (`store-badge`); voltar do navegador fecha, mantém a URL e devolve o foco; também pela pílula "Hoje" (foco volta a `trust-hours-btn`). `b1-popup-*.png`. |
| T4 | passou | `#pm-paused-note` = "Volto logo! Este doce não pode ser pedido no momento, mas volta em breve. Você pode escolher outro no cardápio." (idêntico ao pedido). `b1-pausado-390.png`. |
| T5 | passou | Logado: sem botão "Pedidos recentes" no topo (`#recent-btn` oculto); ficam pontos e nome (em 360/390 a conta mostra "0 [Z] ZZ-v5-b5", só o número dos pontos; em 1366 "0 pontos"). `b1-topo-360-logado.png`. |

76 verificações automatizadas em `b1-result.json`; 74 passaram de primeira e as 2 restantes (T5 em 360 e 390) falharam por expectativa errada do script (procurava a palavra "pts"), conferidas no print.

### B2, carrinho e frete

| ID | Resultado | Evidência |
|---|---|---|
| F1 | passou | Texto da página inteira da loja sem "frete", "km" ou faixa de preço, em 6 combinações. Busca no código também não acha a frase. |
| F2 | passou | Carrinho: "Copão ... R$ 21,99 ... Total R$ 21,99 Finalizar pedido", sem prazo e sem frete. `b2-carrinho-*.png`. |
| F3 | passou | Sem endereço: "Subtotal R$ 21,99 Total R$ 21,99". Com endereço (CEP 06020-010, cotação real do dev, HTTP 200): "Subtotal R$ 21,99 Frete R$ 9,00 Total R$ 30,99", caixa `#quote-box` vazia. Retirada: sem linha de frete. `b2-checkout-*.png`. |
| F4 | passou | "Brigadeiro de Chocolate" sem nota; "Brigadeiro de Oreo + R$ 1,00" com valor; 0 ocorrências de "sem custo". |

### B3, copo ao vivo (Copão, id 69)

O Copão do dev não tem grupo de complementos: a interceptação de `/api/menu` acrescenta o grupo "Complementos" (Bis, KitKat, Oreo e "Marshmallow Azul", este para o visual genérico), no formato dos grupos existentes.

| ID | Resultado | Evidência |
|---|---|---|
| C1 | passou | O copo aparece ao abrir o produto e muda a cada escolha; sem copo nos produtos 93 (açaí) e 70 (copo pronto/pausado). `b3-390-visit-1-aberto.png`, `b3-390-visit-7-produto-93.png`. |
| C2 | passou | Camadas de baixo para cima: brigadeiro, brigadeiro, recheio (brownie), fruta (banana), complementos (wafer Bis, wafer KitKat), topping (calda). Etapas na tela: brigadeiro > recheio > fruta > complementos > topping (recheio antes da fruta). |
| C3 | passou | 300 ml: escala 0,8 (altura 96 px); 500 ml: escala 1 (120 px). `b3-*-2-500ml-vazio.png`. |
| C4 | passou | Cada brigadeiro entra com `cv-cai` (0,62 s); o 2º tem z-index maior e fica por cima. |
| C5 | passou | Recheio acima dos brigadeiros; brownie em cubos caindo (`cv-cai-pc`). |
| C6 | passou | Bis e KitKat como pedaços de wafer, Oreo como pedaços de biscoito, sem logotipo (nenhum SVG com `<text>`); caem por cima. `b3-zoom-copo.png`. |
| C7 | passou | Topping (calda) é a última camada (maior z), com animação `cv-escorre`. |
| C8 | passou | Mapeamento em `public/copo/copo-mapa.js`; "Marshmallow Azul" cai em `pedaco-generico` (cor da paleta). SVGs sem gradiente nem marca. |
| C9 | passou | Desmarcar: 2 camadas ganham `cv-saindo` e saem em ~0,3 s; marcar de novo recoloca (7 camadas). Com `prefers-reduced-motion`: nenhuma animação (0 elementos animando) e remoção imediata. Só `transform` e `opacity` são animados. CPU 4x via CDP na loja real (390 px): mediana 24 ms por quadro, p95 49 ms, máximo 176 ms, 18 quadros acima de 50 ms em 379, 12 tarefas longas (51-111 ms), 31 nós no copo. Aceitável em 4x, mas está no limite (achado B-03). |
| C10 | passou | `.cv-txt` "Seu copo de 500 ml: brigadeiros Chocolate e Ninho; recheio Brownie; fruta Banana; complementos Bis e KitKat; topping Nutella." acompanha o desenho e atualiza ao desmarcar. Com `/copo/*.js` bloqueado: sem copo, foto visível, ordem antiga das etapas, total R$ 20,99 e carrinho corretos, sem erro de console. `b3-modulo-bloqueado-390.png`. |
| C11 | passou | Modal R$ 38,99 = carrinho R$ 38,99 = resumo. O cliente envia só ids e quantidades. POST direto a `/api/order` com `total_cents:1`, `price_cents:1`, `unitTotal:1` adulterados: 201 com subtotal 3899 (recalculado). 3 brigadeiros: 400 "escolha até 2". Complemento inexistente: 400 "adicional inválido". O pedido de teste (pendente, sem pagamento) foi apagado ao fim. |

Para as 6 combinações de largura/login e 2 de `reducedMotion` (390 visitante, 1366 logado): 108 verificações de B3, todas passaram.

### B4, painel

| ID | Resultado | Evidência |
|---|---|---|
| A1 | passou | "Cupons e WhatsApp" tem a parte de WhatsApp. Mensagem livre com `{nome}` e `{cupom}` (prévia troca por "Maria" e pelo código). Públicos testados: todos; comprou nos últimos 7 dias (só Ana); sem comprar há 30 dias (só Bia); gastou a partir de R$ 8.000,00 (Ana, Bia, Carla). Cliente de teste sem consentimento (Dani) nunca apareceu em nenhuma lista. Campanha para 3 clientes: "Abrir WhatsApp" abre `https://wa.me/5511940000001?text=...` (e 02, 03) com `Oi, ZZ-v5-b5! Hoje tem 10% off com o cupom ZZV5B5-GIGI10. Peça no site!` (sem chaves; `{nome}` vira a primeira palavra do nome; os clientes de teste começam por "ZZ-v5-b5"). Enviados 2: "2 de 3 enviados"; recarregar a página, "Campanhas salvas" mostra 2/3 e a retomada mantém os 2 marcados; o 3º envia e fecha em "3 de 3". Modelo salvo aparece no seletor e preenche a mensagem. Equipe (staff): 6 ações de WhatsApp respondem 403; sem login, 401; a UI da equipe não lista "Cupons e WhatsApp". Testado em 360, 390 e 1366. `b4-*-04-cupons-whatsapp.png`, `-07-publico-gastou`, `-08-lista`, `-09-dois-enviados`, `-11-retomada`, `-12-tres-enviados`, `-13-modelos`, `b4-staff-mais.png`. |
| A2 | passou | "Clube" é uma entrada de "Mais" (1 ocorrência) e Ajustes não menciona Clube nem tem a aba. Equipe também vê "Clube" (só leitura) em Mais. `b4-*-01-mais.png`, `-02-ajustes.png`, `-03-clube-em-mais.png`. Ver achado B-01 (corrida ao navegar). |

## Achados

| # | Severidade | Achado | Como reproduzir | Arquivo provável |
|---|---|---|---|---|
| B-01 | Médio | Troca rápida de aba no painel: a resposta tardia de Ajustes pinta por cima da tela seguinte. Ex.: tocar Ajustes e, antes de carregar (cerca de 1 s no dev), ir a Mais > Clube: aparece "Horários e fechamento da loja" em vez do Clube. Vale para qualquer destino (Histórico, Relatórios). Reproduzido também na main (3658e32): é pré-existente, mas a v5 o deixa mais visível ao levar o Clube para "Mais". | Entrar no painel, tocar "Ajustes" e logo depois "Mais" > "Clube" (script `a2.js`/`a2b.js`). | `public/admin/admin-settings.js` e `public/admin/admin.js` (render assíncrono sem checar se a aba ainda é a atual). |
| B-02 | Baixo | Dados de dev fora do padrão: 9 modelos de WhatsApp chamados "Promoção 17/11" (nome padrão) ficaram no banco de dev, vindos de testes anteriores do B4. Não são do B5 e não foram apagados. | Abrir "Modelos de mensagem" no painel de dev. | banco de dev (limpeza manual). |
| B-03 | Baixo | Desempenho do copo com CPU 4x está no limite: p95 49 ms por quadro, pico 176 ms e tarefas longas de até 111 ms ao marcar vários itens seguidos (a maior parte vem do modal inteiro, não só do copo; 31 nós). Sem erro, mas em celular fraco a animação pode engasgar. | CDP `Emulation.setCPUThrottlingRate=4`, abrir o Copão e marcar 5 itens em sequência (`b3.js`, bloco C9). | `public/copo/copo-ao-vivo.js` (`arrumar`/`criar`). |
| B-04 | Baixo | O painel dispara `GET /api/admin?a=me` antes do login e recebe 401; o navegador registra "Failed to load resource ... 401" no console. Esperado e idêntico na main, mas conta como erro de console em verificação estrita. | Abrir `/admin/` sem sessão com o console aberto. | `public/admin/admin.js` (checagem de sessão inicial). |
| B-05 | Baixo (observação) | "Modelos de mensagem" e outras listas demoram 1 a 2 s no dev ("Carregando...") por causa da latência do banco; não é defeito do código. | Abrir "Modelos de mensagem" logo após carregar. | n/a |

## Regressão

### Puros

`node scripts/run-tests.js --puro`: 8 de 8 passaram (test-netlify, test-v5-icones, test-v5-copo, test-v4-f5-pure, test-v4-qa-status, test-order-pricing, test-dev-server-mime, test-mp-webhook).

### Completa

`node scripts/run-tests.js --continuar` (sequencial, banco de dev): 26 de 27 passaram na primeira rodada. Inclui test-order-handler (ajustado pelo B2, nunca rodado antes: **passou**, 399 s) e test-v5-whatsapp (**passou**, 78 s). Log: `%LOCALAPPDATA%/gigi-tools/v5/b5/suite-v5.log`.

| Teste | Resultado | Observação |
|---|---|---|
| test-v3-backend | falhou na 1ª rodada, **passou** na repetição (25 testes, 127 s) | O único FAIL foi "migração idempotente (D7)" com "Error connecting to database: TypeError: fetch failed", queda de rede com o Neon (o teste levou 9279 s no relógio, a máquina provavelmente suspendeu). Não é regressão da v5: o teste nem toca em arquivos da v5, e a repetição isolada passou. Log: `suite-v3b-rerun.log`. |
| demais 26 | passaram | test-admin, test-admin-painel, test-auth, test-customer, test-customer-api, test-order-handler, test-order-limits, test-payments, test-qa-points, test-rate-limits, test-store-hours, test-v4-*, test-v5-* e os puros. |

Comparação com a main (worktree `/c/dev/wt/main-qa`, 3658e32): nenhum teste falhou de forma reproduzível, então não houve falha para comparar. Os achados B-01 e B-04 foram reproduzidos também na main (pré-existentes).

Dados de teste: todos os registros "ZZ-v5-b5" (clientes, pedidos, admins, campanhas, modelos, cupom) foram apagados; conferido por consulta (0 restantes).

