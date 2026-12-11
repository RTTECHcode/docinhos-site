// Migração v9 (Monte seu açaí): a Nutella passa a ser a 1ª opção dos complementos do açaí (pedido do dono).
// Em cada produto que tem a Nutella no grupo "complementos" (o grupo único do Açaí 300 ml e 500 ml - Monte seu copo),
// a Nutella vai para a posição 0 e os outros complementos do produto seguem na ordem em que estavam (1, 2, 3...).
// Só mexe em product_complements.sort_order desses produtos (o "Monte seu copo" e os outros produtos não mudam).
// Na loja, a bancada do açaí abre na etapa do 1º complemento: com a Nutella em 1º, abre em "Coberturas".
// Idempotente: produto com a Nutella já em 1º (e ordem já sequencial) é pulado. Imprime "antes x depois".
// Precisa da coluna sort_order (migrate-2026-11-20-copo-v2-ordem.js). Rodar ANTES ou junto com a publicação da v9.
// Uso (dev):            node -r ./scripts/dev-env.js scripts/migracoes/migrate-2026-12-10-v9-acai-nutella-primeiro.js [--simular]
// Uso (produção, só na publicação, com ordem do Renan): set -a && . ./.env && set +a && node scripts/migracoes/migrate-2026-12-10-v9-acai-nutella-primeiro.js
// --simular: só mostra o antes x depois, sem gravar.
const sql = require('../../api/_lib/db');
const simular = process.argv.includes('--simular');
const PRIMEIRO = 'Nutella';
const GRUPO = 'complementos';

(async () => {
  console.log(simular ? '== SIMULAÇÃO (nada é gravado) ==' : '== APLICANDO ==');
  const produtos = await sql.query(
    `select distinct p.id, p.name from product_complements pc
       join complements c on c.id = pc.complement_id
       join product_groups pg on pg.id = pc.group_id
       join products p on p.id = pc.product_id
      where c.name = $1 and pg.key = $2 order by p.id`, [PRIMEIRO, GRUPO]);
  if (!produtos.length) { console.log(`Nenhum produto com "${PRIMEIRO}" no grupo "${GRUPO}". Nada a fazer.`); return; }
  for (const p of produtos) {
    const linhas = await sql.query(
      `select pc.complement_id, c.name, pc.sort_order from product_complements pc join complements c on c.id = pc.complement_id
        where pc.product_id = $1 order by c.kind, pc.sort_order, c.name`, [p.id]); // mesma ordem da loja (api/menu.js)
    const nova = [...linhas.filter(l => l.name === PRIMEIRO), ...linhas.filter(l => l.name !== PRIMEIRO)];
    const mudar = nova.map((l, i) => ({ ...l, novo: i })).filter(l => l.sort_order !== l.novo);
    console.log(`${p.name} (id ${p.id}):`);
    console.log('  antes:  ' + linhas.map(l => l.name).join(', '));
    if (!mudar.length) { console.log('  == já está com a Nutella em 1º'); continue; }
    console.log('  depois: ' + nova.map(l => l.name).join(', '));
    if (!simular) {
      await sql.transaction(mudar.map(l => sql.query('update product_complements set sort_order = $3 where product_id = $1 and complement_id = $2', [p.id, l.complement_id, l.novo])));
    }
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
