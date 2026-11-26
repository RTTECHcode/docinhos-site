/* U-01 (v6): decide se a loja mostra o aviso "Você tem um Pix aguardando pagamento".
   Só lê o que o aparelho guarda do último pedido (status, forma de pagamento e validade); nunca guarda código Pix, cartão ou segredo.
   Função pura: usada pelo app.js (navegador) e pelo teste (Node). */
(function (root) {
  'use strict';
  // 'mostrar' = Pix pendente e dentro do prazo; 'vencido' = prazo passou (limpa o aviso); 'nenhum' = não há Pix a recuperar.
  function pixAvisoEstado(last, now) {
    if (!last || typeof last !== 'object') return 'nenhum';
    if (last.status !== 'awaiting_payment' || last.payment_choice !== 'pix') return 'nenhum';
    if (typeof last.token !== 'string' || !last.token) return 'nenhum';
    const fim = Date.parse(last.pix_expires_at);
    if (isNaN(fim)) return 'nenhum';
    return fim > now ? 'mostrar' : 'vencido';
  }
  const api = { pixAvisoEstado };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DGPixAviso = api;
})(typeof window !== 'undefined' ? window : globalThis);
