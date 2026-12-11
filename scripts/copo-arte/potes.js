// Gera os potinhos da bancada do "Monte seu copo" (public/images/copo-v2/pote-<camada>-<id>.webp) a partir das MESMAS
// artes do copo (mapa public/copo/copo-assets-map.js). Mudou uma arte: rode gerar.js e depois este script.
// v9: também os do "Monte seu açaí" (mapa public/acai/acai-assets-map.js; só os de public/images/acai/: frutas, Nutella e
// creme de Ovomaltine usam os potinhos do copo).
//
// Uso: node scripts/copo-arte/potes.js [filtro] [--folha caminho.png]
// Precisa de playwright-core e Chrome/Edge (como o gerar.js). Não vai para o deploy.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const MAPA = require(path.join(ROOT, 'public', 'copo', 'copo-assets-map.js')).COPO_V2_ASSETS;
const ACAI = require(path.join(ROOT, 'public', 'acai', 'acai-assets-map.js')).ACAI_ASSETS;
const MAPAS = [{ mapa: MAPA, gera: () => true }, { mapa: ACAI, gera: f => f.startsWith('acai/') }];

function achar(lista, erro) { for (const t of lista) { try { return require(t); } catch (_) { /* próximo */ } } throw new Error(erro); }
const { chromium } = achar(['playwright-core', path.join(process.env.LOCALAPPDATA || '', 'gigi-tools', 'node_modules', 'playwright-core')], 'playwright-core não encontrado');
const navegador = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && fs.existsSync(p));

// Arrumação das peças dos toppings no pote: [x, y, tamanho da célula, giro, célula]; centro da boca = 0,0
const TOPO = {
  ferrero: [[-34, -8, 92, 0, 0], [34, -8, 92, 0, 1], [0, 2, 98, 0, 2]],
  oreo: [[-34, -10, 78, -0.3, 0], [34, -10, 78, 0.3, 1], [0, -4, 84, 0, 2]],
  brownie: [[-32, -8, 96, 0.1, 0], [34, -8, 96, 0.2, 1], [0, 2, 100, 0.2, 2]],
  kinderBueno: [[-6, -14, 128, -0.2, 0], [6, 0, 132, -0.1, 1]],
  tubesMorango: [[-20, -13, 92, -1, 0], [20, -13, 92, -0.45, 1]],
  redondinhoTradicional: [[-36, -8, 92, 0, 0], [36, -8, 92, 0, 1], [0, 0, 96, 0, 2]]
};
TOPO.tubesAvela = TOPO.tubesMorango; TOPO.redondinhoNinho = TOPO.redondinhoTradicional;

