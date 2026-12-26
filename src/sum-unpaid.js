const body = $('Request Bill').first().json.body || {};
const table = String(body.table ?? '');
const tip = [0, 5, 10, 15].includes(body.tip) ? body.tip : 0;
const split = Number.isInteger(body.split) && body.split >= 1 && body.split <= 20 ? body.split : 1;

const rows = $input.all().map(i => i.json)
  .filter(r => r.order_id && String(r.table) === table && String(r.status).toLowerCase() !== 'paid');
const subtotal = rows.reduce((sum, r) => sum + Number(r.total || 0), 0);
const total = Math.round(subtotal * (1 + tip / 100));

return [{ json: {
  table, tip, split, subtotal, total,
  each: Math.ceil(total / split),
  phone: String(rows.find(r => r.phone)?.phone ?? ''),
  // ponytail: Razorpay caps a note at 256 chars, about 22 orders per bill. Use several notes if a table orders more.
  order_ids: rows.map(r => r.order_id).join(','),
  lines: rows.map(r => ({ text: r.items_text, total: Number(r.total) })),
} }];
