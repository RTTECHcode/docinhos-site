# Relatório v5: ajustes da loja, copo ao vivo e WhatsApp no painel

Data: 18/11/2026. Branch: `v5-ajustes` (base `main` 3658e32). Orquestrador A0, agentes B1 a B5, cada um em worktree próprio em `/c/dev/wt/v5-bN`. Nada foi enviado ao GitHub, publicado ou rodado na produção.

Repositório oficial desde 17/11: `C:\dev\docinhos-site` (clone de https://github.com/RTTECHcode/docinhos-site). A cópia no OneDrive travou (arquivos só na nuvem) e não deve mais ser usada.

## 1. O que mudou

### Loja (B1, B2 e A0)
- **Instagram (V0):** link com rastreio (`?mdxt=...`, `?igsh=...`, `#...`) volta a mostrar o botão; o endereço vira só o perfil (`api/_lib/gifts.js`, `public/whatsapp.js`).
- **T1 Topo enxuto:** a faixa de confiança tem só duas pílulas: horário de hoje e prazo de entrega.
- **T2 Instagram:** botão logo abaixo do WhatsApp, com o texto visível também no celular.
- **T3 Horários:** tocar no selo da loja (aberta/fechada) ou na pílula de horário abre um popup com a semana inteira (começa na segunda, hoje em destaque, "Fechado" nos dias sem atendimento) e um botão para pedir ou agendar.
- **T4 "Volto logo":** novo texto quando a loja está fechada.
- **T5 Conta:** "Pedidos recentes" some para quem está logado.
- **F1-F4 Frete:** a loja não mostra mais a regra de frete; o carrinho não mostra prazo nem frete; o frete só aparece no checkout depois do endereço, em uma linha ("Frete R$ 6,00") no resumo Subtotal / Frete / Total; sumiu o aviso "sem custo" nos grupos. Fora da área: "Fora da área de entrega.".

### Copo ao vivo (B3)
- **C1-C11:** no "Monte seu copo", o desenho do copo aparece fixo no topo do modal e vai sendo montado conforme as escolhas: copo (tamanho em escala) > brigadeiros > recheio (brownie em quadradinhos) > fruta > complementos > topping escorrendo.
- **Etapas:** a ordem das etapas na tela segue a das camadas.
- **Artes:** 43 ilustrações SVG na paleta da loja, sem marca. A troca de arte é feita em `public/copo/copo-mapa.js` (casamento por palavra-chave).
- **Animação:** desmarcar tira a camada com animação. Quem pede menos movimento no aparelho vê sem animação.
- **Acessibilidade:** lista em texto "Seu copo: ..." para leitor de tela.
- **Falhas:** se o módulo falhar, o "Monte seu copo" funciona como antes.
- **Preço:** continua calculado só no servidor.
- **B-03 (fluidez):** pré-carga das artes em tempo ocioso, desenho no quadro seguinte ao clique, `contain` no bloco do copo. Ver seção 4.

### Painel (B4)
- **A1 Cupons e WhatsApp:** campanhas de promoção pelo WhatsApp.
  - **Modelos:** modelos de mensagem com variáveis.
  - **Público:** só clientes com consentimento de WhatsApp.
  - **Envio:** lista de envio com links `wa.me`, e cada envio é marcado como "enviado" no servidor.
  - **Retirado:** o antigo botão "Enviar no WhatsApp" de cada cupom saiu.
- **A2:** "Clube" ficou só em "Mais" (saiu de Ajustes).
- **B-01:** trocar de aba rápido não pinta mais a aba antiga por cima da nova.

## 2. Arquivos principais
- Loja:
  - `public/index.html`
  - `public/app.js`
  - `public/styles.css`
  - `public/whatsapp.js`
  - `public/experimental.html`
  - `public/experimental.js`
- API:
  - `api/_lib/gifts.js`
  - `api/_lib/shipping.js`
  - `api/_lib/whatsapp.js` (novo)
  - ações `wa_*` no admin
- Copo:
  - `public/copo/copo-ao-vivo.js`
  - `public/copo/copo-ao-vivo.css`
  - `public/copo/copo-mapa.js`
  - `public/images/copo/*.svg`
- Painel:
  - `public/admin/admin-whatsapp.js` (novo)
  - `public/admin/admin.js`
  - `public/admin/admin.css`
  - `public/admin/admin-settings.js`
- Banco: `scripts/migracoes/migrate-2026-11-17-v5-whatsapp.js`, que cria as tabelas `whatsapp_templates`, `whatsapp_campaigns` e `whatsapp_campaign_targets`.
- Testes:
  - `scripts/test-v5-copo.js`
  - `scripts/test-v5-whatsapp.js`
  - `scripts/test-v4-f5-pure.js` (asserts do Instagram)
  - `scripts/test-order-handler.js` (texto novo de fora da área)
- Docs:
  - `docs/planos/progresso.md` (seção v5)
  - `docs/planos/qa-v5.md`
  - este relatório

Total: 73 arquivos, cerca de 2.600 linhas adicionadas desde a main.

## 3. Testes
- Testes puros: `node scripts/run-tests.js --puro` passa (8/8) na `v5-ajustes` final.
- Suíte completa (B5, QA): 26/27. O `test-v3-backend` caiu por rede e passou na repetição.
- Teste do WhatsApp: `test-v5-whatsapp` 19/19.
- Teste do copo: `test-v5-copo` 16 ok.
- QA independente (B5, `docs/planos/qa-v5.md`):
  - Checklist T1-T5, F1-F4, C1-C11 e A1-A2: 20/20.
  - Navegador em 360 px, 390 px e desktop, como visitante e logado.
  - Console: 0 erros. CSP: 0 violações.

Como testar localmente:
```
cd C:\dev\docinhos-site
node scripts/run-tests.js --puro
node -r ./scripts/dev-env.js scripts/dev-server.js 3000
```
Depois abra http://localhost:3000 e confira:
- a faixa do topo;
- o popup de horários;
- o carrinho e o checkout;
- o "Copão da Felicidade - Monte do Seu Jeito".

Abra também http://localhost:3000/admin/ e confira "Cupons e WhatsApp" e "Mais > Clube".

## 4. Achados em aberto
- **B-03 (Baixo, parcial):** fluidez do copo com CPU 4x.
  - Antes: p95 de 48 a 49 ms e picos de até cerca de 1 s.
  - Depois (B3, 5 rodadas): p95 42 ms e máximo 85 ms.
  - Meta não atingida: p95 ≤ 20 ms.
  - Pelo trace, o resto é do app, não do copo: animações infinitas dos ícones de categoria (`.cat-ico.anim-*`) e o pulso do selo continuam rodando por trás do modal; há também transições de cor dos chips e o `body:has(...)`.
  - Mesmo sem o copo, a página já fica em p95 de 33 a 63 ms com CPU 4x.
  - Sugestão para a próxima rodada: pausar as animações com o modal aberto (`body.modal-open .cat-ico { animation-play-state: paused }`).
- **B-04 (Baixo, já existia na main):** o painel chama `me` antes do login e o navegador registra um 401 no console.
- **B-05 (observação):** listas do painel demoram de 1 a 2 s no dev por latência do banco.
- **B-02:** resolvido (modelos de teste apagados do banco de dev).

## 5. Passos para o Renan publicar (nesta ordem)
1. **Migração na produção** (antes do deploy, senão as telas de WhatsApp do painel dão erro):
   ```
   cd C:\dev\docinhos-site
   node --env-file=<caminho do .env de produção> scripts/migracoes/migrate-2026-11-17-v5-whatsapp.js
   ```
   O `.env` de produção está na cópia antiga do OneDrive. Use o caminho dele, ou copie o arquivo para `C:\dev\docinhos-site\.env`, que é ignorado pelo git.
2. **Juntar na main:**
   ```
   git -C C:\dev\docinhos-site checkout main
   git -C C:\dev\docinhos-site merge --no-ff v5-ajustes
   ```
3. **Enviar ao GitHub:** `git -C C:\dev\docinhos-site push origin main` (a Vercel publica sozinha a partir da main).
4. **Conferir na produção:**
   - a loja: topo, horários, checkout com frete em uma linha, copo ao vivo;
   - o painel: Cupons e WhatsApp, Mais > Clube.
5. **Instagram e consentimento:**
   - Se o botão do Instagram não aparecer, cadastre o link em Ajustes > Links do Google e do Instagram (o `instagram_url` de produção estava vazio).
   - O público das campanhas são só os clientes que marcaram consentimento de WhatsApp.

As branches `v5-ajustes` e `v5-b*` não estão no GitHub. Se quiser só um preview antes, rode `git push origin v5-ajustes`. O preview usa o banco de dev.
