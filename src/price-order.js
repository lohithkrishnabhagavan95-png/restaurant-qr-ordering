// Re-price every order from the Menu tab: the phone sends names and quantities, never prices.
const body = $('QR Order (table)').first().json.body || {};
const fail = error => [{ json: { ok: false, error } }];

const table = String(body.table ?? '').trim();
if (!/^[A-Za-z0-9-]{1,10}$/.test(table)) return fail('Please scan the QR code on your table again.');
if (!Array.isArray(body.items) || !body.items.length) return fail('Pick at least one dish.');

const menu = new Map($input.all().map(i => [String(i.json.item), i.json]));
const items = [];
for (const { item, qty } of body.items) {
  const dish = menu.get(String(item));
  if (!dish || String(dish.sold_out).toUpperCase() === 'TRUE') return fail(`${String(item).slice(0, 60)} is sold out.`);
  if (!Number.isInteger(qty) || qty < 1 || qty > 50) return fail('Quantity must be between 1 and 50.');
  items.push({ item: dish.item, qty, price: Number(dish.price), prep_mins: Number(dish.prep_mins) || 15 });
}

let phone = String(body.phone ?? '').replace(/\D/g, '');
if (phone.length === 10) phone = '91' + phone; // WhatsApp needs the country code

return [{ json: {
  ok: true,
  order_id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
  created_at: $now.toFormat('yyyy-MM-dd HH:mm'),
  table,
  items_text: items.map(i => `${i.item} ×${i.qty}`).join(', '),
  note: String(body.note ?? '').trim().slice(0, 200),
  total: items.reduce((sum, i) => sum + i.price * i.qty, 0),
  phone,
  status: 'Cooking',
  items,
  ready_in: Math.max(...items.map(i => i.prep_mins)),
} }];
