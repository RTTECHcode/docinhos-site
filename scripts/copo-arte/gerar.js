// Gera a arte ilustrada do copo v2 (WebP com transparência) em public/images/copo-v2/ (e a do Monte seu açaí em public/images/acai/).
//
// Uso: node scripts/copo-arte/gerar.js [filtro] [--folha caminho.png]
//   filtro   só gera os arquivos cujo nome contém o texto (ex.: "morango").
//   --folha  salva também um PNG com todas as artes lado a lado (para conferir).
//
// Precisa de playwright-core e de um Chrome/Edge instalado. Não vai para o deploy (fica em scripts/).
// O playwright-core é procurado em node_modules ou em %LOCALAPPDATA%/gigi-tools/node_modules (ferramentas locais).
'use strict';
const fs = require('fs');
const path = require('path');

function loadPlaywright() {
  const tries = ['playwright-core', path.join(process.env.LOCALAPPDATA || '', 'gigi-tools', 'node_modules', 'playwright-core')];
  for (const t of tries) { try { return require(t); } catch (_) { /* tenta o próximo */ } }
  throw new Error('playwright-core não encontrado (npm i -D playwright-core ou instale em %LOCALAPPDATA%/gigi-tools)');
}
function findBrowser() {
  const c = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  for (const p of c) if (fs.existsSync(p)) return p;
  throw new Error('Chrome/Edge não encontrado (defina CHROME_PATH)');
}

const LIMITE = 60 * 1024;
const IMAGES = path.join(__dirname, '..', '..', 'public', 'images');
const pastaDe = a => path.join(IMAGES, a.pasta || 'copo-v2'); // v9: o Monte seu açaí grava em images/acai

(async () => {
  const args = process.argv.slice(2);
  const fi = args.indexOf('--folha');
  const folha = fi >= 0 ? args[fi + 1] : null;
  const filtro = args.filter((a, i) => !a.startsWith('--') && (fi < 0 || i !== fi + 1))[0] || '';
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  const page = await browser.newPage();
  await page.setContent('<!doctype html><body style="margin:0;background:#fff"></body>');
  await page.addScriptTag({ content: fs.readFileSync(path.join(__dirname, 'desenho.js'), 'utf8') });
  const lista = await page.evaluate(() => window.COPO_ARTE.lista.map(a => ({ nome: a.nome, tipo: a.tipo, w: a.w, h: a.h, cols: a.cols, rows: a.rows, cell: a.cell, n: a.n, pasta: a.pasta })));
  const feitos = [];
  for (const a of lista) {
    if (filtro && !a.nome.includes(filtro)) continue;
    const res = await page.evaluate(async ({ nome, limite }) => {
      const c = window.COPO_ARTE.desenhar(nome);
      let q = 0.92, url;
      for (;;) {
        url = c.toDataURL('image/webp', q);
        const bytes = Math.floor((url.length - url.indexOf(',') - 1) * 3 / 4);
        if (bytes <= limite || q <= 0.4) return { url, q, bytes };
        q -= 0.06;
      }
    }, { nome: a.nome, limite: LIMITE });
    const buf = Buffer.from(res.url.split(',')[1], 'base64');
    fs.mkdirSync(pastaDe(a), { recursive: true });
    fs.writeFileSync(path.join(pastaDe(a), a.nome + '.webp'), buf);
    feitos.push(a);
    console.log(a.nome.padEnd(34), a.tipo.padEnd(7), (a.w + 'x' + a.h).padEnd(8), (buf.length / 1024).toFixed(1).padStart(5) + ' KB', 'q=' + res.q.toFixed(2));
  }
  if (folha) {
    const itens = feitos.map(a => ({ nome: a.nome, src: 'data:image/webp;base64,' + fs.readFileSync(path.join(pastaDe(a), a.nome + '.webp')).toString('base64') }));
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.setContent('<!doctype html><body style="margin:0;padding:8px;font:12px sans-serif;background:#ccc;display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start">' +
      itens.map(i => `<figure style="margin:0;background:repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/16px 16px"><img src="${i.src}" style="max-width:330px;max-height:330px;display:block"><figcaption>${i.nome}</figcaption></figure>`).join('') + '</body>');
    await page.waitForTimeout(300);
    await page.screenshot({ path: folha, fullPage: true });
    console.log('folha:', folha);
  }
  await browser.close();
  for (const OUT of [...new Set(feitos.map(pastaDe))]) {
    const total = fs.readdirSync(OUT).filter(f => f.endsWith('.webp')).reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0);
    console.log('total em', OUT, (total / 1024).toFixed(1), 'KB');
  }
})().catch(e => { console.error(e); process.exit(1); });
