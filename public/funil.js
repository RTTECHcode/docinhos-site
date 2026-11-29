// v8 R7: medição anônima do funil. Conta etapas (abriu a loja, abriu o Monte seu copo, adicionou ao carrinho, iniciou o
// checkout, gerou o Pix). Nada de nome, telefone, e-mail, endereço, IP ou código de pedido: só o nome da etapa, uma
// sessão anônima aleatória (guardada no aparelho) e a origem (utm_source, lista fixa conferida de novo no servidor).
// O "pago" nunca sai daqui: o servidor grava quando o pagamento é aprovado. Qualquer erro é engolido.
(function () {
  'use strict';
  var KEY = 'dg-funil';
  var URL_EVENTO = '/api/store?a=evento';
  var sessao = null, utm = null;

  function lerStore() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
  }
  function gravarStore(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* sem armazenamento: segue só em memória */ } }
  function novaSessao() {
    var b = new Uint8Array(12);
    try { crypto.getRandomValues(b); } catch (e) { for (var i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256); }
    return Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  function utmDaUrl() {
    try {
      var v = new URLSearchParams(location.search).get('utm_source');
      v = v && v.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 30);
      return v || null;
    } catch (e) { return null; }
  }
  function iniciar() {
    var s = lerStore();
    sessao = /^[a-f0-9]{16,32}$/.test(s.s || '') ? s.s : novaSessao();
    var u = utmDaUrl();
    utm = u || (typeof s.u === 'string' ? s.u : null);
    if (s.s !== sessao || (u && s.u !== u)) gravarStore({ s: sessao, u: utm });
  }

  function evento(nome, contexto) {
    try {
      if (!sessao) iniciar();
      var corpo = { e: String(nome), s: sessao };
      if (utm) corpo.u = utm;
      if (contexto) corpo.c = String(contexto);
      var texto = JSON.stringify(corpo);
      // text/plain evita pré-verificação; o servidor lê o texto como JSON.
      if (navigator.sendBeacon && navigator.sendBeacon(URL_EVENTO, new Blob([texto], { type: 'text/plain' }))) return;
      fetch(URL_EVENTO, { method: 'POST', body: texto, headers: { 'Content-Type': 'text/plain' }, keepalive: true, credentials: 'omit' }).catch(function () {});
    } catch (e) { /* medir nunca quebra a loja */ }
  }

  window.Funil = { evento: evento };
  evento('loja_abriu');
})();
