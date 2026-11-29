// Migração v8 (R2-17 + R0-05): novos preços dos adicionais do Monte seu copo e dois toppings novos.
// Acha cada item pelo NOME exato (complements.name é único) e confere o grupo em que ele aparece. Item que não existe
// no banco NÃO é criado: fica na lista "não encontrados" (exceto os dois toppings novos, que o script cria).
// Idempotente: rodar de novo não muda nada (preço igual é pulado; topping já criado é pulado). Imprime "antes x depois".
// Os complementos são compartilhados entre produtos (o preço vale para todos que usam o item).
// Uso (dev):            node -r ./scripts/dev-env.js scripts/migracoes/migrate-2026-11-29-v8-precos.js [--simular]
// Uso (produção, só na publicação, com ordem do Renan): set -a && . ./.env && set +a && node scripts/migracoes/migrate-2026-11-29-v8-precos.js
// --simular: só mostra o antes x depois, sem gravar.
const sql = require('../../api/_lib/db');
const simular = process.argv.includes('--simular');

// [nome exato no banco, chave do grupo esperada (ou null), preço novo em centavos]. Origem: tabela-v8.md, R2-17.
const PRECOS = [
  ['Topping - Nutella', 'topping', 400],
  ['Recheio de Kitkat', 'recheio', 400],
  ['Topping - Creme de Ovomaltine', 'topping', 300],
  ['Creme de Ovomaltine', 'complementos', 300],            // a "calda" (açaí Monte seu copo): mesmo creme
  ['Recheio de Pedaços de Oreo', 'recheio', 200],
  ['Topping - Ferrero Rocher', 'topping', 500],
  ['Brigadeiro de Kinder', 'brigadeiro', 300],
  ['Topping - Kinder Bueno', 'topping', 300],
  ['Recheio de Bis', 'recheio', 300],
  ['Brigadeiro de Oreo', 'brigadeiro', 0],
  ['Brigadeiro de Maracujá', 'brigadeiro', 0],
  ['Topping - Biscoito Oreo', 'topping', 100],
  ['Topping - Tubes de Avelã', 'topping', 100],
  ['Topping - Tubes de Morango', 'topping', 100]
];
const NOVOS_TOPPINGS = ['Brigadeiro redondinho tradicional', 'Brigadeiro redondinho Ninho'];
const NOVO_PRECO = 200;
const APOS = 'Topping - Ferrero Rocher'; // os novos entram logo depois dele (outros toppings de peça)
const brl = c => 'R$ ' + (c / 100).toFixed(2).replace('.', ',');

(async () => {
  const nao = [];
  console.log(simular ? '== SIMULAÇÃO (nada é gravado) ==' : '== APLICANDO ==');
  console.log('Preços (antes -> depois):');
  for (const [nome, grupo, cents] of PRECOS) {
    const [c] = await sql.query('select id, price_cents from complements where name = $1', [nome]);
    if (!c) { nao.push(nome + ' (não existe no banco)'); console.log(`  ?? ${nome}: NÃO ENCONTRADO`); continue; }
    const g = await sql.query(
      `select distinct pg.key from product_complements pc left join product_groups pg on pg.id = pc.group_id where pc.complement_id = $1`, [c.id]);
    const keys = g.map(x => x.key);
    if (grupo && !keys.includes(grupo)) { nao.push(`${nome} (grupo esperado "${grupo}", achei ${JSON.stringify(keys)})`); console.log(`  ?? ${nome}: grupo diferente ${JSON.stringify(keys)}, pulado`); continue; }
    if (c.price_cents === cents) { console.log(`  == ${nome}: ${brl(c.price_cents)} (já está)`); continue; }
    console.log(`  ${nome}: ${brl(c.price_cents)} -> ${brl(cents)}`);
    if (!simular) await sql.query('update complements set price_cents = $2 where id = $1', [c.id, cents]);
  }

  console.log('Toppings novos:');
  const [ref] = await sql.query(
    `select pc.product_id, pc.group_id, pc.max_quantity, pc.sort_order from product_complements pc join complements c on c.id = pc.complement_id
      where c.name = $1 limit 1`, [APOS]);
  if (!ref || !ref.group_id) { nao.push('Grupo de toppings (referência "' + APOS + '") não encontrado: toppings novos não criados'); console.log('  ?? referência não encontrada'); }
  else {
    const existentes = await sql.query('select name from complements where name = any($1)', [NOVOS_TOPPINGS]);
    const ja = new Set(existentes.map(x => x.name));
    const faltam = NOVOS_TOPPINGS.filter(n => !ja.has(n));
    for (const n of NOVOS_TOPPINGS) if (ja.has(n)) console.log(`  == ${n}: já existe`);
    if (faltam.length) {
      console.log(`  criar: ${faltam.join(', ')} (${brl(NOVO_PRECO)} cada, grupo topping do produto ${ref.product_id}, depois de "${APOS}")`);
      if (!simular) {
        // Abre espaço na ordem do produto (só ele) para os novos entrarem logo depois do Ferrero Rocher.
        await sql.query('update product_complements set sort_order = sort_order + $3 where product_id = $1 and sort_order > $2', [ref.product_id, ref.sort_order, faltam.length]);
        let pos = ref.sort_order;
        for (const n of faltam) {
          pos += 1;
          const [novo] = await sql.query(
            `insert into complements (name, price_cents, kind, active) values ($1, $2, 'additional', true)
             on conflict (name) do update set name = excluded.name returning id`, [n, NOVO_PRECO]);
          await sql.query(
            `insert into product_complements (product_id, complement_id, max_quantity, group_id, sort_order, paused)
             values ($1, $2, $3, $4, $5, false) on conflict (product_id, complement_id) do nothing`,
            [ref.product_id, novo.id, ref.max_quantity, ref.group_id, pos]);
        }
      }
    }
  }
  console.log(nao.length ? 'NÃO ENCONTRADOS / PULADOS:\n  - ' + nao.join('\n  - ') : 'Todos os itens foram encontrados.');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
