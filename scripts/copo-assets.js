// Fotos -> imagens do copo ao vivo v2 (public/images/copo-v2/*.webp), com os MESMOS nomes do mapa.
//
// Uso: node scripts/copo-assets.js [--aplicar] [--entrada assets-copo] [--saida pasta] [--so texto] [--lista]
//   (sem opções)  PRÉVIA: grava em assets-copo/_previa/ e gera _previa/conferencia.html; não mexe em public/
//   --aplicar  grava em public/images/copo-v2/ (o que vai para o site)
//   --entrada  pasta das fotos (padrão: assets-copo/ na raiz do repositório)
//   --saida    pasta de saída qualquer (vale mais que a prévia e que --aplicar)
//   --so       só processa as fotos cujo nome contém o texto (ex.: --so morango)
//   --lista    não processa nada: mostra todos os nomes que o mapa espera e quais já têm foto
//
// Manifesto opcional: assets-copo/fotos.json (foto -> nome final -> recorte). Serve para fotos com nome de celular
// (20261126_155600.jpg) e para recortar sem editor. Formato e exemplo em docs/planos/copo-v2-assets.md.
//   { "20261126_155600.jpg": { "nome": "brownie-pecas", "recorte": { "x": 0.1, "y": 0.3, "w": 0.8, "h": 0.4 } } }
//   recorte em frações (0 a 1) da foto já girada pelo EXIF: { x, y, lado } (quadrado; lado = fração da LARGURA) ou { x, y, w, h }.
//   "semFundo": true no item (ou PNG com transparência) pula a detecção de fundo das peças e da calda.
//
// Nome da foto = nome da imagem final, sem a extensão: "morango-pecas.jpg" vira "morango-pecas.webp".
// Os nomes estão em public/copo/copo-assets-map.js (ou rode com --lista). Trocar uma foto nunca exige mudar código.
//   ...-pecas    foto de várias peças soltas em fundo branco: tira o fundo, separa cada peça e monta a folha (grade do mapa)
//   ...-tapete   textura que preenche a camada (recheio, fruta): recorte quadrado e emenda invisível nas bordas
//   ...-cima     superfície vista de cima (brigadeiro, calda): idem
//   ...-lado     brigadeiro visto de lado: idem; na calda (calda-*-lado) é o escorrido: tira o fundo e emenda só na horizontal
//   ...-referencia  foto só para consulta (como o copo de verdade fica): é ignorada, nunca vai para o site
// Várias fotos para a mesma folha de peças: "morango-pecas-1.jpg", "morango-pecas-2.jpg" (as peças se somam).
// Formatos: JPG, PNG ou WebP (foto do iPhone em HEIC: exporte como JPG antes).
//
// Precisa de playwright-core e de um Chrome/Edge instalado (como scripts/copo-arte/gerar.js). Não vai para o deploy.
// Guia completo: docs/planos/copo-v2-assets.md
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MAPA = require('../public/copo/copo-assets-map.js').COPO_V2_ASSETS;
const LIMITE = 60 * 1024;
const EXT = /\.(jpe?g|png|webp)$/i;
const TIPOS = ['pecas', 'tapete', 'cima', 'lado'];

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

