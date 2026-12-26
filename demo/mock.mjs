// Local stand-ins for the Google Sheets, WhatsApp Cloud and Razorpay APIs, plus a demo home page. Not for production.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const csv = f => readFileSync(new URL('../sheets/' + f, import.meta.url), 'utf8').trim().split(/\r?\n/)
  .map(l => [...l.matchAll(/(?:^|,)(?:"([^"]*)"|([^,]*))/g)].map(m => m[1] ?? m[2]))
  .map((row, i) => i ? row.map(c => c !== '' && !isNaN(c) ? Number(c) : c) : row);
const esc = s => String(s).replace(/[<>&"]/g, c => `&#${c.charCodeAt(0)};`);
const col = s => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

export function mock(port, n8n) {
  const tabs = { Menu: csv('Menu.csv'), Orders: csv('Orders.csv') }, messages = [], links = {};

  const parse = a1 => {
    const [, tab, range = ''] = a1.match(/^'?([^'!]+)'?(?:!(.*))?$/);
    const [a = '', b = a] = range.split(':');
    const cell = s => ({ c: /[A-Z]/.test(s) ? col(s.match(/[A-Z]+/)[0]) : null, r: /\d/.test(s) ? Number(s.match(/\d+/)[0]) - 1 : null });
    const s = cell(a), e = cell(b);
    return { tab, r0: s.r ?? 0, c0: s.c ?? 0, r1: e.r ?? Infinity, c1: e.c ?? Infinity };
  };
  const put = ({ range, values }) => {
    const { tab, r0, c0 } = parse(range);
    values.forEach((row, i) => row.forEach((v, j) => {
      const t = tabs[tab]; while (t.length <= r0 + i) t.push([]);
      if (v !== null && v !== undefined) t[r0 + i][c0 + j] = v;
    }));
  };

  function sheets(method, url, body) {
    const path = decodeURIComponent(url.pathname);
    if (path.includes('/values:batchUpdate')) { body.data.forEach(put); return { responses: [] }; }
    const m = path.match(/\/values\/(.+?)(:append)?$/);
    if (m?.[2]) { tabs[parse(m[1]).tab].push(...body.values); return { updates: { updatedRows: body.values.length } }; }
    if (m && method === 'PUT') { put({ range: m[1], values: body.values }); return {}; }
    if (m) {
      const { tab, r0, c0, r1, c1 } = parse(m[1]);
      return { range: m[1], majorDimension: 'ROWS', values: tabs[tab].slice(r0, r1 + 1).map(r => r.slice(c0, c1 + 1)) };
    }
    if (method === 'POST') return { replies: [] };
    return { sheets: Object.keys(tabs).map((title, i) => ({ properties: { sheetId: i, title, index: i, sheetType: 'GRID', gridProperties: { rowCount: 1000, columnCount: 26 } } })) };
  }

  async function pay(id) {
    const l = links[id];
    l.amount_paid = Math.min(l.amount, l.amount_paid + (l.first_min_partial_amount || l.amount));
    l.status = l.amount_paid === l.amount ? 'paid' : 'partially_paid';
    await fetch(n8n + '/webhook/payment-success', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'payment_link.' + l.status, payload: { payment_link: { entity: l } } }) });
    return l;
  }
  const shell = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>
body{font:16px/1.5 system-ui,Arial;max-width:560px;margin:auto;padding:24px;color:#14151a;background:#fff}a{color:#1f3bff}.m{background:#d9fdd3;border-radius:10px;padding:10px 14px;margin:8px 0}.m small{display:block;color:#465}
button,input{font:inherit;padding:12px 16px;border-radius:10px;border:1px solid #aab}button{background:#14833f;color:#fff;border:0;font-weight:700}</style><h1>${title}</h1>${body}`;

  const server = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const url = new URL(req.url, 'http://x'), type = req.headers['content-type'] || '', host = req.headers['x-real-host'];
    const body = type.includes('json') && raw ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
    const json = b => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(b));
    const html = b => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(b);
    const go = to => res.writeHead(303, { Location: to }).end();

    if (url.pathname.endsWith('/token')) return json({ access_token: 'demo', token_type: 'Bearer', expires_in: 3600 });
    if (host === 'sheets.googleapis.com') return json(sheets(req.method, url, body));
    if (host === 'graph.facebook.com') {
      if (!body.to) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end('{"error":{"message":"missing recipient"}}'); }
      messages.push({ to: body.to, text: body.text.body, at: new Date().toTimeString().slice(0, 5) });
      return json({ messages: [{ id: 'wamid.demo' + messages.length }] });
    }
    if (host === 'api.razorpay.com') {
      if (req.method === 'GET') return links[url.pathname.split('/').pop()] ? json(links[url.pathname.split('/').pop()]) : (res.writeHead(400), res.end('{}'));
      const id = 'plink_' + Math.random().toString(36).slice(2, 12);
      return json(links[id] = { id, ...body, amount_paid: 0, status: 'created', short_url: `http://localhost:${port}/pay/${id}` });
    }
    if (url.pathname === '/state') return json({ tabs, messages, links });
    if (url.pathname.startsWith('/pay/')) {
      const l = links[url.pathname.split('/')[2]];
      if (!l) return html(shell('Unknown link', ''));
      if (req.method === 'POST') { await pay(l.id); return go(l.status === 'paid' ? l.callback_url : req.url); }
      const due = (l.first_min_partial_amount ? Math.min(l.first_min_partial_amount, l.amount - l.amount_paid) : l.amount - l.amount_paid) / 100;
      return html(shell('Demo payment', `<p>${esc(l.description)}: Rs ${l.amount / 100}, paid Rs ${l.amount_paid / 100}</p>${due ? `<form method="post"><button>Pay Rs ${due}</button></form>` : '<p>Paid in full.</p>'}<p>No real money moves here.</p>`));
    }
    if (url.pathname === '/reply') {
      await fetch(n8n + '/webhook/rating', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: body.from, type: 'text', text: { body: body.text } }] } }] }] }) });
      return go('/');
    }
    html(shell('QR ordering demo', `<p><a href="${n8n}/webhook/menu?table=7">Menu, table 7</a> · <a href="http://localhost:4000">Kitchen</a> · <a href="${n8n}/webhook/owner-dashboard?key=demo-key">Owner dashboard</a></p>
<h2>WhatsApp messages sent</h2>${messages.map(m => `<div class="m">${esc(m.text)}<small>to ${esc(m.to)} at ${m.at}</small></div>`).join('') || '<p>None yet. Place an order first.</p>'}
<h2>Reply as the guest</h2><form method="post" action="/reply"><p><input name="from" aria-label="Guest number" value="${esc(messages.findLast(m => !m.to.startsWith('9100'))?.to ?? '')}" placeholder="Guest number"></p><p><input name="text" aria-label="Reply" placeholder="5, or 2 food was cold"></p><button>Send reply</button></form>`));
  }).listen(port, () => console.log('Demo home:      http://localhost:' + port));
  return { server, tabs, messages, links, pay };
}
