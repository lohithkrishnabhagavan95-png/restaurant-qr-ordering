// Kitchen screen: shows orders POSTed by n8n. Run on the kitchen tablet's network: node kitchen-screen.mjs [port]
// ponytail: orders live in memory and there is no login. The Orders sheet is the record; keep this on the restaurant LAN.
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kitchen</title><style>
body{margin:0;padding:20px;font:18px/1.4 system-ui,"Segoe UI",Arial,sans-serif;background:#14151a;color:#fff}
h1{font-size:24px;margin:0 0 16px}
#list{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:14px;align-items:start}
article{background:#fff;color:#14151a;border-radius:14px;padding:16px}
h2{margin:0;font-size:26px;display:flex;justify-content:space-between;align-items:baseline}
h2 span{font-size:16px;font-weight:600;color:#5a5f72}article.late h2 span{color:#b3152f}
ul{list-style:none;padding:0;margin:12px 0;font-size:20px}li b{color:#1f3bff}
.note{background:#ffe3e6;color:#a3122a;font-weight:700;border-radius:8px;padding:8px 12px;margin:0 0 12px}
button{width:100%;min-height:52px;font:inherit;font-weight:700;border:0;border-radius:10px;background:#14833f;color:#fff;cursor:pointer}
</style></head><body><h1>Kitchen</h1><div id="list" aria-live="polite">Waiting for orders</div><script>
const el=(t,c,...k)=>{const e=document.createElement(t);e.className=c;e.append(...k);return e};
let last='';
async function load(){
  let orders; try{orders=await (await fetch('/orders')).json()}catch{list.textContent='Screen is offline. Check the network.';last='';return}
  const now=JSON.stringify(orders)+Math.floor(Date.now()/60000); if(now===last)return; last=now;
  list.replaceChildren(...orders.map(o=>{
    const mins=Math.floor((Date.now()-o.at)/60000),b=el('button','','Done');
    b.onclick=()=>fetch('/orders/'+encodeURIComponent(o.order_id),{method:'DELETE'}).then(load);
    return el('article',mins>=Math.max(...o.items.map(i=>i.prep_mins||15))?'late':'',el('h2','','Table '+o.table,el('span','',mins+' min')),
      el('ul','',...o.items.map(i=>el('li','',el('b','',i.qty+'× '),i.item))),o.note?el('p','note',o.note):'',b)}));
  if(!orders.length)list.textContent='Waiting for orders';
}
load();setInterval(load,3000);
</script></body></html>`;

export function kitchenScreen(port) {
  const orders = new Map();
  return createServer(async (req, res) => {
    const json = (code, body) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (req.method === 'POST' && req.url === '/orders') {
      let raw = '';
      for await (const c of req) if ((raw += c).length > 1e5) return req.destroy();
      try {
        const o = JSON.parse(raw);
        if (!o.order_id || !Array.isArray(o.items)) throw 0;
        orders.set(String(o.order_id), { ...o, at: Date.now() });
        return json(200, { ok: true });
      } catch { return json(400, { ok: false }); }
    }
    if (req.method === 'DELETE') return json(200, { ok: orders.delete(decodeURIComponent(req.url.split('/').pop())) });
    if (req.url === '/orders') return json(200, [...orders.values()]);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE);
  }).listen(port, () => console.log('Kitchen screen: http://localhost:' + port));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) kitchenScreen(Number(process.argv[2]) || 4000);
