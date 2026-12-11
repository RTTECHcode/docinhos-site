// Migração v9 (Monte seu açaí): o açaí passa a ser UM produto com os dois tamanhos, como o "Monte seu copo".
//
// Hoje são dois produtos ("Açaí 300ml - Monte Seu Copo" e "Açaí 500ml - Monte seu copo"), cada um com o próprio
// grupo de complementos. Depois desta migração existe "Açaí - Monte seu copo", com os tamanhos 300 ml (R$ 15,00)
// e 500 ml (R$ 20,00) em botões, e um grupo de complementos cujo máximo depende do tamanho escolhido
// (300 ml: até 3; 500 ml: até 5), pela tabela product_group_size_limits.
//
// O que faz (tudo idempotente, nada é apagado):
//  1. cria a tabela product_group_size_limits, se faltar (mesma definição de scripts/schema.sql);
//  2. cria os complementos de tamanho "Açaí 300ml" (R$ 0,00) e "Açaí 500ml" (+R$ 5,00 sobre o preço base);
//  3. cria o produto "Açaí - Monte seu copo" (categoria do açaí, R$ 15,00, foto e posição do antigo 300 ml);
//  4. cria o grupo "complementos" (0 a 5) e os limites por tamanho (3 e 5);
//  5. vincula os 12 complementos na ordem das etapas da bancada: coberturas (Nutella em 1º, pedido do dono),
//     tubes, frutas e crocantes. Ferrero e brigadeiros redondinhos NÃO entram no açaí (decisão do dono);
//  6. Nutella a R$ 4,00 em TODOS os produtos (no açaí estava R$ 2,50 e no copo já era R$ 4,00);
//  7. esconde os dois produtos antigos (active = false). NÃO apaga: os pedidos antigos apontam para eles;
//  8. corrige nomes do cardápio: espaço duplo no "Copão da Felicidade", "Tamanho familia" -> "Tamanho família"
//     e "Monte Seu Copo" -> "Monte seu copo". (O produto "Brownie" com descrição de Kinder Bueno fica para a
//     Gigi corrigir no painel, em produção.)
//
// Os complementos que já existiam no açaí ficam com o preço que têm hoje; os tubes entram com o preço do copo
// (R$ 1,00). Os preços que diferem do copo são listados no fim, para a Gigi decidir no painel.
//
// Uso (dev):      node -r ./scripts/dev-env.js scripts/migracoes/migrate-2026-12-11-v9-acai-unico.js [--simular]
// Uso (produção): só na publicação, com ordem do Renan, carregando as variáveis de produção como nas outras
//                 migrações (veja scripts/migracoes/README.md).
// --simular: só mostra o que faria, sem gravar.
const sql = require('../../api/_lib/db');
const simular = process.argv.includes('--simular');

const PRODUTO = 'Açaí - Monte seu copo';
const DESCRICAO = 'Açaí cremoso e refrescante. Escolha o tamanho e monte o seu: até 3 complementos no 300 ml e até 5 no 500 ml.';
const ANTIGOS = ['Açaí 300ml - Monte Seu Copo', 'Açaí 500ml - Monte seu copo'];
const TAMANHOS = [
  { name: 'Açaí 300ml', price_cents: 0, max_choices: 3 },
  { name: 'Açaí 500ml', price_cents: 500, max_choices: 5 }
];
// Ordem das etapas na bancada: a 1ª opção manda. Coberturas (com a Nutella em 1º), frutas e crocantes.
const COMPLEMENTOS = [
  'Nutella', 'Creme de Ovomaltine', 'Leite Condensado', 'Leite em Pó', 'Ovomaltine em pó',
  'Topping - Tubes de Morango', 'Topping - Tubes de Avelã',
  'Banana', 'Uva',
  'Granola', 'Paçoca', 'Confetes (tipo M&M)'
];
const NUTELLA_CENTS = 400;
const NOMES = [
  ['Copão da Felicidade -  Monte seu copo', 'Copão da Felicidade - Monte seu copo'],
  ['Surpresa de Morango - Na Travessa - Tamanho familia', 'Surpresa de Morango - Na Travessa - Tamanho família'],
  ['Surpresa de Uva - Na Travessa - Tamanho familia', 'Surpresa de Uva - Na Travessa - Tamanho família'],
  ['Açaí 300ml - Monte Seu Copo', 'Açaí 300ml - Monte seu copo']
];
const COPO = 69; // "Copão da Felicidade - Monte seu copo", referência de preço dos complementos

const reais = c => 'R$ ' + (Number(c) / 100).toFixed(2).replace('.', ',');
const um = async (q, p) => (await sql.query(q, p))[0] || null;
const feito = [];
const fazer = async (texto, consulta) => { feito.push(texto); if (!simular) await consulta(); };

