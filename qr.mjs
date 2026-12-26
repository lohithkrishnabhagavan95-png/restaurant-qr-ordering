// Printable QR cards, one per table: node qr.mjs https://your-n8n/webhook/menu 20 "Saffron Room"
import { writeFileSync } from 'node:fs';
import QRCode from 'qrcode';

const [base, count, name = 'Our restaurant'] = process.argv.slice(2);
if (!URL.canParse(base ?? '') || !(count >= 1 && count <= 500)) {
  console.error('Usage: node qr.mjs <menu url> <number of tables> [restaurant name]');
  process.exit(1);
}
const safe = name.replace(/[<>&]/g, c => `&#${c.charCodeAt(0)};`);
const cards = await Promise.all(Array.from({ length: +count }, async (_, i) => {
  const url = new URL(base); url.searchParams.set('table', i + 1);
  return `<section><p>${safe}</p>${await QRCode.toString(url.href, { type: 'svg', margin: 1 })}<h2>Table ${i + 1}</h2><p>Scan for menu, order and bill</p></section>`;
}));
writeFileSync('qr-cards.html', `<!doctype html><html lang="en"><meta charset="utf-8"><title>Table QR cards</title><style>
body{font:16px system-ui,Arial;display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:12px}
section{border:1px solid #ccc;border-radius:12px;padding:16px;text-align:center;break-inside:avoid}svg{width:100%;max-width:180px}h2{margin:4px 0;font-size:26px}p{margin:4px 0}</style>${cards.join('')}</html>`);
console.log(`Wrote qr-cards.html with ${count} tables. Open it and print.`);
