# v7-arte: pedidos do Renan (26/11/2026)

Lista única do que a função v7-arte precisa entregar. Vale por cima das mensagens anteriores quando houver conflito.

## Recheio e frutas: pedaços em vez de fundo
- As faixas de recheio e fruta passam a ser **preenchidas por pedaços**, não por uma textura de fundo (`tapete`).
- Os pedaços **não ficam alinhados**: tamanhos, rotações e posições variados, sobrepostos, com cara de copo montado à mão.
- Hoje o brownie está alinhadinho demais (vários pedaços do mesmo tamanho) e há poucos pedaços de Oreo. Varie o tamanho do brownie e aumente bastante a quantidade de pedaços de Oreo.
- Continua valendo: não pode ter duas versões do mesmo ingrediente (fundo e peças diferentes). Se precisar de fundo atrás dos pedaços para não vazar, use uma cor neutra ou o creme do brigadeiro, nunca outra arte do mesmo ingrediente.
- Uva sempre cortada ao meio, nunca inteira.

## Dois andares
- A montagem real é sempre: brigadeiros, complementos (recheio), frutas, de novo brigadeiros, complementos e frutas, e por fim o topping.
- Hoje o motor monta um "andar" só. Ele precisa montar **dois andares** com as mesmas escolhas, na ordem acima, cada andar ocupando cerca de metade da altura útil.
- As transições e animações entre as etapas não devem mudar de comportamento, só se adaptar às faixas repetidas. O Renan ainda vai testá-las ao vivo.

## Bug da calda
- Ao adicionar uma calda (Nutella ou Ovomaltine), aparece uma **linha branca cortando o recheio**, como se fosse a borda do copo por cima. Achar a causa (provavelmente o contorno/brilho da boca ou da superfície desenhado no nível errado quando há calda) e corrigir.

## Toppings
- **Brownie:** um cubo único, um pouco maior, meio na diagonal, no centro.
- **Oreo (biscoito):** um só, em pé, espetado no centro.
- **Ferrero Rocher:** um só, no centro.
- **Kinder Bueno:** a barra quebrada ao meio, deitada e meio inclinada.
- **Tubes (morango e avelã):** se o tubes for o único topping, ficam os 4 como hoje. Se houver outro topping junto, vai 1 tubes quebrado ao meio, enfiado no centro da Nutella. A regra deve ficar num campo do mapa, fácil de trocar.
- **Vários toppings:** cada um mantém a própria quantidade, sem sobreposição feia.
- **Arte:** só o ingrediente, sem embalagem, logotipo ou marca. Referências em `C:\Users\menez\Downloads\toppings-ref-20261126\` (só como imagem).

## Regras gerais
- Arte desenhada (ilustração), não foto recortada.
- WebP de até 60 KB.
- Não mexer em preço, API ou `api/order.js`.
- Sem push e sem deploy.
- Prints de antes e depois em `%LOCALAPPDATA%\gigi-tools\v7\`, servidor de teste na porta 3083.