(async () => {
  console.log(simular ? '== SIMULAÇÃO (nada é gravado) ==' : '== APLICANDO ==');

  // 1. tabela dos limites por tamanho
  if (!simular) {
    await sql.query(`create table if not exists product_group_size_limits (
      group_id integer not null references product_groups(id) on delete cascade,
      size_complement_id integer not null references complements(id) on delete cascade,
      max_choices integer not null check (max_choices >= 0),
      primary key (group_id, size_complement_id))`);
  }
  const temTabela = await um(`select 1 as ok from information_schema.tables where table_name = 'product_group_size_limits'`);
  console.log(temTabela ? '1. tabela product_group_size_limits: ok' : '1. tabela product_group_size_limits: SERIA CRIADA');

  // 2. complementos de tamanho
  const sizes = [];
  for (const t of TAMANHOS) {
    let c = await um('select id, name, price_cents, kind, active from complements where name = $1', [t.name]);
    if (!c) {
      await fazer(`2. criar tamanho "${t.name}" (${reais(t.price_cents)})`,
        () => sql.query(`insert into complements (name, price_cents, kind, active) values ($1, $2, 'size', true)`, [t.name, t.price_cents]));
      c = await um('select id, name, price_cents, kind, active from complements where name = $1', [t.name]) || { id: null };
    } else {
      console.log(`2. tamanho "${t.name}" já existe (id ${c.id}, ${reais(c.price_cents)}${c.kind !== 'size' ? `, ATENÇÃO kind = ${c.kind}` : ''})`);
    }
    sizes.push({ ...t, id: c.id });
  }

  // 3. produto único
  const refAntigo = await um('select category_id, image_path, sort_order from products where name = $1', [ANTIGOS[0]]);
  let prod = await um('select id, name, price_cents, active from products where name = $1', [PRODUTO]);
  if (!prod) {
    const cat = refAntigo ? refAntigo.category_id : (await um(`select id from categories where name = 'Açaí'`) || {}).id;
    if (!cat) throw new Error('não achei a categoria do açaí nem o produto antigo; nada foi gravado');
    await fazer(`3. criar produto "${PRODUTO}" (categoria ${cat}, ${reais(1500)})`,
      () => sql.query(`insert into products (category_id, name, description, price_cents, image_path, active, sort_order)
                       values ($1, $2, $3, 1500, $4, true, $5)`,
        [cat, PRODUTO, DESCRICAO, refAntigo ? refAntigo.image_path : null, refAntigo ? refAntigo.sort_order : 0]));
    prod = await um('select id, name, price_cents, active from products where name = $1', [PRODUTO]);
  } else {
    console.log(`3. produto "${PRODUTO}" já existe (id ${prod.id}, ${reais(prod.price_cents)})`);
  }
  if (!prod) console.log('(simulação: o produto ainda não existe, então os passos 4 e 5 só são possíveis depois dele)');

  // 4. grupo + limites por tamanho
  let grupo = prod ? await um(`select id, min_choices, max_choices from product_groups where product_id = $1 and key = 'complementos'`, [prod.id]) : null;
  if (prod && !grupo) {
    await fazer('4. criar grupo "Escolha seus complementos" (0 a 5)',
      () => sql.query(`insert into product_groups (product_id, key, label, min_choices, max_choices, sort_order)
                       values ($1, 'complementos', 'Escolha seus complementos', 0, 5, 0)`, [prod.id]));
    grupo = await um(`select id, min_choices, max_choices from product_groups where product_id = $1 and key = 'complementos'`, [prod.id]);
  } else if (grupo) {
    console.log(`4. grupo "complementos" já existe (id ${grupo.id}, ${grupo.min_choices} a ${grupo.max_choices})`);
  }
  if (grupo && temTabela) {
    for (const s of sizes) {
      if (!s.id) continue;
      const atual = await um('select max_choices from product_group_size_limits where group_id = $1 and size_complement_id = $2', [grupo.id, s.id]);
      if (atual && Number(atual.max_choices) === s.max_choices) { console.log(`4. limite de "${s.name}": já é até ${s.max_choices}`); continue; }
      await fazer(`4. limite de "${s.name}": até ${s.max_choices}${atual ? ` (era ${atual.max_choices})` : ''}`,
        () => sql.query(`insert into product_group_size_limits (group_id, size_complement_id, max_choices) values ($1, $2, $3)
                         on conflict (group_id, size_complement_id) do update set max_choices = excluded.max_choices`, [grupo.id, s.id, s.max_choices]));
    }
  }

  // 5. vínculos: tamanhos (fora de grupo) e complementos na ordem das etapas
  if (prod && grupo) {
    for (const s of sizes) {
      if (!s.id) continue;
      if (await um('select 1 as ok from product_complements where product_id = $1 and complement_id = $2', [prod.id, s.id])) {
        console.log(`5. tamanho "${s.name}" já vinculado`); continue;
      }
      await fazer(`5. vincular tamanho "${s.name}"`,
        () => sql.query('insert into product_complements (product_id, complement_id, max_quantity) values ($1, $2, 1)', [prod.id, s.id]));
    }
    let ordem = 0;
    const faltando = [];
    for (const nome of COMPLEMENTOS) {
      const c = await um('select id, name, price_cents from complements where name = $1', [nome]);
      if (!c) { faltando.push(nome); continue; }
      const atual = await um('select group_id, sort_order from product_complements where product_id = $1 and complement_id = $2', [prod.id, c.id]);
      const pos = ordem++;
      if (atual && Number(atual.group_id) === Number(grupo.id) && Number(atual.sort_order) === pos) { console.log(`5. "${nome}" já está em ${pos}`); continue; }
      await fazer(`5. ${atual ? 'mover' : 'vincular'} "${nome}" para a posição ${pos}`,
        () => sql.query(`insert into product_complements (product_id, complement_id, max_quantity, group_id, sort_order) values ($1, $2, 1, $3, $4)
                         on conflict (product_id, complement_id) do update set group_id = excluded.group_id, sort_order = excluded.sort_order`,
          [prod.id, c.id, grupo.id, pos]));
    }
    if (faltando.length) console.log('5. ATENÇÃO, complementos que não existem no banco (não vinculados): ' + faltando.join(', '));
  }

  // 6. Nutella a R$ 4,00 em todos
  const nutellas = await sql.query(`select id, name, price_cents from complements where name like '%Nutella%' and price_cents <> $1 order by id`, [NUTELLA_CENTS]);
  if (!nutellas.length) console.log(`6. Nutella já está em ${reais(NUTELLA_CENTS)} em todos`);
  for (const n of nutellas) {
    await fazer(`6. "${n.name}": ${reais(n.price_cents)} -> ${reais(NUTELLA_CENTS)}`,
      () => sql.query('update complements set price_cents = $2 where id = $1', [n.id, NUTELLA_CENTS]));
  }

  // 7. esconder os dois antigos
  for (const nome of ANTIGOS) {
    const p = await um('select id, name, active from products where name = $1', [nome]);
    if (!p) { console.log(`7. "${nome}" não existe (ok)`); continue; }
    if (!p.active) { console.log(`7. "${nome}" já está escondido`); continue; }
    await fazer(`7. esconder "${nome}" (id ${p.id}, active = false; nada é apagado)`,
      () => sql.query('update products set active = false where id = $1', [p.id]));
  }

  // 8. nomes do cardápio
  for (const [de, para] of NOMES) {
    const p = await um('select id from products where name = $1', [de]);
    if (!p) { console.log(`8. "${de}": nada a corrigir`); continue; }
    if (await um('select id from products where name = $1', [para])) { console.log(`8. "${de}": já existe outro produto com o nome novo, pulado`); continue; }
    await fazer(`8. nome: "${de}" -> "${para}"`, () => sql.query('update products set name = $2 where id = $1', [p.id, para]));
  }

  // relatório: preços que ainda diferem do copo (a Gigi decide no painel)
  if (prod) {
    const dif = await sql.query(
      `select ca.name as acai, ca.price_cents as cents_acai, cc.name as copo, cc.price_cents as cents_copo
         from product_complements pa join complements ca on ca.id = pa.complement_id
         join product_complements pb on pb.product_id = $2 join complements cc on cc.id = pb.complement_id
        where pa.product_id = $1 and ca.kind <> 'size' and cc.kind <> 'size'
          and (cc.name = ca.name or cc.name = 'Fruta - ' || ca.name or cc.name = 'Topping - ' || ca.name)
          and cc.price_cents <> ca.price_cents order by ca.name`, [prod.id, COPO]);
    if (dif.length) {
      console.log('\nPreços que ainda diferem do "Monte seu copo" (decisão da Gigi, no painel):');
      for (const d of dif) console.log(`  ${d.acai}: ${reais(d.cents_acai)} no açaí x ${reais(d.cents_copo)} no copo ("${d.copo}")`);
    }
  }

  console.log(simular ? `\n${feito.length} mudança(s) seriam feitas:` : `\n${feito.length} mudança(s):`);
  for (const f of feito) console.log('  - ' + f);
  if (!feito.length) console.log('  (nada a fazer; o banco já está no estado novo)');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
