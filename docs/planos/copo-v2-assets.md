# Copo ao vivo v2: trocar a arte por fotos de verdade

O copo do "Monte seu copo" é desenhado em canvas a partir de imagens WebP em `public/images/copo-v2/`.
Hoje essas imagens são desenhos (gerados por `scripts/copo-arte/`). Dá para trocar qualquer uma delas por foto
de verdade, uma de cada vez, **sem mexer em código**: a foto vira uma imagem com o mesmo nome da antiga.

## Passo a passo

1. Tire a foto (veja "Como fotografar" abaixo).
2. Salve a foto em `assets-copo/` (na raiz do repositório) com o nome certo: `<nome>-<tipo>.jpg`.
   Para ver todos os nomes certos: `node scripts/copo-assets.js --lista`.
3. Rode `node scripts/copo-assets.js` (ou `--so morango` para processar só uma).
4. Abra o site local (`node -r ./scripts/dev-env.js scripts/dev-server.js`), monte um copo com o item e confira.
5. Gostou? Comite só o WebP novo em `public/images/copo-v2/`. As fotos de `assets-copo/` ficam fora do Git
   (são pesadas; estão no `.gitignore`). Guarde-as numa pasta do Drive se quiser refazer depois.

Precisa de: Node, `playwright-core` (o mesmo de `scripts/copo-arte/gerar.js`) e Chrome ou Edge instalado.
Nada disso vai para o deploy (o Netlify publica só `public/`).

## Os 4 tipos de foto (sufixo do nome)

| Sufixo | O que é | Como fotografar | O que o script faz |
| --- | --- | --- | --- |
| `-pecas` | Peças soltas que caem no copo e ficam no topo (morango, Oreo, Ferrero...) | 6 a 10 peças **separadas umas das outras** (sem encostar), em **fundo branco liso**, de cima, luz difusa | Tira o fundo, acha cada peça, monta a folha na grade do mapa (5x2 recheio/fruta, 4x2 topping). Se faltar peça, repete girada e espelhada |
| `-tapete` | A "massa" da camada de recheio ou fruta, vista pela parede do copo | Close de uma bandeja cheia do item, sem bordas nem fundo aparecendo | Recorte quadrado no centro e emenda invisível nas 4 bordas (a imagem se repete) |
| `-cima` | A superfície de cima: brigadeiro (`brigadeiro-*-cima`) ou calda (`calda-*-cima`) | De cima, bem perto, só a superfície | Igual ao tapete |
| `-lado` | Brigadeiro (`brigadeiro-*-lado`): a camada vista pela parede do copo | Close da camada de lado (pode ser pelo copo mesmo) | Igual ao tapete |
| `-lado` da calda (`calda-*-lado`) | A calda escorrendo pela parede | Calda escorrendo numa superfície **branca** (prato, papel), de frente | Tira o fundo branco, alinha em cima e emenda só na horizontal |

Fotos só para consulta (como o copo de verdade fica, para comparar) usam `-referencia`:
`morango-referencia.jpg`. O script ignora esses arquivos, eles nunca vão para o site.

Várias fotos para a mesma folha de peças: `morango-pecas-1.jpg`, `morango-pecas-2.jpg`. As peças se somam
(útil quando não cabem 10 peças separadas numa foto só).

Formatos aceitos: JPG, PNG e WebP. Foto do iPhone em HEIC: exporte como JPG antes.

## Como fotografar (o que mais importa)

- **Fundo branco liso** para `-pecas` e para a calda escorrendo: papel sulfite, cartolina ou prato branco. Sem textura, sem dobra.
- **Luz difusa** (perto de uma janela, sem sol direto). Sombra dura vira um contorno cinza em volta da peça.
- **Peças sem encostar** umas nas outras, nem na borda da foto. Peça encostada vira uma peça só; peça cortada na borda é descartada.
- Peça muito clara (banana, Ninho) num fundo branco é difícil de separar: use um fundo um pouco mais escuro
  e uniforme (cinza claro também funciona: o script mede a cor do fundo pelas bordas da foto).
- Celular na vertical ou horizontal tanto faz. Resolução do celular é mais do que suficiente (o script reduz).

## O que sai

- Mesmo nome e mesmo tamanho em pixels da imagem atual (se ela não existir, o tamanho padrão do tipo):
  texturas 384x384, escorrido da calda 512x256, folha de peças 640x256 (recheio/fruta) ou 768x384 (topping).
- WebP com no máximo 60 KB (o script baixa a qualidade até caber). O teste `scripts/test-copo-v2.js` confere isso.
- O script avisa quando o nome da foto não existe no mapa (erro de digitação) e não grava nada para ela.

## Ajustes que ficam no mapa, não na foto

`public/copo/copo-assets-map.js` é o único lugar com nomes de arquivo e medidas. Se a peça nova ficar grande ou
pequena demais no copo, ajuste `tam` do item no mapa (unidades do palco: a boca do copo de 500 ml tem 360).
`cor` e `brilho` são as cores de reserva (usadas enquanto a imagem carrega e na sombra): ajuste para combinar
com a foto. Item novo no cardápio: acrescente no mapa (nome, `chaves` que aparecem no nome do item no banco,
arquivos) e rode `--lista` para ver os nomes de foto que ele passa a esperar.

## Opções do script

```
node scripts/copo-assets.js [--entrada assets-copo] [--saida public/images/copo-v2] [--so texto] [--lista]
```

- `--entrada`: pasta das fotos (padrão `assets-copo/`).
- `--saida`: pasta das imagens prontas (padrão `public/images/copo-v2/`). Use outra pasta para testar sem sobrescrever.
- `--so`: só as fotos cujo nome contém o texto.
- `--lista`: mostra os nomes que o mapa espera e quais já têm foto; não processa nada.

## Teste feito (K2, V11)

Fotos de exemplo geradas (peças espalhadas e giradas em fundo branco com degradê, sombra e ruído de câmera; textura
retangular com vinheta; calda escorrendo em PNG) e processadas para uma pasta temporária: 4 imagens ok
(morango-pecas 7 peças achadas, topping-ferrero-pecas 6 peças, brownie-tapete, calda-nutella-lado), `-referencia`
ignorada, nome desconhecido avisado. A Ferrero trocada apareceu no copo do modal sem mudar código.
