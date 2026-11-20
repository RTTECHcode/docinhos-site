# Relatório — Copo ao vivo v2

Branch: `copo-v2` (criada da `v5-ajustes`). Tudo local: sem push, sem deploy, sem produção.
Agentes: C1 (motor e arte), C2 (regras de quantidade), C3 (QA), C4 (protótipo Rive, só comparação).

## O que mudou

- O copo agora é desenhado em `<canvas>` 2D (`public/copo/copo-v2.js`), não mais com SVGs soltos.
  - Vidro transparente com brilho, sombra suave e três tamanhos visíveis (250, 300 e 500 ml).
  - Cada camada é uma faixa que preenche a largura inteira, com borda superior ondulada.
  - Ordem: brigadeiro(s), recheio(s), fruta(s), topping(s).
  - Frutas misturadas na mesma faixa.
  - Toppings no topo. Nutella e Creme de Ovomaltine escorrem.
  - Cada adição cai e se acomoda (cerca de 500 ms). Com `prefers-reduced-motion` a camada só aparece.
- Integração no modal "Monte seu copo" (`public/copo/copo-modal.js`, `app.js`, `styles.css`, `index.html`).
  - Celular em pé: copo fixo no topo, 38% da altura.
  - Celular deitado e PC (900 px ou mais): duas colunas, copo à esquerda, rodapé só na coluna das opções.
  - Nenhum texto ao lado do copo.
  - Nome das opções abaixo da foto.
  - Descrição `sr-only` do copo, e o modal volta ao funcionamento antigo se o canvas falhar.
  - Botão "Salvar foto do meu copo": PNG 1080x1350 com logo e @docinhosdagigioz.
- Regras de quantidade: brigadeiros 1-2, recheios 2-2, frutas 0-2, toppings 0-2.
  - Textos das etapas: "Escolha 1 ou 2", "Escolha 2", "Até 2, opcional".
  - Bloqueio ao atingir o máximo. "Adicionar" fica com `aria-disabled` até cumprir os mínimos (o clique mostra o que falta).
  - Servidor recusa pedido fora das regras (`api/order.js`). O mínimo exigido é `min(mínimo, opções disponíveis)`, para que pausar opções não deixe o produto impossível de comprar.
- Mapa único de imagens (`public/copo/copo-assets-map.js`) e script para fotos reais (`scripts/copo-assets.js`).

## O que saiu (V10)

`public/copo/copo-ao-vivo.js` e `.css`, `public/copo/copo-mapa.js`, `public/copo-preview.*`, os 43 SVGs de `public/images/copo/`, o protótipo do K1 (`copo-v2-proto.*`, no histórico em `b212568`) e `scripts/test-v5-copo.js` (trocado por `scripts/test-copo-v2.js`).

## Arquivos principais

- Novos: `public/copo/copo-v2.js`, `copo-modal.js`, `copo-assets-map.js`; `public/images/copo-v2/*.webp` (34); `scripts/copo-assets.js`; `scripts/copo-arte/{desenho,gerar}.js`; `scripts/test-copo-v2.js`; `docs/planos/copo-v2-assets.md`; `assets-copo/.gitkeep`.
- Alterados: `public/app.js`, `public/index.html`, `public/styles.css`, `api/order.js`, `scripts/catalog.js`, `scripts/test-order-pricing.js`, `scripts/run-tests.js`.
- QA: `docs/planos/qa-copo-v2.md`, `docs/planos/qa-copo-v2-prints/`, `scripts/qa-copo-v2/`.

## Medições

- JS do copo: 65 KB (20,7 KB gzip). Imagens: 34 WebP, 628 KB no total, nenhum acima de 60 KB, baixadas só ao abrir o modal.
- CPU 4x, celular 390 px: quadro médio 13-17 ms, p95 18-42 ms. Há picos isolados de 55-290 ms em toques, que não foram eliminados (ver pendências).
- Altura do copo desenhado: 481 px em 1366x768 (pedido: no mínimo 480), 198-261 px nos celulares em pé.

## Testes

