// Runs the real workflow in a throwaway n8n with local mocks. No accounts needed: node demo/start.mjs
import { spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mock } from './mock.mjs';
import { kitchenScreen } from '../kitchen-screen.mjs';

const N8N = 'http://localhost:5678', MOCK = 4100, WIN = process.platform === 'win32';

// Installs n8n once into .n8n/ (or set N8N_JS to an existing node_modules/n8n/bin/n8n).
// Install scripts stay off because n8n's Kafka driver needs a C++ compiler; only sqlite3 needs its script.
function installN8n() {
  if (process.env.N8N_JS) return process.env.N8N_JS;
  const home = fileURLToPath(new URL('../.n8n', import.meta.url)), done = join(home, 'installed');
  if (!existsSync(done)) {
    console.log('Installing n8n. This happens once and takes several minutes.');
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, 'package.json'), '{ "private": true, "allowScripts": { "sqlite3": true } }');
    for (const cmd of ['npm install n8n@2.50.20 --ignore-scripts --no-audit --no-fund --loglevel=error', 'npm rebuild sqlite3 --loglevel=error'])
      if (spawnSync(cmd, { cwd: home, shell: true, stdio: 'inherit' }).status) throw new Error('Failed: ' + cmd);
    writeFileSync(done, '');
  }
  return join(home, 'node_modules', 'n8n', 'bin', 'n8n');
}

export async function start({ wait = 10, cron } = {}) {
  const bin = installN8n();
  const dir = mkdtempSync(join(tmpdir(), 'qr-demo-'));
  mkdirSync(join(dir, '.n8n'));
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const creds = [
    { id: 'demoSheets', name: 'Google Sheets', type: 'googleApi', data: { email: 'demo@example.com', privateKey } },
    { id: 'demoWhatsApp', name: 'WhatsApp Cloud API', type: 'httpHeaderAuth', data: { name: 'Authorization', value: 'Bearer demo' } },
    { id: 'demoRazorpay', name: 'Razorpay', type: 'httpBasicAuth', data: { user: 'demo', password: 'demo' } },
  ];
  const wf = JSON.parse(readFileSync(new URL('../workflow/restaurant-qr-ordering.json', import.meta.url), 'utf8'));
  wf.id = 'qrDemo'; wf.active = false;
  for (const n of wf.nodes) {
    for (const c of Object.values(n.credentials ?? {})) c.id = creds.find(x => x.name === c.name).id;
    if (n.name === 'Wait 20 min') n.parameters = { amount: wait, unit: 'seconds' }; // the only change made for the demo
    if (cron && n.name === 'Every Night 11 PM') n.parameters.rule.interval[0].expression = cron;
  }
  writeFileSync(join(dir, 'creds.json'), JSON.stringify(creds));
  writeFileSync(join(dir, 'wf.json'), JSON.stringify(wf));

  const env = { ...process.env,
    N8N_USER_FOLDER: dir, N8N_PORT: '5678', N8N_LISTEN_ADDRESS: '127.0.0.1', N8N_DIAGNOSTICS_ENABLED: 'false', N8N_VERSION_NOTIFICATIONS_ENABLED: 'false', N8N_TEMPLATES_ENABLED: 'false',
    N8N_BLOCK_ENV_ACCESS_IN_NODE: 'false', NODE_OPTIONS: `--require "${fileURLToPath(new URL('redirect.cjs', import.meta.url)).replaceAll('\\', '/')}"`, MOCK_PORT: String(MOCK),
    SHEET_ID: 'demo-sheet', WA_PHONE_ID: 'demo-phone', STAFF_PHONE: '910000000001', OWNER_PHONE: '910000000002', KDS_URL: 'http://localhost:4000',
    MENU_URL: N8N + '/webhook/menu', GOOGLE_REVIEW_URL: 'https://g.page/r/demo/review', DASH_KEY: 'demo-key', WA_VERIFY_TOKEN: 'demo-verify', RESTAURANT_NAME: 'Saffron Room' };
  const n8n = (...args) => spawn(process.execPath, [bin, ...args], { env, cwd: dir, detached: !WIN });
  const run = (...args) => new Promise((ok, no) => {
    const p = n8n(...args); let out = '';
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
    p.on('exit', c => c ? no(new Error(`n8n ${args[0]} failed\n${out.slice(-2000)}`)) : ok());
  });

  const services = mock(MOCK, N8N), kitchen = kitchenScreen(4000);
  console.log('Setting up n8n');
  await run('import:credentials', '--input=creds.json');
  await run('import:workflow', '--input=wf.json');
  await run('publish:workflow', '--id=qrDemo');
  const main = n8n('start'); let log = '';
  main.stdout.on('data', d => log += d); main.stderr.on('data', d => log += d);
  // n8n starts helper processes, so stop the whole process tree.
  const stop = () => {
    if (WIN) spawnSync('taskkill', ['/pid', main.pid, '/T', '/F']);
    else try { process.kill(-main.pid); } catch {}
    services.server.close(); kitchen.close();
  };
  for (let i = 0; ; i++) {
    if (await fetch(N8N + '/webhook/menu?table=1').then(r => r.ok, () => false)) break;
    if (i > 180 || main.exitCode !== null) { stop(); throw new Error('n8n did not start\n' + log.slice(-3000)); }
    await new Promise(r => setTimeout(r, 500));
  }
  return { N8N, ...services, kitchen, stop, log: () => log };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { stop } = await start();
  console.log(`Menu, table 7:  ${N8N}/webhook/menu?table=7\nDashboard:      ${N8N}/webhook/owner-dashboard?key=demo-key\nPress Ctrl+C to stop.`);
  process.on('SIGINT', () => { stop(); process.exit(); });
}
