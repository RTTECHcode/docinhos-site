# QA do "Copo ao vivo v2" (C3)

Base testada: `copo-v2` @ 83e632a. Servidor: `node -r ./scripts/dev-env.js scripts/dev-server.js 3111` (banco dev). Chrome headless (Playwright).
Scripts: `scripts/qa-copo-v2/` (`matriz.js`, `catalogo.js`, `funcional.js`, `regras-ui.js`, `extras.js`, `v1-medidas.js`, `post-regras.js`, `admin-dev.js`, `montagem.js`).
Prints: `docs/planos/qa-copo-v2-prints/` (montagens reduzidas). Originais em `%LOCALAPPDATA%\gigi-tools\copo-v2\c3\`.
Ninguém corrigiu código: só teste e relato.

## Banco dev: o que mudou e o que foi restaurado

Produto 69 (Copão da Felicidade). Estado original: os vínculos (`product_complements.paused`) de Brigadeiro de Kinder (8), Fruta - Morango (11) e Topping - Kinder Bueno (72) estavam **pausados**; os complementos em si estavam ativos.
- Criei o admin temporário `zz-qa-c3` (senha aleatória, fora do repositório), reativei os 3 vínculos pelas rotas do painel (`link_toggle`) para testar o copo completo.
- No fim, restaurei os 3 vínculos para `paused = true` (conferido: a tela voltou a mostrar os 3 como "Indisponível"), apaguei sessões e o usuário `zz-qa-c3`. Nenhum pedido foi criado (os POSTs de teste foram todos recusados antes do pagamento). Produção não foi tocada.

## Checklist

| ID | Status | Evidência / observação |
| --- | --- | --- |
| V1 tamanho | **PARCIAL** | Celular: área do copo = 45% da altura, fixa no topo ao rolar (ok). PC 1366x768: duas colunas, canvas 400x492 (>=480, ok), nenhum texto ao lado. Mas o **desenho do copo** mede só 25% da altura da tela no celular (162 a 213 px) e 277 px (36%) no PC: o canvas tem folga vazia. Deitado 844x390 e PC baixo 1280x600: **FALHA** (achados A1, A2). Prints `matriz-*`, `deitado-300-5-...`, `1280x600-vazio` |
| V2 brigadeiros | OK | Faixa cremosa com onda; o 2º entra por cima com borda ondulada. `cat-b.png`, `matriz-390-300.png` |
| V3 recheios | **PARCIAL** | Faixa cheia, brownie em cubinhos sem vão, Oreo/KitKat/Bis sem logotipo. Porém Bis e KitKat quase idênticos (M2). `cat-r.png` |
| V4 frutas | OK | Morango+uva (e banana) misturadas na MESMA faixa. `cat-f.png` |
| V5 toppings | OK | No topo; Nutella e Ovomaltine escorrem pela fruta/borda; 2 toppings combinam (Nutella+Ferrero, Ovomaltine+Oreo). `cat-t1.png`, `cat-t2.png`, `cat-300-cheio-max.png` |
| V6 animação | OK | Medido na tela: 505 a 544 ms (entrar e sair), mesmo com CPU 4x. Reduzido: troca instantânea (0 ms). Quadro com CPU 4x: p95 12 ms, pior 42 ms (um pico). Desmarcar tira a camada |
| V7 nomes | OK | 19 de 19 chips com o nome abaixo da foto, 0 sobrepostos (390 e 1366); fotos de 64 px |
| V8 a11y/fallback | OK | `#cp-desc` (sr-only, aria-live) atualiza: "Seu copo de 250 ml: brigadeiro de chocolate, ... com Nutella por cima." Com `getContext` bloqueado: sem `#pm-copo`/canvas, foto do produto volta, 19 chips funcionam, adiciona ao carrinho, 0 erro de console. `V8` coberto no `funcional.js` |
| V9 foto | OK | PNG 1080x1350 com logo e `@docinhosdagigioz` (`V9-foto-copo.png`). Ver B1 |
| V10 limpeza | OK | 0 resposta 404 e 0 erro de console; `grep` por `copo-preview`, `images/copo/`, `copo-ao-vivo`, `copo-mapa`, `copo-v2-proto` só acha o teste que confere a remoção |
| V11 script | OK | `--lista` roda (todos os nomes do mapa); foto de exemplo (8 círculos em fundo branco) virou `morango-pecas.webp` 640x256, 25 KB, 7 peças achadas |
| Q1 textos | OK | "Escolha 1 ou 2" / "Escolha 2" / "Até 2, opcional" / "Até 2, opcional" + contador 0/2 |
| Q2 bloqueio no máximo | OK | 3º brigadeiro/recheio/fruta/topping não marca (2/2, `aria-disabled`, grupo `is-full`) |
| Q3 botão | OK | Com `aria-disabled=true` até cumprir mínimos; clique mostra erro no grupo e toast: Escolha pelo menos 2 em "Escolha o recheio" (`Q3-erro-minimos-390.png`). Nada entra no carrinho |
| Q4 servidor | OK | POST real `/api/order`: 8 casos fora da regra, todos 400 com mensagem clara (ver abaixo) |
| Q5 descrição | OK | "Monte do seu jeito: escolha o tamanho, 1 ou 2 brigadeiros, 2 recheios e, se quiser, até 2 frutas e até 2 toppings." |
| Gerais: espaço entre camadas | OK | Nenhum vão visível nos 72 prints |
| Gerais: console 0 / 404 0 | OK | Ver B4 sobre `net::ERR_ABORTED` |
| Gerais: sem animação | OK | V6 |
| Gerais: pausado | OK | Opção pausada: chip "Indisponível", não conta no mínimo/máximo (`pausado-chip-390.png`). Produto pausado (mock): abre com o copo, botão "Indisponível no momento" desabilitado + aviso (`produto-pausado-390.png`) |
| Gerais: fluxo no celular | OK | 390px: escolher, adicionar, carrinho mostra "Copo 250ml • Recheio de Brownie • Brigadeiro de Chocolate • Recheio de Kitkat" R$ 19,99 (`fluxo-carrinho-390.png`) |
| `npm run test:puro` | OK | 8 testes passaram (inclui `test-copo-v2`) |

