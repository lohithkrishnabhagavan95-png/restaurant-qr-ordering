// Builds workflow/restaurant-qr-ordering.json from src/. Run: node build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = f => readFileSync(new URL('src/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const nodes = [], connections = {};

function node(name, type, typeVersion, position, parameters, extra = {}) {
  const h = createHash('md5').update(name).digest('hex'); // stable ids keep diffs small
  const id = h.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  nodes.push({ parameters, id, name, type: 'n8n-nodes-base.' + type, typeVersion, position, ...(type === 'webhook' && { webhookId: id }), ...extra });
  return name;
}
const link = (from, to, output = 0) => {
  const main = (connections[from] ??= { main: [] }).main;
  while (main.length <= output) main.push([]);
  main[output].push({ node: to, type: 'main', index: 0 });
};
const chain = (...names) => names.slice(1).forEach((n, i) => link(names[i], n));

const webhook = (name, path, pos, method = 'POST', responseMode = 'responseNode') =>
  node(name, 'webhook', 2, pos, { httpMethod: method, path, responseMode, options: {} });
const code = (name, file, pos, vars = {}, extra) =>
  node(name, 'code', 2, pos, { jsCode: Object.entries(vars).reduce((s, [k, v]) => s.replace(k, () => JSON.stringify(v)), read(file)) }, extra);
const sheet = (name, tab, pos, params = {}, extra = { alwaysOutputData: true, executeOnce: true }) =>
  node(name, 'googleSheets', 4.5, pos, {
    authentication: 'serviceAccount', operation: 'read',
    documentId: { __rl: true, mode: 'id', value: '={{ $env.SHEET_ID }}' },
    sheetName: { __rl: true, mode: 'name', value: tab },
    options: {}, ...params,
  }, { ...extra, credentials: { googleApi: { id: '', name: 'Google Sheets' } } });
// useAppend: Google picks the row, so two orders at the same moment cannot overwrite each other.
// RAW stores guest text as plain text, so a note like "=IMPORTXML(...)" never runs as a formula.
const write = (operation, matchingColumns = []) => ({
  operation, options: { cellFormat: 'RAW', handlingExtraData: 'ignoreIt', ...(operation === 'append' && { useAppend: true }) },
  columns: { mappingMode: 'autoMapInputData', value: {}, matchingColumns, schema: [] },
});
const whatsapp = (name, pos, to, text, extra) =>
  node(name, 'httpRequest', 4.2, pos, {
    method: 'POST', url: '=https://graph.facebook.com/v20.0/{{ $env.WA_PHONE_ID }}/messages',
    authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: true, specifyBody: 'json',
    jsonBody: `={{ JSON.stringify({ messaging_product: 'whatsapp', to: String(${to}), type: 'text', text: { body: \`${text}\` } }) }}`,
    options: {},
  }, { ...extra, credentials: { httpHeaderAuth: { id: '', name: 'WhatsApp Cloud API' } } });
const razorpay = (name, pos, params) =>
  node(name, 'httpRequest', 4.2, pos, { authentication: 'genericCredentialType', genericAuthType: 'httpBasicAuth', options: {}, ...params },
    { credentials: { httpBasicAuth: { id: '', name: 'Razorpay' } } });
