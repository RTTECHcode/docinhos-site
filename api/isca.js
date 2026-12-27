'use strict';
// Endereços-isca (v10, api/_lib/honeypot.js). O netlify.toml reescreve /senhas.txt, /.env, /wp-login.php... para cá com ?p=.
// /senhas.txt mostra credenciais FALSAS; os outros respondem 404 como um site normal. Todo acesso vai para a auditoria do painel.
const honeypot = require('./_lib/honeypot');
const { clientIp } = require('./_lib/auth');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  const url = new URL(req.url || '/', 'http://localhost');
  const fromQuery = String(url.searchParams.get('p') || '').slice(0, 20);
  const key = Object.prototype.hasOwnProperty.call(honeypot.BAIT_PATHS, fromQuery) ? fromQuery : honeypot.keyForPath(req.originalPath);
  try {
    await honeypot.recordHit(require('./_lib/db'), { key, ip: clientIp(req), ua: req.headers && req.headers['user-agent'] });
  } catch (e) { console.error('Isca:', e.message); }
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  if (key === 'senhas' && req.method === 'GET') { res.statusCode = 200; return res.end(honeypot.baitFile()); }
  res.statusCode = 404;
  return res.end('Not Found');
};
