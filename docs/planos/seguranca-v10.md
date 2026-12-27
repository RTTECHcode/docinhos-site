# Revisão de segurança v10 (26/12/2026)

Escopo: código inteiro do repositório (api/, netlify/, public/, netlify.toml), na branch `v10`. Revisão manual, sem teste de
invasão no site em produção.

## Corrigido nesta revisão

| # | Gravidade | Onde | O quê |
|---|---|---|---|
| 1 | Média-baixa | `api/_lib/customer.js` (lockMessage) | Recuperação de conta do cliente usa só a pergunta de segurança. A trava de ataque espalhado (vários IPs no mesmo telefone) olhava 1 h: ~10 palpites/h, ~240/dia por telefone. Algumas respostas são previsíveis (marca do 1º celular). Agora a janela é de 24 h na recuperação (10 erros/dia somando IPs). Login segue 1 h. |

## Conferido e OK

- Senhas, respostas e códigos só em hash scrypt; tempo igual com usuário inexistente; tokens de sessão só em SHA-256 no banco.
- Cookies HttpOnly + Secure + SameSite (Strict no painel, Lax na conta do cliente); CSRF por Origin/Host + JSON em todo POST com sessão.
- Painel: perfis (admin/staff) checados no roteador; ações de dinheiro, cupons, usuários, relatórios e WhatsApp só para admin.
- Anti força bruta no login e na recuperação (admin: resposta + código de uso único).
- SQL sempre parametrizado; nomes de tabela/coluna e ordenação só de listas fixas.
- Webhook do Mercado Pago: HMAC com janela de 5 min, fail-closed sem segredo em produção, e o pagamento é sempre relido na API
  do Mercado Pago (moeda BRL e valor exato conferidos).
- Acompanhamento do pedido: token de 256 bits (DG-#### não serve de chave), limite por IP, sem telefone nem endereço completo.
- Imagens: só JPEG/PNG/WebP/AVIF pelo conteúdo (sem SVG), `nosniff`.
- Front: CSP `script-src 'self'` (sem script inline), `frame-ancestors 'none'`, HSTS; textos do banco escapados (`esc`) ou via textContent.
- CSV de relatórios com proteção contra fórmula; nenhum segredo versionado; `npm audit`: 0 vulnerabilidades.
- Aviso do WhatsApp da Gigi (GREEN-API): token só vai para domínios do GREEN-API e nunca entra em log.

## Riscos aceitos / para decidir

- Recuperação do cliente só por pergunta de segurança (decisão O9). Mitigado pela trava acima e pelos pontos travados 48 h depois.
- O aviso do WhatsApp manda nome, telefone e endereço do cliente por um serviço não oficial (GREEN-API). Vale citar na política de privacidade.

## Iscas de segurança (honeytoken), pedido do Renan

No lugar do `senhas.txt` do Drive (que só avisa quem fuça a pasta do Muse), o site ganhou iscas próprias
(`api/_lib/honeypot.js`, `api/isca.js`, reescritas no `netlify.toml`):

- `/senhas.txt` mostra um usuário (`gigi.admin`) e uma senha FALSOS do painel. Não há link para ele em lugar nenhum.
  Login no painel com esse usuário vira **alerta vermelho** no painel (só admin, até tocar em "Entendi") e **push** nos
  aparelhos dos admins (no máximo 1 a cada 15 min). A resposta ao invasor é igual a uma senha errada comum. O nome
  `gigi.admin` não pode ser usado por um usuário de verdade.
- `/.env`, `/.git/*`, `/wp-login.php`, `/wp-admin`, `/backup.sql`, `/phpmyadmin`, `/admin.php` respondem 404 e só ficam
  na Atividade recente do painel (admin), sem push: robôs varrem esses endereços o tempo todo.
- Gravação limitada por IP (10 em 10 min) e geral (200 em 10 min). Erro de banco nunca derruba nada.
- Limite honesto: o alerta mostra quando e de qual IP, não quem foi. Sem migração de banco (usa `admin_audit` e `rate_hits`).
