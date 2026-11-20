// Utilitarios dos scripts de QA do copo v2 (C3). Playwright vem de %LOCALAPPDATA%\gigi-tools\node_modules.
const path = require('node:path'), fs = require('node:fs');
const TOOLS = path.join(process.env.LOCALAPPDATA, 'gigi-tools');
const { chromium } = require(path.join(TOOLS, 'node_modules', 'playwright-core'));
const OUT = path.join(TOOLS, 'copo-v2', 'c3');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.QA_BASE || 'http://localhost:3111';
const VIEWS = {
  '360': { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  '390': { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  'deitado': { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  '1366': { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 }
};
async function launch(opts) {
  return chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, ...(opts || {}) });
}
async function novaPagina(browser, view, extra) {
  const ctx = await browser.newContext({ ...VIEWS[view], locale: 'pt-BR', ...(extra || {}) });
  const page = await ctx.newPage();
  const log = { console: [], falhas: [], http404: [] };
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) log.console.push(m.type() + ': ' + m.text().slice(0, 200)); });
  page.on('pageerror', e => log.console.push('pageerror: ' + String(e.message).slice(0, 200)));
  page.on('requestfailed', r => log.falhas.push(r.url() + ' ' + (r.failure() && r.failure().errorText)));
  page.on('response', r => { if (r.status() >= 400) log.http404.push(r.status() + ' ' + r.url()); });
  return { ctx, page, log };
}
async function abrirCopo(page, pid) {
  await page.goto(BASE + '/', { waitUntil: 'load' });
  await page.waitForSelector('.card[data-pid="' + (pid || 69) + '"]', { timeout: 15000 });
  await page.evaluate(id => document.querySelector('.card[data-pid="' + id + '"]').scrollIntoView(), pid || 69);
  await page.click('.card[data-pid="' + (pid || 69) + '"]');
  await page.waitForSelector('#product-modal.is-open canvas.cp-canvas', { timeout: 8000 });
  await page.waitForTimeout(1200);
}
// opt(id): clica no chip da opcao (id do complemento). Rola ate ele dentro do modal.
async function opt(page, id) {
  const l = page.locator('[data-opt="' + id + '"]');
  await l.evaluate(e => e.closest('label').scrollIntoView({ block: 'center' }));
  await l.evaluate(e => e.closest('label').click());
}
async function tamanho(page, id) { await page.evaluate(i => document.querySelector('[data-size="' + i + '"]').click(), id); }
async function espera(page, ms) { await page.waitForTimeout(ms || 1100); }
async function shot(page, nome) { const f = path.join(OUT, nome + '.png'); await page.screenshot({ path: f }); return f; }
module.exports = { chromium, launch, novaPagina, abrirCopo, opt, tamanho, espera, shot, OUT, BASE, VIEWS };
