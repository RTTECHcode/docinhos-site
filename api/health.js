// GET /api/health (público, para o monitor externo: UptimeRobot ou Better Stack). v4 O-01.
// Responde só { ok }: 200 se todas as verificações passam, 503 se alguma falha. As verificações são banco,
// MERCADOPAGO_ACCESS_TOKEN e MERCADOPAGO_WEBHOOK_SECRET presentes (nunca o valor) e webhook sem alerta: menos de
// 3 avisos recusados (401) nas últimas 24 h depois do último aceito (F5-S-01).
// v10: a lista de verificações deixou de ser pública. Ela e os detalhes (hora do último aviso aceito, quantidade
// de 401) ficam só no painel: GET /api/admin?a=health_detail (só admin).
const { healthChecks } = require('./_lib/monitor');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).json({ error: 'Método não permitido' });
  const r = await healthChecks(() => require('./_lib/db'));
  return res.status(r.ok ? 200 : 503).json({ ok: r.ok });
};
