'use strict';
/* Promoções por WhatsApp (v5 B4, só administrador). Aparece dentro de Mais > Cupons e WhatsApp.
   A Gigi escreve a mensagem (variáveis {nome} e {cupom}), escolhe o público e recebe a lista de clientes que autorizaram
   mensagens no WhatsApp. Cada linha tem um botão que abre o WhatsApp (wa.me) em nova aba e marca "enviado" no servidor,
   por campanha, para retomar depois em outro aparelho. Nada é enviado sozinho e não há API paga.
   O servidor monta os links (o número completo só existe dentro do link); na lista o telefone aparece mascarado. */
(function () {
  const DG = window.DG;
  const { el } = DG;
  const AUD = { all: 'Todos com WhatsApp autorizado', bought_within: 'Compraram nos últimos X dias', inactive_for: 'Sem comprar há X dias ou mais', spent_over: 'Gastaram a partir de R$ Y (no total)' };
  const int = n => Number(n || 0).toLocaleString('pt-BR');
  function audienceText(a) {
    if (!a) return '';
    if (a.type === 'all') return 'Todos com WhatsApp autorizado';
    if (a.type === 'bought_within') return 'Compraram nos últimos ' + a.days + ' dias';
    if (a.type === 'inactive_for') return 'Sem comprar há ' + a.days + ' dias ou mais';
    if (a.type === 'spent_over') return 'Gastaram ' + DG.money(a.cents) + ' ou mais';
    return a.type;
  }
  const MSG_MAX = 800;
  const todayLabel = () => new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

  // Troca as variáveis só para a prévia na tela (o servidor refaz a troca de verdade para cada cliente).
  const sample = (text, coupon) => text.replace(/\{nome\}/g, 'Maria').replace(/\{cupom\}/g, coupon || '(cupom)');

  // ---------- Modelos ----------
  function templateEditSheet(t, onSaved) {
    DG.sheet(t ? 'Editar modelo' : 'Novo modelo', (body, close) => {
      const name = el('input', { type: 'text', maxlength: 60, placeholder: 'ex.: Promoção de fim de semana', value: t ? t.name : '' });
      const text = el('textarea', { rows: 6, maxlength: MSG_MAX, placeholder: 'Oi, {nome}! ...' }); text.value = t ? t.body : '';
      const msg = el('p', { class: 'error wrap', role: 'alert', hidden: true });
      const save = el('button', { class: 'btn primary block', type: 'submit', text: 'Salvar modelo' });
      body.append(el('form', { class: 'stack', novalidate: true, on: { submit: async e => {
        e.preventDefault(); msg.hidden = true; save.disabled = true;
        try {
          await DG.api('wa_template_save', { body: { ...(t ? { id: t.id } : {}), name: name.value, body: text.value } });
          DG.toast('Modelo salvo.'); close(); onSaved();
        } catch (ex) { msg.textContent = ex.message; msg.hidden = false; save.disabled = false; }
      } } },
      el('label', { class: 'field' }, el('span', { text: 'Nome do modelo' }), name),
      el('label', { class: 'field' }, el('span', { text: 'Mensagem' }), text),
      el('p', { class: 'muted small wrap', text: 'Use {nome} para o primeiro nome do cliente e {cupom} para o código do cupom.' }), msg, save));
      name.focus();
    });
  }

  function templatesSheet() {
    DG.sheet('Modelos de mensagem', body => {
      const list = el('div', { class: 'stack' }, DG.loading());
      const load = async () => {
        try {
          const r = await DG.api('wa_templates');
          list.replaceChildren(...(r.templates.length ? r.templates.map(t => el('div', { class: 'card stack' },
            el('strong', { class: 'wrap', text: t.name }),
            el('p', { class: 'cp-msg wrap', text: t.body }),
            el('div', { class: 'row wrap-row' },
              el('button', { class: 'btn small primary', type: 'button', text: 'Usar', 'aria-label': 'Usar o modelo ' + t.name, on: { click: () => newCampaignSheet(t.body) } }),
              el('button', { class: 'btn small', type: 'button', text: 'Editar', 'aria-label': 'Editar o modelo ' + t.name, on: { click: () => templateEditSheet(t, load) } }),
              el('button', { class: 'btn small danger', type: 'button', text: 'Apagar', 'aria-label': 'Apagar o modelo ' + t.name, on: { click: async () => {
                if (!(await DG.confirm('Apagar o modelo "' + t.name + '"?', 'Apagar', true))) return;
                if (await DG.run(() => DG.api('wa_template_delete', { body: { id: t.id } }), 'Modelo apagado.')) load();
              } } })))) : [DG.empty('Nenhum modelo salvo ainda.')]));
        } catch (e) { list.replaceChildren(el('p', { class: 'error wrap', text: e.message })); }
      };
      body.append(el('button', { class: 'btn primary block', type: 'button', text: '+ Novo modelo', on: { click: () => templateEditSheet(null, load) } }), list);
      load();
    });
  }

  // ---------- Campanha: lista de envio ----------
  function campaignSheet(id, onChange) {
    DG.sheet('Campanha de WhatsApp', async (body, close) => {
      body.replaceChildren(DG.loading('Carregando a lista...'));
      let r;
      try { r = await DG.api('wa_campaign', { query: { id } }); } catch (e) { body.replaceChildren(el('p', { class: 'error wrap', text: e.message })); return; }
      const targets = r.targets;
      const progress = el('p', { class: 'wa-progress', role: 'status' });
      const paintProgress = () => { progress.textContent = int(targets.filter(t => t.sent_at).length) + ' de ' + int(targets.length) + ' enviados'; };
      paintProgress();
      const mark = async (t, sent, row) => {
        try {
          const x = await DG.api('wa_target_sent', { body: { campaign_id: r.campaign.id, customer_id: t.customer_id, sent } });
          t.sent_at = x.sent_at; row.paint(); paintProgress(); onChange();
        } catch (e) { DG.toast(e.message, true); }
      };
      const rowFor = t => {
        const status = el('span', { class: 'pill' });
        const actions = el('div', { class: 'row wrap-row' });
        const row = el('div', { class: 'card stack wa-row' },
          el('div', { class: 'row between' }, el('strong', { class: 'wrap grow', text: t.name }), el('span', { class: 'muted small', text: t.phone_masked })),
          status, actions);
        row.paint = () => {
          status.textContent = !t.consent_ok ? 'Saiu da lista' : t.sent_at ? 'Enviado em ' + DG.fmtDate(t.sent_at) : 'Ainda não enviado';
          status.className = 'pill ' + (!t.consent_ok ? 'off' : t.sent_at ? 'ok' : 'warn');
          row.classList.toggle('wa-done', !!t.sent_at);
          if (!t.consent_ok || !t.wa_url) { actions.replaceChildren(el('span', { class: 'muted small wrap', text: 'Não tem mais autorização para receber mensagens.' })); return; }
          const open = el('a', { class: 'btn small primary', href: t.wa_url, target: '_blank', rel: 'noopener noreferrer',
            'aria-label': (t.sent_at ? 'Abrir de novo a conversa com ' : 'Abrir o WhatsApp para ') + t.name + ' (abre em nova aba e marca como enviado)' }, t.sent_at ? 'Abrir de novo' : 'Abrir WhatsApp');
          // Não cancela o clique: a aba abre normalmente e, junto, a marca de enviado vai para o servidor.
          open.addEventListener('click', () => { if (!t.sent_at) mark(t, true, row); });
          actions.replaceChildren(open, t.sent_at
            ? el('button', { class: 'btn small', type: 'button', text: 'Desmarcar', 'aria-label': 'Desmarcar envio para ' + t.name, on: { click: () => mark(t, false, row) } })
            : el('button', { class: 'btn small', type: 'button', text: 'Já enviei', 'aria-label': 'Marcar como enviado para ' + t.name, on: { click: () => mark(t, true, row) } }));
        };
        row.paint();
        return row;
      };
      body.replaceChildren(
        el('p', { class: 'wrap' }, el('strong', { text: r.campaign.name }), ' - ' + audienceText(r.campaign.audience)),
        el('p', { class: 'cp-msg wrap', text: r.campaign.message }),
        r.campaign.coupon_code ? el('p', { class: 'muted small', text: 'Cupom: ' + r.campaign.coupon_code }) : null,
        progress,
        el('p', { class: 'muted small wrap', text: 'Toque em "Abrir WhatsApp", envie a mensagem lá e volte. A linha fica marcada como enviada e você pode continuar depois, até em outro aparelho.' }),
        ...targets.map(rowFor),
        el('button', { class: 'btn danger block', type: 'button', text: 'Apagar esta campanha', on: { click: async () => {
          if (!(await DG.confirm('Apagar a campanha "' + r.campaign.name + '" e as marcas de envio?', 'Apagar', true))) return;
          if (await DG.run(() => DG.api('wa_campaign_delete', { body: { id: r.campaign.id } }), 'Campanha apagada.')) { close(); onChange(); }
        } } }));
    });
  }

  function campaignsSheet() {
    DG.sheet('Campanhas salvas', body => {
      const list = el('div', { class: 'stack' }, DG.loading());
      const load = async () => {
        try {
          const r = await DG.api('wa_campaigns');
          list.replaceChildren(...(r.campaigns.length ? r.campaigns.map(k => el('button', { class: 'card item-btn cp-camp', type: 'button', on: { click: () => campaignSheet(k.id, load) } },
            el('strong', { class: 'wrap', text: k.name }),
            el('span', { class: 'wa-progress', text: int(k.sent) + '/' + int(k.total) + ' enviados' + (k.sent === k.total ? ' (completa)' : '') }),
            el('span', { class: 'muted small wrap', text: audienceText(k.audience) + ' - ' + DG.fmtDate(k.created_at) }))) : [DG.empty('Nenhuma campanha ainda.')]));
        } catch (e) { list.replaceChildren(el('p', { class: 'error wrap', text: e.message })); }
      };
      body.append(list); load();
    });
  }

  // ---------- Nova campanha ----------
  function newCampaignSheet(initialText) {
    DG.sheet('Nova campanha de WhatsApp', (body, close) => {
      const name = el('input', { type: 'text', maxlength: 60, value: 'Promoção ' + todayLabel() });
      const text = el('textarea', { rows: 6, maxlength: MSG_MAX, placeholder: 'Oi, {nome}! Tem novidade na Gigi...' }); text.value = initialText || '';
      const counter = el('span', { class: 'muted small' });
      const tplSelect = el('select', { 'aria-label': 'Usar um modelo salvo' }, el('option', { value: '', text: 'Usar um modelo salvo...' }));
      const couponSelect = el('select', {}, el('option', { value: '', text: 'Escolha o cupom' }));
      const couponField = el('label', { class: 'field', hidden: true }, el('span', { text: 'Cupom para {cupom}' }), couponSelect);
      const type = el('select', {}, ...Object.entries(AUD).map(([k, t]) => el('option', { value: k, text: t })));
      const days = DG.intField('Quantos dias (X)', 30, 1, 3650);
      const cents = el('input', { type: 'text', inputmode: 'decimal', placeholder: 'ex.: 200,00' });
      const centsField = el('label', { class: 'field' }, el('span', { text: 'Valor em R$ (Y)' }), cents);
      const preview = el('p', { class: 'cp-msg wrap', 'aria-live': 'polite' });
      const result = el('div', { class: 'stack', 'aria-live': 'polite' });
      const create = el('button', { class: 'btn primary block', type: 'button', text: 'Criar campanha e começar', hidden: true });
      const msg = el('p', { class: 'error wrap', role: 'alert', hidden: true });
      let templates = [], audience = null;
      const fail = t => { msg.textContent = t; msg.hidden = false; msg.scrollIntoView({ block: 'nearest' }); };
      const reset = () => { audience = null; create.hidden = true; result.replaceChildren(); };
      const paintText = () => {
        counter.textContent = int(text.value.length) + ' de ' + MSG_MAX + ' caracteres';
        couponField.hidden = !text.value.includes('{cupom}');
        const code = couponSelect.selectedOptions[0] && couponSelect.value ? couponSelect.selectedOptions[0].dataset.code : '';
        preview.textContent = text.value.trim() ? 'Prévia: ' + sample(text.value, code) : 'A prévia da mensagem aparece aqui.';
        reset();
      };
      const paintType = () => { days.field.hidden = !['bought_within', 'inactive_for'].includes(type.value); centsField.hidden = type.value !== 'spent_over'; reset(); };
      const insert = v => { const a = text.selectionStart ?? text.value.length, b = text.selectionEnd ?? a; text.setRangeText(v, a, b, 'end'); text.focus(); paintText(); };
      text.addEventListener('input', paintText); couponSelect.addEventListener('change', paintText);
      type.addEventListener('change', paintType); [days.input, cents].forEach(i => i.addEventListener('input', reset));
      tplSelect.addEventListener('change', () => { const t = templates.find(x => String(x.id) === tplSelect.value); if (t) { text.value = t.body; paintText(); } tplSelect.value = ''; });
      const readAudience = () => {
        if (type.value === 'all') return { type: 'all' };
        if (type.value === 'spent_over') {
          const v = DG.parseMoney(cents.value);
          if (!Number.isInteger(v) || v < 1 || v > 100000000) return { problem: 'Informe o valor (de R$ 0,01 a R$ 1.000.000,00).' };
          return { type: 'spent_over', cents: v };
        }
        const d = DG.readInt(days.input, 1, 3650, 'Dias');
        return typeof d === 'number' ? { type: type.value, days: d } : d;
      };
      const checkText = () => {
        if (!text.value.trim()) { fail('Escreva a mensagem.'); return false; }
        if (text.value.includes('{cupom}') && !couponSelect.value) { fail('A mensagem usa {cupom}: escolha o cupom.'); return false; }
        msg.hidden = true; return true;
      };
      const see = el('button', { class: 'btn block', type: 'button', text: 'Ver quem vai receber', on: { click: async () => {
        if (!checkText()) return;
        const a = readAudience();
        if (a.problem) { fail(a.problem); return; }
        see.disabled = true; result.replaceChildren(DG.loading('Contando clientes...'));
        try {
          const r = await DG.api('wa_audience', { body: { audience: a } });
          audience = r.count ? a : null; create.hidden = !r.count;
          const shown = r.customers.slice(0, 50);
          result.replaceChildren(
            el('p', { class: 'wrap' }, el('strong', { text: int(r.count) + ' cliente(s)' }), ' com WhatsApp autorizado' + (r.capped ? ' (limite de 5.000 por campanha)' : '') + '.'),
            shown.length ? el('ul', { class: 'cp-preview' }, ...shown.map(c => el('li', { text: c.name + ' - ' + c.phone_masked }))) : DG.empty('Ninguém neste público.'),
            r.count > shown.length ? el('p', { class: 'muted small', text: 'Mostrando os ' + shown.length + ' primeiros.' }) : null);
        } catch (e) { result.replaceChildren(el('p', { class: 'error wrap', role: 'alert', text: e.message })); }
        see.disabled = false;
      } } });
      create.addEventListener('click', async () => {
        if (!audience || !checkText()) return;
        create.disabled = true;
        try {
          const r = await DG.api('wa_campaign_create', { body: { name: name.value, message: text.value, coupon_id: couponSelect.value ? Number(couponSelect.value) : null, audience } });
          DG.toast('Campanha criada com ' + int(r.count) + ' cliente(s).');
          close(); campaignSheet(r.campaign_id, () => {});
        } catch (e) { fail(e.message); create.disabled = false; }
      });
      const saveTpl = el('button', { class: 'btn small', type: 'button', text: 'Salvar como modelo', on: { click: async () => {
        if (!text.value.trim()) { fail('Escreva a mensagem antes de salvar o modelo.'); return; }
        const nm = name.value.trim() || 'Modelo ' + todayLabel();
        if (await DG.run(() => DG.api('wa_template_save', { body: { name: nm, body: text.value } }), 'Modelo salvo.')) loadTemplates();
      } } });
      const loadTemplates = async () => {
        try { templates = (await DG.api('wa_templates')).templates; } catch { templates = []; }
        tplSelect.replaceChildren(el('option', { value: '', text: templates.length ? 'Usar um modelo salvo...' : 'Nenhum modelo salvo' }), ...templates.map(t => el('option', { value: String(t.id), text: t.name })));
      };
      const loadCoupons = async () => {
        try {
          const list = (await DG.api('coupons')).coupons.filter(c => c.state === 'on');
          couponSelect.replaceChildren(el('option', { value: '', text: list.length ? 'Escolha o cupom' : 'Nenhum cupom ativo' }),
            ...list.map(c => { const o = el('option', { value: String(c.id), text: c.code }); o.dataset.code = c.code; return o; }));
        } catch { /* a mensagem de erro aparece ao tentar criar */ }
      };
      body.append(
        el('label', { class: 'field' }, el('span', { text: 'Nome da campanha (só para você)' }), name),
        tplSelect,
        el('label', { class: 'field' }, el('span', { text: 'Mensagem' }), text),
        el('div', { class: 'row between wrap-row' }, counter, el('span', { class: 'row wa-vars' },
          el('button', { class: 'btn small', type: 'button', text: '{nome}', 'aria-label': 'Inserir a variável nome', on: { click: () => insert('{nome}') } }),
          el('button', { class: 'btn small', type: 'button', text: '{cupom}', 'aria-label': 'Inserir a variável cupom', on: { click: () => insert('{cupom}') } }), saveTpl)),
        couponField, preview,
        el('label', { class: 'field' }, el('span', { text: 'Quem recebe' }), type), days.field, centsField,
        msg, see, result, create);
      paintText(); paintType(); loadTemplates(); loadCoupons();
      text.focus();
    });
  }

  // Bloco que a tela Cupons e WhatsApp mostra no topo.
  DG.whatsapp = {
    section() {
      return el('div', { class: 'card stack wa-box' },
        el('h3', { class: 'section-title', text: 'Promoções por WhatsApp' }),
        el('p', { class: 'muted small wrap', text: 'Escreva a mensagem, escolha quem recebe e envie um a um pelo seu WhatsApp. Só aparecem clientes que autorizaram mensagens. Nada é enviado sozinho.' }),
        el('button', { class: 'btn primary block', type: 'button', text: 'Nova campanha', on: { click: () => newCampaignSheet() } }),
        el('div', { class: 'grid2' },
          el('button', { class: 'btn', type: 'button', text: 'Campanhas salvas', on: { click: campaignsSheet } }),
          el('button', { class: 'btn', type: 'button', text: 'Modelos de mensagem', on: { click: templatesSheet } })));
    }
  };
})();