- `npm run test:puro`: 8/8. `test-copo-v2`: 11 verificações. `test-order-pricing`: 43.
- Suíte completa com banco dev (rodada pelo C2, antes das últimas correções de layout): 25/25.
- QA do C3 (`qa-copo-v2.md`): V1-V11 com 9 OK e 2 PARCIAL, Q1-Q5 OK, 8 pedidos fora das regras recusados. Os parciais e os achados Crítico, Alto e Médio (A0, A1, A2, M1, M2, M3) foram corrigidos pelo C1 depois. A re-verificação foi feita pelo próprio C1 e por mim em dois prints (celular 390x844 e PC 1366x768); o C3 não refez o QA completo.

## Rive (C4, comparação)

Não foi escolhido. Branch `copo-v2-rive` (commit `1229963`). O `.riv` só sai com `rive --publish`, que exige login. Runtime cerca de 1,38 MB transferido, plano Free com marca d'água e 50 publicações por mês, e a CSP de produção precisaria liberar wasm. Fica para o futuro.

## Pendências e riscos

- A arte ainda é ilustrada (vetorial). Serve para o cardápio, mas o C3 avaliou que ainda não é foto de capa. Com fotos reais, rode `scripts/copo-assets.js` (ver `copo-v2-assets.md`).
- Picos isolados de tempo de quadro em CPU 4x (55-290 ms), de causa não isolada.
- Bis e KitKat foram diferenciados, mas só o C1 conferiu.
- A linha "Total" some no celular, porque o botão já mostra o valor.
- No celular deitado, o "x" sticky pode cobrir a etiqueta de contagem do grupo (cosmético).
- Morango, Kinder Bueno e Brigadeiro de Kinder estão pausados no banco dev. Confira na produção.
- Os commits do C1 e do C4 saíram com o trailer "Claude Opus 5.5".

## Como usar o `scripts/copo-assets.js` com as fotos

1. Coloque as fotos em `assets-copo/` (JPG, fundo branco, luz difusa, sem sombra dura), com os nomes do guia: `brigadeiro-<sabor>-cima|lado`, `<fruta|recheio>-tapete|pecas`, `calda-<sabor>-cima|lado`, `topping-<nome>-pecas`. Fotos `-referencia` são ignoradas.
2. `node scripts/copo-assets.js --lista` mostra os nomes esperados.
3. `node scripts/copo-assets.js` processa tudo. `--so <nome>` processa uma foto.
4. Os WebP saem em `public/images/copo-v2/` com os mesmos nomes (até 60 KB, 2x) e substituem a versão ilustrada. Nenhum código muda.
5. Confira no modal e comite só os WebP. `assets-copo/` fica fora do Git.

Detalhes: `docs/planos/copo-v2-assets.md`.

## Passos para você publicar

Nada foi publicado. Ordem sugerida:

1. **Revisar localmente:** `npm start`, abrir `http://localhost:3000` (ou `http://<IP do PC>:3000` no celular, na mesma rede) e testar o "Monte seu copo".
2. **Painel de produção** (as regras e a descrição não exigem deploy):
   - Produtos, "Copão da Felicidade - Monte seu copo" (o nome tem espaço duplo; procure por parte do nome).
   - Editar cada grupo (Mínimo/Máximo): "Escolha o brigadeiro" 1/2; "Escolha sua fruta" 0/2; "Escolha o recheio" 2/2; "Escolha o topping" 0/2.
   - Descrição do produto: "Monte do seu jeito: escolha o tamanho, 1 ou 2 brigadeiros, 2 recheios e, se quiser, até 2 frutas e até 2 toppings."
   - Confirmar que os nomes e ids dos grupos batem com o dev (a produção não foi consultada).
3. **Banco:** confirmar que o Brigadeiro de Maracujá (migração `migrate-2026-11-18-v5-brigadeiro-maracuja.js`, da V5) já foi rodado na produção, e que as opções que você quer vender não estão pausadas.
4. **Código:** merge da `copo-v2` na `v5-ajustes` (ou na `main`), push e deploy. O ajuste do servidor em `api/order.js` só vale depois do deploy.
5. **Depois do deploy:** abrir o produto no celular, montar um copo, adicionar ao carrinho e testar "Salvar foto do meu copo".