Totais: V = 9 OK, 2 PARCIAL (V1, V3), 0 FALHA no nível do ID (mas V1 contém duas falhas de layout, abaixo). Q1 a Q5 = 5 OK. Gerais = 6 OK.

Q4, respostas reais (todas 400): sem brigadeiro "escolha pelo menos 1 em ..."; 3 brigadeiros "escolha até 2 ..."; só 1 recheio e sem recheio "pelo menos 2"; 3 recheios, 3 frutas, 3 toppings "escolha até 2 ..."; sem tamanho "escolha o tamanho".

## Achados (ranqueados)

**Crítico**
- **A0/C1. Celular deitado (844x390): não dá para escolher nada.** O copo fixo (232 px) + rodapé fixo (124 px) somam mais que a janela útil (338 px): a faixa livre para as opções é **-39 px**. Ao rolar, o centro da área é o rodapé ("Total"); nenhum chip fica tocável. Passos: abrir o Copão no celular deitado, tentar rolar. Print: `deitado-300-5-toppings-nutella-ferrero.png`, `matriz-deitado-300.png`. Medida: `v1-medidas.js`.

**Alto**
- **A1. Celular pequeno (360x640): sobram só 112 px para as opções** (copo fixo de 300 px + rodapé 124). Dá para usar, mas cada rolagem mostra uma fileira de chips cortada. Em 390x844 sobram 200 px (24%). Sugestão: copo até ~35% e/ou rodapé menor no celular.
- **A2. Computador com altura baixa (1280x600): o rodapé cobre metade do copo.** O copo tem altura mínima de 480 px e o rodapé começa em 440 px: o fundo do copo some atrás do "Total". Print: `1280x600-vazio.png`. Passos: janela de 1280x600, abrir o Copão.