// Roda na página. W x H = 2x o tamanho maior na tela.
async function desenhar({ id, camada, d, imgs, topo }) {
  const W = 184, H = 160, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), im = {};
  for (const k in imgs) { im[k] = new Image(); im[k].src = imgs[k]; await im[k].decode(); }
  let sem = 7; for (const ch of camada + id) sem = (sem * 31 + ch.charCodeAt(0)) >>> 0;
  const r = () => { sem = (sem + 0x6D2B79F5) >>> 0; let t = Math.imul(sem ^ (sem >>> 15), 1 | sem); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const cx = W / 2, yb = 58, rx = 84, ry = 20, fundo = 148, rf = 62, rfy = 9; // boca (yb) e fundo
  const corpo = () => { x.beginPath(); x.moveTo(cx - rx, yb); x.lineTo(cx - rf, fundo - rfy); x.ellipse(cx, fundo - rfy, rf, rfy, 0, Math.PI, 0, true); x.lineTo(cx + rx, yb); x.ellipse(cx, yb, rx, ry, 0, 0, Math.PI); x.closePath(); };
  const textura = (img, ex, ey, dy) => { const p = x.createPattern(img, 'repeat'); p.setTransform(new DOMMatrix([ex, 0, 0, ey, 0, dy || 0])); x.fillStyle = p; x.fill(); };
  const celula = (i, px, py, t, g) => {
    const f = d.pecas, w = im.pecas.width / f.cols, h = im.pecas.height / f.rows; i %= f.cols * f.rows;
    x.save(); x.translate(px, py); x.rotate(g); x.shadowColor = 'rgba(40,15,5,.38)'; x.shadowBlur = 4; x.shadowOffsetY = 2;
    x.drawImage(im.pecas, (i % f.cols) * w, ((i / f.cols) | 0) * h, w, h, -t / 2, -t / 2, t, t); x.restore();
  };
  const boca = () => { x.beginPath(); x.ellipse(cx, yb, rx - 3, ry - 2, 0, 0, 7); };
  // vidro de trás
  boca(); x.fillStyle = 'rgba(255,255,255,.75)'; x.fill();
  if (!im.pecas) { // creme ou calda: cheio até perto da borda
    corpo(); textura(im.lado || im.cima, 0.5, 0.5);
    x.beginPath(); x.ellipse(cx, yb + 3, rx - 5, ry - 3, 0, 0, 7); textura(im.cima, 0.5, 0.25);
    const g = x.createLinearGradient(0, yb - ry, 0, yb + ry); g.addColorStop(0, 'rgba(40,15,5,.28)'); g.addColorStop(0.5, 'rgba(40,15,5,0)'); g.addColorStop(1, 'rgba(255,255,255,.18)');
    x.fillStyle = g; x.fill();
  } else if (topo) { // topping de peça: poucas e grandes, sobre um pote claro
    corpo(); x.fillStyle = 'rgba(255,250,246,.92)'; x.fill();
    x.save(); x.beginPath(); x.rect(0, 0, W, yb); x.ellipse(cx, yb, rx - 4, ry - 2, 0, 0, Math.PI); x.clip();
    for (const p of topo) celula(p[4], cx + p[0], yb + p[1], p[2], p[3]);
    x.restore();
  } else { // recheio e fruta: pote cheio, com um montinho em cima
    const t = 48 / (d.ocupa || 0.7), giro = () => (r() - 0.5) * (d.giroFaixa || 2.6);
    x.save(); corpo(); x.fillStyle = d.corPote || d.cor; x.fill(); x.clip();
    for (let l = 0; l < 4; l++) for (let k = -1; k < 6; k++) celula((r() * 99) | 0, 8 + (k + (l & 1) / 2) * 34 + r() * 8, fundo - 8 - l * 25 + r() * 6, t, giro());
    x.restore();
    x.save(); x.beginPath(); x.rect(cx - rx + 4, 0, rx * 2 - 8, yb); x.ellipse(cx, yb, rx - 4, ry - 1, 0, 0, Math.PI); x.clip();
    boca(); x.fillStyle = d.corPote || d.cor; x.fill();
    for (const [n, y, l] of [[3, -13, 36], [4, -4, 50], [5, 7, 60]]) for (let k = 0; k < n; k++) celula((r() * 99) | 0, cx - l + k * l * 2 / (n - 1), yb + y + r() * 3, t, giro());
    x.restore();
  }
  // plástico: luz à esquerda, sombra à direita, borda branca
  corpo(); const g = x.createLinearGradient(cx - rx, 0, cx + rx, 0);
  g.addColorStop(0, 'rgba(60,25,10,.16)'); g.addColorStop(0.13, 'rgba(255,255,255,.42)'); g.addColorStop(0.24, 'rgba(255,255,255,.06)'); g.addColorStop(0.7, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(60,25,10,.24)');
  x.fillStyle = g; x.fill(); x.strokeStyle = 'rgba(110,70,55,.28)'; x.lineWidth = 1.5; x.stroke();
  const arco = (a, b) => { for (const [cor, l] of [['rgba(110,70,55,.35)', 7], ['#fff', 4.5]]) { x.beginPath(); x.ellipse(cx, yb, rx, ry, 0, a, b); x.strokeStyle = cor; x.lineWidth = l; x.stroke(); } };
  arco(0, Math.PI); x.globalCompositeOperation = 'destination-over'; // a borda de trás fica atrás das peças
  for (const [cor, l] of [['#fff', 4.5], ['rgba(110,70,55,.35)', 7]]) { x.beginPath(); x.ellipse(cx, yb, rx, ry, 0, Math.PI, 0); x.strokeStyle = cor; x.lineWidth = l; x.stroke(); }
  return c.toDataURL('image/webp', 0.86);
}

(async () => {
  const args = process.argv.slice(2), fi = args.indexOf('--folha'), folha = fi >= 0 ? args[fi + 1] : null;
  const filtro = args.filter((a, i) => !a.startsWith('--') && (fi < 0 || i !== fi + 1))[0] || '';
  const b = await chromium.launch({ executablePath: navegador, headless: true });
  const page = await b.newPage({ viewport: { width: 1000, height: 700 } });
  const feitos = []; let total = 0, url;
  for (const { mapa, gera } of MAPAS) {
    const IMG = path.join(ROOT, 'public', mapa.base);
    url = f => 'data:image/webp;base64,' + fs.readFileSync(path.join(IMG, f)).toString('base64');
    for (const camada of mapa.camadas) for (const [id, d] of Object.entries(mapa[camada])) {
      if (!d.pote || !gera(d.pote) || (filtro && !d.pote.includes(filtro))) continue;
      const imgs = {};
      if (d.pecas) imgs.pecas = url(d.pecas.src); else { imgs.cima = url(d.cima); if (d.lado) imgs.lado = url(d.lado); }
      const u = await page.evaluate(desenhar, { id, camada, d, imgs, topo: mapa === MAPA && camada === 'topping' ? TOPO[id] : null });
      const buf = Buffer.from(u.split(',')[1], 'base64');
      fs.writeFileSync(path.join(IMG, d.pote), buf); feitos.push(path.join(IMG, d.pote)); total += buf.length;
    }
  }
  url = f => 'data:image/webp;base64,' + fs.readFileSync(f).toString('base64');
  console.log(feitos.length, 'potes,', (total / 1024).toFixed(1), 'KB');
  if (folha) {
    await page.setContent('<body style="margin:8px;background:#fbf1ea;display:flex;flex-wrap:wrap;gap:10px;font:11px sans-serif">' + feitos.map(f => `<figure style="margin:0"><img src="${url(f)}"><figcaption>${path.basename(f)}</figcaption></figure>`).join(''));
    await page.waitForTimeout(200); await page.screenshot({ path: folha, fullPage: true });
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
