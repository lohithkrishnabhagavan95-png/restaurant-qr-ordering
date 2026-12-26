const PAGE = __DASHBOARD_HTML__;
if (!$env.DASH_KEY || $('Owner Dashboard Page').first().json.query.key !== $env.DASH_KEY)
  return [{ json: { status: 403, html: 'Not allowed' } }];

const today = $now.toFormat('yyyy-MM-dd');
const orders = $input.all().map(i => i.json).filter(r => r.order_id);
const todays = orders.filter(r => String(r.created_at ?? '').startsWith(today));
const tables = {};
for (const r of orders.filter(r => String(r.status).toLowerCase() !== 'paid'))
  (tables[r.table] ??= []).push({ text: r.items_text, note: r.note, total: Number(r.total || 0) });

const data = {
  restaurant: $env.RESTAURANT_NAME || 'Our restaurant',
  updated: $now.toFormat('d LLL, HH:mm'),
  orders: todays.length,
  sale: todays.reduce((sum, r) => sum + Number(r.total || 0), 0),
  tables: Object.entries(tables).map(([table, orders]) => ({ table, orders })),
  stock: $('Read Menu (dashboard)').all().map(i => i.json).filter(r => r.item)
    .map(({ item, photo_url, stock, sold_out }) => ({ item, photo_url, stock: Number(stock || 0), hidden: String(sold_out).toUpperCase() === 'TRUE' }))
    .sort((a, b) => a.stock - b.stock),
};
return [{ json: { status: 200, html: PAGE.replace('__DATA__', () => JSON.stringify(data).replace(/</g, '\\u003c')) } }];
