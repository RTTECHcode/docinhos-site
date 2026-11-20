/* Arte ilustrada do copo v2 (gerada uma vez, vira WebP em public/images/copo-v2/).
 *
 * Roda dentro do Chrome/Edge headless (ver gerar.js): cada entrada de ARTE desenha num <canvas> e o gerador
 * exporta com toDataURL('image/webp'). Tudo determinístico (semente fixa por arquivo), sem marca nem texto.
 *
 * Tipos de arquivo (o motor public/copo/copo-v2.js lê o mapa public/copo/copo-assets-map.js):
 *  - tapete  textura contínua, repetível sem emenda nas duas direções (vista de lado, através do copo);
 *  - cima    textura contínua da superfície vista de cima (o motor achata em perspectiva);
 *  - lado    faixa de calda que escorre (repetível na horizontal, transparente embaixo);
 *  - pecas   folha de peças soltas em grade (colunas x linhas, célula quadrada, peça centrada).
 */
(function (root) {
  'use strict';

  // ---------- utilidades ----------
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  // Ruído de valor periódico (px x py células) e fbm periódico: textura sem emenda.
  function makeNoise(r, px, py) {
    var g = new Float32Array(px * py);
    for (var i = 0; i < g.length; i++) g[i] = r();
    return function (x, y) {
      var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      var x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py, x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
      var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      var a = g[y0 * px + x0], b = g[y0 * px + x1], c = g[y1 * px + x0], d = g[y1 * px + x1];
      return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
    };
  }
  function fbm(r, W, H, base, oct) {
    var ns = [];
    for (var o = 0; o < oct; o++) ns.push(makeNoise(r, base << o, base << o));
    return function (x, y) {
      var s = 0, amp = 1, tot = 0;
      for (var o = 0; o < oct; o++) { s += ns[o](x / W * (base << o), y / H * (base << o)) * amp; tot += amp; amp *= 0.5; }
      return s / tot; // 0..1
    };
  }
  function hex(c) { c = c.replace('#', ''); return [parseInt(c.substr(0, 2), 16), parseInt(c.substr(2, 2), 16), parseInt(c.substr(4, 2), 16)]; }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function rgb(c, a) { return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + (a == null ? 1 : a) + ')'; }
  function shade(c, k) { return k >= 0 ? mix(c, [255, 255, 255], k) : mix(c, [0, 0, 0], -k); }

  // Fundo com ruído: cor = mistura(c1,c2,fbm), opcionalmente com veios. Periódico.
  function noiseFill(ctx, W, H, r, c1, c2, base, oct, contrast) {
    var n = fbm(r, W, H, base || 4, oct || 4);
    var img = ctx.createImageData(W, H), d = img.data;
    var A = hex(c1), B = hex(c2), k = contrast || 1;
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var t = Math.max(0, Math.min(1, (n(x, y) - 0.5) * k + 0.5));
      var i = (y * W + x) * 4;
      d[i] = A[0] + (B[0] - A[0]) * t; d[i + 1] = A[1] + (B[1] - A[1]) * t; d[i + 2] = A[2] + (B[2] - A[2]) * t; d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }

  // Desenha fn(x,y) e as cópias deslocadas que cruzam a borda (textura repetível).
  function wrap(W, H, x, y, rad, fn) {
    for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) {
      var X = x + dx * W, Y = y + dy * H;
      if (X + rad < 0 || X - rad > W || Y + rad < 0 || Y - rad > H) continue;
      fn(X, Y);
    }
  }

  function speckles(ctx, r, cx, cy, rad, n, colors, smin, smax) {
    for (var i = 0; i < n; i++) {
      var a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad;
      ctx.fillStyle = colors[(r() * colors.length) | 0];
      var s = smin + r() * (smax - smin);
      ctx.beginPath(); ctx.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, s, s * (0.6 + r() * 0.4), r() * 3, 0, 7); ctx.fill();
    }
  }

  // Polígono irregular (pedaço quebrado), raio médio rad.
  function shardPath(ctx, r, rad, n, jag) {
    ctx.beginPath();
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.5, d = rad * (1 - jag + r() * jag * 2);
      var x = Math.cos(a) * d, y = Math.sin(a) * d;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.closePath();
  }
  function roundRect(ctx, x, y, w, h, rr) {
    ctx.beginPath();
    ctx.moveTo(x + rr, y); ctx.lineTo(x + w - rr, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr); ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr); ctx.quadraticCurveTo(x, y, x + rr, y); ctx.closePath();
  }
  // Retângulo "quebrado": lados com pequenas irregularidades.
  function roughRect(ctx, r, w, h, jag, round) {
    var pts = [], i, n = 5;
    for (i = 0; i < n; i++) pts.push([-w / 2 + (w * i) / n, -h / 2 + (r() - 0.5) * jag]);
    for (i = 0; i < n; i++) pts.push([w / 2 + (r() - 0.5) * jag, -h / 2 + (h * i) / n]);
    for (i = 0; i < n; i++) pts.push([w / 2 - (w * i) / n, h / 2 + (r() - 0.5) * jag]);
    for (i = 0; i < n; i++) pts.push([-w / 2 + (r() - 0.5) * jag, h / 2 - (h * i) / n]);
    ctx.beginPath();
    if (round) {
      var m0 = mid(pts[pts.length - 1], pts[0]); ctx.moveTo(m0[0], m0[1]);
      for (i = 0; i < pts.length; i++) { var m = mid(pts[i], pts[(i + 1) % pts.length]); ctx.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]); }
    } else { ctx.moveTo(pts[0][0], pts[0][1]); for (i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); }
    ctx.closePath();
  }
  function mid(a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }

  // Brilho especular suave (elipse branca desfocada).
  function gloss(ctx, x, y, rx, ry, rot, a) {
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(255,255,255,' + a + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.scale(rx, ry);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, 7); ctx.fill(); ctx.restore();
  }

  // ---------- BRIGADEIROS ----------
  var BRIG = {
    chocolate: { c1: '#3a1c10', c2: '#5e3220', hi: '#a0684a', sombra: '#1f0d06', granulado: true },
    ninho: { c1: '#f1e2bf', c2: '#fbf3dc', hi: '#ffffff', sombra: '#d6bf8c' },
    kinder: { c1: '#c99a62', c2: '#e2bd8a', hi: '#f6e2c2', sombra: '#8e6236' },
    oreo: { c1: '#dcd6cc', c2: '#f1ede6', hi: '#ffffff', sombra: '#a59d92', migalha: true },
    maracuja: { c1: '#efc94a', c2: '#f8e08a', hi: '#fff6cf', sombra: '#c99a1c', sementes: true }
  };

  // Lado (através do vidro): creme liso com dobras de colher, bolhas e manchas.
  function brigLado(ctx, W, H, r, p) {
    noiseFill(ctx, W, H, r, p.c1, p.c2, 3, 5, 1.6);
    var hi = hex(p.hi), sb = hex(p.sombra), i;
    // dobras da colher: faixas onduladas, mais claras em cima e escuras embaixo
    var wob = fbm(r, W, H, 3, 2);
    for (i = 0; i < 6; i++) {
      var y0 = (i + r() * 0.6) * H / 6, amp = 4 + r() * 10, fq = (1 + ((r() * 2) | 0)) * Math.PI * 2 / W, ph = r() * 7, th = 8 + r() * 14;
      for (var dy = -1; dy <= 1; dy++) {
        var oy = y0 + dy * H;
        ctx.save(); ctx.filter = 'blur(' + (3 + r() * 3).toFixed(1) + 'px)';
        ctx.beginPath();
        for (var x = -10; x <= W + 10; x += 6) { var y = oy + Math.sin(x * fq + ph) * amp + (wob(x, oy) - 0.5) * 40; if (x < -9) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        ctx.lineWidth = th; ctx.strokeStyle = rgb(sb, 0.18); ctx.stroke();
        ctx.beginPath();
        for (x = -10; x <= W + 10; x += 6) { y = oy - th * 0.7 + Math.sin(x * fq + ph) * amp + (wob(x, oy) - 0.5) * 40; if (x < -9) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        ctx.lineWidth = th * 0.45; ctx.strokeStyle = rgb(hi, 0.26); ctx.stroke();
        ctx.restore();
      }
    }
    // bolhas de ar encostadas no vidro
    for (i = 0; i < 14; i++) {
      var bx = r() * W, by = r() * H, br = 2 + r() * 5;
      wrap(W, H, bx, by, br + 2, function (X, Y) {
        ctx.fillStyle = rgb(sb, 0.35); ctx.beginPath(); ctx.arc(X, Y, br, 0, 7); ctx.fill();
        ctx.strokeStyle = rgb(hi, 0.6); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(X, Y, br, Math.PI * 1.1, Math.PI * 1.7); ctx.stroke();
      });
    }
    if (p.migalha) crumbs(ctx, W, H, r, 260, ['#2a2322', '#3b3330', '#1c1716'], 1, 4.5);
    if (p.sementes) crumbs(ctx, W, H, r, 60, ['#2b1d0e', '#3d2a12'], 1.5, 3);
  }
  function crumbs(ctx, W, H, r, n, cols, smin, smax) {
    for (var i = 0; i < n; i++) {
      var x = r() * W, y = r() * H, s = smin + r() * (smax - smin), c = cols[(r() * cols.length) | 0], rot = r() * 3;
      wrap(W, H, x, y, s + 2, function (X, Y) {
        ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(X, Y, s, s * 0.7, rot, 0, 7); ctx.fill();
      });
    }
  }

  // Cima: redemoinhos de colher (rosetas) com brilho.
  function brigCima(ctx, W, H, r, p) {
    noiseFill(ctx, W, H, r, p.c1, p.c2, 3, 4, 1.4);
    var hi = hex(p.hi), sb = hex(p.sombra);
    var cells = 3;
    for (var gy = 0; gy < cells; gy++) for (var gx = 0; gx < cells; gx++) {
      var cx = (gx + 0.5 + (r() - 0.5) * 0.5) * W / cells, cy = (gy + 0.5 + (r() - 0.5) * 0.5) * H / cells, R = W / cells * (0.45 + r() * 0.15);
      var rot0 = r() * 7;
      wrap(W, H, cx, cy, R + 20, function (X, Y) {
        ctx.save(); ctx.translate(X, Y); ctx.rotate(rot0);
        for (var k = 0; k < 3; k++) {
          var rr = R * (1 - k * 0.28), a0 = k * 1.3, a1 = a0 + Math.PI * (1.1 + k * 0.1);
          ctx.filter = 'blur(2.5px)';
          ctx.lineCap = 'round';
          ctx.strokeStyle = rgb(sb, 0.22); ctx.lineWidth = 12; ctx.beginPath(); ctx.arc(2, 4, rr, a0, a1); ctx.stroke();
          ctx.strokeStyle = rgb(hi, 0.4); ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 0, rr, a0, a1); ctx.stroke();
        }
        ctx.filter = 'none';
        ctx.restore();
      });
    }
    if (p.migalha) crumbs(ctx, W, H, r, 200, ['#2a2322', '#3b3330', '#1c1716'], 1, 4.5);
    if (p.sementes) crumbs(ctx, W, H, r, 50, ['#2b1d0e', '#3d2a12'], 1.5, 3);
  }

  // ---------- RECHEIOS ----------
  var BROWNIE = { topo: '#6a3a22', lado: '#3a1d10', escuro: '#22100a', claro: '#8a5534', migalha: ['#2a140b', '#4a2716', '#5a311d', '#1c0c06'] };

  // Cubinho de brownie visto de frente com leve perspectiva (topo claro rachado + face).
  function brownieCube(ctx, r, s, faceOnly) {
    var w = s * (0.85 + r() * 0.3), h = s * (0.8 + r() * 0.3), top = faceOnly ? 0 : h * (0.22 + r() * 0.1);
    // face frontal
    ctx.save();
    roughRect(ctx, r, w, h, s * 0.08, true);
    var g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, '#4a2516'); g.addColorStop(1, BROWNIE.escuro);
    ctx.fillStyle = g; ctx.fill();
    ctx.clip();
    speckles(ctx, r, 0, 0, Math.max(w, h) * 0.6, Math.round(s * 1.4), BROWNIE.migalha, s * 0.015, s * 0.05);
    // furinhos (massa aerada)
    for (var i = 0; i < s * 0.25; i++) { ctx.fillStyle = 'rgba(10,4,2,0.55)'; ctx.beginPath(); ctx.arc((r() - 0.5) * w, (r() - 0.5) * h, s * (0.01 + r() * 0.025), 0, 7); ctx.fill(); }
    // topo crocante (casquinha mais clara e brilhante)
    if (top) {
      var tg = ctx.createLinearGradient(0, -h / 2, 0, -h / 2 + top);
      tg.addColorStop(0, '#8d5a3a'); tg.addColorStop(0.6, '#6b3d24'); tg.addColorStop(1, 'rgba(74,37,22,0)');
      ctx.fillStyle = tg; ctx.fillRect(-w, -h / 2 - 2, w * 2, top + 2);
      ctx.strokeStyle = 'rgba(30,12,5,0.6)'; ctx.lineWidth = Math.max(1, s * 0.015);
      for (i = 0; i < 4; i++) { ctx.beginPath(); var x = (r() - 0.5) * w; ctx.moveTo(x, -h / 2); ctx.lineTo(x + (r() - 0.5) * s * 0.3, -h / 2 + top * (0.4 + r() * 0.6)); ctx.stroke(); }
      gloss(ctx, -w * 0.15, -h / 2 + top * 0.35, w * 0.35, top * 0.25, 0, 0.35);
    }
    // borda iluminada à esquerda, sombra à direita
    var sg = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    sg.addColorStop(0, 'rgba(255,220,190,0.14)'); sg.addColorStop(0.3, 'rgba(0,0,0,0)'); sg.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = sg; ctx.fillRect(-w, -h, w * 2, h * 2);
    ctx.restore();
  }

  function brownieTapete(ctx, W, H, r) {
    noiseFill(ctx, W, H, r, '#1f0e07', '#4a2516', 6, 4, 1.4);
    speckles(ctx, r, W / 2, H / 2, W, 900, BROWNIE.migalha, 1, 3.5);
    // cubos em fileiras desencontradas, sem vão
    var rows = 4, cols = 4, s = W / cols;
    for (var ry = 0; ry < rows; ry++) for (var cx = 0; cx < cols; cx++) {
      var x = (cx + 0.5 + (ry % 2) * 0.5 + (r() - 0.5) * 0.25) * s, y = (ry + 0.5 + (r() - 0.5) * 0.2) * (H / rows), rot = (r() - 0.5) * 0.35, seed = r() * 1e9;
      wrap(W, H, x, y, s, function (X, Y) {
        ctx.save(); ctx.translate(X, Y); ctx.rotate(rot); brownieCube(ctx, rng(seed), s * 1.02, false); ctx.restore();
      });
    }
  }

  // Oreo (biscoito preto com recheio branco), sem marca: pedaço quebrado fosco, relevo parcial, às vezes o recheio.
  function shardP(r, rad, n, jag) {
    var p = new Path2D();
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.5, d = rad * (1 - jag + r() * jag * 2);
      if (i) p.lineTo(Math.cos(a) * d, Math.sin(a) * d); else p.moveTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    p.closePath();
    return p;
  }
  function oreoShard(ctx, r, s, withCream) {
    ctx.save();
    var p = shardP(r, s * 0.48, 9 + ((r() * 4) | 0), 0.36);
    var g = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
    g.addColorStop(0, '#3b3230'); g.addColorStop(0.5, '#241d1c'); g.addColorStop(1, '#151010');
    ctx.fillStyle = g; ctx.fill(p);
    ctx.save(); ctx.clip(p);
    speckles(ctx, r, 0, 0, s * 0.55, Math.round(s * 1.2), ['rgba(72,62,60,0.7)', 'rgba(10,6,6,0.6)'], s * 0.008, s * 0.022);
    if (r() < 0.6) {
      ctx.strokeStyle = 'rgba(88,76,72,0.45)'; ctx.lineWidth = Math.max(1, s * 0.02);
      var ox = (r() - 0.5) * s * 1.2, oy = (r() - 0.5) * s * 1.2, R0 = s * (0.5 + r() * 0.2);
      for (var k = 0; k < 18; k++) { var a = k / 18 * Math.PI * 2; ctx.beginPath(); ctx.ellipse(ox + Math.cos(a) * R0, oy + Math.sin(a) * R0, s * 0.05, s * 0.022, a, 0, 7); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(ox, oy, R0 * 0.8, 0, 7); ctx.stroke();
    }
    if (withCream) {
      var cy = (r() - 0.5) * s * 0.3, th = s * (0.08 + r() * 0.05);
      ctx.rotate((r() - 0.5) * 0.6);
      ctx.fillStyle = '#ebe5d8'; ctx.beginPath(); ctx.moveTo(-s, cy);
      for (var x = -s; x <= s; x += s / 10) ctx.lineTo(x, cy + (r() - 0.5) * s * 0.03);
      for (x = s; x >= -s; x -= s / 10) ctx.lineTo(x, cy + th + (r() - 0.5) * s * 0.03);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.fillRect(-s, cy + th * 0.65, s * 2, th * 0.35);
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(115,102,98,0.35)'; ctx.lineWidth = Math.max(1, s * 0.02); ctx.stroke(p);
    ctx.restore();
  }
  function oreoTapete(ctx, W, H, r) {
    noiseFill(ctx, W, H, r, '#120d0c', '#2e2624', 6, 4, 1.5);
    speckles(ctx, r, W / 2, H / 2, W, 500, ['#f2eee4', '#d9d3c8', '#3b3330'], 1, 3.5);
    for (var i = 0; i < 70; i++) {
      var x = r() * W, y = r() * H, s = 44 + r() * 50, rot = r() * 7, seed = r() * 1e9, cream = r() < 0.4;
      wrap(W, H, x, y, s, function (X, Y) { ctx.save(); ctx.translate(X, Y); ctx.rotate(rot); oreoShard(ctx, rng(seed), s, cream); ctx.restore(); });
    }
    // creme esmagado entre os pedaços
    for (i = 0; i < 18; i++) {
      var cx = r() * W, cyy = r() * H, cr = 4 + r() * 7, crot = r() * 7, cseed = r() * 1e9;
      wrap(W, H, cx, cyy, cr * 2, function (X, Y) {
        ctx.save(); ctx.translate(X, Y); ctx.rotate(crot); ctx.scale(1.8, 0.8); shardPath(ctx, rng(cseed), cr, 7, 0.35);
        ctx.fillStyle = 'rgba(240,235,224,0.92)'; ctx.fill(); ctx.restore();
      });
    }
  }

  // Wafer coberto (KitKat/Bis), sem marca. Corte mostra camadas de wafer.
  function waferChunk(ctx, r, w, h, pal, cut) {
    ctx.save();
    roughRect(ctx, r, w, h, Math.min(w, h) * 0.06, true);
    var g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, pal.claro); g.addColorStop(0.35, pal.base); g.addColorStop(1, pal.escuro);
    ctx.fillStyle = g; ctx.fill(); ctx.clip();
    // sulco do dedo (barra) ou quadriculado (bis)
    if (pal.sulco) { ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(-w / 2, -h / 2 + h * 0.18, w, h * 0.06); ctx.fillStyle = 'rgba(255,230,200,0.18)'; ctx.fillRect(-w / 2, -h / 2 + h * 0.24, w, h * 0.04); }
    if (cut) {
      // ponta quebrada: wafer à mostra
      var cw = w * (0.28 + r() * 0.2), x0 = cut > 0 ? w / 2 - cw : -w / 2;
      var mg = h * 0.13;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x0 + (cut > 0 ? r() * 6 : cw - r() * 6), -h / 2 + mg);
      for (var k = 0; k <= 6; k++) ctx.lineTo(x0 + (cut > 0 ? (r() - 0.5) * 10 : cw + (r() - 0.5) * 10), -h / 2 + mg + (h - 2 * mg) * k / 6);
      ctx.lineTo(cut > 0 ? w / 2 + 2 : -w / 2 - 2, h / 2 - mg); ctx.lineTo(cut > 0 ? w / 2 + 2 : -w / 2 - 2, -h / 2 + mg); ctx.closePath();
      ctx.fillStyle = pal.wafer; ctx.fill(); ctx.clip();
      var lines = pal.camadas;
      for (k = 1; k < lines; k++) { ctx.fillStyle = pal.recheio; ctx.fillRect(x0 - 10, -h / 2 + mg + (h - 2 * mg) * k / lines - h * 0.018, cw + 20, h * 0.036); }
      var sg = ctx.createLinearGradient(x0, 0, x0 + cw, 0); sg.addColorStop(cut > 0 ? 0 : 1, 'rgba(60,30,10,0.35)'); sg.addColorStop(cut > 0 ? 1 : 0, 'rgba(60,30,10,0)'); ctx.fillStyle = sg; ctx.fillRect(x0 - 10, -h, cw + 20, h * 2);
      // alvéolos do wafer
      ctx.fillStyle = 'rgba(120,70,30,0.35)';
      for (k = 0; k < 20; k++) { ctx.beginPath(); ctx.arc(x0 + r() * cw, -h / 2 + mg + r() * (h - 2 * mg), 1 + r() * 1.5, 0, 7); ctx.fill(); }
      ctx.restore();
    }
    gloss(ctx, -w * 0.1, -h * 0.28, w * 0.35, h * 0.1, 0, 0.35);
    ctx.restore();
  }
  var KITKAT = { base: '#6b391b', claro: '#8c5330', escuro: '#3e1d0b', wafer: '#d9ae74', recheio: '#9a6738', camadas: 4, sulco: true };
  // Bis: chocolate ao leite (mais claro e avermelhado que o KitKat), wafer bem claro.
  var BIS = { base: '#8e5733', claro: '#bb8253', escuro: '#5c3319', wafer: '#efd6a6', recheio: '#b88651' };

  function waferTapete(ctx, W, H, r, pal, wmin, wmax, ratio, peca, pCorte) {
    peca = peca || waferChunk;
    noiseFill(ctx, W, H, r, pal.escuro, pal.base, 6, 4, 1.3);
    speckles(ctx, r, W / 2, H / 2, W, 500, [pal.wafer, pal.escuro, pal.claro], 1, 3);
    for (var i = 0; i < 62; i++) {
      var x = r() * W, y = r() * H, w = wmin + r() * (wmax - wmin), h = w / ratio * (0.8 + r() * 0.4), rot = (r() - 0.5) * 1.4 + (r() < 0.3 ? Math.PI / 2 : 0), seed = r() * 1e9;
      // (o KitKat não sorteia o "2", para a arte dele sair igual à anterior)
      var cut = r() < (pCorte || 0.45) ? (peca !== waferChunk && r() < 0.2 ? 2 : (r() < 0.5 ? 1 : -1)) : 0;
      wrap(W, H, x, y, w, function (X, Y) { ctx.save(); ctx.translate(X, Y); ctx.rotate(rot); peca(ctx, rng(seed), w, h, pal, cut); ctx.restore(); });
    }
  }

  // Bis (sem marca), para não confundir com o KitKat: bloquinho curto (quase quadrado) de chocolate ao leite,
  // tampa em waffle (grade de quadradinhos em relevo com uma bolinha funda no meio) e, quando quebrado, o wafer
  // aparece como favo de quadradinhos claros. O KitKat continua barra longa e lisa, com sulco e wafer em camadas.
  // cut: 0 inteiro, 1 quebrado à direita, -1 à esquerda, 2 dos dois lados.
  function bisChunk(ctx, r, w, h, pal, cut) {
    ctx.save();
    roughRect(ctx, r, w, h, Math.min(w, h) * 0.05, true);
    var g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    g.addColorStop(0, pal.claro); g.addColorStop(0.5, pal.base); g.addColorStop(1, pal.escuro);
    ctx.fillStyle = g; ctx.fill();
    ctx.save(); ctx.clip();
    // waffle da tampa
    var m = Math.min(w, h) * 0.11, passo = h * 0.27;
    var cols = Math.max(3, Math.round((w - 2 * m) / passo)), rows = Math.max(2, Math.round((h - 2 * m) / passo));
    var cw = (w - 2 * m) / cols, ch = (h - 2 * m) / rows, gap = Math.max(1.2, Math.min(cw, ch) * 0.2), rr = gap * 0.6;
    var topo = rgb(shade(hex(pal.base), 0.1)), luz = 'rgba(255,228,196,0.4)';
    for (var i = 0; i < cols; i++) for (var j = 0; j < rows; j++) {
      var x = -w / 2 + m + i * cw + gap / 2, y = -h / 2 + m + j * ch + gap / 2, qw = cw - gap, qh = ch - gap;
      ctx.fillStyle = 'rgba(38,16,4,0.5)'; roundRect(ctx, x + gap * 0.45, y + gap * 0.45, qw, qh, rr); ctx.fill();
      ctx.fillStyle = topo; roundRect(ctx, x, y, qw, qh, rr); ctx.fill();
      ctx.fillStyle = luz; roundRect(ctx, x, y, qw, qh * 0.32, rr); ctx.fill();
      ctx.fillStyle = 'rgba(46,20,6,0.45)'; ctx.beginPath(); ctx.arc(x + qw / 2 + gap * 0.12, y + qh / 2 + gap * 0.12, Math.min(qw, qh) * 0.2, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,228,196,0.25)'; ctx.beginPath(); ctx.arc(x + qw / 2 - gap * 0.1, y + qh / 2 - gap * 0.1, Math.min(qw, qh) * 0.1, 0, 7); ctx.fill();
    }
    // pontas quebradas: favo de wafer
    var lados = cut === 2 ? [1, -1] : (cut ? [cut] : []);
    lados.forEach(function (lado) {
      var bw = w * (0.24 + r() * 0.12), x0 = lado > 0 ? w / 2 - bw : -w / 2, borda = lado > 0 ? x0 : x0 + bw;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(borda + (r() - 0.5) * bw * 0.3, -h / 2 - 2);
      for (var k = 1; k < 6; k++) ctx.lineTo(borda + (r() - 0.5) * bw * 0.5, -h / 2 + h * k / 6);
      ctx.lineTo(borda + (r() - 0.5) * bw * 0.3, h / 2 + 2);
      ctx.lineTo(lado > 0 ? w / 2 + 2 : -w / 2 - 2, h / 2 + 2); ctx.lineTo(lado > 0 ? w / 2 + 2 : -w / 2 - 2, -h / 2 - 2);
      ctx.closePath();
      ctx.fillStyle = pal.wafer; ctx.fill(); ctx.clip();
      var p = Math.max(3, h * 0.15), lw = Math.max(1, p * 0.22);
      ctx.fillStyle = pal.recheio;
      for (var gx = x0 - p; gx < x0 + bw + p; gx += p) ctx.fillRect(gx, -h / 2, lw, h);
      for (var gy = -h / 2 + p * 0.5; gy < h / 2; gy += p) ctx.fillRect(x0 - p, gy, bw + 2 * p, lw);
      ctx.fillStyle = 'rgba(255,248,226,0.35)';
      for (gx = x0 - p; gx < x0 + bw + p; gx += p) for (gy = -h / 2 + p * 0.5; gy < h / 2; gy += p) ctx.fillRect(gx + lw, gy + lw, p * 0.3, p * 0.3);
      var sg = ctx.createLinearGradient(borda, 0, lado > 0 ? w / 2 : -w / 2, 0);
      sg.addColorStop(0, 'rgba(70,36,12,0.4)'); sg.addColorStop(0.5, 'rgba(70,36,12,0)'); ctx.fillStyle = sg; ctx.fillRect(-w, -h, w * 2, h * 2);
      ctx.restore();
    });
    ctx.restore();
    gloss(ctx, -w * 0.12, -h * 0.3, w * 0.3, h * 0.1, 0, 0.3);
    ctx.restore();
  }

  // ---------- FRUTAS ----------
  // Morango cortado ao meio (de comprido): casca vermelha, polpa clara com veios, miolo branco.
  // Folhinhas verdes (cálice) no topo do morango: o que mais diferencia morango de semente de romã no copo pequeno.
  function strawberryLeaves(ctx, r, s, y, abre) {
    ctx.save(); ctx.translate(0, y);
    var n = 6;
    for (var k = 0; k < n; k++) {
      var a = -Math.PI / 2 + (k / (n - 1) - 0.5) * (abre || 2.6) + (r() - 0.5) * 0.25, L = s * (0.2 + r() * 0.08), lw = s * 0.07;
      ctx.save(); ctx.rotate(a + Math.PI / 2);
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(lw, -L * 0.45, 0, -L); ctx.quadraticCurveTo(-lw, -L * 0.45, 0, 0); ctx.closePath();
      var g = ctx.createLinearGradient(0, 0, 0, -L); g.addColorStop(0, '#2f7a22'); g.addColorStop(1, '#5fb83c');
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = 'rgba(190,240,150,0.55)'; ctx.lineWidth = Math.max(1, s * 0.01);
      ctx.beginPath(); ctx.moveTo(0, -L * 0.1); ctx.lineTo(0, -L * 0.8); ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#3d8a2a'; ctx.beginPath(); ctx.ellipse(0, -s * 0.02, s * 0.06, s * 0.035, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
  function strawberryHalf(ctx, r, s, folhas) {
    var w = s * (0.78 + r() * 0.12), h = s;
    ctx.save();
    function shape(k) {
      ctx.beginPath();
      ctx.moveTo(0, h * 0.5 * k);
      ctx.bezierCurveTo(-w * 0.55 * k, h * 0.2 * k, -w * 0.62 * k, -h * 0.42 * k, -w * 0.18 * k, -h * 0.5 * k);
      ctx.quadraticCurveTo(0, -h * 0.44 * k, w * 0.18 * k, -h * 0.5 * k);
      ctx.bezierCurveTo(w * 0.62 * k, -h * 0.42 * k, w * 0.55 * k, h * 0.2 * k, 0, h * 0.5 * k);
      ctx.closePath();
    }
    shape(1);
    var g = ctx.createRadialGradient(0, -h * 0.1, s * 0.05, 0, 0, s * 0.6);
    g.addColorStop(0, '#d81e34'); g.addColorStop(1, '#a5101f');
    ctx.fillStyle = g; ctx.fill();
    // polpa
    shape(0.86);
    var pg = ctx.createRadialGradient(0, -h * 0.12, s * 0.02, 0, -h * 0.05, s * 0.48);
    pg.addColorStop(0, '#fde0dc'); pg.addColorStop(0.35, '#f59aa0'); pg.addColorStop(0.75, '#ea4a57'); pg.addColorStop(1, '#d82638');
    ctx.fillStyle = pg; ctx.fill();
    ctx.save(); ctx.clip();
    // veios do miolo para a casca
    ctx.strokeStyle = 'rgba(255,240,236,0.6)'; ctx.lineWidth = Math.max(1, s * 0.018); ctx.lineCap = 'round';
    for (var k = 0; k < 9; k++) {
      var a = -Math.PI / 2 + (k / 8 - 0.5) * 2.6;
      ctx.beginPath(); ctx.moveTo(0, -h * 0.12); ctx.quadraticCurveTo(Math.cos(a) * s * 0.2, -h * 0.12 + Math.sin(a) * s * 0.15 + s * 0.08, Math.cos(a + 0.2) * s * 0.42, -h * 0.05 + Math.sin(a) * s * 0.42 + s * 0.15); ctx.stroke();
    }
    // miolo central claro
    ctx.fillStyle = 'rgba(255,236,232,0.5)';
    ctx.beginPath(); ctx.ellipse(0, -h * 0.08, s * 0.05, s * 0.18, 0, 0, 7); ctx.fill();
    // pontinhos das sementes na borda da polpa
    ctx.fillStyle = 'rgba(250,220,150,0.9)';
    for (k = 0; k < 16; k++) { var t = k / 16 * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(t) * w * 0.4, Math.sin(t) * h * 0.4, s * 0.012, 0, 7); ctx.fill(); }
    ctx.restore();
    // brilho de suco
    gloss(ctx, -w * 0.15, -h * 0.18, w * 0.16, h * 0.08, -0.4, 0.3);
    if (folhas) strawberryLeaves(ctx, r, s, -h * 0.47);
    ctx.restore();
  }
  // Quarto de morango (vista de lado): formato de cone do morango, metade com a casca cheia de sementes amarelas
  // e metade com a face cortada clara. Substitui o pedaço poligonal, que parecia semente de romã.
  function strawberryWedge(ctx, r, s, folhas) {
    var w = s * 0.62, h = s * 0.9;
    ctx.save();
    function shape() {
      ctx.beginPath();
      ctx.moveTo(0, h * 0.5);
      ctx.bezierCurveTo(-w * 0.6, h * 0.15, -w * 0.62, -h * 0.42, -w * 0.15, -h * 0.5);
      ctx.lineTo(w * 0.15, -h * 0.5);
      ctx.bezierCurveTo(w * 0.62, -h * 0.42, w * 0.6, h * 0.15, 0, h * 0.5);
      ctx.closePath();
    }
    shape();
    var g = ctx.createRadialGradient(-w * 0.2, -h * 0.15, s * 0.04, 0, 0, s * 0.6);
    g.addColorStop(0, '#f23a4a'); g.addColorStop(0.6, '#cc1529'); g.addColorStop(1, '#8e0b19');
    ctx.fillStyle = g; ctx.fill();
    ctx.save(); ctx.clip();
    // face cortada à direita
    ctx.beginPath(); ctx.moveTo(w * 0.04, -h * 0.55); ctx.quadraticCurveTo(-w * 0.04, 0, w * 0.02, h * 0.55); ctx.lineTo(w, h * 0.55); ctx.lineTo(w, -h * 0.55); ctx.closePath();
    var pg = ctx.createLinearGradient(0, 0, w * 0.5, 0);
    pg.addColorStop(0, '#fbd6d4'); pg.addColorStop(0.45, '#f3878f'); pg.addColorStop(1, '#de3446');
    ctx.fillStyle = pg; ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,236,0.55)'; ctx.lineWidth = Math.max(1, s * 0.014); ctx.lineCap = 'round';
    for (var k = 0; k < 4; k++) { var yy = -h * 0.3 + k * h * 0.2; ctx.beginPath(); ctx.moveTo(w * 0.06, yy); ctx.quadraticCurveTo(w * 0.2, yy + h * 0.04, w * 0.4, yy + h * 0.1); ctx.stroke(); }
    // sementes na casca (em fileiras, com covinha)
    for (var j = 0; j < 7; j++) for (var i = 0; i < 3; i++) {
      var x = -w * 0.42 + i * w * 0.15 + (j % 2) * w * 0.07, y = -h * 0.38 + j * h * 0.12;
      if (x > -w * 0.02) continue;
      ctx.fillStyle = 'rgba(110,8,18,0.55)'; ctx.beginPath(); ctx.ellipse(x, y + 1, s * 0.028, s * 0.02, 0.4, 0, 7); ctx.fill();
      ctx.fillStyle = '#f5d76a'; ctx.beginPath(); ctx.ellipse(x, y, s * 0.017, s * 0.011, 0.4, 0, 7); ctx.fill();
    }
    ctx.restore();
    gloss(ctx, -w * 0.25, -h * 0.2, w * 0.12, h * 0.1, -0.3, 0.55);
    if (folhas) strawberryLeaves(ctx, r, s * 0.8, -h * 0.48, 2.2);
    ctx.restore();
  }
  // Fatia transversal (redonda): anel vermelho, centro claro em estrela.
  function strawberrySlice(ctx, r, s) {
    ctx.save();
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.48, s * 0.44, 0, 0, 7);
    ctx.fillStyle = '#b8122a'; ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.41, s * 0.37, 0, 0, 7);
    var g = ctx.createRadialGradient(0, 0, s * 0.03, 0, 0, s * 0.42);
    g.addColorStop(0, '#fbd9d6'); g.addColorStop(0.3, '#f2858d'); g.addColorStop(0.75, '#df3446'); g.addColorStop(1, '#c81c31');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(255,235,232,0.28)'; ctx.lineWidth = Math.max(1, s * 0.016);
    for (var k = 0; k < 10; k++) { var a = k / 10 * Math.PI * 2 + r() * 0.3; ctx.beginPath(); ctx.moveTo(Math.cos(a) * s * 0.1, Math.sin(a) * s * 0.1); ctx.quadraticCurveTo(Math.cos(a + 0.2) * s * 0.22, Math.sin(a + 0.2) * s * 0.2, Math.cos(a) * s * 0.33, Math.sin(a) * s * 0.29); ctx.stroke(); }
    ctx.fillStyle = 'rgba(250,215,140,0.95)';
    for (k = 0; k < 14; k++) { a = k / 14 * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(a) * s * 0.4, Math.sin(a) * s * 0.36, s * 0.014, 0, 7); ctx.fill(); }
    gloss(ctx, -s * 0.12, -s * 0.14, s * 0.18, s * 0.08, -0.4, 0.5);
    ctx.restore();
  }

  // Uva verde: metade cortada no comprido ou inteira. Oval alongado (não bola), ponta do cabinho e casca fina,
  // para não ser confundida com bolinha ou rodela de limão.
  function grapeOval(ctx, rx, ry) { // oval levemente mais largo embaixo (formato de uva)
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.bezierCurveTo(rx * 0.62, -ry, rx * 1.02, -ry * 0.42, rx, ry * 0.12);
    ctx.bezierCurveTo(rx * 0.98, ry * 0.68, rx * 0.56, ry, 0, ry);
    ctx.bezierCurveTo(-rx * 0.56, ry, -rx * 0.98, ry * 0.68, -rx, ry * 0.12);
    ctx.bezierCurveTo(-rx * 1.02, -ry * 0.42, -rx * 0.62, -ry, 0, -ry);
    ctx.closePath();
  }
  function grapeHalf(ctx, r, s) {
    var rx = s * (0.3 + r() * 0.03), ry = s * 0.46;
    ctx.save();
    // casca (aparece como meia-lua embaixo: a metade tem volume)
    ctx.save(); ctx.translate(0, s * 0.035); grapeOval(ctx, rx * 1.02, ry);
    ctx.fillStyle = '#4f9a24'; ctx.fill(); ctx.restore();
    grapeOval(ctx, rx, ry);
    ctx.fillStyle = '#76bd34'; ctx.fill();
    // polpa translúcida
    ctx.save(); grapeOval(ctx, rx * 0.88, ry * 0.92); ctx.clip();
    var g = ctx.createRadialGradient(0, -ry * 0.05, s * 0.02, 0, 0, ry);
    g.addColorStop(0, '#f3fde0'); g.addColorStop(0.4, '#d5f59e'); g.addColorStop(0.8, '#a9e05e'); g.addColorStop(1, '#8ccf44');
    ctx.fillStyle = g; ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
    // feixe central do cabinho até o meio e fibras finas no comprido
    ctx.strokeStyle = 'rgba(255,255,236,0.75)'; ctx.lineWidth = Math.max(1, s * 0.022); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -ry * 0.85); ctx.quadraticCurveTo(rx * 0.06, -ry * 0.3, 0, ry * 0.25); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,226,0.3)'; ctx.lineWidth = Math.max(1, s * 0.012);
    for (var k = -2; k <= 2; k++) { if (!k) continue; ctx.beginPath(); ctx.moveTo(0, -ry * 0.8); ctx.quadraticCurveTo(k * rx * 0.42, -ry * 0.1, k * rx * 0.16, ry * 0.75); ctx.stroke(); }
    ctx.restore();
    gloss(ctx, -rx * 0.35, -ry * 0.3, rx * 0.22, ry * 0.3, 0.2, 0.55);
    ctx.restore();
  }
  function grapeWhole(ctx, r, s) {
    var rx = s * 0.33, ry = s * 0.47;
    ctx.save();
    grapeOval(ctx, rx, ry);
    var g = ctx.createRadialGradient(-rx * 0.3, -ry * 0.3, s * 0.02, 0, ry * 0.1, ry * 1.1);
    g.addColorStop(0, '#f1fdd6'); g.addColorStop(0.35, '#c4ee86'); g.addColorStop(0.75, '#84c93f'); g.addColorStop(1, '#4f9423');
    ctx.fillStyle = g; ctx.fill();
    // brilho de translucidez embaixo (luz atravessando a uva)
    ctx.save(); grapeOval(ctx, rx, ry); ctx.clip();
    gloss(ctx, rx * 0.15, ry * 0.55, rx * 0.6, ry * 0.25, 0, 0.28);
    ctx.strokeStyle = 'rgba(250,255,225,0.2)'; ctx.lineWidth = Math.max(1, s * 0.01);
    for (var k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(k * rx * 0.1, -ry * 0.9); ctx.quadraticCurveTo(k * rx * 0.75, 0, k * rx * 0.2, ry * 0.95); ctx.stroke(); }
    ctx.restore();
    // ponta do cabinho
    ctx.fillStyle = '#7a6a2c'; ctx.beginPath(); ctx.ellipse(0, -ry * 0.97, s * 0.035, s * 0.022, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#5b4f1e'; ctx.beginPath(); ctx.ellipse(0, -ry * 0.99, s * 0.015, s * 0.01, 0, 0, 7); ctx.fill();
    gloss(ctx, -rx * 0.38, -ry * 0.38, rx * 0.2, ry * 0.32, 0.25, 0.9);
    ctx.restore();
  }

  // Banana em rodela (vista inclinada): borda creme, miolo com pontinhos.
  function bananaSlice(ctx, r, s, tilt) {
    var rx = s * 0.46, ry = rx * (tilt || 1);
    ctx.save();
    // espessura (lado)
    ctx.fillStyle = '#e3cc79';
    ctx.beginPath(); ctx.ellipse(0, s * 0.07, rx, ry, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, 7);
    var g = ctx.createRadialGradient(0, 0, s * 0.02, 0, 0, rx);
    g.addColorStop(0, '#fbf3c9'); g.addColorStop(0.55, '#f6e9a9'); g.addColorStop(0.9, '#efdc8c'); g.addColorStop(1, '#d9bf62');
    ctx.fillStyle = g; ctx.fill();
    ctx.save(); ctx.scale(1, ry / rx);
    ctx.strokeStyle = 'rgba(200,170,90,0.35)'; ctx.lineWidth = Math.max(1, s * 0.015);
    for (var k = 0; k < 12; k++) { var a = k / 12 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(Math.cos(a) * rx * 0.25, Math.sin(a) * rx * 0.25); ctx.lineTo(Math.cos(a) * rx * 0.85, Math.sin(a) * rx * 0.85); ctx.stroke(); }
    // estrela de 3 pontas com sementinhas
    ctx.fillStyle = 'rgba(230,205,140,0.9)';
    for (k = 0; k < 3; k++) { a = k / 3 * Math.PI * 2 + 0.3; ctx.beginPath(); ctx.ellipse(Math.cos(a) * rx * 0.12, Math.sin(a) * rx * 0.12, rx * 0.14, rx * 0.05, a, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#5b4426';
    for (k = 0; k < 9; k++) { a = k / 9 * Math.PI * 2; var d = rx * (0.08 + (k % 3) * 0.05); ctx.beginPath(); ctx.arc(Math.cos(a) * d, Math.sin(a) * d, s * 0.012, 0, 7); ctx.fill(); }
    ctx.restore();
    gloss(ctx, -rx * 0.3, -ry * 0.35, rx * 0.3, ry * 0.12, -0.3, 0.45);
    ctx.restore();
  }

  function frutaTapete(ctx, W, H, r, fundo1, fundo2, n, smin, smax, draw) {
    noiseFill(ctx, W, H, r, fundo1, fundo2, 5, 4, 1.4);
    for (var i = 0; i < n; i++) {
      var x = r() * W, y = r() * H, s = smin + r() * (smax - smin), rot = r() * 7, seed = r() * 1e9, kind = r();
      wrap(W, H, x, y, s * 0.7, function (X, Y) {
        ctx.save(); ctx.translate(X, Y); ctx.rotate(rot);
        ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
        draw(ctx, rng(seed), s, kind); ctx.restore();
      });
    }
  }

  // ---------- TOPPINGS ----------
  function ferrero(ctx, r, s) {
    var R = s * 0.36;
    ctx.save();
    // forminha dourada amassada
    ctx.beginPath();
    for (var k = 0; k <= 24; k++) { var a = Math.PI * (k / 24), rr = R * 1.18 + (k % 2 ? 3 : -2); var x = -Math.cos(a) * rr, y = R * 0.15 + Math.sin(a) * rr * 0.75; if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.closePath();
    var gg = ctx.createLinearGradient(-R, 0, R, 0);
    gg.addColorStop(0, '#8a6514'); gg.addColorStop(0.3, '#f2d36b'); gg.addColorStop(0.5, '#fff1b0'); gg.addColorStop(0.7, '#c99a2a'); gg.addColorStop(1, '#6e4f0e');
    ctx.fillStyle = gg; ctx.fill();
    ctx.strokeStyle = 'rgba(90,60,10,0.45)'; ctx.lineWidth = 1.2;
    for (k = 0; k < 12; k++) { a = Math.PI * (k / 12 + 0.04); ctx.beginPath(); ctx.moveTo(-Math.cos(a) * R * 0.7, R * 0.2 + Math.sin(a) * R * 0.4); ctx.lineTo(-Math.cos(a) * R * 1.15, R * 0.15 + Math.sin(a) * R * 0.85); ctx.stroke(); }
    // bola com avelã picada
    ctx.beginPath(); ctx.arc(0, 0, R, 0, 7);
    var g = ctx.createRadialGradient(-R * 0.35, -R * 0.4, R * 0.1, 0, 0, R);
    g.addColorStop(0, '#a26a3c'); g.addColorStop(0.6, '#6b3e1e'); g.addColorStop(1, '#3a1f0c');
    ctx.fillStyle = g; ctx.fill();
    ctx.save(); ctx.clip();
    for (k = 0; k < 70; k++) {
      var t = r() * 7, d = Math.sqrt(r()) * R, bx = Math.cos(t) * d, by = Math.sin(t) * d, bs = R * (0.06 + r() * 0.08);
      var lit = 0.35 + 0.65 * Math.max(0, 1 - Math.hypot(bx + R * 0.35, by + R * 0.4) / (R * 1.6));
      ctx.fillStyle = rgb(mix([60, 30, 12], [214, 160, 100], lit * (0.6 + r() * 0.4)));
      ctx.beginPath(); ctx.ellipse(bx, by, bs, bs * 0.7, r() * 3, 0, 7); ctx.fill();
    }
    ctx.restore();
    gloss(ctx, -R * 0.38, -R * 0.42, R * 0.28, R * 0.16, -0.6, 0.5);
    ctx.restore();
  }
  // Kinder Bueno visto de frente (a face de cima da barra): gomos de wafer arredondados com listras de chocolate
  // na diagonal. Desenhado deitado; no copo o motor gira (giro do mapa) e ele fica em pé, gomos empilhados,
  // com a ponta mordida (creme de avelã aparecendo) para cima. Antes era o perfil da barra, que em pé virava um "S".
  function kinderBueno(ctx, r, s, segs) {
    var n = segs === 1 ? 1 : 2, gw = s * 0.4, h = s * 0.27, gap = s * 0.025, w = n * gw + (n - 1) * gap;
    ctx.save();
    var gomo = function (x0) { var p = new Path2D(); roundRectPath(p, x0, -h / 2, gw, h, h * 0.42); return p; };
    var gomos = [];
    for (var k = 0; k < n; k++) gomos.push(gomo(-w / 2 + k * (gw + gap)));
    // emenda de chocolate entre os gomos e base escura (sombra da barra)
    ctx.fillStyle = '#4a2612'; roundRect(ctx, -w / 2 + gw * 0.2, -h * 0.44, w - gw * 0.4, h * 0.88, h * 0.2); ctx.fill();
    ctx.save(); ctx.translate(0, h * 0.06); gomos.forEach(function (p) { ctx.fillStyle = '#5a3018'; ctx.fill(p); }); ctx.restore();
    gomos.forEach(function (p, i) {
      var gx = -w / 2 + i * (gw + gap);
      ctx.save(); ctx.clip(p);
      // wafer cilíndrico: claro no meio, tostado nas bordas
      var g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      g.addColorStop(0, '#b77f45'); g.addColorStop(0.3, '#ecd1a0'); g.addColorStop(0.5, '#f7e6c4'); g.addColorStop(0.75, '#dcb57d'); g.addColorStop(1, '#a8703a');
      ctx.fillStyle = g; ctx.fillRect(-w, -h, w * 2, h * 2);
      // quadriculado do wafer
      ctx.strokeStyle = 'rgba(160,110,55,0.28)'; ctx.lineWidth = Math.max(1, s * 0.006);
      for (var x = -w / 2; x < w / 2; x += s * 0.03) { ctx.beginPath(); ctx.moveTo(x, -h); ctx.lineTo(x, h); ctx.stroke(); }
      for (var y = -h / 2; y < h / 2; y += s * 0.03) { ctx.beginPath(); ctx.moveTo(-w, y); ctx.lineTo(w, y); ctx.stroke(); }
      // listras de chocolate ao leite na diagonal
      ctx.strokeStyle = '#5b2f14'; ctx.lineCap = 'round';
      for (var j = -6; j < 26; j++) {
        var xs = -w / 2 + j * s * 0.052 + (r() - 0.5) * s * 0.008;
        ctx.lineWidth = s * (0.014 + r() * 0.006);
        ctx.beginPath(); ctx.moveTo(xs - h * 0.55, h * 0.6); ctx.lineTo(xs + h * 0.55, -h * 0.6); ctx.stroke();
      }
      // volume: sombra nas pontas do gomo
      var v = ctx.createLinearGradient(gx, 0, gx + gw, 0);
      v.addColorStop(0, 'rgba(60,30,10,0.35)'); v.addColorStop(0.18, 'rgba(60,30,10,0)'); v.addColorStop(0.82, 'rgba(60,30,10,0)'); v.addColorStop(1, 'rgba(60,30,10,0.35)');
      ctx.fillStyle = v; ctx.fillRect(-w, -h, w * 2, h * 2);
      ctx.restore();
      gloss(ctx, gx + gw * 0.45, -h * 0.2, gw * 0.32, h * 0.08, 0, 0.6);
    });
    // ponta mordida (direita, vira o topo quando em pé): creme de avelã
    var xr = w / 2;
    ctx.save(); ctx.clip(gomos[n - 1]);
    ctx.fillStyle = '#f2e3c4'; ctx.beginPath(); ctx.ellipse(xr, 0, gw * 0.16, h * 0.46, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#b07a46'; ctx.beginPath(); ctx.ellipse(xr, 0, gw * 0.1, h * 0.3, 0, 0, 7); ctx.fill();
    ctx.restore();
    ctx.restore();
  }
  function roundRectPath(p, x, y, w, h, rr) {
    p.moveTo(x + rr, y); p.lineTo(x + w - rr, y); p.quadraticCurveTo(x + w, y, x + w, y + rr);
    p.lineTo(x + w, y + h - rr); p.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    p.lineTo(x + rr, y + h); p.quadraticCurveTo(x, y + h, x, y + h - rr);
    p.lineTo(x, y + rr); p.quadraticCurveTo(x, y, x + rr, y); p.closePath();
  }
  function oreoCookie(ctx, r, s, mode) {
    var R = s * 0.42;
    ctx.save();
    if (mode === 'lado') {
      // em pé, visto de lado inclinado: duas bolachas e recheio
      ctx.rotate((r() - 0.5) * 0.5);
      var th = R * 0.26;
      ctx.fillStyle = '#1a1414'; roundRect(ctx, -R, -th * 1.5, R * 2, th, th * 0.4); ctx.fill();
      ctx.fillStyle = '#f5f1e8'; roundRect(ctx, -R * 0.96, -th * 0.55, R * 1.92, th * 0.7, th * 0.2); ctx.fill();
      ctx.fillStyle = '#1a1414'; roundRect(ctx, -R, th * 0.1, R * 2, th, th * 0.4); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(-R * 0.9, -th * 1.4, R * 1.8, th * 0.2);
      ctx.restore(); return;
    }
    ctx.beginPath();
    if (mode === 'meia') { ctx.arc(0, 0, R, Math.PI * 0.05, Math.PI * 1.05); for (var k = 0; k <= 8; k++) ctx.lineTo(-R + (2 * R * k) / 8, -R * 0.05 + (r() - 0.5) * R * 0.18); ctx.closePath(); }
    else ctx.arc(0, 0, R, 0, 7);
    var g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, R * 0.1, 0, 0, R);
    g.addColorStop(0, '#3d3433'); g.addColorStop(1, '#141010');
    ctx.fillStyle = g; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.strokeStyle = 'rgba(95,82,78,0.7)'; ctx.lineWidth = Math.max(1, s * 0.012);
    ctx.beginPath(); ctx.arc(0, 0, R * 0.9, 0, 7); ctx.stroke();
    for (k = 0; k < 20; k++) {
      var a = k / 20 * Math.PI * 2;
      ctx.save(); ctx.translate(Math.cos(a) * R * 0.78, Math.sin(a) * R * 0.78); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(-R * 0.05, 0); ctx.quadraticCurveTo(0, -R * 0.06, R * 0.05, 0); ctx.quadraticCurveTo(0, R * 0.06, -R * 0.05, 0); ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(0, 0, R * 0.5, 0, 7); ctx.stroke();
    for (k = 0; k < 8; k++) { a = k / 8 * Math.PI * 2; ctx.beginPath(); ctx.ellipse(Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.3, R * 0.1, R * 0.045, a, 0, 7); ctx.stroke(); }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, R - 1, Math.PI * 1.1, Math.PI * 1.6); ctx.stroke();
    if (mode === 'meia') { ctx.fillStyle = '#f5f1e8'; ctx.fillRect(-R * 0.85, -R * 0.12, R * 1.7, R * 0.08); }
    ctx.restore();
  }
  function tube(ctx, r, s, pal) {
    var L = s * (0.78 + r() * 0.18), D = s * 0.25;
    ctx.save();
    ctx.rotate((r() - 0.5) * 0.6 - 0.9);
    roundRect(ctx, -L / 2, -D / 2, L, D, D * 0.25);
    var g = ctx.createLinearGradient(0, -D / 2, 0, D / 2);
    g.addColorStop(0, pal.claro); g.addColorStop(0.4, pal.base); g.addColorStop(1, pal.escuro);
    ctx.fillStyle = g; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.strokeStyle = pal.listra; ctx.lineWidth = D * 0.28;
    for (var x = -L; x < L; x += D * 0.75) { ctx.beginPath(); ctx.moveTo(x, D); ctx.lineTo(x + D * 0.9, -D); ctx.stroke(); }
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(-L / 2, -D * 0.32, L, D * 0.14);
    ctx.restore();
    // ponta aberta com recheio
    ctx.fillStyle = pal.escuro; ctx.beginPath(); ctx.ellipse(L / 2 - 1, 0, D * 0.22, D / 2, 0, 0, 7); ctx.fill();
    ctx.fillStyle = pal.recheio; ctx.beginPath(); ctx.ellipse(L / 2 - 1, 0, D * 0.14, D * 0.32, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
  var TUBE_MORANGO = { claro: '#fbe6cf', base: '#f2cfa6', escuro: '#c99764', listra: 'rgba(226,58,104,0.85)', recheio: '#e8577f' };
  var TUBE_AVELA = { claro: '#f6dfbf', base: '#e2b985', escuro: '#a9763f', listra: 'rgba(92,52,24,0.85)', recheio: '#6a3c1c' };

  // ---------- CALDAS ----------
  var CALDA = {
    nutella: { c1: '#3a1c0f', c2: '#5c2f18', hi: '#c8957a' },
    ovomaltine: { c1: '#8a5a2c', c2: '#b07a43', hi: '#f0d2a8', flocos: true }
  };
  function caldaCima(ctx, W, H, r, p) {
    noiseFill(ctx, W, H, r, p.c1, p.c2, 2, 3, 1.6);
    var hi = hex(p.hi);
    for (var i = 0; i < 12; i++) {
      var y0 = r() * H, amp = 10 + r() * 20, fq = (1 + ((r() * 2) | 0)) * Math.PI * 2 / W, ph = r() * 7;
      for (var dy = -1; dy <= 1; dy++) {
        ctx.save(); ctx.filter = 'blur(' + (2 + r() * 3).toFixed(1) + 'px)';
        ctx.beginPath();
        for (var x = -10; x <= W + 10; x += 6) { var y = y0 + dy * H + Math.sin(x * fq + ph) * amp; if (x < -9) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        ctx.lineWidth = 2 + r() * 5; ctx.strokeStyle = rgb(hi, 0.35 + r() * 0.25); ctx.stroke();
        ctx.restore();
      }
    }
    if (p.flocos) {
      crumbs(ctx, W, H, r, 340, ['#4a2a12', '#5e3818', '#d9b27a', '#f3dcae', '#3a1f0c'], 1.5, 4.5);
    }
  }
  // Escorrido (repetível na horizontal): faixa contínua no alto + gotas descendo, resto transparente.
  function caldaLado(ctx, W, H, r, p) {
    var c1 = hex(p.c1), c2 = hex(p.c2), hi = hex(p.hi);
    var base = H * 0.22, drips = [], n = 7, i;
    for (i = 0; i < n; i++) drips.push({ x: (i + 0.15 + r() * 0.7) * W / n, w: W / n * (0.35 + r() * 0.25), len: base + (H - base - 14) * (0.25 + r() * 0.75) });
    function path() {
      ctx.beginPath(); ctx.moveTo(-W, 0); ctx.lineTo(2 * W, 0); ctx.lineTo(2 * W, base);
      var all = [];
      for (var k = -1; k <= 1; k++) drips.forEach(function (d) { all.push({ x: d.x + k * W, w: d.w, len: d.len }); });
      all.sort(function (a, b) { return b.x - a.x; });
      var wob = function (x) { return base + Math.sin(x * 0.05) * 3; };
      all.forEach(function (d) {
        var xr = d.x + d.w / 2, xl = d.x - d.w / 2;
        ctx.lineTo(xr + d.w * 0.5, wob(xr + d.w * 0.5));
        ctx.bezierCurveTo(xr, wob(xr), xr - d.w * 0.12, d.len * 0.6, xr - d.w * 0.1, d.len - d.w * 0.5);
        ctx.arc(d.x, d.len - d.w * 0.5, d.w * 0.4, 0, Math.PI);
        ctx.bezierCurveTo(xl + d.w * 0.12, d.len * 0.6, xl, wob(xl), xl - d.w * 0.5, wob(xl - d.w * 0.5));
      });
      ctx.lineTo(-W, base); ctx.closePath();
    }
    path();
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgb(c2)); g.addColorStop(1, rgb(c1));
    ctx.fillStyle = g; ctx.fill();
    ctx.save(); path(); ctx.clip();
    if (p.flocos) crumbs(ctx, W, H, r, 120, ['#4a2a12', '#d9b27a', '#f3dcae', '#3a1f0c'], 1.5, 4);
    // brilho vertical em cada gota e faixa clara no topo
    for (var k = -1; k <= 1; k++) drips.forEach(function (d) {
      var x = d.x + k * W - d.w * 0.18;
      ctx.save(); ctx.filter = 'blur(2px)'; ctx.strokeStyle = rgb(hi, 0.55); ctx.lineWidth = d.w * 0.14; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, base * 0.9); ctx.lineTo(x + 1, d.len - d.w * 0.6); ctx.stroke(); ctx.restore();
    });
    ctx.save(); ctx.filter = 'blur(3px)'; ctx.strokeStyle = rgb(hi, 0.4); ctx.lineWidth = 5;
    ctx.beginPath(); for (var x = 0; x <= W; x += 8) { var y = base * 0.35 + Math.sin(x / W * Math.PI * 4) * 4; if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y); } ctx.stroke(); ctx.restore();
    ctx.restore();
  }

  // ---------- folhas de peças ----------
  function sheet(cols, rows, cell, drawPiece) {
    return {
      w: cols * cell, h: rows * cell, cols: cols, rows: rows, cell: cell,
      draw: function (ctx, W, H, r) {
        for (var i = 0; i < cols * rows; i++) {
          ctx.save(); ctx.translate((i % cols + 0.5) * cell, (((i / cols) | 0) + 0.5) * cell);
          drawPiece(ctx, r, cell * 0.86, i); ctx.restore();
        }
      }
    };
  }

  var ARTE = [];
  function add(nome, tipo, w, h, draw, extra) {
    var e = { nome: nome, tipo: tipo, w: w, h: h, draw: draw };
    if (extra) for (var k in extra) e[k] = extra[k];
    ARTE.push(e);
  }
  function addSheet(nome, cols, rows, cell, fn) {
    var s = sheet(cols, rows, cell, fn);
    add(nome, 'pecas', s.w, s.h, s.draw, { cols: cols, rows: rows, cell: cell, n: cols * rows });
  }
  var T = 384; // tapete: 384 px (2x de 192 px na tela)

  Object.keys(BRIG).forEach(function (k) {
    add('brigadeiro-' + k + '-lado', 'tapete', T, T, function (ctx, W, H, r) { brigLado(ctx, W, H, r, BRIG[k]); });
    add('brigadeiro-' + k + '-cima', 'cima', T, T, function (ctx, W, H, r) { brigCima(ctx, W, H, r, BRIG[k]); });
  });

  add('brownie-tapete', 'tapete', T, T, brownieTapete);
  addSheet('brownie-pecas', 5, 2, 128, function (ctx, r, s) { ctx.rotate((r() - 0.5) * 0.4); brownieCube(ctx, r, s * 0.72, false); });
  add('oreo-tapete', 'tapete', T, T, oreoTapete);
  addSheet('oreo-pecas', 5, 2, 128, function (ctx, r, s, i) { ctx.rotate(r() * 7); oreoShard(ctx, r, s * (0.7 + r() * 0.2), i % 2 === 0); });
  add('kitkat-tapete', 'tapete', T, T, function (ctx, W, H, r) { waferTapete(ctx, W, H, r, KITKAT, 60, 110, 2.6); });
  addSheet('kitkat-pecas', 5, 2, 128, function (ctx, r, s, i) { ctx.rotate((r() - 0.5) * 0.8); waferChunk(ctx, r, s * (0.75 + r() * 0.2), s * 0.32, KITKAT, i % 3 === 2 ? 0 : (i % 2 ? 1 : -1)); });
  add('bis-tapete', 'tapete', T, T, function (ctx, W, H, r) { waferTapete(ctx, W, H, r, BIS, 40, 62, 1.3, bisChunk, 0.55); });
  addSheet('bis-pecas', 5, 2, 128, function (ctx, r, s, i) { ctx.rotate((r() - 0.5) * 1); bisChunk(ctx, r, s * (0.5 + r() * 0.12), s * 0.4, BIS, [1, 0, -1, 2, 1][i % 5]); });

  add('morango-tapete', 'tapete', T, T, function (ctx, W, H, r) {
    frutaTapete(ctx, W, H, r, '#7d0b16', '#c2202f', 52, 66, 104, function (c, rr, s, kind) {
      if (kind < 0.5) strawberryHalf(c, rr, s, kind < 0.22); else if (kind < 0.85) strawberryWedge(c, rr, s, kind < 0.62); else strawberrySlice(c, rr, s * 0.9);
    });
  });
  addSheet('morango-pecas', 5, 2, 128, function (ctx, r, s, i) {
    ctx.rotate((r() - 0.5) * 0.9);
    var tipo = i % 5;
    if (tipo === 0 || tipo === 2) strawberryHalf(ctx, r, s * 0.84, tipo === 0); else if (tipo !== 4) strawberryWedge(ctx, r, s * 0.84, tipo === 1); else strawberrySlice(ctx, r, s * 0.8);
  });
  add('uva-tapete', 'tapete', T, T, function (ctx, W, H, r) {
    frutaTapete(ctx, W, H, r, '#4f8f24', '#8fcf4f', 52, 60, 88, function (c, rr, s, kind) { if (kind < 0.7) grapeHalf(c, rr, s); else grapeWhole(c, rr, s * 0.9); });
  });
  addSheet('uva-pecas', 5, 2, 128, function (ctx, r, s, i) { ctx.rotate((r() - 0.5) * 1.2); if (i % 3 === 1) grapeWhole(ctx, r, s * 0.72); else grapeHalf(ctx, r, s * 0.84); });
  add('banana-tapete', 'tapete', T, T, function (ctx, W, H, r) {
    frutaTapete(ctx, W, H, r, '#c9b060', '#e8d389', 42, 64, 92, function (c, rr, s, kind) { bananaSlice(c, rr, s, 0.55 + kind * 0.45); });
  });
  addSheet('banana-pecas', 5, 2, 128, function (ctx, r, s) { ctx.rotate((r() - 0.5) * 0.6); bananaSlice(ctx, r, s * 0.8, 0.5 + r() * 0.5); });

  Object.keys(CALDA).forEach(function (k) {
    add('calda-' + k + '-cima', 'cima', T, T, function (ctx, W, H, r) { caldaCima(ctx, W, H, r, CALDA[k]); });
    add('calda-' + k + '-lado', 'lado', 512, 256, function (ctx, W, H, r) { caldaLado(ctx, W, H, r, CALDA[k]); });
  });

  addSheet('topping-brownie-pecas', 4, 2, 192, function (ctx, r, s) { ctx.rotate((r() - 0.5) * 0.3); brownieCube(ctx, r, s * 0.62, false); });
  addSheet('topping-oreo-pecas', 4, 2, 192, function (ctx, r, s, i) { ctx.rotate((r() - 0.5) * 0.5); oreoCookie(ctx, r, s * 0.95, i % 4 === 3 ? 'lado' : (i % 2 ? 'meia' : 'inteiro')); });
  addSheet('topping-ferrero-pecas', 4, 2, 192, function (ctx, r, s) { ferrero(ctx, r, s * 0.9); });
  addSheet('topping-tubes-morango-pecas', 4, 2, 192, function (ctx, r, s) { tube(ctx, r, s, TUBE_MORANGO); });
  addSheet('topping-tubes-avela-pecas', 4, 2, 192, function (ctx, r, s) { tube(ctx, r, s, TUBE_AVELA); });
  addSheet('topping-kinder-bueno-pecas', 4, 2, 192, function (ctx, r, s, i) { kinderBueno(ctx, r, s * 1.1, i % 4 === 3 ? 1 : 2); });

  root.COPO_ARTE = {
    lista: ARTE,
    desenhar: function (nome) {
      var e = ARTE.filter(function (a) { return a.nome === nome; })[0];
      var c = document.createElement('canvas'); c.width = e.w; c.height = e.h;
      var ctx = c.getContext('2d');
      e.draw(ctx, e.w, e.h, rng(hashStr(nome)));
      return c;
    }
  };
})(typeof window !== 'undefined' ? window : this);
