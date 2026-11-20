// Q4: POST real em /api/order (dev server) com pedidos FORA das regras. Todos devem ser recusados antes de qualquer pagamento/pedido.
const BASE = process.env.QA_BASE || 'http://localhost:3111';
const casos = [
  ['sem brigadeiro', [4, 56]], ['3 brigadeiros', [6, 7, 61, 4, 56]], ['so 1 recheio', [6, 4]], ['sem recheio', [6]],
  ['3 recheios', [6, 4, 56, 57]], ['3 frutas', [6, 4, 56, 9, 10, 11]], ['3 toppings', [6, 4, 56, 13, 14, 69]], ['sem tamanho', [6, 4, 56], true]
];
(async () => {
  for (const [nome, ids, semTam] of casos) {
    const body = { customer_name: 'QA C3', customer_phone: '11999990000', delivery_method: 'pickup', payment_choice: 'card',
      items: [{ product_id: 69, qty: 1, ...(semTam ? {} : { size_id: 2 }), extras: ids.map(id => ({ id, qty: 1 })) }] };
    const r = await fetch(BASE + '/api/order', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify(body) });
    const t = await r.text();
    console.log(nome.padEnd(16), r.status, t.slice(0, 160));
  }
})();
