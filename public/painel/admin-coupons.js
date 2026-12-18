'use strict';
/* Tela Cupons e WhatsApp (v4 N6, só administrador).
   Cupons: criar, editar, ligar/desligar, validade, limites e "acumula com o Clube". O desconto real é sempre calculado no servidor.
   A parte de WhatsApp (campanhas, modelos e envio um a um) fica em admin-whatsapp.js e entra no topo desta tela (v5 B4). */
(function () {
  const DG = window.DG;
  const { el } = DG;
  const STATE = { on: ['Valendo', 'ok'], off: ['Desligado', 'off'], scheduled: ['Agendado', 'warn'], expired: ['Vencido', 'off'] };
  const int = n => Number(n || 0).toLocaleString('pt-BR');
  const discountText = c => (c.kind === 'percent' ? c.value + '% de desconto' : DG.money(c.value) + ' de desconto');
  function windowText(c) {
    if (c.starts_at && c.expires_at) return 'de ' + DG.fmtDay(c.starts_at) + ' até ' + DG.fmtDay(c.expires_at);
    if (c.starts_at) return 'a partir de ' + DG.fmtDay(c.starts_at);
    if (c.expires_at) return 'até ' + DG.fmtDay(c.expires_at);
    return 'sem data de validade';
  }

  // ---------- cupom: criar / editar ----------
  function couponSheet(c, onSaved) {
    DG.sheet(c ? 'Editar cupom ' + c.code : 'Novo cupom', (body, close) => {
      const code = el('input', { type: 'text', maxlength: 20, autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', placeholder: 'ex.: GIGI10', value: c ? c.code : '', readonly: !!c });
      const kind = el('select', {}, el('option', { value: 'percent', text: 'Porcentagem (%)', selected: !c || c.kind === 'percent' }), el('option', { value: 'fixed', text: 'Valor fixo (R$)', selected: !!c && c.kind === 'fixed' }));
      const value = el('input', { type: 'text', inputmode: 'decimal', value: c ? (c.kind === 'percent' ? String(c.value) : DG.moneyInput(c.value)) : '10' });
      const valueLabel = el('span');
      const paintKind = () => { valueLabel.textContent = kind.value === 'percent' ? 'Desconto em % (1 a 100)' : 'Desconto em R$'; value.placeholder = kind.value === 'percent' ? 'ex.: 10' : 'ex.: 5,00'; };
      kind.addEventListener('change', () => { value.value = ''; paintKind(); });
      paintKind();
      const minOrder = el('input', { type: 'text', inputmode: 'decimal', placeholder: 'sem mínimo', value: c && c.min_order_cents ? DG.moneyInput(c.min_order_cents) : '' });
      const starts = el('input', { type: 'date', value: c ? DG.daySP(c.starts_at) : '' });
      const expires = el('input', { type: 'date', value: c ? DG.daySP(c.expires_at) : '' });
      const maxUses = DG.intField('Limite total de usos (vazio = sem limite)', c ? c.max_uses : null, 1, 10000000);
      const perCust = DG.intField('Usos por cliente (vazio = sem limite)', c ? c.max_uses_per_customer : 1, 1, 100000);
      const stacks = el('input', { type: 'checkbox', checked: !!c && c.stacks_with_club });
      const active = el('input', { type: 'checkbox', checked: c ? c.active : true });
      const note = el('input', { type: 'text', maxlength: 200, placeholder: 'só para você (opcional)', value: c && c.note ? c.note : '' });
      const msg = el('p', { class: 'error wrap', role: 'alert', hidden: true });
      const save = el('button', { class: 'btn primary block', type: 'submit', text: c ? 'Salvar cupom' : 'Criar cupom' });
      const fail = t => { msg.textContent = t; msg.hidden = false; msg.scrollIntoView({ block: 'nearest' }); };
      const form = el('form', { class: 'stack', novalidate: true, on: { submit: async e => {
        e.preventDefault();
        msg.hidden = true;
        const codeTxt = code.value.trim().toUpperCase();
        if (!c && !/^[A-Z0-9-]{3,20}$/.test(codeTxt)) return fail('Código: use de 3 a 20 letras, números ou hífen (sem espaço nem acento).');
        let v;
        if (kind.value === 'percent') {
          v = DG.readInt(value, 1, 100, 'Desconto em %');
          if (typeof v !== 'number') return fail(v.problem);
        } else {
          v = DG.parseMoney(value.value);
          if (!Number.isInteger(v) || v < 1 || v > 1000000) return fail('Desconto em R$: informe um valor de R$ 0,01 a R$ 10.000,00.');
        }
        const min = minOrder.value.trim() ? DG.parseMoney(minOrder.value) : 0;
        if (!Number.isInteger(min) || min > 10000000) return fail('Pedido mínimo inválido.');
        if (starts.value && expires.value && expires.value < starts.value) return fail('A validade precisa ser depois do início.');
        const mu = DG.readInt(maxUses.input, 1, 10000000, 'Limite total de usos', true);
        if (mu !== null && typeof mu !== 'number') return fail(mu.problem);
        const pc = DG.readInt(perCust.input, 1, 100000, 'Usos por cliente', true);
        if (pc !== null && typeof pc !== 'number') return fail(pc.problem);
        // Edição regrava todos os campos (o servidor troca o cupom inteiro), então mandamos tudo.
        const payload = { kind: kind.value, value: v, min_order_cents: min, starts_at: starts.value || null, expires_at: expires.value || null,
          max_uses: mu, max_uses_per_customer: pc, stacks_with_club: stacks.checked, active: active.checked, note: note.value.trim() || null };
        if (c) payload.id = c.id; else payload.code = codeTxt;
        save.disabled = true;
        try {
          await DG.api('coupon_save', { body: payload });
          DG.toast(c ? 'Cupom salvo.' : 'Cupom criado.');
          close(); onSaved();
        } catch (ex) { fail(ex.message); save.disabled = false; }
      } } },
      el('label', { class: 'field' }, el('span', { text: c ? 'Código (não muda depois de criado)' : 'Código do cupom' }), code),
      el('div', { class: 'grid2' }, el('label', { class: 'field' }, el('span', { text: 'Tipo' }), kind), el('label', { class: 'field' }, valueLabel, value)),
      el('label', { class: 'field' }, el('span', { text: 'Pedido mínimo em R$ (produtos)' }), minOrder),
      el('div', { class: 'grid2' }, el('label', { class: 'field' }, el('span', { text: 'Começa em (opcional)' }), starts), el('label', { class: 'field' }, el('span', { text: 'Vale até (opcional)' }), expires)),
      el('div', { class: 'grid2' }, maxUses.field, perCust.field),
      el('label', { class: 'a5-check' }, stacks, el('span', { text: 'Pode usar junto com prêmio do Clube' })),
      el('label', { class: 'a5-check' }, active, el('span', { text: 'Cupom ligado' })),
      el('label', { class: 'field' }, el('span', { text: 'Anotação' }), note),
      msg, save);
      body.replaceChildren(form);
      (c ? value : code).focus();
    });
  }

  function couponCard(c, reload) {
    const [stTxt, stCls] = STATE[c.state] || [c.state, ''];
    const limits = [];
    if (c.min_order_cents) limits.push('pedido mínimo ' + DG.money(c.min_order_cents));
    limits.push(c.max_uses ? 'até ' + int(c.max_uses) + ' usos' : 'usos sem limite');
    limits.push(c.max_uses_per_customer ? int(c.max_uses_per_customer) + ' por cliente' : 'sem limite por cliente');
    return el('div', { class: 'card stack cp-card' },
      el('div', { class: 'row between' },
        el('div', { class: 'grow' }, el('strong', { class: 'cp-code', text: c.code }), el('p', { class: 'wrap', text: discountText(c) })),
        DG.switchEl(c.active, (c.active ? 'Desligar' : 'Ligar') + ' cupom ' + c.code, async next => {
          try { await DG.api('coupon_toggle', { body: { id: c.id, active: next } }); DG.toast(next ? 'Cupom ligado.' : 'Cupom desligado.'); reload(); return true; } catch (e) { DG.toast(e.message, true); return false; }
        }, true)),
      el('div', { class: 'row wrap-row' },
        el('span', { class: 'pill ' + stCls, text: stTxt }),
        el('span', { class: 'pill ' + (c.stacks_with_club ? 'ok' : 'off'), text: c.stacks_with_club ? 'Acumula com o Clube' : 'Não acumula com o Clube' })),
      el('p', { class: 'muted small wrap', text: windowText(c) + ' · ' + limits.join(' · ') }),
      el('p', { class: 'small wrap', text: 'Usado em ' + int(c.uses_committed) + ' pedido(s) pago(s), ' + DG.money(c.discount_committed_cents) + ' de desconto' + (c.uses_reserved ? ' · ' + int(c.uses_reserved) + ' aguardando pagamento' : '') + '.' }),
      c.note ? el('p', { class: 'muted small wrap', text: 'Anotação: ' + c.note }) : null,
      el('div', { class: 'row wrap-row' },
        el('button', { class: 'btn small', type: 'button', text: 'Editar', 'aria-label': 'Editar cupom ' + c.code, on: { click: () => couponSheet(c, reload) } })));
  }

  let renderSeq = 0; // só a última carga desenha (evita lista velha depois de ligar/desligar rápido)
  DG.tabs.coupons = {
    async render(view) {
      if (!DG.isAdmin()) { view.replaceChildren(el('p', { class: 'error', text: 'Só o administrador mexe em cupons.' })); return; }
      const my = ++renderSeq;
      const r = await DG.api('coupons');
      if (DG.state.tab !== 'coupons' || my !== renderSeq) return;
      const reload = () => { if (DG.state.tab === 'coupons') DG.tabs.coupons.render(view).catch(e => DG.toast(e.message, true)); };
      const list = r.coupons || [];
      view.replaceChildren(
        el('p', { class: 'muted small wrap', text: 'O cliente digita o código no carrinho. O desconto vale só sobre os produtos (não sobre o frete) e é conferido pelo servidor.' }),
        el('button', { class: 'btn primary block', type: 'button', text: '+ Novo cupom', on: { click: () => couponSheet(null, reload) } }),
        DG.whatsapp ? DG.whatsapp.section() : null,
        el('h3', { class: 'section-title', text: 'Cupons' }),
        el('div', { class: 'cp-list' }, ...(list.length ? list.map(c => couponCard(c, reload)) : [DG.empty('Nenhum cupom ainda.')])));
    }
  };
})();