// Todo arquivo que o mapa usa: nome -> { camada, id, campo, pecas? }
function esperados() {
  const out = {};
  for (const camada of MAPA.camadas) {
    for (const [id, d] of Object.entries(MAPA[camada])) {
      for (const campo of ['lado', 'cima', 'tapete', 'escorre']) if (d[campo]) out[d[campo]] = { camada, id, campo };
      if (d.pecas) out[d.pecas.src] = { camada, id, campo: 'pecas', cols: d.pecas.cols, rows: d.pecas.rows };
    }
  }
  return out;
}
// Tamanho padrão de cada tipo (o mesmo das imagens atuais; se a imagem já existe, vale o tamanho dela).
function tamanhoPadrao(info) {
  if (info.campo === 'pecas') { const cel = info.camada === 'topping' ? 192 : 128; return [info.cols * cel, info.rows * cel]; }
  if (info.campo === 'escorre') return [512, 256];
  return [384, 384];
}
function dimsWebp(file) {
  try {
    const b = fs.readFileSync(file), tipo = b.slice(12, 16).toString();
    if (tipo === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (tipo === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (tipo === 'VP8L') { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
  } catch (_) { /* sem arquivo */ }
  return null;
}
function arg(nome, padrao) { const i = process.argv.indexOf(nome); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : padrao; }

// ---------- processamento (roda dentro do Chrome, em canvas) ----------
/* eslint-disable no-undef */
async function processarNoNavegador(job) {
  const carregar = src => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('não abriu a foto')); im.src = src; });
  const novo = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  const smooth = t => t * t * (3 - 2 * t);
  // abre a fonte {src, recorte, semFundo}; recorte em frações da foto (x, y e lado/w/h); sem recorte devolve a imagem inteira
  async function abrir(f) {
    const im = await carregar(f.src), r = f.recorte;
    if (!r) return im;
    const W0 = im.naturalWidth || im.width, H0 = im.naturalHeight || im.height;
    const sx = Math.min(Math.max(0, r.x * W0), W0 - 1), sy = Math.min(Math.max(0, r.y * H0), H0 - 1);
    let sw = r.lado != null ? r.lado * W0 : r.w * W0, sh = r.lado != null ? r.lado * W0 : r.h * H0;
    sw = Math.max(1, Math.min(sw, W0 - sx)); sh = Math.max(1, Math.min(sh, H0 - sy));
    const c = novo(sw, sh);
    c.getContext('2d').drawImage(im, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c;
  }
  // PNG/WebP que já veio com fundo transparente (mais de 1% dos pixels com alfa baixo): não precisa tirar o fundo
  function temAlfa(c) {
    const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
    let t = 0, n = 0;
    for (let p = 3; p < d.length; p += 16) { n++; if (d[p] < 200) t++; }
    return n > 0 && t / n > 0.01;
  }
  // reduz em passos de metade (sem serrilhado) até caber em max px no lado maior
  function reduzir(img, max) {
    let c = novo(img.naturalWidth || img.width, img.naturalHeight || img.height);
    c.getContext('2d').drawImage(img, 0, 0);
    while (Math.max(c.width, c.height) > max) {
      const f = Math.max(0.5, max / Math.max(c.width, c.height));
      const d = novo(c.width * f, c.height * f), x = d.getContext('2d');
      x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, d.width, d.height); c = d;
    }
    return c;
  }
  // desenha src cobrindo w x h (recorte central, ou alinhado em cima)
  function cobrir(src, w, h, alinhaTopo) {
    let s = src;
    const f = Math.max(w / s.width, h / s.height);
    while (f < 0.5 && Math.max(s.width, s.height) > 2 * Math.max(w, h)) { // reduz em passos antes
      const d = novo(s.width / 2, s.height / 2); d.getContext('2d').drawImage(s, 0, 0, d.width, d.height); s = d;
      if (Math.max(w / s.width, h / s.height) >= 0.5) break;
    }
    const k = Math.max(w / s.width, h / s.height), sw = w / k, sh = h / k;
    const out = novo(w, h), x = out.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(s, (s.width - sw) / 2, alinhaTopo ? 0 : (s.height - sh) / 2, sw, sh, 0, 0, w, h);
    return out;
  }
  // tira o fundo branco: inunda a partir das bordas o que é parecido com a cor do fundo; borda suave e sem halo branco
  function tirarFundo(c) {
    const W = c.width, H = c.height, x = c.getContext('2d', { willReadFrequently: true }), im = x.getImageData(0, 0, W, H), d = im.data;
    const borda = [];
    for (let i = 0; i < W; i += 3) borda.push(i, (H - 1) * W + i);
    for (let j = 0; j < H; j += 3) borda.push(j * W, j * W + W - 1);
    const med = k => { const v = borda.map(p => d[p * 4 + k]).sort((a, b) => a - b); return v[v.length >> 1]; };
    const fr = med(0), fg = med(1), fb = med(2);
    const dist = p => Math.hypot(d[p * 4] - fr, d[p * 4 + 1] - fg, d[p * 4 + 2] - fb);
    const T1 = 18, T2 = 46; // até T1: fundo; entre T1 e T2: borda semitransparente; acima: peça
    const vis = new Uint8Array(W * H), pilha = new Int32Array(W * H);
    let n = 0;
    for (const p of borda) if (!vis[p] && dist(p) < T2) { vis[p] = 1; pilha[n++] = p; }
    while (n) {
      const p = pilha[--n], px = p % W, py = (p / W) | 0;
      const viz = [px > 0 ? p - 1 : -1, px < W - 1 ? p + 1 : -1, py > 0 ? p - W : -1, py < H - 1 ? p + W : -1];
      for (const q of viz) if (q >= 0 && !vis[q] && dist(q) < T2) { vis[q] = 1; pilha[n++] = q; }
    }
    // contorno da peça (2 px colados no fundo): costuma ter o branco do fundo misturado; vira semitransparente também
    const T3 = 120;
    let anel = vis;
    for (let volta = 0; volta < 2; volta++) {
      const novoAnel = new Uint8Array(W * H);
      for (let p = 0; p < W * H; p++) {
        if (vis[p]) continue;
        const px = p % W;
        if ((px > 0 && anel[p - 1]) || (px < W - 1 && anel[p + 1]) || (p >= W && anel[p - W]) || (p < W * (H - 1) && anel[p + W])) novoAnel[p] = 1;
      }
      for (let p = 0; p < W * H; p++) if (novoAnel[p]) vis[p] = 2;
      anel = novoAnel;
    }
    for (let p = 0; p < W * H; p++) {
      if (!vis[p]) continue;
      const a = Math.min(1, Math.max(0, (dist(p) - T1) / ((vis[p] === 2 ? T3 : T2) - T1)));
      const i = p * 4;
      if (a > 0.01) { // tira o branco que vazou na borda (des-multiplica pelo fundo)
        d[i] = Math.min(255, Math.max(0, (d[i] - (1 - a) * fr) / a));
        d[i + 1] = Math.min(255, Math.max(0, (d[i + 1] - (1 - a) * fg) / a));
        d[i + 2] = Math.min(255, Math.max(0, (d[i + 2] - (1 - a) * fb) / a));
      }
      d[i + 3] = Math.round(a * d[i + 3]);
    }
    x.putImageData(im, 0, 0);
    return { canvas: c, fundo: [fr, fg, fb] };
  }
  // peças = manchas opacas separadas (4-vizinhança), da maior para a menor; migalhas ficam de fora
  function pecas(c) {
    const W = c.width, H = c.height, d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const rot = new Int32Array(W * H), pilha = new Int32Array(W * H), out = [];
    for (let p0 = 0; p0 < W * H; p0++) {
      if (rot[p0] || d[p0 * 4 + 3] < 128) continue;
      const id = out.length + 1; let n = 0, area = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
      rot[p0] = id; pilha[n++] = p0;
      while (n) {
        const p = pilha[--n], px = p % W, py = (p / W) | 0; area++;
        if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
        const viz = [px > 0 ? p - 1 : -1, px < W - 1 ? p + 1 : -1, py > 0 ? p - W : -1, py < H - 1 ? p + W : -1];
        for (const q of viz) if (q >= 0 && !rot[q] && d[q * 4 + 3] >= 128) { rot[q] = id; pilha[n++] = q; }
      }
      out.push({ area, x0, y0, x1, y1 });
    }
    out.sort((a, b) => b.area - a.area);
    const maior = out.length ? out[0].area : 0;
    return out.filter(o => o.area >= Math.max(150, maior * 0.2) && o.x0 > 0 && o.y0 > 0 && o.x1 < W - 1 && o.y1 < H - 1);
  }
  // emenda invisível: mistura com a própria imagem deslocada meia volta perto das bordas (primeiro x, depois y)
  function emendar(c, emX, emY, faixa) {
    const W = c.width, H = c.height, x = c.getContext('2d', { willReadFrequently: true });
    const passo = (horizontal) => {
      const a = x.getImageData(0, 0, W, H), s = a.data, out = new Uint8ClampedArray(s.length);
      const N = horizontal ? W : H;
      const peso = new Float32Array(N);
      for (let i = 0; i < N; i++) { const t = Math.min(i, N - 1 - i) / N; peso[i] = t < faixa ? 1 - smooth(t / faixa) : 0; }
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const m = horizontal ? peso[i] : peso[j];
        const p = (j * W + i) * 4;
        const q = horizontal ? (j * W + (i + (W >> 1)) % W) * 4 : (((j + (H >> 1)) % H) * W + i) * 4;
        // mistura com alfa pré-multiplicado (senão o "branco" das partes transparentes aparece como fantasma)
        const ap = s[p + 3] * (1 - m), aq = s[q + 3] * m, a = ap + aq;
        out[p + 3] = a;
        for (let k = 0; k < 3; k++) out[p + k] = a > 0 ? (s[p + k] * ap + s[q + k] * aq) / a : 0;
      }
      a.data.set(out); x.putImageData(a, 0, 0);
    };
    if (emX) passo(true);
    if (emY) passo(false);
    return c;
  }
  function webp(c, limite) {
    let url = null, q;
    for (q = 0.9; q >= 0.35; q -= 0.05) {
      url = c.toDataURL('image/webp', q);
      if (!url.startsWith('data:image/webp')) throw new Error('este navegador não gera WebP');
      if ((url.length - url.indexOf(',') - 1) * 0.75 <= limite) break;
    }
    return { url, q: +q.toFixed(2) };
  }

  const [W, H] = job.tam;
  if (job.campo === 'pecas') {
    const todas = [];
    let jaSemFundo = 0;
    for (const f of job.fontes) {
      const base = reduzir(await abrir(f), 1600);
      const pronto = f.semFundo || temAlfa(base);
      if (pronto) jaSemFundo++;
      const c = pronto ? base : tirarFundo(base).canvas;
      pecas(c).forEach(p => todas.push({ c, p }));
    }
    if (!todas.length) throw new Error('nenhuma peça encontrada (fundo branco liso? peças separadas umas das outras?)');
    const cols = job.cols, rows = job.rows, cw = W / cols, ch = H / rows, out = novo(W, H), x = out.getContext('2d');
    x.imageSmoothingQuality = 'high';
    const usadas = todas.slice(0, cols * rows);
    for (let k = 0; k < cols * rows; k++) {
      const { c, p } = usadas[k % usadas.length], volta = Math.floor(k / usadas.length);
      const m = 2, bw = p.x1 - p.x0 + 1 + 2 * m, bh = p.y1 - p.y0 + 1 + 2 * m;
      const esc = 0.82 * Math.min(cw / bw, ch / bh); // o tamanho no copo se ajusta no mapa ("tam"), não aqui
      x.save();
      x.translate((k % cols) * cw + cw / 2, Math.floor(k / cols) * ch + ch / 2);
      if (volta) { x.rotate(volta * 2.1); x.scale(-1, 1); } // peça repetida: girada e espelhada, para variar
      x.drawImage(c, p.x0 - m, p.y0 - m, bw, bh, -bw * esc / 2, -bh * esc / 2, bw * esc, bh * esc);
      x.restore();
    }
    const r = webp(out, job.limite);
    return { url: r.url, q: r.q, info: `${todas.length} peça(s) achada(s), ${Math.min(todas.length, cols * rows)} usada(s) na grade ${cols}x${rows}${jaSemFundo ? `; fundo já removido em ${jaSemFundo} foto(s)` : ''}` };
  }
  const img = reduzir(await abrir(job.fontes[0]), 2400);
  if (job.campo === 'escorre') {
    const sem = job.fontes[0].semFundo || temAlfa(img) ? img : tirarFundo(img).canvas;
    const c = emendar(cobrir(sem, W, H, true), true, false, 0.1); // faixa estreita: menos pingo "fantasma"
    const r = webp(c, job.limite);
    return { url: r.url, q: r.q, info: 'escorrido: fundo tirado, emenda na horizontal' };
  }
  const lado = Math.min(img.width, img.height);
  const quadrado = novo(lado, lado);
  quadrado.getContext('2d').drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, lado, lado);
  const c = emendar(cobrir(quadrado, W, H, false), true, true, 0.22);
  const r = webp(c, job.limite);
  return { url: r.url, q: r.q, info: 'textura: recorte central, emenda nas 4 bordas' };
}
/* eslint-enable no-undef */

