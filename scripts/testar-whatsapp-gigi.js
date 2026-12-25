// Manda uma mensagem de teste para o WhatsApp da Gigi pelo CallMeBot (confere CALLMEBOT_PHONE e CALLMEBOT_APIKEY).
// Uso (PowerShell): $env:CALLMEBOT_PHONE='5511987882303'; $env:CALLMEBOT_APIKEY='<chave>'; node scripts/testar-whatsapp-gigi.js
const wa = require('../api/_lib/whatsapp-gigi');
if (!wa.enabled()) { console.error('Defina CALLMEBOT_PHONE (só dígitos, com 55) e CALLMEBOT_APIKEY.'); process.exit(1); }
wa.sendText('Teste do site Docinhos da Gigi: os pedidos pagos vão chegar aqui assim ✓').then(r => {
  console.log(r.ok ? 'OK: mensagem enviada. Confira o WhatsApp.' : 'Falhou: ' + r.error);
  process.exitCode = r.ok ? 0 : 1;
});
