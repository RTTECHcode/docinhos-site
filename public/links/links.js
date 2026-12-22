// Página /links (link da bio). Mostra se a loja está aberta com a MESMA fonte do site (/api/store?a=state): horário do
// painel, pausas e fechamentos manuais. Se a consulta falhar, não afirma nada: some o selo e fica o horário fixo do HTML.
// Medição anônima no mesmo funil do site (links_abriu, link_clicou com o destino). Nada de endereço nem dado pessoal.
(function () {
  'use strict';
  var TZ = 'America/Sao_Paulo';
  var DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- Funil (mesma sessão do site: chave dg-funil) ---------- */
  var KEY = 'dg-funil', sessao = null, utm = null;
  function iniciarFunil() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(KEY) || 'null') || {}; } catch (e) { s = {}; }
    sessao = /^[a-f0-9]{16,32}$/.test(s.s || '') ? s.s : null;
    if (!sessao) {
      var b = new Uint8Array(12);
      crypto.getRandomValues(b);
      sessao = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    }
    var u = null;
    try { u = (new URLSearchParams(location.search).get('utm_source') || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 30) || null; } catch (e) { u = null; }
    utm = u || (typeof s.u === 'string' ? s.u : null);
    try { localStorage.setItem(KEY, JSON.stringify({ s: sessao, u: utm })); } catch (e) { /* segue só em memória */ }
  }
  function evento(nome, contexto) {
    try {
      if (!sessao) iniciarFunil();
      var corpo = { e: nome, s: sessao };
      if (utm) corpo.u = utm;
      if (contexto) corpo.c = contexto;
      var texto = JSON.stringify(corpo);
      if (navigator.sendBeacon && navigator.sendBeacon('/api/store?a=evento', new Blob([texto], { type: 'text/plain' }))) return;
      fetch('/api/store?a=evento', { method: 'POST', body: texto, headers: { 'Content-Type': 'text/plain' }, keepalive: true, credentials: 'omit' }).catch(function () {});
    } catch (e) { /* medir nunca quebra a página */ }
  }

  /* ---------- Datas no fuso de São Paulo ---------- */
  function partes(d) {
    var o = {};
    new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, weekday: 'long', hour: '2-digit', minute: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(d).forEach(function (p) { o[p.type] = p.value; });
    return o;
  }
  function hora(hh, mm) { return Number(hh) + 'h' + (mm && mm !== '00' ? mm : ''); }
  function diaKey(d) { var p = partes(d); return p.year + p.month + p.day; }
  function quando(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var p = partes(d), agora = new Date(), h = hora(p.hour, p.minute);
    if (diaKey(d) === diaKey(agora)) return 'hoje às ' + h;
    if (diaKey(d) === diaKey(new Date(agora.getTime() + 864e5))) return 'amanhã às ' + h;
    return (p.weekday || '').replace('-feira', '') + ' às ' + h;
  }
  function horaDe(iso) { var d = new Date(iso); if (isNaN(d)) return ''; var p = partes(d); return hora(p.hour, p.minute); }

  /* ---------- Grade semanal ("Domingo a sexta, das 10h às 22h") ---------- */
  function faixa(t) { var a = String(t).split(':'); return hora(a[0], a[1]); }
  function textoHorarios(rows) {
    if (!Array.isArray(rows) || !rows.length) return null;
    var porDia = [];
    for (var i = 0; i < 7; i++) porDia.push([]);
    rows.forEach(function (r) {
      var w = Number(r.weekday);
      if (w >= 0 && w <= 6 && r.opens && r.closes) porDia[w].push('das ' + faixa(r.opens) + ' às ' + faixa(r.closes));
    });
    var txt = porDia.map(function (l) { return l.join(' e '); });
    var grupos = [], ini = null;
    for (var d = 0; d <= 7; d++) {
      var igual = d < 7 && ini !== null && txt[d] === txt[ini] && txt[d];
      if (igual) continue;
      if (ini !== null && txt[ini]) grupos.push({ de: ini, ate: d - 1, t: txt[ini] });
      ini = d < 7 ? d : null;
    }
    if (!grupos.length) return null;
    var s = grupos.map(function (g) {
      var nome = g.de === g.ate ? DIAS[g.de] : DIAS[g.de] + (g.ate - g.de === 1 ? ' e ' : ' a ') + DIAS[g.ate];
      return nome + ', ' + g.t;
    }).join('; ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  /* ---------- Estado da loja ---------- */
  function mostrar(st) {
    var status = $('status'), txt = $('status-txt'), cta = $('cta');
    if (!st || typeof st.open !== 'boolean') { status.hidden = true; return; }
    status.hidden = false;
    status.className = 'status ' + (st.open ? 'is-open' : 'is-closed');
    cta.classList.toggle('is-closed', !st.open);
    if (st.open) {
      txt.textContent = 'Aberto agora' + (st.closes_at ? ' · fecha às ' + horaDe(st.closes_at) : '');
      $('cta-pill').textContent = 'Pix';
      $('cta-title').textContent = 'Fazer pedido';
      $('cta-sub').textContent = 'Monte seu copo no site, sem comissão de app';
    } else {
      var volta = '';
      if (st.reopens_at && (st.reason === 'manual' || !st.next_open_at)) volta = 'previsão de volta ' + quando(st.reopens_at);
      else if (st.next_open_at) volta = 'abre ' + quando(st.next_open_at);
      txt.textContent = 'Fechado agora' + (volta ? ' · ' + volta : '');
      $('cta-pill').textContent = 'Fechado agora';
      $('cta-title').textContent = 'Ver cardápio';
      var sub = 'Os pedidos voltam quando a loja reabrir';
      if (st.next_open_at && st.reason !== 'manual') sub = 'Os pedidos voltam ' + quando(st.next_open_at);
      else if (st.reopens_at) sub = 'Previsão de volta: ' + quando(st.reopens_at);
      $('cta-sub').textContent = sub;
    }
    var h = textoHorarios(st.hours);
    if (h) $('hours').textContent = h;
  }
  function atualizar() {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var t = setTimeout(function () { if (ctrl) ctrl.abort(); }, 8000);
    fetch('/api/store?a=state', { cache: 'no-store', credentials: 'omit', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (st) { mostrar(st); })
      .catch(function () { if ($('status').classList.contains('is-loading')) $('status').hidden = true; })
      .then(function () { clearTimeout(t); });
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-c]');
    if (a) evento('link_clicou', a.getAttribute('data-c'));
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) atualizar(); });
  setInterval(function () { if (!document.hidden) atualizar(); }, 60000);
  atualizar();
  evento('links_abriu');
})();
