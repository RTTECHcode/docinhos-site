// Testes sem banco do aviso de Pix pendente (U-01, v6): decisão pura, ligação no HTML e ausência de dados sensíveis.
// node scripts/test-v6-pix-aviso.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('  ok  ', name); }
  catch (e) { fail++; console.log('  FALHA', name, '\n       ', e && e.message); }
}
const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

(async () => {
  const { pixAvisoEstado } = require('../public/pix-aviso.js');
  const now = Date.parse('2026-11-26T12:00:00Z');
  const base = { token: 'abc', status: 'awaiting_payment', payment_choice: 'pix', pix_expires_at: '2026-11-26T12:20:00Z' };

  await t('Pix pendente dentro do prazo mostra o aviso', () => {
    assert.equal(pixAvisoEstado(base, now), 'mostrar');
  });
  await t('mostra mesmo depois de a cliente ter fechado a tela (pix_dismissed)', () => {
    assert.equal(pixAvisoEstado({ ...base, pix_dismissed: true }, now), 'mostrar');
  });
  await t('prazo vencido (ou exatamente agora) devolve "vencido"', () => {
    assert.equal(pixAvisoEstado({ ...base, pix_expires_at: '2026-11-26T11:59:59Z' }, now), 'vencido');
    assert.equal(pixAvisoEstado({ ...base, pix_expires_at: '2026-11-26T12:00:00Z' }, now), 'vencido');
  });
  await t('pago, encerrado, cartão, sem token, sem validade ou sem pedido: nenhum aviso', () => {
    assert.equal(pixAvisoEstado({ ...base, status: 'approved' }, now), 'nenhum');
    assert.equal(pixAvisoEstado({ ...base, status: 'ended' }, now), 'nenhum');
    assert.equal(pixAvisoEstado({ ...base, payment_choice: 'card' }, now), 'nenhum');
    assert.equal(pixAvisoEstado({ ...base, token: '' }, now), 'nenhum');
    assert.equal(pixAvisoEstado({ ...base, pix_expires_at: 'lixo' }, now), 'nenhum');
    assert.equal(pixAvisoEstado({ ...base, pix_expires_at: undefined }, now), 'nenhum');
    assert.equal(pixAvisoEstado(null, now), 'nenhum');
    assert.equal(pixAvisoEstado('x', now), 'nenhum');
  });
  await t('index.html tem o aviso, o botão e o script sem JS inline', () => {
    const html = read('public/index.html');
    assert.match(html, /id="pix-aviso"[^>]*hidden/);
    assert.match(html, /id="pix-aviso-btn"/);
    assert.match(html, /<script src="\/pix-aviso\.js" defer><\/script>/);
    assert.match(html, /Você tem um Pix aguardando pagamento/);
    assert.doesNotMatch(html.match(/<div id="pix-aviso"[\s\S]*?<\/div>/)[0], /\son\w+=|<script/);
  });
  await t('app.js: o botão reabre via /api/order-status e nada de código Pix vai para o localStorage', () => {
    const js = read('public/app.js');
    assert.match(js, /resumePix\(true\)/);
    const bloco = js.slice(js.indexOf('async function resumePix'), js.indexOf('async function resumePix') + 2500);
    assert.match(bloco, /\/api\/order-status\?t=/);
    for (const m of js.matchAll(/writeStore\(LAST_ORDER_KEY,[^;]*;/g)) assert.doesNotMatch(m[0], /qr_code|qr_base64|card|cvv|number/i);
  });

  console.log(`\n${pass} ok, ${fail} falha(s)`);
  process.exit(fail ? 1 : 0);
})();
