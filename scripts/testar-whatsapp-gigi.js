// Manda uma mensagem de teste para o WhatsApp da Gigi pelo GREEN-API (confere GREENAPI_ID_INSTANCE, GREENAPI_TOKEN e,
// se usados, GREENAPI_URL e GIGI_WHATSAPP).
// Uso (PowerShell): $env:GREENAPI_ID_INSTANCE='<id>'; $env:GREENAPI_TOKEN='<token>'; $env:GREENAPI_URL='<apiUrl>'; node scripts/testar-whatsapp-gigi.js
const wa = require('../api/_lib/whatsapp-gigi');
if (!wa.enabled()) { console.error('Defina GREENAPI_ID_INSTANCE e GREENAPI_TOKEN (e GREENAPI_URL, se o console mostrar outro apiUrl).'); process.exit(1); }
wa.sendText('Teste do site Docinhos da Gigi: os pedidos pagos vão chegar aqui assim ✓').then(r => {
  console.log(r.ok ? 'OK: mensagem enviada. Confira o WhatsApp da Gigi.' : 'Falhou: ' + r.error);
  process.exitCode = r.ok ? 0 : 1;
});