**Médio**
- **M1. Copo desenhado pequeno dentro do canvas.** A área é 45% (celular) / 492 px (PC), mas o desenho do copo vazio ocupa só 25% da altura da tela no celular e 277 px no PC; sobram ~110 px vazios acima (reserva para topping, mesmo sem topping). O pedido do Renan (copo grande) é atendido pela caixa, não pelo copo. Prints `recon-390.png` (`matriz-390-250.png`), `matriz-1366-300.png`.
- **M2. Bis e KitKat quase iguais.** `bis+brownie` e `brownie+kitkat` (e `bis+kitkat`) parecem o mesmo copo: varetas marrons com recheio claro. Cliente não distingue. `cat-r.png`.
- **M3. Botão "x" de fechar some depois de rolar** no celular (aparece só no topo; em 360/390 com opção marcada não há "x"). Só dá para fechar rolando de volta ou pelo gesto. Confirmar se já era assim antes do copo. `matriz-360-300.png`.

**Baixo**
- **B1. Foto para o Instagram:** composição com ~400 px vazios entre a logo e o copo e o copo baixo (2/3 inferiores). Ficaria melhor com o copo maior/centralizado. `V9-foto-copo.png`.
- **B2. Visual:** KitKat/Bis e Kinder Bueno (topping) parecem rolinhos de wafer, uva parece oliva verde alongada, morango parece semente de romã (fatias pequenas e uniformes). Ver julgamento abaixo.
- **B3. Mensagem do servidor repete o título do grupo:** `escolha pelo menos 2 em "Escolha o recheio"`. Soa estranho; melhor usar a chave ("recheio"). Idem no aviso do app (`Escolha pelo menos 2 em "Escolha o recheio" para continuar.`).
- **B4. `net::ERR_ABORTED` em `/api/menu`** aparece no log de requisições (1 na carga inicial; mais ao reabrir a página). Não é erro/404 (status não é registrado) e a tela carrega; parece o app cancelando a primeira busca. Vale ver se há duas buscas do cardápio.
- **B5. Ordem dos recheios é fixa** (campo `ordem` do mapa: brownie sempre embaixo), não a ordem de escolha. É decisão de projeto; só registrar. Brigadeiros seguem a ordem de escolha.
- **B6.** Um quadro de 42 ms com CPU 4x ao desmarcar (resto fluido).

## Julgamento visual (honesto)

Melhorou muito em relação a adesivos: as camadas são faixas cheias, o 2º brigadeiro despeja por cima com onda, Nutella/Ovomaltine escorrem, há reflexo e sombra no copo, e a animação de ~0,5 s é suave. O copo cheio no celular (`matriz-390-300.png`, estado 5) é bonito e dá vontade de postar.

O que ainda trai a origem de desenho:
- **Repetição:** frutas e recheios são "tapetes" repetidos: o brownie vira fileiras regulares de cubinhos iguais, o KitKat/Bis varetas todas do mesmo tamanho; morango e uva são pecinhas pequenas do mesmo desenho espalhadas (parece confete vermelho e verde).
- **Estilo ilustração vetorial**, não foto: bom e consistente, mas "fofo de app", não "foto de doce". O que faria virar Instagram de verdade é trocar `-pecas`/`-tapete` por fotos reais (o fluxo `copo-assets.js` está pronto).
- Ferrero e Oreo (topping) são os melhores itens; uva e Kinder Bueno os mais fracos.
- O copo é pequeno dentro da tela (M1) e a foto salva tem muito vazio (B1): isso pesa mais na impressão "instagramável" do que as texturas.
Veredito: instagramável o suficiente para o cardápio ("bonito e claro"), ainda não para foto de capa; os bloqueios reais são de layout (A0, A1, A2), não de arte.
