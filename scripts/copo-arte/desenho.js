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
 * Campo pasta (opcional): subpasta de public/images/ (padrão copo-v2; o Monte seu açaí usa acai).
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
  var BROWNIE = { migalha: ['#2a140b', '#4a2716', '#5a311d', '#1c0c06'] };

  // Contorno irregular (pedaço cortado e esfarelado): cada lado subdividido com desvio na normal e quinas
  // chanfradas (cham), para a peça não parecer um bloco de computador.
  function jagPoly(r, pts, jag, sub, cham) {
    var out = [];
    for (var i = 0; i < pts.length; i++) {
      var a = pts[i], b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      var tc = Math.min(0.3, (cham || 0) / L), nx = -dy / L, ny = dx / L;
      for (var k = 0; k <= sub; k++) {
        var t = tc + (1 - 2 * tc) * k / sub, d = (k && k < sub) ? (r() - 0.5) * jag * 2 : (r() - 0.5) * jag * 0.5;
        out.push([a[0] + dx * t + nx * d, a[1] + dy * t + ny * d]);
      }
    }
    return polyP(out);
  }
  function polyP(pts) { var p = new Path2D(); p.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) p.lineTo(pts[i][0], pts[i][1]); p.closePath(); return p; }

  // Miolo úmido do brownie (faces cortadas): poros fundos, migalhas e pontinhos de brilho de massa molhada.
  function crumbFace(ctx, r, p, x, y, w, h, s, k) {
    ctx.save(); ctx.clip(p);
    var n = Math.round(Math.abs(w * h) / (s * s) * 300);
    for (var i = 0; i < n; i++) {
      var px = x + r() * w, py = y + r() * h, rr = s * (0.006 + r() * 0.022), t = r();
      if (t < 0.42) ctx.fillStyle = 'rgba(10,4,2,' + (0.45 + r() * 0.35).toFixed(2) + ')';
      else if (t < 0.86) ctx.fillStyle = rgb(shade([92, 50, 28], (r() - 0.55) * 0.5), (0.35 + 0.35 * k).toFixed(2));
      else ctx.fillStyle = 'rgba(255,222,196,' + (0.12 + 0.12 * k).toFixed(2) + ')';
      ctx.beginPath(); ctx.ellipse(px, py, rr, rr * (0.6 + r() * 0.4), r() * 3, 0, 7); ctx.fill();
    }
    ctx.restore();
  }
  // Casquinha de cima: mais clara e avermelhada, em plaquinhas quebradiças, rachada e com brilho prateado.
  function crustFace(ctx, r, p, x0, y0, w, ox, oy, s) {
    crustFaceP(ctx, r, p, function (u, v) { return [x0 + u * w + v * ox, y0 - v * oy]; }, s);
  }
  // Mesma casquinha numa face qualquer: P(u, v) dá o ponto da face para u, v em 0..1.
  function crustFaceP(ctx, r, p, P, s) {
    ctx.save();
    var a0 = P(0, 0), a1 = P(0, 1), q;
    var g = ctx.createLinearGradient(a0[0], a0[1], a1[0], a1[1]);
    g.addColorStop(0, '#5e2f1a'); g.addColorStop(1, '#7a4228');
    ctx.fillStyle = g; ctx.fill(p); ctx.clip(p);
    var n = Math.round(16 + r() * 8), i;
    for (i = 0; i < n; i++) {
      var u = r(), v = r(); q = P(u, v);
      var fx = q[0], fy = q[1], fs = s * (0.035 + r() * 0.05), fp = shardP(rng(r() * 1e9), fs, 6, 0.38), rot = r() * 3;
      ctx.save(); ctx.translate(fx, fy); ctx.scale(1, 0.5); ctx.rotate(rot);
      ctx.save(); ctx.translate(0, fs * 0.35); ctx.fillStyle = 'rgba(26,10,4,0.5)'; ctx.fill(fp); ctx.restore();
      ctx.fillStyle = rgb(shade([132, 76, 46], (r() - 0.45) * 0.4)); ctx.fill(fp);
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(26,9,3,0.7)'; ctx.lineWidth = Math.max(1, s * 0.01); ctx.lineCap = 'round';
    for (i = 0; i < 5; i++) {
      var u2 = r(), v2 = r(); q = P(u2, v2);
      var cx = q[0], cy = q[1];
      ctx.beginPath(); ctx.moveTo(cx, cy);
      for (var k = 0; k < 3; k++) { cx += (r() - 0.5) * s * 0.16; cy += (r() - 0.5) * s * 0.05; ctx.lineTo(cx, cy); }
      ctx.stroke();
    }
    for (i = 0; i < 7; i++) {
      var u3 = 0.1 + r() * 0.75, v3 = 0.15 + r() * 0.7; q = P(u3, v3);
      gloss(ctx, q[0], q[1], s *(0.03 + r() * 0.05), s * (0.01 + r() * 0.012), -0.35 + (r() - 0.5) * 0.5, 0.3 + r() * 0.3);
    }
    ctx.restore();
  }
  // Pedaço de brownie em 3/4 (um pouco de cima): casquinha brilhante em cima, miolo úmido na frente e no lado.
  // cubo: proporção de cubo (topping); sem ele, pedaços mais variados (recheio).
  function brownieChunk(ctx, r, s, cubo) {
    var w = s * (cubo ? 0.56 + r() * 0.04 : 0.52 + r() * 0.14), h = s * (cubo ? 0.46 + r() * 0.04 : 0.38 + r() * 0.12);
    var ox = s * (0.17 + r() * 0.05), oy = s * (0.15 + r() * 0.04);
    var x0 = -(w + ox) / 2, x1 = x0 + w, y0 = -(h + oy) / 2 + oy, y1 = y0 + h, m = s * 0.1;
    var sil = jagPoly(r, [[x0, y0], [x0 + ox, y0 - oy], [x1 + ox, y0 - oy], [x1 + ox, y1 - oy], [x1, y1], [x0, y1]], s * 0.016, 6, s * 0.035);
    ctx.save();
    ctx.fillStyle = '#28120a'; ctx.fill(sil);
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.clip(sil);
    var fr = polyP([[x0 - m, y0], [x1, y0], [x1, y1 + m], [x0 - m, y1 + m]]);
    var g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, '#4c2717'); g.addColorStop(1, '#2a130a');
    ctx.fillStyle = g; ctx.fill(fr);
    var sd = polyP([[x1, y0], [x1 + ox + m, y0 - oy - m], [x1 + ox + m, y1 - oy + m], [x1, y1 + m]]);
    g = ctx.createLinearGradient(x1, 0, x1 + ox, 0);
    g.addColorStop(0, '#311709'); g.addColorStop(1, '#1b0b04');
    ctx.fillStyle = g; ctx.fill(sd);
    crumbFace(ctx, r, fr, x0, y0, w, h, s, 1);
    crumbFace(ctx, r, sd, x1, y0 - oy, ox, h + oy, s, 0.6);
    var tp = polyP([[x0 - m, y0 + s * 0.01], [x0 + ox - m, y0 - oy - m], [x1 + ox + m, y0 - oy - m], [x1 + s * 0.01, y0 + s * 0.01]]);
    crustFace(ctx, r, tp, x0, y0, w, ox, oy, s);
    // espessura da casquinha nas quinas de cima (faixinha clara e quebradiça)
    ctx.fillStyle = 'rgba(118,64,36,0.9)';
    ctx.beginPath(); ctx.moveTo(x0 - m, y0);
    for (var k = 0; k <= 8; k++) ctx.lineTo(x0 + w * k / 8, y0 + s * (0.016 + r() * 0.022));
    ctx.lineTo(x1, y0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(92,48,26,0.9)';
    ctx.beginPath(); ctx.moveTo(x1, y0);
    for (k = 0; k <= 5; k++) ctx.lineTo(x1 + ox * k / 5, y0 - oy * k / 5 + s * (0.014 + r() * 0.02));
    ctx.lineTo(x1 + ox, y0 - oy); ctx.closePath(); ctx.fill();
    ctx.lineWidth = Math.max(1, s * 0.012);
    ctx.strokeStyle = 'rgba(255,214,180,0.25)'; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1 + ox, y0 - oy); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.moveTo(x1, y0 + s * 0.03); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.restore();
  }

  // Oreo (sem marca) picado: cunhas do biscoito com a borda serrilhada e o relevo, ou cacos, quase sempre com o
  // creme branco aparecendo entre as duas bolachas. A espessura vai sempre para baixo da tela (vista de 3/4).
  function shardP(r, rad, n, jag) {
    var p = new Path2D();
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.5, d = rad * (1 - jag + r() * jag * 2);
      if (i) p.lineTo(Math.cos(a) * d, Math.sin(a) * d); else p.moveTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    p.closePath();
    return p;
  }
  function oreoWedgeP(r, R, c) {
    var p = new Path2D(), span = 0.55 + r() * 0.45, a0 = -Math.PI / 2 - span, a1 = -Math.PI / 2 + span, k, t;
    var tip = [c[0] + (r() - 0.5) * R * 0.25, c[1] - R * (0.05 + r() * 0.2)];
    var ax = c[0] + Math.cos(a0) * R, ay = c[1] + Math.sin(a0) * R, bx = c[0] + Math.cos(a1) * R, by = c[1] + Math.sin(a1) * R;
    p.moveTo(tip[0], tip[1]);
    for (k = 1; k < 5; k++) { t = k / 5; p.lineTo(tip[0] + (ax - tip[0]) * t + (r() - 0.5) * R * 0.12, tip[1] + (ay - tip[1]) * t + (r() - 0.5) * R * 0.12); }
    var n = Math.max(8, Math.round(span * 2 / 0.07));
    for (k = 0; k <= n; k++) { var a = a0 + (a1 - a0) * k / n, rr = R * (k % 2 ? 0.965 : 1); p.lineTo(c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr); }
    for (k = 1; k < 5; k++) { t = k / 5; p.lineTo(bx + (tip[0] - bx) * t + (r() - 0.5) * R * 0.12, by + (tip[1] - by) * t + (r() - 0.5) * R * 0.12); }
    p.closePath(); return p;
  }
  function oreoEmboss(ctx, c, R, s) {
    var lw = Math.max(1, s * 0.014);
    function rel(fn) {
      ctx.lineWidth = lw;
      ctx.save(); ctx.translate(lw * 0.6, lw * 0.8); ctx.strokeStyle = 'rgba(6,3,3,0.6)'; fn(); ctx.restore();
      ctx.strokeStyle = 'rgba(118,106,102,0.5)'; fn();
    }
    rel(function () { for (var k = 0; k < 44; k++) { var a = k / 44 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(c[0] + Math.cos(a) * R * 0.86, c[1] + Math.sin(a) * R * 0.86); ctx.lineTo(c[0] + Math.cos(a) * R * 0.97, c[1] + Math.sin(a) * R * 0.97); ctx.stroke(); } });
    rel(function () { ctx.beginPath(); ctx.arc(c[0], c[1], R * 0.8, 0, 7); ctx.stroke(); });
    rel(function () {
      for (var ring = 0; ring < 3; ring++) {
        var rr = R * (0.64 - ring * 0.22), n = [16, 11, 6][ring];
        for (var k = 0; k < n; k++) {
          var a = k / n * Math.PI * 2 + ring * 0.25, fx = c[0] + Math.cos(a) * rr, fy = c[1] + Math.sin(a) * rr, fs = R * 0.06;
          ctx.beginPath(); ctx.moveTo(fx - fs, fy); ctx.lineTo(fx + fs, fy); ctx.moveTo(fx, fy - fs); ctx.lineTo(fx, fy + fs); ctx.stroke();
        }
      }
    });
  }
  function oreoPiece(ctx, r, s, kind, cream, rot) {
    var R = s * 0.5, M = new DOMMatrix().rotate((rot || 0) * 180 / Math.PI);
    var c0 = kind === 'cunha' ? [0, R * 0.5] : [(r() - 0.5) * R * 1.2, (r() - 0.5) * R * 1.2];
    var p0 = kind === 'cunha' ? oreoWedgeP(r, R, c0) : shardP(r, R * 0.6, 8 + ((r() * 3) | 0), 0.3);
    var p = new Path2D(); p.addPath(p0, M);
    var cp = M.transformPoint(new DOMPoint(c0[0], c0[1])), c = [cp.x, cp.y];
    var th = s * 0.075;
    ctx.save();
    if (cream) {
      ctx.save(); ctx.translate(s * 0.015, th * 2.3); ctx.fillStyle = '#120c0c'; ctx.fill(p); ctx.restore();
      ctx.shadowColor = 'rgba(0,0,0,0)';
      ctx.save(); ctx.translate(s * 0.008, th * 1.25); ctx.fillStyle = '#efe9de'; ctx.fill(p); ctx.restore();
      ctx.save(); ctx.translate(0, th * 0.55); ctx.fillStyle = '#fbf8f1'; ctx.fill(p); ctx.restore();
    } else {
      ctx.save(); ctx.translate(0, th); ctx.fillStyle = '#0d0808'; ctx.fill(p); ctx.restore();
      ctx.shadowColor = 'rgba(0,0,0,0)';
    }
    var g = ctx.createLinearGradient(-R, -R, R, R);
    g.addColorStop(0, '#423836'); g.addColorStop(0.55, '#2a2220'); g.addColorStop(1, '#171111');
    ctx.fillStyle = g; ctx.fill(p);
    ctx.save(); ctx.clip(p);
    oreoEmboss(ctx, c, R, s);
    speckles(ctx, r, 0, 0, R, Math.round(s * 0.8), ['rgba(80,70,68,0.6)', 'rgba(8,5,5,0.55)'], s * 0.006, s * 0.016);
    // bolacha de cima quebrada: um pedaço do creme aparece por cima
    if (cream && r() < 0.5) {
      var yb = R * (0.05 + r() * 0.2), xb = R * 1.4;
      ctx.beginPath(); ctx.moveTo(-xb, yb);
      for (var k = 1; k <= 8; k++) ctx.lineTo(-xb + 2 * xb * k / 8, yb + (r() - 0.5) * R * 0.22);
      ctx.lineTo(xb, R * 2); ctx.lineTo(-xb, R * 2); ctx.closePath();
      ctx.fillStyle = '#f4efe5'; ctx.fill();
      ctx.save(); ctx.clip(); speckles(ctx, r, 0, R, R, 30, ['rgba(200,192,180,0.7)', 'rgba(40,32,30,0.5)'], s * 0.005, s * 0.014); ctx.restore();
      ctx.strokeStyle = 'rgba(20,14,14,0.55)'; ctx.lineWidth = Math.max(1, s * 0.02); ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(150,138,134,0.35)'; ctx.lineWidth = Math.max(1, s * 0.014); ctx.stroke(p);
    ctx.restore();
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

  // v8 (R0-05): brigadeiro redondinho (bolinha enrolada à mão, sem forminha). 'tradicional' = chocolate coberto de
  // granulado de chocolate; 'ninho' = bolinha branca passada no leite em pó (pó fosco e alguns grãos maiores).
  function redondinho(ctx, r, s, tipo) {
    var R = s * 0.34, k, a, n = 36, pts = [], trad = tipo === 'tradicional';
    ctx.save();
    for (k = 0; k < n; k++) { a = k / n * Math.PI * 2; var d0 = R * (0.97 + r() * 0.05); pts.push([Math.cos(a) * d0, Math.sin(a) * d0 * 0.96]); }
    var sil = new Path2D(), m0 = mid(pts[n - 1], pts[0]);
    sil.moveTo(m0[0], m0[1]);
    for (k = 0; k < n; k++) { var mm = mid(pts[k], pts[(k + 1) % n]); sil.quadraticCurveTo(pts[k][0], pts[k][1], mm[0], mm[1]); }
    sil.closePath();
    var g = ctx.createRadialGradient(-R * 0.35, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
    if (trad) { g.addColorStop(0, '#7a4428'); g.addColorStop(0.6, '#4a2414'); g.addColorStop(1, '#1e0c05'); }
    else { g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#f6eedc'); g.addColorStop(1, '#d9c59c'); }
    ctx.fillStyle = g; ctx.fill(sil);
    ctx.save(); ctx.clip(sil);
    if (trad) {
      // granulado: bastõezinhos em todas as direções, mais claros do lado da luz
      for (k = 0; k < 230; k++) {
        var t = r() * 7, d = Math.sqrt(r()) * R * 1.02, bx = Math.cos(t) * d, by = Math.sin(t) * d;
        var lit = Math.max(0, 1 - Math.hypot(bx + R * 0.35, by + R * 0.4) / (R * 1.7)), rot = r() * 3.2, L = R * (0.09 + r() * 0.06), w = R * 0.045;
        ctx.save(); ctx.translate(bx, by); ctx.rotate(rot);
        ctx.fillStyle = 'rgba(15,5,2,0.5)'; ctx.beginPath(); ctx.ellipse(w * 0.4, w * 0.6, L, w, 0, 0, 7); ctx.fill();
        ctx.fillStyle = rgb(mix([42, 20, 10], [150, 96, 62], lit)); ctx.beginPath(); ctx.ellipse(0, 0, L, w, 0, 0, 7); ctx.fill();
        if (lit > 0.35) { ctx.fillStyle = 'rgba(255,225,200,' + (0.35 * lit).toFixed(2) + ')'; ctx.fillRect(-L * 0.6, -w * 0.7, L * 1.1, w * 0.5); }
        ctx.restore();
      }
    } else {
      // leite em pó: pó fino + grãos maiores, sombra quente embaixo
      for (k = 0; k < 520; k++) {
        var t2 = r() * 7, d2 = Math.sqrt(r()) * R, px = Math.cos(t2) * d2, py = Math.sin(t2) * d2, ps = R * (0.012 + r() * 0.03);
        ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.85)' : 'rgba(214,190,140,0.45)';
        ctx.beginPath(); ctx.arc(px, py, ps, 0, 7); ctx.fill();
      }
      for (k = 0; k < 40; k++) {
        var t3 = r() * 7, d3 = Math.sqrt(r()) * R, gx = Math.cos(t3) * d3, gy = Math.sin(t3) * d3, gs = R * (0.04 + r() * 0.04);
        ctx.fillStyle = 'rgba(190,160,110,0.35)'; ctx.beginPath(); ctx.arc(gx + gs * 0.3, gy + gs * 0.4, gs, 0, 7); ctx.fill();
        ctx.fillStyle = '#fffdf6'; ctx.beginPath(); ctx.arc(gx, gy, gs, 0, 7); ctx.fill();
      }
    }
    var v = ctx.createRadialGradient(0, 0, R * 0.6, 0, 0, R * 1.05);
    v.addColorStop(0, trad ? 'rgba(20,8,2,0)' : 'rgba(150,115,60,0)'); v.addColorStop(1, trad ? 'rgba(20,8,2,0.55)' : 'rgba(150,115,60,0.45)');
    ctx.fillStyle = v; ctx.fillRect(-R * 1.2, -R * 1.2, R * 2.4, R * 2.4);
    ctx.restore();
    if (!trad) { ctx.strokeStyle = 'rgba(160,125,75,0.35)'; ctx.lineWidth = Math.max(1, R * 0.02); ctx.stroke(sil); }
    gloss(ctx, -R * 0.36, -R * 0.42, R * 0.26, R * 0.15, -0.6, trad ? 0.35 : 0.5);
    ctx.restore();
  }

  // Morango picado (v8 final): pontas com casca e sementes e gomos curtos; nunca a metade inteira no comprido.
  // Vermelho vivo da fruta; a polpa é só um pouco mais clara, sem centro branco nem veios em leque.
  function poligonoMacio(ctx, pts) { // cantos arredondados: passa pelo meio de cada lado
    var n = pts.length, m = function (a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
    var p0 = m(pts[n - 1], pts[0]);
    ctx.beginPath(); ctx.moveTo(p0[0], p0[1]);
    for (var i = 0; i < n; i++) { var q = m(pts[i], pts[(i + 1) % n]); ctx.quadraticCurveTo(pts[i][0], pts[i][1], q[0], q[1]); }
    ctx.closePath();
  }
  function sementesMorango(ctx, r, s) {
    for (var j = -4; j <= 4; j++) for (var i = -4; i <= 4; i++) {
      var x = (i + (j & 1 ? 0.5 : 0)) * s * 0.17 + (r() - 0.5) * s * 0.03, y = j * s * 0.13 + (r() - 0.5) * s * 0.03;
      ctx.fillStyle = 'rgba(105,5,16,0.5)'; ctx.beginPath(); ctx.ellipse(x, y + s * 0.01, s * 0.03, s * 0.038, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#f3cf62'; ctx.beginPath(); ctx.ellipse(x, y, s * 0.015, s * 0.025, 0, 0, 7); ctx.fill();
    }
  }
  function cascaMorango(ctx, s) {
    var g = ctx.createRadialGradient(-s * 0.14, -s * 0.16, s * 0.04, 0, 0, s * 0.58);
    g.addColorStop(0, '#f0343f'); g.addColorStop(0.55, '#d2172a'); g.addColorStop(1, '#960b19');
    ctx.fillStyle = g; ctx.fill();
  }
  // ponta do morango: cone curto de casca, com a face do corte em cima (elipse estreita)
  function strawberryTip(ctx, r, s) {
    var w = s * (0.42 + r() * 0.05), t = -s * 0.2, b = s * (0.42 + r() * 0.06), ry = w * 0.34;
    ctx.beginPath(); ctx.moveTo(-w, t);
    ctx.bezierCurveTo(-w, s * 0.14, -w * 0.5, b, (r() - 0.5) * s * 0.08, b);
    ctx.bezierCurveTo(w * 0.5, b, w, s * 0.14, w, t);
    ctx.ellipse(0, t, w, ry, 0, 0, Math.PI, true); ctx.closePath();
    cascaMorango(ctx, s);
    ctx.save(); ctx.clip(); sementesMorango(ctx, r, s); ctx.restore();
    var g = ctx.createRadialGradient(0, t, s * 0.02, 0, t, w);
    g.addColorStop(0, '#f78d80'); g.addColorStop(0.55, '#ee5a55'); g.addColorStop(1, '#d42433');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, t, w * 0.94, ry * 0.88, 0, 0, 7); ctx.fill();
    gloss(ctx, -w * 0.5, s * 0.06, s * 0.05, s * 0.13, 0.25, 0.45);
  }
  // gomo curto: cunha com casca em cima e polpa na face de baixo
  function strawberryChunk(ctx, r, s) {
    var pts = [[-0.5, -0.06], [-0.34, -0.4], [0.12, -0.46], [0.5, -0.2], [0.46, 0.2], [0.04, 0.42], [-0.4, 0.28]];
    pts = pts.map(function (p) { return [(p[0] + (r() - 0.5) * 0.1) * s, (p[1] + (r() - 0.5) * 0.1) * s]; });
    poligonoMacio(ctx, pts); cascaMorango(ctx, s);
    ctx.save(); ctx.clip(); sementesMorango(ctx, r, s);
    ctx.beginPath(); ctx.moveTo(-s, s * 0.02); ctx.lineTo(-s * 0.05, s * 0.12); ctx.lineTo(s, -s * 0.1); ctx.lineTo(s, s); ctx.lineTo(-s, s); ctx.closePath();
    var g = ctx.createLinearGradient(0, 0, 0, s * 0.44);
    g.addColorStop(0, '#dd2c38'); g.addColorStop(0.3, '#f06a62'); g.addColorStop(1, '#df3a42');
    ctx.fillStyle = g; ctx.fill(); ctx.restore();
    gloss(ctx, -s * 0.1, -s * 0.24, s * 0.13, s * 0.05, -0.2, 0.45);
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
  // Meia uva verde cortada na transversal (nunca inteira): face redonda com a polpa clara à mostra e a casca fina
  // em volta. Inclinada (tilt < 1), aparece o domo da casca embaixo da face cortada.
  function grapeCut(ctx, r, s, tilt) {
    var rx = s * (0.4 + r() * 0.04), ry = rx * tilt, dep = rx * Math.sqrt(Math.max(0, 1 - tilt * tilt)) * 0.9;
    ctx.save();
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, Math.PI, 0); ctx.ellipse(0, 0, rx, ry + dep, 0, 0, Math.PI); ctx.closePath();
    var g = ctx.createRadialGradient(-rx * 0.3, ry * 0.3 + dep * 0.3, rx * 0.1, 0, dep * 0.3, rx * 1.2);
    g.addColorStop(0, '#b6dd6c'); g.addColorStop(0.6, '#7bb437'); g.addColorStop(1, '#4b8620');
    ctx.fillStyle = g; ctx.fill();
    ctx.shadowColor = 'rgba(0,0,0,0)';
    if (dep > 1.5) gloss(ctx, -rx * 0.42, ry + dep * 0.45, rx * 0.2, dep * 0.22, 0.5, 0.5);
    // face cortada: anel fino de casca + polpa clara translúcida
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, 7); ctx.fillStyle = '#5e9c2b'; ctx.fill();
    ctx.save(); ctx.scale(1, tilt);
    ctx.beginPath(); ctx.arc(0, 0, rx * 0.9, 0, 7);
    var fg = ctx.createRadialGradient(0, 0, rx * 0.04, 0, 0, rx * 0.9);
    // polpa de gelatina: verde-clara translúcida, sem raios nem anel de pontinhos (lia como pepino)
    fg.addColorStop(0, '#e9f6c2'); fg.addColorStop(0.5, '#cfeb8e'); fg.addColorStop(0.85, '#b2db62'); fg.addColorStop(1, '#94c845');
    ctx.fillStyle = fg; ctx.fill(); ctx.clip();
    // miolo um pouco mais claro e irregular, bem suave
    var ox = (r() - 0.5) * rx * 0.2, oy = (r() - 0.5) * rx * 0.2;
    var mg = ctx.createRadialGradient(ox, oy, 0, ox, oy, rx * 0.42);
    mg.addColorStop(0, 'rgba(250,255,228,0.75)'); mg.addColorStop(1, 'rgba(250,255,228,0)');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.ellipse(ox, oy, rx * 0.42, rx * 0.32, r() * 3, 0, 7); ctx.fill();
    // borda interna levemente mais escura (polpa mais espessa junto da casca)
    ctx.strokeStyle = 'rgba(96,150,40,0.25)'; ctx.lineWidth = rx * 0.08;
    ctx.beginPath(); ctx.arc(0, 0, rx * 0.86, 0, 7); ctx.stroke();
    ctx.restore();
    // brilho molhado de suco na face (largo + ponto forte)
    gloss(ctx, -rx * 0.22, -ry * 0.3, rx * 0.42, Math.max(1.4, ry * 0.22), -0.25, 0.45);
    gloss(ctx, -rx * 0.38, -ry * 0.42, rx * 0.12, Math.max(1, ry * 0.08), -0.25, 0.85);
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

  // ---------- TOPPINGS ----------
  // Só os ingredientes: sem embalagem, forminha, logo ou marca escrita.

  // Ferrero Rocher sem a forminha dourada: bola de chocolate ao leite coberta de avelã picada (contorno grumoso),
  // borda mais escura (volume) e brilho do lado da luz.
  function ferrero(ctx, r, s) {
    var R = s * 0.36, k, a, n = 44, pts = [];
    ctx.save();
    for (k = 0; k < n; k++) { a = k / n * Math.PI * 2; var d0 = R * (0.95 + r() * 0.09); pts.push([Math.cos(a) * d0, Math.sin(a) * d0]); }
    var sil = new Path2D(), m0 = mid(pts[n - 1], pts[0]);
    sil.moveTo(m0[0], m0[1]);
    for (k = 0; k < n; k++) { var mm = mid(pts[k], pts[(k + 1) % n]); sil.quadraticCurveTo(pts[k][0], pts[k][1], mm[0], mm[1]); }
    sil.closePath();
    var g = ctx.createRadialGradient(-R * 0.35, -R * 0.4, R * 0.1, 0, 0, R * 1.05);
    g.addColorStop(0, '#9a6436'); g.addColorStop(0.6, '#6a3c1c'); g.addColorStop(1, '#2e170a');
    ctx.fillStyle = g; ctx.fill(sil);
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.save(); ctx.clip(sil);
    for (k = 0; k < 140; k++) {
      var t = r() * 7, d = Math.sqrt(r()) * R * 1.02, bx = Math.cos(t) * d, by = Math.sin(t) * d, bs = R * (0.05 + r() * 0.08);
      var lit = Math.max(0, 1 - Math.hypot(bx + R * 0.35, by + R * 0.4) / (R * 1.7)), rot = r() * 3, el = 0.6 + r() * 0.3;
      ctx.fillStyle = 'rgba(25,10,4,0.45)'; ctx.beginPath(); ctx.ellipse(bx + bs * 0.25, by + bs * 0.3, bs, bs * el, rot, 0, 7); ctx.fill();
      ctx.fillStyle = rgb(r() < 0.38 ? mix([120, 72, 36], [228, 182, 126], lit) : mix([58, 30, 12], [178, 120, 72], lit));
      ctx.beginPath(); ctx.ellipse(bx, by, bs, bs * el, rot, 0, 7); ctx.fill();
      if (lit > 0.3) { ctx.fillStyle = 'rgba(255,236,212,' + (0.3 * lit).toFixed(2) + ')'; ctx.beginPath(); ctx.arc(bx - bs * 0.3, by - bs * 0.3, bs * 0.3, 0, 7); ctx.fill(); }
    }
    var v = ctx.createRadialGradient(0, 0, R * 0.62, 0, 0, R * 1.05);
    v.addColorStop(0, 'rgba(20,8,2,0)'); v.addColorStop(1, 'rgba(20,8,2,0.6)');
    ctx.fillStyle = v; ctx.fillRect(-R * 1.2, -R * 1.2, R * 2.4, R * 2.4);
    ctx.restore();
    gloss(ctx, -R * 0.38, -R * 0.42, R * 0.3, R * 0.17, -0.6, 0.45);
    ctx.restore();
  }

  // Trecho de Kinder Bueno com 2 gomos unidos, inteiriço (v7: sem quebra e sem borda em zigue-zague), deitado e
  // visto um pouco de cima: chocolate ao leite com as duas corcovas, fios de chocolate escuro na diagonal e as duas
  // pontas arredondadas, como a ponta da barra.
  function kinderBarra(ctx, r, s) {
    var L = s * (0.84 + r() * 0.03), cap = s * 0.07, hw = (L - cap * 2) / 2;
    var bump = s * 0.07, H = s * 0.27, x0 = -L / 2, x1 = L / 2, yt = -(H + bump) / 2 + bump, yb = yt + H, k, j;
    var p = new Path2D();
    p.moveTo(x0 + cap, yb);
    p.quadraticCurveTo(x0, yb, x0, yb - H * 0.42);
    p.quadraticCurveTo(x0, yt, x0 + cap, yt);
    var xa = x0 + cap;
    for (k = 0; k < 2; k++) { var xb = xa + hw; p.bezierCurveTo(xa + hw * 0.1, yt - bump * 1.35, xb - hw * 0.1, yt - bump * 1.35, xb, yt); xa = xb; }
    p.quadraticCurveTo(x1, yt, x1, yb - H * 0.42);
    p.quadraticCurveTo(x1, yb, x1 - cap, yb);
    p.closePath();
    ctx.save();
    var g = ctx.createLinearGradient(0, yt - bump, 0, yb);
    g.addColorStop(0, '#b47846'); g.addColorStop(0.25, '#98592f'); g.addColorStop(0.55, '#7c4526'); g.addColorStop(0.62, '#5f331b'); g.addColorStop(1, '#3c1e0e');
    ctx.fillStyle = g; ctx.fill(p);
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.save(); ctx.clip(p);
    // brilho em cada corcova e vinco entre elas (só no meio: as pontas são lisas)
    xa = x0 + cap;
    for (k = 0; k < 2; k++) {
      var cxh = xa + hw * 0.5;
      var hg = ctx.createRadialGradient(cxh - hw * 0.1, yt - bump * 0.4, 1, cxh, yt, hw * 0.55);
      hg.addColorStop(0, 'rgba(255,214,176,0.34)'); hg.addColorStop(1, 'rgba(255,214,176,0)');
      ctx.fillStyle = hg; ctx.fillRect(xa - 2, yt - bump * 2, hw + 4, H);
      if (k) { ctx.strokeStyle = 'rgba(40,16,6,0.45)'; ctx.lineWidth = Math.max(1, s * 0.012); ctx.beginPath(); ctx.moveTo(xa, yt - 1); ctx.quadraticCurveTo(xa - s * 0.01, yt + H * 0.3, xa - s * 0.005, yb); ctx.stroke(); }
      // fios de chocolate escuro na diagonal, contornando a corcova
      for (j = 0; j < 3; j++) {
        var sx = xa + hw * (0.2 + j * 0.3) + (r() - 0.5) * s * 0.01;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#3e1d0c'; ctx.lineWidth = s * (0.011 + r() * 0.004);
        ctx.beginPath(); ctx.moveTo(sx + s * 0.03, yt - bump * 1.1); ctx.quadraticCurveTo(sx - s * 0.03, yt + H * 0.15, sx - s * 0.05, yb + 2); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,206,168,0.22)'; ctx.lineWidth = Math.max(1, s * 0.005);
        ctx.beginPath(); ctx.moveTo(sx + s * 0.038, yt - bump * 1.1); ctx.quadraticCurveTo(sx - s * 0.022, yt + H * 0.15, sx - s * 0.042, yb + 2); ctx.stroke();
      }
      xa += hw;
    }
    // aresta entre o topo e a frente
    ctx.strokeStyle = 'rgba(255,200,160,0.16)'; ctx.lineWidth = Math.max(1, s * 0.01);
    ctx.beginPath(); ctx.moveTo(x0 + cap * 0.4, yt + H * 0.42); ctx.lineTo(x1 - cap * 0.4, yt + H * 0.42); ctx.stroke();
    // volume nas pontas: borda escurecendo para fora
    [x0, x1].forEach(function (xe, i) {
      var eg = ctx.createLinearGradient(xe, 0, xe + (i ? -cap * 1.6 : cap * 1.6), 0);
      eg.addColorStop(0, 'rgba(30,12,4,0.45)'); eg.addColorStop(1, 'rgba(30,12,4,0)');
      ctx.fillStyle = eg; ctx.fillRect(i ? xe - cap * 1.6 : xe, yt - bump * 2, cap * 1.6, H + bump * 2);
    });
    ctx.restore();
    gloss(ctx, x0 + cap + hw * 0.45, yt - bump * 0.5, hw * 0.28, bump * 0.3, -0.1, 0.4);
    gloss(ctx, x0 + cap + hw * 1.45, yt - bump * 0.5, hw * 0.22, bump * 0.26, -0.1, 0.3);
    ctx.restore();
  }

  function roundRectPath(p, x, y, w, h, rr) {
    p.moveTo(x + rr, y); p.lineTo(x + w - rr, y); p.quadraticCurveTo(x + w, y, x + w, y + rr);
    p.lineTo(x + w, y + h - rr); p.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    p.lineTo(x + rr, y + h); p.quadraticCurveTo(x, y + h, x, y + h - rr);
    p.lineTo(x, y + rr); p.quadraticCurveTo(x, y, x + rr, y); p.closePath();
  }

  // Oreo inteiro em pé (sem nada escrito): face com borda serrilhada e relevo de florzinhas; de lado aparece a
  // espessura do sanduíche (bolacha, creme branco, bolacha). No copo vai enfiado no creme (pose 'enfiado').
  function oreoStand(ctx, r, s) {
    var R = s * 0.4, th = R * 0.2, sx = 0.93, k;
    function disco(dx) {
      var p = new Path2D(), n = 56;
      for (k = 0; k <= n; k++) { var a = k / n * Math.PI * 2, rr = R * (k % 2 ? 0.972 : 1); if (k) p.lineTo(dx + Math.cos(a) * rr * sx, Math.sin(a) * rr); else p.moveTo(dx + Math.cos(a) * rr * sx, Math.sin(a) * rr); }
      p.closePath(); return p;
    }
    ctx.save();
    ctx.translate(-th * 1.1, 0);
    // espessura: bolacha de trás, creme, bolacha da frente (discos empilhados para a direita)
    var tot = th * 2.3, passo = Math.max(0.6, s * 0.004), x;
    for (x = tot; x > 0; x -= passo) {
      var f = x / tot;
      ctx.fillStyle = f > 0.62 ? '#1b1514' : f > 0.36 ? (f > 0.58 || f < 0.4 ? '#cfc8bb' : '#efe9de') : '#221a19';
      ctx.fill(disco(x));
    }
    // face da frente
    var fp = disco(0);
    var g = ctx.createRadialGradient(-R * 0.3, -R * 0.35, R * 0.1, 0, 0, R * 1.05);
    g.addColorStop(0, '#3e3534'); g.addColorStop(1, '#141010');
    ctx.fillStyle = g; ctx.fill(fp);
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.save(); ctx.clip(fp); ctx.scale(sx, 1); oreoEmboss(ctx, [0, 0], R, s); ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = Math.max(1, s * 0.012);
    ctx.save(); ctx.scale(sx, 1); ctx.beginPath(); ctx.arc(0, 0, R - 1.5, Math.PI * 1.05, Math.PI * 1.65); ctx.stroke(); ctx.restore();
    // farelinhos no creme e um pouco de creme na borda
    for (k = 0; k < 8; k++) { var yy = (r() - 0.5) * R * 1.6, xr = Math.sqrt(Math.max(0, 1 - (yy / R) * (yy / R))) * R * sx + th * (0.95 + r() * 0.3); ctx.fillStyle = 'rgba(30,22,21,0.7)'; ctx.beginPath(); ctx.arc(xr, yy, s * (0.004 + r() * 0.005), 0, 7); ctx.fill(); }
    ctx.restore();
  }

  // Cubo de brownie do topo: meio na diagonal (uma quina para a frente) e visto um pouco de cima. Casquinha
  // brilhante em cima, miolo úmido nas duas faces do lado (a da luz mais clara).
  function brownieCubo(ctx, r, s) {
    var E = s * (0.46 + r() * 0.03), th = 0.6 + r() * 0.12, kk = 0.42, Hh = E * 0.8;
    var c = Math.cos(th), sn = Math.sin(th);
    var F = [0, 0], Rr = [E * c, -E * sn * kk], Ll = [-E * sn, -E * c * kk], B = [Rr[0] + Ll[0], Rr[1] + Ll[1]];
    var cx = (Ll[0] + Rr[0]) / 2, cy = (B[1] + Hh) / 2;
    [F, Rr, Ll, B].forEach(function (q) { q[0] -= cx; q[1] -= cy; });
    function dn(q, e) { return [q[0], q[1] + Hh + (e || 0)]; }
    var m = s * 0.1;
    var sil = jagPoly(r, [Ll, B, Rr, dn(Rr), dn(F), dn(Ll)], s * 0.016, 6, s * 0.035);
    ctx.save();
    ctx.fillStyle = '#28120a'; ctx.fill(sil);
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.clip(sil);
    var lf = polyP([[Ll[0] - m, Ll[1]], F, dn(F, m), [Ll[0] - m, Ll[1] + Hh + m]]);
    var g = ctx.createLinearGradient(0, Ll[1], 0, F[1] + Hh);
    g.addColorStop(0, '#54301c'); g.addColorStop(1, '#2c140a');
    ctx.fillStyle = g; ctx.fill(lf);
    var rf = polyP([F, [Rr[0] + m, Rr[1]], [Rr[0] + m, Rr[1] + Hh + m], dn(F, m)]);
    g = ctx.createLinearGradient(F[0], 0, Rr[0], 0);
    g.addColorStop(0, '#331809'); g.addColorStop(1, '#1b0b04');
    ctx.fillStyle = g; ctx.fill(rf);
    crumbFace(ctx, r, lf, Ll[0] - m, Ll[1], F[0] - Ll[0] + m, F[1] + Hh + m - Ll[1], s, 1);
    crumbFace(ctx, r, rf, F[0], Rr[1], Rr[0] - F[0] + m, F[1] + Hh + m - Rr[1], s, 0.6);
    var tp = polyP([[F[0], F[1] + s * 0.012], [Rr[0] + m, Rr[1]], [B[0], B[1] - m], [Ll[0] - m, Ll[1]]]);
    crustFaceP(ctx, r, tp, function (u, v) { return [F[0] + u * (Rr[0] - F[0]) + v * (Ll[0] - F[0]), F[1] + u * (Rr[1] - F[1]) + v * (Ll[1] - F[1])]; }, s);
    // espessura da casquinha nas arestas da frente
    [[Ll, F, 'rgba(122,66,38,0.92)'], [F, Rr, 'rgba(92,48,26,0.92)']].forEach(function (e) {
      var a = e[0], b = e[1];
      ctx.fillStyle = e[2]; ctx.beginPath(); ctx.moveTo(a[0], a[1]);
      for (var k = 0; k <= 7; k++) { var t = k / 7; ctx.lineTo(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + s * (0.016 + r() * 0.022)); }
      ctx.lineTo(b[0], b[1]); ctx.closePath(); ctx.fill();
    });
    ctx.lineWidth = Math.max(1, s * 0.012);
    ctx.strokeStyle = 'rgba(255,214,180,0.25)'; ctx.beginPath(); ctx.moveTo(Ll[0], Ll[1]); ctx.lineTo(F[0], F[1]); ctx.lineTo(Rr[0], Rr[1]); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,210,180,0.12)'; ctx.beginPath(); ctx.moveTo(F[0], F[1] + s * 0.04); ctx.lineTo(F[0], F[1] + Hh); ctx.stroke();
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
  // Meio tubes quebrado (vai enfiado no creme quando o copo tem outro topping): em pé, com a ponta de cima quebrada
  // e irregular mostrando a parede de wafer enrolada e o recheio. A base fica escondida no creme.
  function tubeHalf(ctx, r, s, pal) {
    var L = s * (0.52 + r() * 0.06), D = s * 0.25, k;
    ctx.save();
    ctx.rotate(-Math.PI / 2 + (r() - 0.5) * 0.08);
    var brk = [];
    for (k = 0; k <= 6; k++) brk.push([L / 2 + (r() - 0.5) * D * 0.3 + (k % 2 ? -D * 0.1 : D * 0.05), -D / 2 + D * k / 6]);
    var body = new Path2D();
    body.moveTo(-L / 2, -D / 2);
    brk.forEach(function (q) { body.lineTo(q[0], q[1]); });
    body.lineTo(-L / 2, D / 2); body.closePath();
    var g = ctx.createLinearGradient(0, -D / 2, 0, D / 2);
    g.addColorStop(0, pal.claro); g.addColorStop(0.4, pal.base); g.addColorStop(1, pal.escuro);
    ctx.fillStyle = g; ctx.fill(body);
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.save(); ctx.clip(body);
    ctx.strokeStyle = pal.listra; ctx.lineWidth = D * 0.28;
    for (var x = -L; x < L; x += D * 0.75) { ctx.beginPath(); ctx.moveTo(x, D); ctx.lineTo(x + D * 0.9, -D); ctx.stroke(); }
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(-L / 2, -D * 0.32, L, D * 0.14);
    // boca quebrada: parede de wafer enrolada e o recheio dentro
    var ex = L / 2 - D * 0.14;
    ctx.fillStyle = pal.escuro; ctx.beginPath(); ctx.ellipse(ex, 0, D * 0.2, D * 0.47, 0, 0, 7); ctx.fill();
    ctx.fillStyle = pal.base; ctx.beginPath(); ctx.ellipse(ex, 0, D * 0.16, D * 0.4, 0, 0, 7); ctx.fill();
    ctx.fillStyle = pal.recheio; ctx.beginPath(); ctx.ellipse(ex, 0, D * 0.12, D * 0.3, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = pal.escuro; ctx.lineWidth = Math.max(1, D * 0.03);
    ctx.beginPath(); ctx.ellipse(ex, 0, D * 0.14, D * 0.35, 0, 0.6, 4.6); ctx.stroke();
    gloss(ctx, ex - D * 0.03, -D * 0.12, D * 0.04, D * 0.12, 0, 0.35);
    ctx.restore();
    // lasquinhas de wafer na quebra
    for (k = 0; k < 5; k++) { var q = brk[(r() * brk.length) | 0]; ctx.fillStyle = r() < 0.5 ? pal.base : pal.claro; ctx.beginPath(); ctx.ellipse(q[0] - D * 0.04, q[1], D * (0.04 + r() * 0.04), D * (0.025 + r() * 0.03), r() * 3, 0, 7); ctx.fill(); }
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
  function addSheet(nome, cols, rows, cell, fn, extra) {
    var s = sheet(cols, rows, cell, fn), e = { cols: cols, rows: rows, cell: cell, n: cols * rows };
    if (extra) for (var k in extra) e[k] = extra[k];
    add(nome, 'pecas', s.w, s.h, s.draw, e);
  }
  var T = 384; // tapete: 384 px (2x de 192 px na tela)

  Object.keys(BRIG).forEach(function (k) {
    add('brigadeiro-' + k + '-lado', 'tapete', T, T, function (ctx, W, H, r) { brigLado(ctx, W, H, r, BRIG[k]); });
    add('brigadeiro-' + k + '-cima', 'cima', T, T, function (ctx, W, H, r) { brigCima(ctx, W, H, r, BRIG[k]); });
  });

  // v7: recheio e fruta sem tapete; a faixa é montada pelo motor com as peças destas folhas
  addSheet('brownie-pecas', 5, 2, 128, function (ctx, r, s) { ctx.rotate((r() - 0.5) * 0.4); brownieChunk(ctx, r, s * 0.66, false); });
  addSheet('oreo-pecas', 5, 2, 128, function (ctx, r, s, i) { oreoPiece(ctx, r, s * (0.6 + r() * 0.12), i % 2 ? 'caco' : 'cunha', i % 3 !== 2, r() * 7); });
  addSheet('kitkat-pecas', 5, 2, 128, function (ctx, r, s, i) { ctx.rotate((r() - 0.5) * 0.8); waferChunk(ctx, r, s * (0.75 + r() * 0.2), s * 0.32, KITKAT, i % 3 === 2 ? 0 : (i % 2 ? 1 : -1)); });
  addSheet('bis-pecas', 5, 2, 128, function (ctx, r, s, i) { ctx.rotate((r() - 0.5) * 1); bisChunk(ctx, r, s * (0.5 + r() * 0.12), s * 0.4, BIS, [1, 0, -1, 2, 1][i % 5]); });

  addSheet('morango-pecas', 5, 2, 128, function (ctx, r, s, i) {
    ctx.rotate((r() - 0.5) * 0.7);
    (i % 5 < 3 ? strawberryTip : strawberryChunk)(ctx, r, s * 0.78); // 6 pontas e 4 gomos
  });
  // só uva cortada ao meio, com a face do corte à mostra (v7: sem a metade no comprido, que parecia uva inteira)
  addSheet('uva-pecas', 5, 2, 128, function (ctx, r, s, i) { ctx.rotate((r() - 0.5) * 1.2); grapeCut(ctx, r, s * (0.56 + (i % 3) * 0.05), [0.5, 0.64, 0.42, 0.74, 0.58][i % 5]); });
  addSheet('banana-pecas', 5, 2, 128, function (ctx, r, s) { ctx.rotate((r() - 0.5) * 0.6); bananaSlice(ctx, r, s * 0.8, 0.5 + r() * 0.5); });

  Object.keys(CALDA).forEach(function (k) {
    add('calda-' + k + '-cima', 'cima', T, T, function (ctx, W, H, r) { caldaCima(ctx, W, H, r, CALDA[k]); });
    add('calda-' + k + '-lado', 'lado', 512, 256, function (ctx, W, H, r) { caldaLado(ctx, W, H, r, CALDA[k]); });
  });

  addSheet('topping-brownie-pecas', 4, 2, 192, function (ctx, r, s) { brownieCubo(ctx, r, s * 0.84); });
  addSheet('topping-oreo-pecas', 4, 2, 192, function (ctx, r, s) { ctx.rotate((r() - 0.5) * 0.12); oreoStand(ctx, r, s * 0.95); });
  addSheet('topping-redondinho-tradicional-pecas', 4, 2, 192, function (ctx, r, s) { redondinho(ctx, r, s * 0.92, 'tradicional'); });
  addSheet('topping-redondinho-ninho-pecas', 4, 2, 192, function (ctx, r, s) { redondinho(ctx, r, s * 0.92, 'ninho'); });
  addSheet('topping-ferrero-pecas', 4, 2, 192, function (ctx, r, s) { ferrero(ctx, r, s * 0.9); });
  addSheet('topping-tubes-morango-pecas', 4, 2, 192, function (ctx, r, s, i) { if (i < 4) tube(ctx, r, s, TUBE_MORANGO); else tubeHalf(ctx, r, s, TUBE_MORANGO); });
  addSheet('topping-tubes-avela-pecas', 4, 2, 192, function (ctx, r, s, i) { if (i < 4) tube(ctx, r, s, TUBE_AVELA); else tubeHalf(ctx, r, s, TUBE_AVELA); });
  addSheet('topping-kinder-bueno-pecas', 4, 2, 192, function (ctx, r, s) { kinderBarra(ctx, r, s); });

  // ---------- MONTE SEU AÇAÍ (v9) ----------
  // Mesmo traço do copo, em public/images/acai/ (mapa public/acai/acai-assets-map.js). Frutas, Nutella e creme de
  // Ovomaltine reaproveitam as artes do copo; aqui só o que o açaí tem de novo.
  var ACAI = { c1: '#3a1034', c2: '#5c2152', hi: '#b47ba8', sombra: '#1c0518' };
  var CALDA_ACAI = { 'leite-condensado': { c1: '#eadbb6', c2: '#fbf4de', hi: '#ffffff' } };
  var A = { pasta: 'acai' };

  // Granola: aglomerado de flocos de aveia tostados, com pontinhos de mel.
  function granola(ctx, r, s) {
    var R = s * 0.36, k, n = 9 + ((r() * 4) | 0);
    ctx.save(); ctx.rotate(r() * 7);
    shardPath(ctx, r, R, 9, 0.35);
    ctx.fillStyle = '#9c6a32'; ctx.fill();
    for (k = 0; k < n; k++) {
      var a = r() * 7, d = Math.sqrt(r()) * R * 0.8, w = s * (0.1 + r() * 0.06), h = w * (0.55 + r() * 0.2);
      ctx.save(); ctx.translate(Math.cos(a) * d, Math.sin(a) * d); ctx.rotate(r() * 7);
      ctx.fillStyle = rgb(shade(hex('#d9b26c'), (r() - 0.5) * 0.35));
      ctx.beginPath(); ctx.ellipse(0, 0, w, h, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(110,64,24,0.55)'; ctx.lineWidth = Math.max(1, s * 0.012); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,240,200,0.55)'; ctx.beginPath(); ctx.ellipse(-w * 0.15, -h * 0.2, w * 0.55, h * 0.4, 0, Math.PI * 1.1, Math.PI * 1.7); ctx.stroke();
      ctx.restore();
    }
    speckles(ctx, r, 0, 0, R * 0.8, 10, ['rgba(92,48,14,0.7)', 'rgba(240,200,120,0.7)'], s * 0.01, s * 0.025);
    gloss(ctx, -R * 0.3, -R * 0.35, R * 0.4, R * 0.18, -0.4, 0.25);
    ctx.restore();
  }
  // Paçoca esfarelada: torrão de amendoim com bordas quebradiças e farelo.
  function pacoca(ctx, r, s) {
    var R = s * (0.26 + r() * 0.06);
    ctx.save(); ctx.rotate(r() * 7);
    shardPath(ctx, r, R, 8, 0.28);
    var g = ctx.createLinearGradient(-R, -R, R, R);
    g.addColorStop(0, '#ecc98f'); g.addColorStop(0.6, '#d6a964'); g.addColorStop(1, '#b8874a');
    ctx.fillStyle = g; ctx.fill();
    ctx.save(); ctx.clip();
    speckles(ctx, r, 0, 0, R, 70, ['rgba(150,98,44,0.55)', 'rgba(255,236,196,0.6)', 'rgba(120,76,30,0.5)'], s * 0.008, s * 0.022);
    ctx.restore();
    ctx.strokeStyle = 'rgba(130,86,40,0.45)'; ctx.lineWidth = Math.max(1, s * 0.012); ctx.stroke();
    speckles(ctx, r, 0, R * 0.2, R * 1.25, 8, ['#d9ae6c', '#c4955a'], s * 0.012, s * 0.03);
    ctx.restore();
  }
  // Confete (tipo M&M), sem letra: pastilha colorida vista de leve inclinação, com a borda e o brilho.
  var CONFETE = ['#d8282f', '#f3c623', '#2e9b48', '#1f68c9', '#f07a1e', '#6b3a1f'];
  function confete(ctx, r, s, i) {
    var cor = hex(CONFETE[i % CONFETE.length]), rx = s * 0.3, ry = rx * (0.62 + r() * 0.3);
    ctx.save(); ctx.rotate((r() - 0.5) * 1.2);
    ctx.fillStyle = rgb(shade(cor, -0.35)); ctx.beginPath(); ctx.ellipse(0, s * 0.05, rx, ry, 0, 0, 7); ctx.fill();
    var g = ctx.createRadialGradient(-rx * 0.3, -ry * 0.4, rx * 0.1, 0, 0, rx * 1.05);
    g.addColorStop(0, rgb(shade(cor, 0.35))); g.addColorStop(0.55, rgb(cor)); g.addColorStop(1, rgb(shade(cor, -0.25)));
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, 7); ctx.fill();
    gloss(ctx, -rx * 0.35, -ry * 0.4, rx * 0.35, ry * 0.2, -0.3, 0.8);
    ctx.restore();
  }
  // Pó (leite em pó, Ovomaltine em pó): monte fosco de grãos finos, visto de cima.
  function poCima(ctx, W, H, r, p) {
    noiseFill(ctx, W, H, r, p.c1, p.c2, 4, 4, 1.3);
    crumbs(ctx, W, H, r, p.n || 900, p.graos, 0.8, p.gmax || 2.4);
    var hi = hex(p.hi);
    for (var i = 0; i < 9; i++) { // sombrinhas de monte (o pó assenta em montinhos)
      var x = r() * W, y = r() * H, R = 20 + r() * 26;
      wrap(W, H, x, y, R + 4, function (X, Y) {
        var g = ctx.createRadialGradient(X - R * 0.3, Y - R * 0.3, 1, X, Y, R);
        g.addColorStop(0, rgb(hi, 0.3)); g.addColorStop(1, rgb(hi, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, R, 0, 7); ctx.fill();
      });
    }
  }
  var PO = {
    leite: { c1: '#ecdfc0', c2: '#fbf4e2', hi: '#ffffff', graos: ['#fffdf7', '#dccaa2', '#f3e8d0', '#d2bd90'], n: 1500, gmax: 2.8 },
    ovomaltine: { c1: '#9a6634', c2: '#c08a52', hi: '#f2d5a8', graos: ['#5a3416', '#e3c08a', '#7a4a20', '#f2dcb2', '#3e220c'], n: 1300, gmax: 3.2 }
  };

  add('acai-lado', 'tapete', T, T, function (ctx, W, H, r) { brigLado(ctx, W, H, r, ACAI); }, A);
  add('acai-cima', 'cima', T, T, function (ctx, W, H, r) { brigCima(ctx, W, H, r, ACAI); }, A);
  addSheet('granola-pecas', 5, 2, 128, function (ctx, r, s) { granola(ctx, r, s); }, A);
  addSheet('pacoca-pecas', 5, 2, 128, function (ctx, r, s) { pacoca(ctx, r, s); }, A);
  addSheet('confete-pecas', 5, 2, 128, function (ctx, r, s, i) { confete(ctx, r, s, i); }, A);
  Object.keys(CALDA_ACAI).forEach(function (k) {
    add('calda-' + k + '-cima', 'cima', T, T, function (ctx, W, H, r) { caldaCima(ctx, W, H, r, CALDA_ACAI[k]); }, A);
    add('calda-' + k + '-lado', 'lado', 512, 256, function (ctx, W, H, r) { caldaLado(ctx, W, H, r, CALDA_ACAI[k]); }, A);
  });
  Object.keys(PO).forEach(function (k) { add('po-' + k + '-cima', 'cima', T, T, function (ctx, W, H, r) { poCima(ctx, W, H, r, PO[k]); }, A); });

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
