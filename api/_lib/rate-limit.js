// Limite de consultas por IP guardado no banco (tabela rate_hits, scripts/migracoes/migrate-2026-11-10-rate-limits.js).
// Antes ficava num Map em memória: no serverless cada instância tem a própria memória, então o limite valia por instância
// e quem caísse em instâncias diferentes passava do teto.
// Contagem por minuto: uma linha por (escopo, IP, minuto) com o total de chamadas daquele minuto. Sob ataque a tabela
// não cresce por chamada, só por minuto. A janela soma o minuto atual e os `windowMinutes` minutos anteriores
// completos, ou seja, cobre entre 10 e 11 minutos para uma janela de 10: nunca é mais frouxa que a janela exata.
// Toda chamada conta, até as já barradas (quem insiste continua barrado), como no Map antigo.
// De vez em quando (2% das chamadas) apaga linhas com mais de 1 dia, sem cron.

const SCOPES = new Set(['order_status', 'shipping_quote', 'payment_check', 'cep_lookup', 'cep_lookup_global', 'points_preview', 'coupon_check', 'schedule_slots',
  'retry_payment', 'retry_payment_order', 'webhook_unauthorized', 'webhook_unauthorized_global', 'funnel_event',
  'honeypot_hit', 'honeypot_hit_global', 'honeypot_push']);
// honeypot_*: iscas de segurança (v10, _lib/honeypot.js): gravação de acesso por IP e geral, e no máximo 1 push de alerta por janela.
// funnel_event: eventos anônimos do funil (POST /api/store?a=evento) por IP, v8 R7.
// webhook_unauthorized: gravação de aviso recusado (401) do webhook por IP; _global: o mesmo somando todos (ip = 'global'), F5-S-01.
// retry_payment: novo pagamento do mesmo pedido por IP; retry_payment_order: o mesmo, por pedido (ip = "order:<id>"), F3.
// payment_check: conferência de pagamento (A1); cep_lookup: consulta de CEP por IP (GET /api/store?a=cep), v3 D3;
// coupon_check: validação de cupom por IP (v4 N6, contra adivinhação de código);
// cep_lookup_global: teto de chamadas ao ViaCEP somando todos os IPs (ip = 'global'); points_preview: prévia de pontos por IP (D4)

/**
 * Registra esta chamada e diz se o IP passou do limite (a chamada atual entra na conta).
 * @returns {Promise<boolean>} true quando o total na janela passa de `max`.
 */
async function hitExceeded(sql, scope, ip, { windowMinutes, max }) {
  if (!SCOPES.has(scope)) throw new Error('Escopo de limite desconhecido: ' + scope);
  const key = String(ip || 'unknown').slice(0, 64);
  // O select de fora não enxerga a linha gravada pelo "with" (mesmo instantâneo): soma os minutos anteriores e
  // acrescenta o total já atualizado do minuto atual.
  const [{ n }] = await sql.query(
    `with up as (
       insert into rate_hits (scope, ip, minute, n) values ($1, $2, date_trunc('minute', now()), 1)
       on conflict (scope, ip, minute) do update set n = rate_hits.n + 1
       returning n)
     select coalesce((select sum(n) from rate_hits
                       where scope = $1 and ip = $2
                         and minute >= date_trunc('minute', now()) - make_interval(mins => $3::int)
                         and minute < date_trunc('minute', now())), 0)::int + (select n from up)::int as n`,
    [scope, key, windowMinutes]);
  if (Math.random() < 0.02) await sql.query(`delete from rate_hits where minute < now() - interval '1 day'`);
  return n > max;
}

module.exports = { hitExceeded, SCOPES };
