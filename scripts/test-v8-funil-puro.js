// Teste puro (sem banco) da validação de eventos do funil (api/_lib/funnel.js).
const assert = require('node:assert/strict');
const { parseEvent, normUtm, BROWSER_EVENTS } = require('../api/_lib/funnel');
const S = 'a1b2c3d4e5f60718293a4b5c';
let n = 0;
const t = (nome, fn) => { fn(); n++; console.log('ok   -', nome); };

t('os 5 eventos do navegador são aceitos', () => {
  assert.deepEqual([...BROWSER_EVENTS].sort(), ['carrinho_adicionou', 'checkout_iniciou', 'copo_abriu', 'link_clicou', 'links_abriu', 'loja_abriu', 'pix_gerado']);
  for (const e of BROWSER_EVENTS) assert.equal(parseEvent({ e, s: S }).ok, true);
});
t('"pago" e nomes fora da lista são recusados (o pago só vem do servidor)', () => {
  for (const e of ['pago', 'x', '', 'LOJA_ABRIU', 'loja_abriu; drop table', undefined, 5]) assert.equal(parseEvent({ e, s: S }).error, 'bad_event');
});
t('utm fora da lista vira "outro"; lista fixa passa; ausente fica null', () => {
  assert.equal(parseEvent({ e: 'loja_abriu', s: S, u: 'tiktok' }).row.utm_source, 'outro');
  assert.equal(parseEvent({ e: 'loja_abriu', s: S, u: 'Instagram' }).row.utm_source, 'instagram');
  for (const u of ['instagram', 'whatsapp', 'google', 'ifood', 'panfleto', 'outro']) assert.equal(normUtm(u), u);
  assert.equal(parseEvent({ e: 'loja_abriu', s: S }).row.utm_source, null);
  assert.equal(parseEvent({ e: 'loja_abriu', s: S, u: '<script>' }).row.utm_source, 'outro');
});
t('sessão precisa ser hexadecimal de 16 a 32 caracteres', () => {
  for (const s of [undefined, '', 'curto', 'zzzzzzzzzzzzzzzzzz', 'a'.repeat(33), 'joao@email.com']) assert.equal(parseEvent({ e: 'loja_abriu', s }).error, 'bad_session');
});
t('contexto: só texto curto simples; telefone e e-mail são recusados', () => {
  assert.equal(parseEvent({ e: 'loja_abriu', s: S, c: 'copo' }).row.contexto, 'copo');
  for (const c of ['11 98788-2303', 'a@b.com', 'x'.repeat(41), 5, {}]) assert.equal(parseEvent({ e: 'loja_abriu', s: S, c }).error, 'bad_context');
});
t('campos extras (nome, telefone...) são descartados, nunca gravados', () => {
  const r = parseEvent({ e: 'loja_abriu', s: S, phone: '11999999999', name: 'Ana', email: 'a@b.c' });
  assert.deepEqual(Object.keys(r.row).sort(), ['contexto', 'evento', 'sessao', 'utm_source']);
});
t('corpo texto (sendBeacon) vira JSON; texto grande ou lixo é recusado', () => {
  assert.equal(parseEvent(JSON.stringify({ e: 'copo_abriu', s: S })).ok, true);
  assert.equal(parseEvent('x'.repeat(601)).error, 'too_large');
  assert.equal(parseEvent('não é json').error, 'bad_json');
  assert.equal(parseEvent(undefined).error, 'bad_body');
  assert.equal(parseEvent([1]).error, 'bad_body');
});
console.log(`${n} teste(s) passaram.`);
