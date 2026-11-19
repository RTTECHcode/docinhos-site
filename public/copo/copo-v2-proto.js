/* Protótipo do copo v2 (K1): liga/desliga camadas, mede fps da queda e salva a foto.
 * Parâmetros na URL (para prints automáticos): ?tam=250|300|500&cheio=1&anim=0 */
(function () {
  'use strict';
  var mapa = window.COPO_V2_ASSETS;
  var q = new URLSearchParams(location.search);
  var CHEIO = { brigadeiro: ['ninho', 'chocolate'], recheio: ['brownie', 'kitkat'], fruta: ['morango', 'uva'], topping: ['nutella', 'ferrero'] };
  var estado = { tamanho: q.get('tam') || '500', brigadeiro: [], recheio: [], fruta: [], topping: [] };
  if (q.get('cheio') === '1') Object.keys(CHEIO).forEach(function (k) { estado[k] = CHEIO[k].slice(); });
  [['brig', 'brigadeiro'], ['rech', 'recheio'], ['fruta', 'fruta'], ['top', 'topping']].forEach(function (p) {
    if (q.has(p[0])) estado[p[1]] = q.get(p[0]) ? q.get(p[0]).split(',') : [];
  });
  var cv = document.getElementById('copo');
  var desc = document.getElementById('copo-desc');
  var saida = document.getElementById('saida');
  var copo;
  try { copo = window.CopoV2.criar(cv, { mapa: mapa }); } catch (e) { saida.textContent = 'canvas falhou: ' + e.message; return; }
  window.__copo = copo;

  function atualizar(animar) {
    return copo.definir(estado, { animar: animar && document.getElementById('animar').checked }).then(function () {
      desc.textContent = copo.descricao();
      window.__pronto = true;
    });
  }

  // tamanhos
  var tam = document.getElementById('tamanhos');
  Object.keys(mapa.copo).forEach(function (k) {
    var l = document.createElement('label'); l.className = 'pt-chip';
    var i = document.createElement('input'); i.type = 'radio'; i.name = 'tam'; i.value = k; i.checked = estado.tamanho === k;
    i.addEventListener('change', function () { estado.tamanho = k; atualizar(false); });
    l.appendChild(i); l.appendChild(document.createTextNode(k + ' ml')); tam.appendChild(l);
  });
  // grupos (máx 2 por grupo, como no cardápio)
  var grupos = document.getElementById('grupos');
  var TITULOS = { brigadeiro: 'Brigadeiros', recheio: 'Recheios', fruta: 'Frutas', topping: 'Toppings' };
  var inputs = {};
  mapa.camadas.forEach(function (cam) {
    var h = document.createElement('h2'); h.textContent = TITULOS[cam] + ' (até 2)'; grupos.appendChild(h);
    var lin = document.createElement('div'); lin.className = 'pt-linha'; grupos.appendChild(lin);
    inputs[cam] = {};
    Object.keys(mapa[cam]).forEach(function (id) {
      var l = document.createElement('label'); l.className = 'pt-chip';
      var i = document.createElement('input'); i.type = 'checkbox'; i.checked = estado[cam].indexOf(id) >= 0;
      i.addEventListener('change', function () {
        var arr = estado[cam];
        if (i.checked) { if (arr.length >= 2) { i.checked = false; return; } arr.push(id); }
        else arr.splice(arr.indexOf(id), 1);
        atualizar(true);
      });
      inputs[cam][id] = i;
      l.appendChild(i); l.appendChild(document.createTextNode(mapa[cam][id].nome)); lin.appendChild(l);
    });
  });
  function sincronizar() { Object.keys(inputs).forEach(function (cam) { Object.keys(inputs[cam]).forEach(function (id) { inputs[cam][id].checked = estado[cam].indexOf(id) >= 0; }); }); }
  document.getElementById('cheio').onclick = function () { Object.keys(CHEIO).forEach(function (k) { estado[k] = CHEIO[k].slice(); }); sincronizar(); atualizar(false); };
  document.getElementById('vazio').onclick = function () { Object.keys(CHEIO).forEach(function (k) { estado[k] = []; }); sincronizar(); atualizar(false); };

  // Medição: liga/desliga uma camada (KitKat, que cai peça por peça) N vezes e mede o intervalo entre quadros.
  function medir(ciclos) {
    ciclos = ciclos || 6;
    var tempos = [], ultimo = 0, custo = [];
    copo.medidor(function (agora) { if (ultimo) tempos.push(agora - ultimo); ultimo = agora; });
    var orig = estado.recheio.slice();
    var i = 0;
    return new Promise(function (res) {
      function passo() {
        if (i >= ciclos * 2) {
          copo.medidor(null); estado.recheio = orig; sincronizar();
          atualizar(false).then(function () {
            tempos.sort(function (a, b) { return a - b; });
            var n = tempos.length, med = tempos.reduce(function (s, x) { return s + x; }, 0) / n;
            var r = { quadros: n, mediaMs: +med.toFixed(1), p95Ms: +tempos[Math.floor(n * 0.95)].toFixed(1), maxMs: +tempos[n - 1].toFixed(1), fps: +(1000 / med).toFixed(1), preparoMs: custo };
            saida.textContent = JSON.stringify(r, null, 1);
            window.__medida = r; res(r);
          });
          return;
        }
        if (i % 2 === 0) estado.recheio = ['brownie']; else estado.recheio = ['brownie', 'kitkat'];
        ultimo = 0; i++;
        var t0 = performance.now();
        copo.definir(estado, { animar: true }).then(function () {
          custo.push(+(performance.now() - t0).toFixed(1));
          (function espera() { if (copo.animando()) requestAnimationFrame(espera); else setTimeout(passo, 120); })();
        });
      }
      passo();
    });
  }
  window.__medir = medir;
  document.getElementById('medir').onclick = function () { saida.textContent = 'medindo...'; medir(6); };

  document.getElementById('foto').onclick = function () {
    copo.foto({ logo: '/images/branding/logo.webp' }).then(function (blob) {
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'meu-copo-docinhos-da-gigi.png';
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    });
  };

  var rt = 0;
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { copo.redimensionar(); }, 120); });
  atualizar(false);
})();