// manifesto assets-copo/fotos.json: { "<arquivo>": "<nome>" | { nome, recorte?, semFundo? } } (ou { fotos: [ { arquivo, nome, ... } ] })
function lerManifesto(entrada) {
  const file = path.join(entrada, 'fotos.json');
  if (!fs.existsSync(file)) return { itens: [], avisos: [] };
  let cru;
  try { cru = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`fotos.json inválido: ${e.message}`); }
  const lista = Array.isArray(cru) ? cru : Array.isArray(cru.fotos) ? cru.fotos
    : Object.entries(cru).map(([arquivo, v]) => (typeof v === 'string' ? { arquivo, nome: v } : Object.assign({ arquivo }, v)));
  const itens = [], avisos = [];
  for (const it of lista) {
    if (!it || !it.arquivo || (!it.nome && !it.ignorar)) { avisos.push(`fotos.json: item sem "arquivo" ou "nome": ${JSON.stringify(it)}`); continue; }
    const r = it.recorte;
    if (r) {
      const ok = v => typeof v === 'number' && v >= 0 && v <= 1;
      const forma = r.lado != null ? ['x', 'y', 'lado'] : ['x', 'y', 'w', 'h'];
      if (!forma.every(k => ok(r[k]))) { avisos.push(`fotos.json: recorte inválido em ${it.arquivo} (use frações de 0 a 1: {x,y,lado} ou {x,y,w,h})`); continue; }
    }
    itens.push(it);
  }
  return { itens, avisos };
}
const barras = p => p.split(path.sep).join('/');