const when = (name, pos, expr) =>
  node(name, 'if', 2.2, pos, { conditions: {
    options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and',
    conditions: [{ id: 'c1', leftValue: `={{ ${expr} }}`, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
  }, options: {} });
const reply = (name, pos, expr, responseCode = 200) =>
  node(name, 'respondToWebhook', 1.1, pos, { respondWith: 'json', responseBody: `={{ JSON.stringify(${expr}) }}`, options: { responseCode } });
const page = (name, pos, contentType, body, responseCode = 200) =>
  node(name, 'respondToWebhook', 1.1, pos, { respondWith: 'text', responseBody: body, options: { responseCode, responseHeaders: { entries: [{ name: 'Content-Type', value: contentType }] } } });
const note = (y, height, content) =>
  node(content.split('\n')[0].replace('## ', ''), 'stickyNote', 1, [-420, y], { content, height, width: 340 });

// 1. Menu page
note(-20, 200, '## 1. Menu page\nGET /menu?table=7 reads the Menu tab and serves the phone menu. Sold-out dishes are hidden. Print this link as the QR for each table.');
chain(webhook('Guest Menu Page', 'menu', [0, 0], 'GET'), sheet('Read Menu', 'Menu', [220, 0]),
  code('Build Menu Page', 'build-menu-page.js', [440, 0], { __MENU_HTML__: read('menu.html') }),
  page('Show Menu', [660, 0], 'text/html; charset=utf-8', '={{ $json.html }}'));

// 2. Order
note(260, 240, '## 2. Order\nPOST /qr-order. Prices come from the Menu tab, not the phone. The order is logged first, then sent to the kitchen screen. If the screen is offline, staff get the order on WhatsApp.');
const O = "$('Price Order').first().json";
chain(webhook('QR Order (table)', 'qr-order', [0, 300]), sheet('Read Menu (order)', 'Menu', [220, 300]),
  code('Price Order', 'price-order.js', [440, 300]), when('Order Valid?', [660, 300], '$json.ok'),
  sheet('Log Order', 'Orders', [880, 240], write('append'), {}),
  node('Send to Kitchen Screen', 'httpRequest', 4.2, [1100, 240], {
    method: 'POST', url: '={{ $env.KDS_URL }}/orders', sendBody: true, specifyBody: 'json',
    jsonBody: `={{ JSON.stringify({ order_id: ${O}.order_id, table: ${O}.table, items: ${O}.items, note: ${O}.note }) }}`, options: { timeout: 5000 },
  }, { onError: 'continueErrorOutput' }),
  whatsapp('WhatsApp: Confirm to Guest', [1540, 240], `${O}.phone`, `Order received for Table \${${O}.table}. Ready in about \${${O}.ready_in} minutes.`, { onError: 'continueRegularOutput' }),
  reply('Order OK', [1760, 240], `{ ok: true, ready_in: ${O}.ready_in }`));
link('Order Valid?', reply('Order Rejected', [880, 440], '{ ok: false, error: $json.error }', 400), 1);
link('Send to Kitchen Screen', whatsapp('WhatsApp: Kitchen Screen Offline', [1320, 400], '$env.STAFF_PHONE',
  `Kitchen screen is offline. Table \${${O}.table}: \${${O}.items_text}. Note: \${${O}.note || 'none'}`, { onError: 'continueRegularOutput' }), 1);
link('WhatsApp: Kitchen Screen Offline', 'WhatsApp: Confirm to Guest');

// 3. Call waiter
note(620, 160, '## 3. Call waiter\nPOST /call-waiter sends a WhatsApp alert to the staff number.');
chain(webhook('Call Waiter Button', 'call-waiter', [0, 640]),
  whatsapp('WhatsApp: Alert Staff', [220, 640], '$env.STAFF_PHONE', "Table ${String($json.body.table ?? '').slice(0, 10)} needs help."),
  reply('Waiter Called', [440, 640], '{ ok: true }'));

// 4. Bill
note(840, 220, '## 4. Bill\nPOST /request-bill adds up the unpaid orders of the table plus the tip, then creates one Razorpay link (UPI + card). A split bill uses partial payments on that same link.');
const B = "$('Sum Unpaid for Table').first().json";
chain(webhook('Request Bill', 'request-bill', [0, 880]), sheet('Get Table Total', 'Orders', [220, 880]),
  code('Sum Unpaid for Table', 'sum-unpaid.js', [440, 880]), when('Anything to Pay?', [660, 880], '$json.total > 0'),
  razorpay('Create Payment Link (UPI / Card)', [880, 820], {
    method: 'POST', url: 'https://api.razorpay.com/v1/payment_links', sendBody: true, specifyBody: 'json',
    jsonBody: `={{ JSON.stringify({
  amount: $json.total * 100, currency: 'INR', description: 'Table ' + $json.table + ' bill',
  ...($json.split > 1 ? { accept_partial: true, first_min_partial_amount: $json.each * 100 } : {}),
  notes: { table: $json.table, phone: $json.phone, order_ids: $json.order_ids },
  callback_url: $env.MENU_URL + '?table=' + $json.table + '&paid=1', callback_method: 'get',
}) }}`,
  }),
  reply('Show Bill', [1100, 820], `{ ok: true, short_url: $json.short_url, lines: ${B}.lines, subtotal: ${B}.subtotal, tip: ${B}.tip, total: ${B}.total, split: ${B}.split, each: ${B}.each }`));
link('Anything to Pay?', reply('Nothing to Pay', [880, 1000], "{ ok: false, error: 'There is nothing to pay on this table.' }", 400), 1);

// 5. Receipt
note(1160, 240, '## 5. Receipt\nRazorpay webhook (event payment_link.paid) → POST /payment-success. The link is fetched again from Razorpay before anything is marked Paid. Receipt goes out on WhatsApp, the rating question 20 minutes later.');
const L = "$('Verify with Razorpay').first().json";
chain(webhook('Payment Success', 'payment-success', [0, 1200], 'POST', 'onReceived'),
  when('Payment Link Paid?', [220, 1200], "$json.body.event === 'payment_link.paid' && /^plink_\\w+$/.test($json.body.payload?.payment_link?.entity?.id ?? '')"),
  razorpay('Verify with Razorpay', [440, 1200], { url: '=https://api.razorpay.com/v1/payment_links/{{ $json.body.payload.payment_link.entity.id }}' }),
  sheet('Read Orders (payment)', 'Orders', [660, 1200]), code('Match Paid Orders', 'match-paid-orders.js', [880, 1200]),
  sheet('Mark Orders Paid', 'Orders', [1100, 1200], write('update', ['order_id']), {}),
  whatsapp('WhatsApp: Send Receipt', [1320, 1200], `${L}.notes.phone`, `Thank you! Paid Rs \${${L}.amount_paid / 100} for Table \${${L}.notes.table}. Receipt: \${${L}.short_url}`, { executeOnce: true }),
  node('Wait 20 min', 'wait', 1.1, [1540, 1200], { amount: 20, unit: 'minutes' }),
  whatsapp('WhatsApp: Ask Rating', [1760, 1200], `${L}.notes.phone`, 'How was your meal? Reply with 1 to 5.'));

// 6. Review routing
note(1480, 240, '## 6. Review routing\nSet /rating as the callback URL of your WhatsApp app and subscribe to "messages". 4 or 5 gets the Google review link; 1 to 3 goes to the owner with the comment.');
chain(webhook('WhatsApp Webhook Check', 'rating', [0, 1480], 'GET'),
  page('Answer Meta Challenge', [220, 1480], 'text/plain', "={{ $env.WA_VERIFY_TOKEN && $json.query['hub.verify_token'] === $env.WA_VERIFY_TOKEN ? $json.query['hub.challenge'] : 'Not allowed' }}",
    "={{ $env.WA_VERIFY_TOKEN && $json.query['hub.verify_token'] === $env.WA_VERIFY_TOKEN ? 200 : 403 }}"));
chain(webhook('Rating Received', 'rating', [0, 1660], 'POST', 'onReceived'), code('Parse Rating', 'parse-rating.js', [220, 1660]),
  sheet('Read Orders (rating)', 'Orders', [440, 1660]), code('Find Table', 'find-table.js', [660, 1660]),
  when('Rating 4 or 5?', [880, 1660], '$json.rating >= 4'),
  whatsapp('WhatsApp: Google Review Link', [1100, 1580], '$json.phone', 'Thank you! Share it on Google: ${$env.GOOGLE_REVIEW_URL}'));
link('Rating 4 or 5?', whatsapp('WhatsApp: Alert Owner', [1100, 1760], '$env.OWNER_PHONE', 'Table ${$json.table} rated ${$json.rating}/5: ${$json.comment}'), 1);

// 7. Hide item
note(1920, 160, '## 7. Hide item\nPOST /hide-item marks a dish sold out in the Menu tab. Needs the dashboard key.');
chain(webhook('Dashboard: Hide Item', 'hide-item', [0, 1960]),
  when('Key Correct?', [220, 1960], '!!$env.DASH_KEY && $json.body.key === $env.DASH_KEY'),
  node('Set Sold Out', 'set', 3.4, [440, 1900], { assignments: { assignments: [
    { id: 'a1', name: 'item', value: '={{ $json.body.item }}', type: 'string' }, { id: 'a2', name: 'sold_out', value: 'TRUE', type: 'string' }] }, options: {} }),
  sheet('Mark Item Sold Out', 'Menu', [660, 1900], write('update', ['item']), {}), reply('Item Hidden', [880, 1900], '{ ok: true }'));
link('Key Correct?', reply('Hide Refused', [440, 2080], "{ ok: false, error: 'Not allowed' }", 403), 1);

// 8. Dashboard
note(2220, 180, '## 8. Owner dashboard\nGET /owner-dashboard?key=... shows live tables, sales today and stock. Refreshes every minute. The key is checked on every load.');
chain(webhook('Owner Dashboard Page', 'owner-dashboard', [0, 2260], 'GET'), sheet('Read Menu (dashboard)', 'Menu', [220, 2260]),
  sheet('Read Orders (dashboard)', 'Orders', [440, 2260]),
  code('Build Dashboard Page', 'build-dashboard-page.js', [660, 2260], { __DASHBOARD_HTML__: read('dashboard.html') }),
  page('Show Dashboard', [880, 2260], 'text/html; charset=utf-8', '={{ $json.html }}', '={{ $json.status }}'));

// 9. Daily report
note(2460, 160, "## 9. Daily report\nEvery night at 11 PM the owner gets today's orders and sales on WhatsApp.");
chain(node('Every Night 11 PM', 'scheduleTrigger', 1.2, [0, 2500], { rule: { interval: [{ field: 'cronExpression', expression: '0 23 * * *' }] } }),
  sheet("Read Today's Orders", 'Orders', [220, 2500]), code('Sales Summary', 'sales-summary.js', [440, 2500]),
  whatsapp('WhatsApp: Owner Daily Report', [660, 2500], '$env.OWNER_PHONE', 'Today: ${$json.orders} orders, Rs ${$json.total} sales.'));

writeFileSync(new URL('workflow/restaurant-qr-ordering.json', import.meta.url), JSON.stringify({
  name: 'Restaurant QR Table Ordering System', nodes, connections, settings: { executionOrder: 'v1', timezone: 'Asia/Kolkata' },
}, null, 2) + '\n');
console.log(`Built ${nodes.length} nodes`);
