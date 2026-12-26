// End-to-end check of all 9 flows against a real n8n: node demo/test.mjs
import assert from 'node:assert/strict';
import { start } from './start.mjs';

const s = await start({ wait: 2, cron: '*/15 * * * * *' });
const post = async (path, body) => { const r = await fetch(`${s.N8N}/webhook/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
const get = async path => { const r = await fetch(`${s.N8N}/webhook/${path}`); return { status: r.status, text: await r.text() }; };
const until = async (what, fn, secs = 25) => { for (let i = 0; i < secs * 5; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 200)); } throw new Error('Timed out: ' + what); };
const sent = text => s.messages.filter(m => m.text.includes(text));
const orders = () => { const [h, ...rows] = s.tabs.Orders; return rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
const reply = (from, body) => post('rating', { entry: [{ changes: [{ value: { messages: [{ from, text: { body } }] } }] }] });
const phone = '919812345678';

const checks = [
  ['1 menu hides sold-out dishes', async () => {
    const { text } = await get('menu?table=7');
    assert.match(text, /Butter Chicken/); assert.doesNotMatch(text, /Gulab Jamun/);
  }],
  ['1 menu ignores script in the table number', async () => assert.doesNotMatch((await get('menu?table=' + encodeURIComponent('</script><script>x'))).text, /<script>x/)],
  ['2 order is priced from the sheet and logged', async () => {
    const r = await post('qr-order', { table: '7', note: '=1+1 no onions', phone: '98123 45678', items: [{ item: 'Butter Chicken', qty: 1, price: 1 }, { item: 'Garlic Naan', qty: 2, price: 1 }] });
    assert.deepEqual([r.status, r.ok, r.ready_in], [200, true, 20]);
    const o = orders()[0];
    assert.deepEqual([String(o.table), o.items_text, o.note, o.total, o.phone, o.status], ['7', 'Butter Chicken ×1, Garlic Naan ×2', '=1+1 no onions', 1650, phone, 'Cooking']);
    assert.match(o.created_at, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
    assert.equal(sent('Order received for Table 7. Ready in about 20 minutes.')[0].to, phone);
    const [k] = await (await fetch('http://localhost:4000/orders')).json();
    assert.deepEqual([k.table, k.note, k.items.length], ['7', '=1+1 no onions', 2]);
  }],
  ['2 bad orders are refused', async () => {
    for (const items of [[], [{ item: 'Gulab Jamun', qty: 1 }], [{ item: 'Masala Chai', qty: -5 }], [{ item: 'Nope', qty: 1 }]])
      assert.equal((await post('qr-order', { table: '7', items })).status, 400);
    assert.equal(orders().length, 1);
  }],
  ['2 orders placed together are all logged', async () => {
    const rs = await Promise.all(['11', '12', '13', '14'].map(table => post('qr-order', { table, phone, items: [{ item: 'Masala Chai', qty: 1 }] })));
    assert.ok(rs.every(r => r.ok)); assert.equal(orders().length, 5);
  }],
  ['3 waiter call reaches staff', async () => { assert.ok((await post('call-waiter', { table: '7' })).ok); assert.equal(sent('Table 7 needs help.')[0].to, '910000000001'); }],
  ['7 hide item needs the key', async () => {
    assert.equal((await post('hide-item', { item: 'Berry Mocktail', key: 'wrong' })).status, 403);
    assert.match((await get('menu?table=7')).text, /Berry Mocktail/);
    assert.ok((await post('hide-item', { item: 'Berry Mocktail', key: 'demo-key' })).ok);
    assert.doesNotMatch((await get('menu?table=7')).text, /Berry Mocktail/);
  }],
  ['8 dashboard needs the key and shows live tables', async () => {
    assert.equal((await get('owner-dashboard?key=wrong')).status, 403);
    assert.equal((await get('owner-dashboard')).status, 403);
    const { text } = await get('owner-dashboard?key=demo-key');
    const d = JSON.parse(text.match(/id="data">(.*?)<\/script>/s)[1]);
    assert.deepEqual([d.orders, d.sale, d.tables.length], [5, 1650 + 4 * 120, 5]);
  }],
  ['4+5 split bill with tip, receipt, table marked paid', async () => {
    assert.equal((await post('request-bill', { table: '99' })).status, 400);
    const b = await post('request-bill', { table: '7', tip: 10, split: 2 });
    assert.deepEqual([b.subtotal, b.total, b.each], [1650, 1815, 908]);
    const id = b.short_url.split('/').pop();
    // Forged webhook: the link is not paid at Razorpay, so nothing may change.
    await post('payment-success', { event: 'payment_link.paid', payload: { payment_link: { entity: { id, status: 'paid' } } } });
    await s.pay(id); // first half
    await new Promise(r => setTimeout(r, 2500));
    assert.equal(orders()[0].status, 'Cooking'); assert.equal(sent('Thank you! Paid').length, 0);
    await s.pay(id); // second half
    await until('receipt', () => sent('Thank you! Paid Rs 1815 for Table 7. Receipt: http').length === 1);
    assert.equal(orders()[0].status, 'Paid'); assert.equal(orders()[1].status, 'Cooking');
    await until('rating question', () => sent('How was your meal? Reply with 1 to 5.').length === 1);
    await s.pay(id); // Razorpay retry
    await new Promise(r => setTimeout(r, 2000));
    assert.equal(sent('Thank you! Paid').length, 1);
  }],
  ['6 ratings are routed', async () => {
    assert.match((await get('rating?hub.verify_token=demo-verify&hub.challenge=42')).text, /^42$/);
    assert.equal((await get('rating?hub.verify_token=no&hub.challenge=42')).status, 403);
    await reply('919999999999', '1 never ate here');
    await reply(phone, '5');
    await until('review link', () => sent('Share it on Google: https://g.page').length === 1);
    assert.equal(sent('Share it on Google')[0].to, phone);
    await reply(phone, '2/5 food was cold');
    await until('owner alert', () => sent('Table 7 rated 2/5: food was cold').length === 1);
    assert.equal(sent('food was cold')[0].to, '910000000002'); assert.equal(sent('never ate here').length, 0);
  }],
  ['9 daily report', async () => { await until('report', () => sent('Today: 5 orders, Rs 2130 sales.').some(m => m.to === '910000000002')); }],
  ['2 kitchen screen offline: staff get the order', async () => {
    s.kitchen.close(); s.kitchen.closeAllConnections();
    assert.ok((await post('qr-order', { table: '3', note: 'less salt', phone, items: [{ item: 'Dum Biryani', qty: 1 }] })).ok);
    assert.equal(sent('Kitchen screen is offline. Table 3: Dum Biryani ×1. Note: less salt')[0].to, '910000000001');
  }],
];

let failed = 0;
for (const [name, fn] of checks) {
  try { await fn(); console.log('ok    ' + name); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message}`); }
}
if (failed) console.log(s.log().slice(-4000));
console.log(failed ? `${failed} failed` : 'All checks passed');
s.stop();
process.exit(failed ? 1 : 0);