function paginaConferencia(dirHtml, linhas) {
  const rel = p => encodeURI(barras(path.relative(dirHtml, p)));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cards = linhas.map(l => {
    const fontes = l.fontes.map(f => {
      const r = f.recorte;
      const caixa = r ? `<i style="left:${r.x * 100}%;top:${r.y * 100}%;width:${(r.lado != null ? r.lado : r.w) * 100}%;height:${r.lado != null ? 'auto' : r.h * 100 + '%'}${r.lado != null ? ';aspect-ratio:1' : ''}"></i>` : '';
      return `<figure class="foto"><div class="mold"><img src="${rel(f.path)}" loading="lazy">${caixa}</div><figcaption>${esc(path.basename(f.path))}${r ? ' (recorte)' : ''}${f.semFundo ? ' (sem fundo)' : ''}</figcaption></figure>`;
    }).join('');
    const atual = l.atual ? `<figure><img class="xadrez" src="${rel(l.atual)}"><figcaption>atual no site</figcaption></figure>` : '<figure><div class="vazio">sem imagem</div><figcaption>atual no site</figcaption></figure>';
    const novo = l.erro ? `<figure><div class="vazio erro">${esc(l.erro)}</div><figcaption>erro</figcaption></figure>`
      : `<figure><img class="xadrez" src="${rel(l.novo)}"><figcaption>novo: ${l.kb} KB</figcaption></figure>`;
    return `<section><h2>${esc(l.nome)} <small>${esc(l.info || '')}</small></h2><div class="linha"><div class="fontes">${fontes}</div>${atual}${novo}</div></section>`;
  }).join('\n');
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Conferência do copo</title>
<style>body{font:14px system-ui;margin:16px;background:#faf7f5;color:#333}h2{margin:18px 0 6px}small{font-weight:400;color:#777}
.linha{display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap}figure{margin:0}figcaption{font-size:12px;color:#666;margin-top:2px}
.fontes{display:flex;gap:8px;flex-wrap:wrap}.foto img{max-width:220px;max-height:260px;display:block}.mold{position:relative;display:inline-block}
.mold i{position:absolute;border:2px solid #e11;box-sizing:border-box}
.xadrez{max-width:300px;max-height:300px;background:conic-gradient(#ddd 25%,#fff 0 50%,#ddd 0 75%,#fff 0) 0 0/16px 16px}
.vazio{width:120px;height:80px;border:1px dashed #999;display:flex;align-items:center;justify-content:center;color:#999;font-size:12px;padding:4px}.erro{color:#c00;border-color:#c00;width:260px}</style>
<h1>Conferência do copo (${new Date().toLocaleString('pt-BR')})</h1>
<p>Esquerda: foto de origem (caixa vermelha = recorte). Meio: imagem que o site usa hoje. Direita: imagem nova. Gostou? Rode de novo com <code>--aplicar</code>.</p>
${cards}</html>`;
}

(async () => {
  const entrada = path.resolve(ROOT, arg('--entrada', 'assets-copo'));
  const aplicar = process.argv.includes('--aplicar');
  const previaDir = path.join(entrada, '_previa');
  const saidaArg = arg('--saida', '');
  const saidaSite = path.join(ROOT, 'public', 'images', 'copo-v2');
  const saida = saidaArg ? path.resolve(ROOT, saidaArg) : aplicar ? saidaSite : previaDir;
  if (saidaArg && aplicar) console.log('AVISO: --saida vale mais que --aplicar; gravando em', saida);
  const so = arg('--so', '');
  const esp = esperados();

  const grupos = {}, ignoradas = [], desconhecidas = [], avisos = [];
  const nomeFinal = base => base.replace(/\.webp$/i, '').replace(/-(pecas)-\d+$/i, '-$1').toLowerCase() + '.webp';
  const registrar = (arquivoAbs, base, extra) => {
    const nome = nomeFinal(base);
    if (!esp[nome] || !TIPOS.some(t => nome.endsWith('-' + t + '.webp'))) { desconhecidas.push(path.basename(arquivoAbs) + (extra ? ` -> ${base}` : '')); return; }
    (grupos[nome] = grupos[nome] || []).push(Object.assign({ path: arquivoAbs }, extra || {}));
  };

  // 1) manifesto (foto -> nome -> recorte)
  const man = lerManifesto(entrada);
  avisos.push(...man.avisos);
  const noManifesto = new Set();
  for (const it of man.itens) {
    const abs = path.resolve(entrada, it.arquivo);
    noManifesto.add(abs.toLowerCase());
    if (it.ignorar) { ignoradas.push(path.basename(abs)); continue; }
    if (!fs.existsSync(abs)) { avisos.push(`fotos.json: arquivo não existe: ${it.arquivo}`); continue; }
    if (!EXT.test(abs)) { avisos.push(`fotos.json: formato não aceito (use JPG, PNG ou WebP): ${it.arquivo}`); continue; }
    registrar(abs, it.nome, { recorte: it.recorte || null, semFundo: !!it.semFundo });
  }
  // 2) o resto da pasta, pelo nome do arquivo (fluxo antigo)
  const fotos = fs.existsSync(entrada) ? fs.readdirSync(entrada).filter(f => EXT.test(f) && fs.statSync(path.join(entrada, f)).isFile()) : [];
  for (const f of fotos) {
    const abs = path.join(entrada, f);
    if (noManifesto.has(abs.toLowerCase())) continue;
    const base = f.replace(EXT, '');
    if (/-referencia(-\d+)?$/i.test(base)) { ignoradas.push(f); continue; }
    registrar(abs, base);
  }

  if (process.argv.includes('--lista')) {
    console.log(`Nomes que o mapa espera (fotos em ${path.relative(ROOT, entrada) || '.'}/ por nome de arquivo, ou ligadas em fotos.json):\n`);
    for (const [nome, info] of Object.entries(esp).sort()) {
      const g = grupos[nome];
      const tem = g ? `foto: ${g.map(x => path.basename(x.path) + (x.recorte ? '[recorte]' : '')).join(', ')}` : '(sem foto: fica a arte atual)';
      console.log(`  ${nome.replace(/\.webp$/, '').padEnd(34)} ${(info.camada + '/' + info.id + ' ' + info.campo).padEnd(34)} ${tem}`);
    }
    if (ignoradas.length) console.log('\nReferência/ignoradas:', ignoradas.join(', '));
    if (desconhecidas.length) console.log('\nNome que o mapa não conhece (ignoradas):', desconhecidas.join(', '));
    avisos.forEach(a => console.log('AVISO:', a));
    return;
  }

  const fila = Object.keys(grupos).filter(n => !so || n.includes(so)).sort();
  if (ignoradas.length) console.log('referência/ignorada(s):', ignoradas.join(', '));
  if (desconhecidas.length) console.log('AVISO: nome que o mapa não conhece (rode com --lista para ver os nomes certos):', desconhecidas.join(', '));
  avisos.forEach(a => console.log('AVISO:', a));
  if (!fila.length) { console.log(`Nenhuma foto para processar em ${entrada}.`); return; }

  fs.mkdirSync(saida, { recursive: true });
  console.log(saida === saidaSite ? 'APLICANDO em public/images/copo-v2/' : `PRÉVIA em ${path.relative(ROOT, saida) || saida} (nada foi para public/; use --aplicar para gravar no site)`);
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  const page = await browser.newPage();
  let erros = 0;
  const linhas = [];
  for (const nome of fila) {
    const info = esp[nome], destino = path.join(saida, nome);
    const atualPath = path.join(ROOT, 'public', MAPA.base, nome);
    const tam = dimsWebp(atualPath) || tamanhoPadrao(info);
    const lin = { nome: nome.replace(/\.webp$/, ''), fontes: grupos[nome], atual: fs.existsSync(atualPath) ? atualPath : null, novo: destino };
    const fontes = grupos[nome].map(g => {
      const ext = path.extname(g.path).slice(1).toLowerCase().replace('jpg', 'jpeg');
      return { src: `data:image/${ext};base64,${fs.readFileSync(g.path).toString('base64')}`, recorte: g.recorte || null, semFundo: !!g.semFundo };
    });
    try {
      const r = await page.evaluate(processarNoNavegador, { campo: info.campo, fontes, tam, cols: info.cols, rows: info.rows, limite: LIMITE });
      const buf = Buffer.from(r.url.slice(r.url.indexOf(',') + 1), 'base64');
      if (buf.length > LIMITE) throw new Error(`ficou com ${Math.round(buf.length / 1024)} KB (máx. 60)`);
      fs.writeFileSync(destino, buf);
      lin.kb = Math.round(buf.length / 1024); lin.info = r.info;
      console.log(`ok  ${nome}  ${tam.join('x')}  ${lin.kb} KB (qualidade ${r.q})  ${r.info}`);
    } catch (e) {
      erros++;
      lin.erro = e.message.split('\n')[0].replace(/^page\.evaluate: Error: /, '');
      console.log(`ERRO ${nome}: ${lin.erro}`);
    }
    linhas.push(lin);
  }
  await browser.close();
  fs.mkdirSync(previaDir, { recursive: true });
  const html = path.join(previaDir, 'conferencia.html');
  fs.writeFileSync(html, paginaConferencia(previaDir, linhas));
  console.log('conferência:', path.relative(ROOT, html));
  if (erros) process.exitCode = 1;
})().catch(e => { console.error(e.message || e); process.exit(1); });
