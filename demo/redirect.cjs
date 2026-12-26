// Loaded into n8n with NODE_OPTIONS. Sends calls for Google, WhatsApp and Razorpay to the local mock,
// so the demo runs the real workflow with its real nodes and no accounts.
const http = require('node:http'), https = require('node:https');
const HOSTS = ['sheets.googleapis.com', 'www.googleapis.com', 'oauth2.googleapis.com', 'graph.facebook.com', 'api.razorpay.com'];
const real = https.request;
https.request = function (...args) {
  const o = typeof args[0] === 'string' || args[0] instanceof URL ? { ...require('node:url').urlToHttpOptions(new URL(args[0])), ...(typeof args[1] === 'object' ? args[1] : {}) } : args[0];
  const host = String(o.hostname || o.host || '').split(':')[0];
  if (!HOSTS.includes(host)) return real.apply(this, args);
  const { agent, agents, ...rest } = o;
  return http.request({ ...rest, protocol: 'http:', hostname: '127.0.0.1', host: '127.0.0.1', port: process.env.MOCK_PORT, agent: false,
    headers: { ...o.headers, 'x-real-host': host } }, args.find(a => typeof a === 'function'));
};
https.get = (...args) => { const r = https.request(...args); r.end(); return r; };
