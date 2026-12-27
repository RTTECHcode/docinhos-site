'use strict';
/* Avisos do painel (v4 U-06 e O-01).
   - Pedido pago novo (status_key "received"): som (arquivo /painel/pedido.wav), vibração e contagem no título da aba.
     O navegador só toca som depois de um toque: botão "Ativar som" (preferência guardada neste aparelho).
   - PWA: registra o service worker (/painel/sw.js, sem cache de dados) e oferece "Instalar o painel" quando o navegador deixa.
   - Web Push (contrato 10.9): "Receber notificações" neste aparelho. Sem chave VAPID no servidor o botão some e a tela explica.
   - Aviso de webhook recusado (health_detail, só admin: F5-S-06). Acende quando o check webhook_no_401_24h falha
     (F5-S-01: várias recusas depois do último aviso aceito), não por qualquer 401 avulso.
   Nada de dado de cliente no console nem no título. */
(function () {
  const DG = window.DG;
  const { el, $ } = DG;
  const LS_SOUND = 'dg_sound_on';
  const BASE_TITLE = document.title;
  const LS_RING = 'dg_last_ring';   // v8: hora do último toque (várias abas do painel não tocam juntas)
  const LS_PUSH_ASKED = 'dg_push_asked'; // v8: o convite de notificações aparece uma vez por aparelho
  const REPEAT_MS = 6000;
  let firstGo = true; // v8: no primeiro DG.go depois do login, pinta o selo de push e faz o convite
  const st = { known: null, received: 0, soundOn: lsGet(), blocked: false, audio: null, timer: null, healthAt: 0, installEvt: null,
    rep: null, wake: null, wakeBusy: false, pushCfg: null, pushOn: false, bars: null, askedThisSession: false };

  function lsGet() { try { return localStorage.getItem(LS_SOUND) === '1'; } catch { return false; } }
  function lsSet(v) { try { localStorage.setItem(LS_SOUND, v ? '1' : '0'); } catch { /* sem storage */ } }
  const loggedIn = () => !!(DG.state.user && !$('#app').hidden);

  // ---------- som, vibração e título ----------
  function audio() { if (!st.audio) { st.audio = new Audio('/painel/pedido.wav'); st.audio.preload = 'auto'; } return st.audio; }
  async function playSound() {
    const a = audio();
    try { a.currentTime = 0; await a.play(); st.blocked = false; } catch { st.blocked = true; }
    paintButtons();
    return !st.blocked;
  }
  function paintTitle() {
    document.title = loggedIn() && st.received > 0 ? '(' + st.received + ') Pedidos pagos — Docinhos da Gigi' : BASE_TITLE;
  }
  // v8 R5-02: só uma aba toca por vez. Quem toca grava a hora; as outras abas pulam o toque se ele foi há menos de 4,5 s.
  function claim() {
    try {
      const now = Date.now(), last = Number(localStorage.getItem(LS_RING)) || 0;
      if (now - last < 4500) return false;
      localStorage.setItem(LS_RING, String(now));
    } catch { /* sem storage: toca mesmo assim */ }
    return true;
  }
  function buzz() { try { if (navigator.vibrate) navigator.vibrate([220, 120, 220]); } catch { /* sem vibração */ } }
  function ring(count) {
    if (st.soundOn && claim()) playSound();
    buzz();
    if (DG.state.tab !== 'orders') {
      const dot = $('#orders-dot'); if (dot) dot.hidden = false;
      DG.toast(count === 1 ? 'Chegou um pedido pago.' : 'Chegaram ' + count + ' pedidos pagos.');
    }
  }
  // v8 R5-02: enquanto houver pedido pago sem aceite, repete o som a cada 6 s (para quando o último for aceito ou cancelado).
  function repeat() {
    if (!loggedIn() || st.received <= 0) { syncRepeat(); return; }
    if (st.soundOn && claim()) playSound();
    buzz();
  }
  function syncRepeat() {
    const want = loggedIn() && st.received > 0;
    if (want && !st.rep) st.rep = setInterval(repeat, REPEAT_MS);
    else if (!want && st.rep) { clearInterval(st.rep); st.rep = null; }
  }
  // Recebe a lista completa de pedidos (da aba Pedidos ou da checagem em segundo plano). Lista parcial (busca/filtro) é ignorada.
  function observe(orders, partial) {
    if (partial || !Array.isArray(orders)) return;
    const ids = orders.filter(o => o.status_key === 'received').map(o => o.id);
    st.received = ids.length;
    paintTitle(); paintBars(); syncRepeat();
    if (st.known) {
      const fresh = ids.filter(id => !st.known.has(id));
      if (fresh.length) ring(fresh.length);
    } else if (ids.length) {
      ring(ids.length); // v8 R5-04: ao abrir o painel com pedido esperando, já avisa (respeitando o som ligado)
    }
    st.known = new Set([...(st.known || []), ...ids]);
  }

  // Checagem em segundo plano: a cada 30 s. A aba Pedidos visível já busca sozinha (e chama observe), então pula.
  async function tick() {
    if (!loggedIn()) { st.known = null; st.received = 0; st.healthAt = 0; paintTitle(); syncRepeat(); syncWake(); firstGo = true; return; }
    if (!(DG.state.tab === 'orders' && !document.hidden)) {
      try { observe((await DG.api('orders')).orders, false); } catch { /* tenta no próximo ciclo */ }
    }
    if (Date.now() - st.healthAt > 5 * 60000) checkHealth();
    syncWake();
  }

  // ---------- O-01: webhook do Mercado Pago recusado ----------
  async function checkHealth() {
    st.healthAt = Date.now();
    let bar = $('#webhook-warn');
    if (!DG.isAdmin()) { if (bar) bar.remove(); return; } // F5-S-06: health_detail é só do admin
    let h;
    checkHoney(); // v10: iscas (sem esperar; falha não afeta o aviso do webhook)
    try { h = (await DG.api('health_detail')).health; } catch { return; }
    if (!(h && h.checks && h.checks.webhook_no_401_24h === false)) { if (bar) bar.remove(); return; }
    const when = h.last_unauthorized_at ? ' Última tentativa recusada: ' + DG.fmtDate(h.last_unauthorized_at) + ' (' + h.unauthorized_24h + ' nas últimas 24 h).' : '';
    const text = 'O Mercado Pago tentou avisar pagamentos e foi recusado: confira a chave do webhook.' + when + ' Enquanto isso, use "Conferir pagamento" no pedido.';
    if (!bar) {
      bar = el('div', { id: 'webhook-warn', class: 'a5-warn wh-warn', role: 'alert' });
      $('#view').before(bar);
    }
    // O-01 compacto: no celular o detalhe da última tentativa some da vista (o texto completo fica em title).
    if (bar.dataset.text !== text) {
      bar.dataset.text = text; bar.title = text;
      bar.replaceChildren('O Mercado Pago foi recusado ao avisar pagamentos: confira a chave do webhook.', el('span', { class: 'wh-when', text: when }), el('span', { class: 'wh-when', text: ' Enquanto isso, use "Conferir pagamento" no pedido.' }));
    }
  }

  // ---------- v10: iscas de segurança (só admin) ----------
  // Alguém tentou entrar no painel com o usuário falso do /senhas.txt: aviso vermelho até tocar em "Entendi" (guardado neste
  // aparelho pela hora da última tentativa; uma tentativa nova acende de novo).
  const LS_HONEY_ACK = 'dg_isca_ciente';
  async function checkHoney() {
    let bar = $('#honey-warn');
    if (!DG.isAdmin()) { if (bar) bar.remove(); return; }
    let a;
    try { a = (await DG.api('security_alerts')).alerts; } catch { return; }
    let ack = '';
    try { ack = localStorage.getItem(LS_HONEY_ACK) || ''; } catch { /* sem storage */ }
    if (!(a && a.logins_7d > 0 && a.last_login_at && a.last_login_at !== ack)) { if (bar) bar.remove(); return; }
    if (!bar) { bar = el('div', { id: 'honey-warn', class: 'a5-warn wh-warn honey-warn', role: 'alert' }); $('#view').before(bar); }
    const text = 'Alerta de segurança: alguém tentou entrar no painel com a senha falsa da isca (' + a.logins_7d + ' vez(es) em 7 dias, a última em ' + DG.fmtDate(a.last_login_at) + '). Ninguém legítimo conhece essa senha. Veja o IP em Conta > Atividade; se desconfiar de algo, troque sua senha.';
    if (bar.dataset.text === text) return;
    bar.dataset.text = text;
    bar.replaceChildren(el('span', { text }), ' ', el('button', { class: 'btn small', type: 'button', text: 'Entendi', on: { click: () => {
      try { localStorage.setItem(LS_HONEY_ACK, a.last_login_at); } catch { /* sem storage */ }
      bar.remove();
    } } }));
  }

  // ---------- botões de som ----------
  const buttons = new Set();
  function paintButtons() {
    paintBars();
    for (const b of buttons) {
      // só descarta botão que já esteve na tela e saiu (o recém-criado ainda não foi colocado na página)
      if (b.isConnected) b.dataset.shown = '1';
      else if (b.dataset.shown) { buttons.delete(b); continue; }
      const on = st.soundOn && !st.blocked;
      b.setAttribute('aria-pressed', String(on));
      b.textContent = st.soundOn ? (st.blocked ? '🔔 Toque para ativar o som' : '🔔 Som ligado') : '🔕 Ativar som';
      b.classList.toggle('snd-off', !on);
    }
  }
  // Liga o som (o toque do usuário libera o áudio no navegador). Usado pelo botão e pela faixa vermelha do topo.
  async function turnOn() {
    // A6-05: otimista. O botão já mostra "Som ligado" no clique; se o navegador bloquear, volta ao estado anterior e avisa.
    const prevBlocked = st.blocked;
    st.soundOn = true; st.blocked = false; lsSet(true); paintButtons();
    if (await playSound()) DG.toast('Som ligado. Deixe o painel aberto para ouvir os pedidos pagos.');
    else {
      st.soundOn = false; st.blocked = prevBlocked; lsSet(false); paintButtons();
      DG.toast('O navegador bloqueou o som. Toque de novo ou libere o som deste site.', true);
    }
  }
  // v8: faixa fixa no topo (abaixo da barra) com dois avisos: som desligado neste aparelho e pedidos esperando aceite.
  function ensureBars() {
    if (st.bars || !$('#view')) return;
    const snd = el('div', { class: 'alert-bar alert-snd', role: 'alert', hidden: true },
      el('span', { class: 'grow', text: 'Som desligado neste aparelho: você não vai ouvir os pedidos.' }),
      el('button', { class: 'btn small', type: 'button', text: 'Ativar som', on: { click: () => turnOn() } }));
    const pend = el('button', { class: 'alert-bar alert-pend', type: 'button', hidden: true, on: { click: () => DG.go('orders') } });
    const box = el('div', { id: 'alert-bars', class: 'alert-bars' }, snd, pend);
    $('#view').before(box);
    st.bars = { snd, pend };
  }
  function paintBars() {
    ensureBars();
    if (!st.bars) return;
    const on = loggedIn();
    st.bars.snd.hidden = !(on && !(st.soundOn && !st.blocked));
    st.bars.pend.hidden = !(on && st.received > 0);
    st.bars.pend.textContent = st.received === 1 ? '1 pedido esperando aceite. Toque para ver.' : st.received + ' pedidos esperando aceite. Toque para ver.';
  }
  function soundButton(extraClass) {
    const b = el('button', { class: 'btn small snd-btn ' + (extraClass || ''), type: 'button', title: 'Som quando chegar pedido pago' });
    b.addEventListener('click', async () => {
      if (st.soundOn && !st.blocked) { st.soundOn = false; lsSet(false); paintButtons(); DG.toast('Som desligado neste aparelho.'); return; }
      turnOn();
    });
    buttons.add(b);
    paintButtons();
    return b;
  }
  // Depois de qualquer toque na página o navegador libera o som: tira o aviso de "bloqueado" sem tocar nada.
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => { if (st.blocked) { st.blocked = false; paintButtons(); } }, { once: true, capture: true }));

  // ---------- PWA e push ----------
  const swReady = ('serviceWorker' in navigator) ? navigator.serviceWorker.register('/painel/sw.js', { scope: '/painel/' }).catch(() => null) : Promise.resolve(null);
  if ('serviceWorker' in navigator) {
    // clique na notificação com o painel já aberto: o service worker manda abrir Pedidos
    navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'dg-open' && loggedIn()) DG.go('orders'); });
  }
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); st.installEvt = e; const b = $('#install-btn'); if (b) b.hidden = false; });
  window.addEventListener('hashchange', () => { if (location.hash === '#pedidos' && loggedIn()) DG.go('orders'); });

  const keyBytes = s => { const p = '='.repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, c => c.charCodeAt(0)); };
  const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  // Pede a permissão e cadastra este aparelho. Mostra o aviso de sucesso ou de erro; devolve true se deu certo.
  async function enablePush(cfg) {
    let s = null;
    try {
      const reg = await swReady;
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('Permissão de notificação não concedida.');
      if (!reg) throw new Error('Não consegui preparar o aparelho. Recarregue a página.');
      s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(cfg.public_key) });
      await DG.api('push_subscribe', { body: { subscription: s.toJSON() } });
      DG.toast('Pronto: este aparelho vai receber os pedidos pagos.');
      refreshPush();
      return true;
    } catch (e) {
      if (s) await s.unsubscribe().catch(() => {});
      // erros do navegador vêm em inglês: troca por texto simples (os nossos já estão em português)
      const own = e && e.name === 'Error' && !e.code;
      DG.toast(own ? e.message : (e && e.status ? e.message : 'Este navegador não deixou ligar as notificações. Tente pelo painel instalado no celular.'), true);
      refreshPush();
      return false;
    }
  }

  // v8 R5-03: selo "Push ativo / Push inativo" na barra do topo e convite no primeiro acesso depois do login.
  async function refreshPush() {
    const bar = $('.topbar');
    if (!bar || !loggedIn()) return;
    let b = $('#push-badge');
    if (!b) {
      b = el('button', { id: 'push-badge', class: 'badge push-badge', type: 'button', on: { click: () => askPush(true) } });
      bar.append(b);
    }
    let on = false;
    try {
      if (pushSupported()) {
        const reg = await swReady;
        on = !!(reg && Notification.permission === 'granted' && await reg.pushManager.getSubscription());
      }
    } catch { on = false; }
    st.pushOn = on;
    b.textContent = on ? 'Push ativo' : 'Push inativo';
    b.classList.toggle('ok', on); b.classList.toggle('warn', !on);
    b.setAttribute('aria-label', on ? 'Notificações do celular ativas' : 'Notificações do celular inativas. Toque para ativar.');
  }
  // Convite curto. force = o usuário tocou no selo (sempre abre); sem force, só no primeiro acesso do aparelho.
  async function askPush(force) {
    if (!loggedIn() || (st.askedThisSession && !force)) return;
    let cfg;
    try { cfg = st.pushCfg || (st.pushCfg = (await DG.api('push_config')).push); } catch { return; }
    if (!force) {
      let asked = false; try { asked = localStorage.getItem(LS_PUSH_ASKED) === '1'; } catch { /* sem storage */ }
      if (asked || st.pushOn || !cfg.enabled || !pushSupported() || Notification.permission !== 'default') return;
    }
    st.askedThisSession = true;
    try { localStorage.setItem(LS_PUSH_ASKED, '1'); } catch { /* sem storage */ }
    if (force && (st.pushOn || !cfg.enabled || !pushSupported() || Notification.permission === 'denied')) { DG.go('account'); return; }
    DG.sheet('Avisos de pedido', (body, close) => {
      body.append(
        el('p', { class: 'wrap', text: 'Ative as notificações para saber de cada pedido pago, mesmo com o celular bloqueado ou o painel fechado.' }),
        el('div', { class: 'grid2' },
          el('button', { class: 'btn', type: 'button', text: 'Agora não', on: { click: close } }),
          el('button', { class: 'btn primary', type: 'button', text: 'Ativar avisos', on: { click: async function () { this.disabled = true; await enablePush(cfg); close(); } } })));
    });
  }

  // v8 R5-03: mantém a tela acesa enquanto o painel de pedidos está aberto e visível (sem suporte, ignora).
  async function syncWake() {
    const want = loggedIn() && DG.state.tab === 'orders' && !document.hidden;
    try {
      if (want && !st.wake && !st.wakeBusy && navigator.wakeLock && navigator.wakeLock.request) {
        st.wakeBusy = true;
        try {
          const lock = await navigator.wakeLock.request('screen');
          st.wake = lock;
          lock.addEventListener('release', () => { if (st.wake === lock) st.wake = null; });
        } finally { st.wakeBusy = false; }
      } else if (!want && st.wake) { const l = st.wake; st.wake = null; await l.release(); }
    } catch { /* sem suporte ou negado: segue sem manter a tela acesa */ }
  }
  document.addEventListener('visibilitychange', () => { syncWake(); if (!document.hidden) paintBars(); });

  function pushBox() {
    const box = el('div', { class: 'stack', 'aria-live': 'polite' }, DG.loading('Verificando notificações...'));
    const paint = async () => {
      let cfg;
      try { cfg = (await DG.api('push_config')).push; } catch (e) { box.replaceChildren(el('p', { class: 'error wrap', text: e.message })); return; }
      if (!cfg.enabled) {
        box.replaceChildren(el('p', { class: 'muted small wrap', text: 'Notificações no celular ainda não estão ligadas no servidor (falta cadastrar a chave VAPID na Netlify). Por enquanto, deixe o painel aberto com o som ligado.' }));
        return;
      }
      if (!pushSupported()) { box.replaceChildren(el('p', { class: 'muted small wrap', text: 'Este navegador não recebe notificações. No iPhone, instale o painel na tela de início (Compartilhar > Adicionar à Tela de Início) e abra por lá.' })); return; }
      const reg = await swReady;
      const sub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
      const devices = el('p', { class: 'muted small', text: cfg.devices + (cfg.devices === 1 ? ' aparelho recebe' : ' aparelhos recebem') + ' avisos nesta conta.' });
      if (Notification.permission === 'denied') {
        box.replaceChildren(el('p', { class: 'a5-warn wrap', text: 'As notificações deste site estão bloqueadas no navegador. Libere nas configurações do site e volte aqui.' }), devices);
        return;
      }
      if (sub) {
        box.replaceChildren(el('p', { class: 'wrap' }, el('strong', { text: 'Notificações ligadas neste aparelho.' })), devices,
          el('div', { class: 'row wrap-row' },
            el('button', { class: 'btn small', type: 'button', text: 'Enviar teste', on: { click: async function () {
              this.disabled = true;
              const r = await DG.run(() => DG.api('push_test', { body: {} }));
              if (r) DG.toast(r.sent ? 'Teste enviado. Deve chegar em instantes.' : 'Não consegui entregar o teste.', !r.sent);
              this.disabled = false;
            } } }),
            el('button', { class: 'btn small danger', type: 'button', text: 'Desligar neste aparelho', on: { click: async function () {
              this.disabled = true;
              try { await DG.api('push_unsubscribe', { body: { endpoint: sub.endpoint } }); } catch { /* remove local mesmo assim */ }
              await sub.unsubscribe().catch(() => {});
              DG.toast('Notificações desligadas neste aparelho.');
              paint();
            } } })));
        return;
      }
      box.replaceChildren(devices, el('button', { class: 'btn primary block', type: 'button', text: 'Receber notificações neste aparelho', on: { click: async function () {
        this.disabled = true;
        await enablePush(cfg);
        paint();
      } } }));
    };
    paint();
    return box;
  }

  // Cartão "Avisos neste aparelho" (aba Conta).
  function card() {
    const install = el('button', { id: 'install-btn', class: 'btn block', type: 'button', text: 'Instalar o painel neste aparelho', hidden: !st.installEvt, on: { click: async function () {
      if (!st.installEvt) return;
      st.installEvt.prompt();
      try { await st.installEvt.userChoice; } catch { /* ignorado */ }
      st.installEvt = null; this.hidden = true;
    } } });
    return el('div', { class: 'card stack' },
      el('strong', { text: 'Som de pedido pago' }),
      el('p', { class: 'muted small wrap', text: 'Com o painel aberto (mesmo em outra aba), toca um som e vibra quando chega pedido pago. O título da aba mostra quantos esperam aceite.' }),
      el('div', { class: 'row wrap-row' }, soundButton(), el('button', { class: 'btn small', type: 'button', text: 'Testar som', on: { click: () => playSound() } })),
      el('strong', { text: 'Notificações' }),
      pushBox(),
      install);
  }

  DG.alerts = { observe, soundButton, card, checkHealth };
  // Ao abrir qualquer tela pela primeira vez depois do login, confere o webhook na hora (sem esperar a checagem de 30 s).
  const go = DG.go;
  DG.go = function (...args) {
    if (!st.healthAt && DG.state.user) checkHealth();
    const r = go.apply(this, args);
    paintBars(); syncWake();
    if (firstGo && DG.state.user && loggedIn()) { firstGo = false; refreshPush(); setTimeout(() => askPush(false), 1500); }
    return r;
  };
  // Primeira checagem logo depois do login; depois a cada 30 s.
  setTimeout(() => { tick(); st.timer = setInterval(tick, 30000); }, 3000);
})();
