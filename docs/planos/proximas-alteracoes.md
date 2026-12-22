# Próximas alterações do site

Anotações pedidas pelo Renan em 22/12/2026, para a próxima rodada. Nada disto foi feito ainda.

## 1. Abertura com o logo antes do cardápio

Ao abrir a loja (`/`), antes de mostrar o cardápio, aparece o logo da loja com uma animação e a frase principal do site.

- Curta: no máximo 1,5 s, e some sozinha. Um toque pula a abertura. Ela não pode atrasar quem já sabe o que quer.
- Só na primeira visita da sessão (guardar em `sessionStorage`). Quem volta do checkout ou do Monte seu copo não vê de novo.
- Com "reduzir movimento" ligado: sem animação, ou só um esmaecimento curto.
- O cardápio carrega por baixo enquanto a abertura roda, para a abertura não somar tempo de espera.
- Frase: usar o título principal que já está no topo do `public/index.html`, para não ter duas frases diferentes.
- Conferir: a abertura não pode esconder o selo de loja aberta ou fechada, nem atrapalhar o `funil.js` (`loja_abriu`).

## 2. Horário de retirada separado do horário da loja

Hoje a retirada usa o mesmo horário da loja (`store_hours`, em `api/_lib/store-hours.js`) e as mesmas janelas de agendamento de 30 minutos (`api/_lib/scheduling.js`, modo `pickup`). A ideia é poder definir no painel um horário só para retirada, por exemplo das 14h às 21h.

- Painel: uma grade semanal de retirada na aba de horários, igual à grade da loja. Vazia = usa o horário da loja.
- API: `GET /api/store?a=slots&mode=pickup` passa a usar essa grade. `api/order.js` confere de novo no servidor e recusa retirada fora do horário.
- Site: na escolha de retirada, mostrar o horário de retirada e só oferecer janelas dentro dele.
- `/links`: o bloco "Retirada e horário" passa a mostrar o horário de retirada, quando houver um.
- Migração aditiva (tabela nova, sem mexer em `store_hours`) e testes em `scripts/`.
