// Run after building web and app in release mode. The HTTPS proxy and all credentials live only in this test.
import { chromium } from 'playwright';
import { makeRepo } from './e2e/repo.ts';
import { createServer } from 'node:https';
import { request, createServer as http } from 'node:http';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

const path = file => new URL('../' + file, import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), 'forge-phone-'));
const listen = async server => {
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
  return server.address().port;
};
const unused = async () => {
  const server = http();
  const port = await listen(server);
  server.close();
  return port;
};
const local = await unused(), phone = await unused();
const url = 'http://127.0.0.1:' + local;
const host = 'forge.example.ts.net:8443';
const password = randomBytes(18).toString('hex');
mkdirSync(join(tmp, 'home/app'), { recursive: true });
writeFileSync(join(tmp, 'home/app/settings.json'), JSON.stringify({ model: 'fake:phone-reply', notify: false }));
const app = spawn(path('app/target/release/forge-app'), ['--port', String(local), '--test-phone-port', String(phone)], {
  cwd: tmp, env: { ...process.env, FORGE_HOME: tmp + '/home', FORGE_TEST_RUNTIME: '1', FORGE_TEST_GITHUB: tmp + '/git', FORGE_TEST_GH: path('test/e2e/fake-gh.mjs') },
  stdio: ['ignore', 'ignore', 'inherit'],
});
let browser, proxy;
try {
  const api = async (route, method = 'GET', body) => {
    const res = await fetch(url + '/api/' + route, { method, headers: { 'x-forge': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(res.status, 200, route + ' returned ' + res.status);
    return res.json();
  };
  for (let n = 0; n < 60; n++) {
    if (await fetch(url + '/api/health').then(r => r.ok, () => false)) break;
    assert.equal(app.exitCode, null);
    await wait(200);
  }
  const duplicate = spawnSync(path('app/target/release/forge-app'), ['--port', String(await unused())], {
    cwd: tmp, timeout: 5000, encoding: 'utf8', env: { ...process.env, FORGE_HOME: tmp + '/home', FORGE_TEST_RUNTIME: '1' },
  });
  assert.match(duplicate.stderr, /separate FORGE_HOME/);
  await api('remote', 'PUT', { password });
  assert.equal((await api('remote/setup', 'POST')).url, 'https://' + host);
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-keyout','key','-out','cert','-days','1','-subj','/CN=localhost'], { cwd: tmp, stdio: 'ignore' });
  proxy = createServer({ key: readFileSync(tmp + '/key'), cert: readFileSync(tmp + '/cert') }, (req, res) => {
    const headers = { ...req.headers, host, 'tailscale-user-login': 'test-device' };
    if (headers.origin === origin) headers.origin = 'https://' + host;
    const upstream = request({ hostname: '127.0.0.1', port: phone, path: req.url, method: req.method, headers }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on('error', () => res.destroy());
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
  const origin = 'https://127.0.0.1:' + await listen(proxy);
  browser = await chromium.launch({ channel: 'chromium', args: ['--ignore-certificate-errors'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
  const evidence = path('docs/designs/forge-company-c5/evidence/');
  mkdirSync(evidence, { recursive: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  const field = page.getByLabel('Password');
  await field.waitFor();
  assert.equal(await page.evaluate(() => fetch('/api/repos').then(r => r.status)), 401);
  await page.screenshot({ path: evidence + 'sign-in.png' });
  await field.fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const home = page.getByRole('heading', { name: 'Headquarters' });
  await home.waitFor();
  await page.reload();
  await home.waitFor();
  const devices = (await api('remote')).devices;
  assert.equal(devices.length, 1);
  assert.equal(devices[0].label, 'test-device');
  const file = await fetch(url + '/api/uploads?name=note.txt', { method: 'POST', headers: { 'x-forge': '1' }, body: 'private note' });
  assert.equal(file.status, 200);
  const note = '/api/uploads/' + (await file.json()).id + '/note.txt';
  const check = await page.evaluate(async note => {
    const response = await fetch(note);
    const paths = (await Promise.all((await caches.keys()).map(async name => (await (await caches.open(name)).keys()).map(r => new URL(r.url).pathname)))).flat();
    return [!!navigator.serviceWorker.controller, await response.text(), response.headers.get('cache-control'), paths.includes('/manifest.webmanifest'), paths.some(p => p.startsWith('/assets/')), paths.some(p => p.startsWith('/api/'))];
  }, note);
  assert.deepEqual(check, [true, 'private note', 'no-store', true, true, false]);
  console.log('Login, reload, worker control, private media and cache boundaries passed.');
  // Exercise enrollment and encryption against a local subscription. No push service is contacted.
  await page.context().grantPermissions(['notifications'], { origin });
  await page.evaluate(async () => {
    const key = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const encoded = data => btoa(String.fromCharCode(...new Uint8Array(data))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    const p256dh = encoded(await crypto.subtle.exportKey('raw', key.publicKey));
    const auth = encoded(crypto.getRandomValues(new Uint8Array(16)));
    let current = null;
    PushManager.prototype.getSubscription = async () => current;
    PushManager.prototype.subscribe = async options => {
      if (!options.userVisibleOnly || options.applicationServerKey.byteLength !== 65) throw new Error('Expected a VAPID key');
      return current = {
        toJSON: () => ({ endpoint: 'https://web.push.apple.com/test', keys: { p256dh, auth } }),
        unsubscribe: async () => (current = null, true),
      };
    };
    location.hash = '#/settings';
  });
  const enable = page.getByRole('button', { name: 'Enable alerts' });
  await enable.click({ timeout: 15000 });
  const off = page.getByRole('button', { name: 'Turn off alerts' });
  await off.waitFor({ timeout: 15000 });
  assert.equal((await api('remote')).devices[0].alerts, true);
  const cdp = await page.context().newCDPSession(page);
  const registration = new Promise(resolve => cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
    const entry = registrations.find(r => r.scopeURL === origin + '/' && !r.isDeleted);
    if (entry) resolve(entry.registrationId);
  }));
  await cdp.send('ServiceWorker.enable');
  const registrationId = await Promise.race([registration, wait(5000).then(() => null)]);
  assert.ok(registrationId, 'Missing service worker registration');
  await cdp.send('ServiceWorker.deliverPushMessage', {
    origin, registrationId, data: JSON.stringify({ title: 'Forge needs you', link: '#/inbox' }),
  });
  const notice = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    for (let retry = 0; retry < 50; retry++) {
      const [note] = await registration.getNotifications();
      if (note) {
        note.close();
        return [note.title, note.body, note.data];
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return null;
  });
  assert.deepEqual(notice, ['Forge needs you', '', '#/inbox']);
  console.log('A synthetic push produced only the generic title and inbox destination.');
  await off.click();
  await enable.waitFor();
  assert.equal((await api('remote')).devices[0].alerts, false);
  console.log('The alerts UI enrolled and removed a simulated encrypted push subscription.');
  const project = await api('repos', 'POST', { path: makeRepo('Checkout', {}, tmp) });
  const team = 'repos/' + project.id + '/team';
  await api(team, 'POST', {
    brief: 'Pick the checkout provider before implementing payments.', start: true,
    models: { lead: 'fake:lead-phone', worker: 'fake:worker-ok', reviewer: '', verifier: 'fake:verifier-pass' },
  });
  await page.goto(origin + '/#/inbox');
  const stripe = page.getByRole('button', { name: 'Stripe', exact: true });
  await stripe.waitFor({ timeout: 60000 });
  let release;
  const upload = new Promise(resolve => { release = resolve; });
  await page.route('**/api/uploads?*', async route => {
    await upload;
    await route.continue();
  });
  const sending = page.waitForRequest(req => req.url().includes('/api/uploads?'));
  await page.locator('input[type=file]').first().setInputFiles({ name: 'brief.txt', mimeType: 'text/plain', buffer: Buffer.from('checkout') });
  await sending;
  assert.ok(await stripe.isDisabled());
  release();
  await stripe.click();
  await stripe.waitFor({ state: 'detached' });
  const { decisions } = (await api(team)).team;
  assert.equal(decisions[0].answer, 'Stripe');
  assert.equal(decisions[0].thread.at(-1).files[0].name, 'brief.txt');
  console.log('A pending upload blocked answer buttons until the attachment was saved.');
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, userAgent: 'ForgeMobile/1', serviceWorkers: 'block' });
  assert.equal((await mobile.goto(origin)).headers()['x-forge-client'], '1');
  await mobile.getByLabel('Password').fill(password);
  await mobile.getByRole('button', { name: 'Sign in' }).click();
  await mobile.getByRole('heading', { name: 'Headquarters' }).waitFor();
  await mobile.goto(origin + '/#/chat');
  const image = readFileSync(path('web/public/icon-192.png'));
  await mobile.locator('input[type=file]').first().setInputFiles([
    { name: 'checkout.txt', mimeType: 'text/plain', buffer: Buffer.from('Private mobile brief') },
    { name: 'layout.png', mimeType: 'image/png', buffer: image },
  ]);
  const prompt = 'Prepare the checkout brief for review';
  await mobile.getByPlaceholder('Ask about any project, or drop an idea').fill(prompt);
  await mobile.getByRole('button', { name: 'Send', exact: true }).click();
  const reply = mobile.getByText('The checkout brief is ready to review.').first();
  await reply.waitFor({ timeout: 60000 });
  await mobile.reload();
  await reply.waitFor();
  const id = mobile.url().split('/').at(-1);
  const thread = await api('chats/' + id);
  assert.equal(thread.messages.filter(m => m.text === prompt).length, 1);
  const attached = thread.messages.find(m => m.text === prompt).files;
  assert.equal(attached.length, 2);
  const text = mobile.getByTitle('checkout.txt');
  const fileLink = await text.getAttribute('href');
  await text.click();
  await mobile.getByRole('dialog').getByText('Private mobile brief').waitFor();
  await mobile.keyboard.press('Escape');
  await mobile.getByTitle('layout.png').click();
  await mobile.getByRole('dialog').getByRole('img').waitFor();
  await mobile.waitForFunction(() => document.querySelector('img[alt="layout.png"]')?.naturalWidth === 192);
  await mobile.keyboard.press('Escape');
  const run = { id: 'mobile-verify', kind: 'verify', branch: 'main', at: new Date().toISOString(), ok: true, passed: 1, failed: 0,
    results: [{ id: 'checkout', viewport: 'phone', ok: true, ms: 500, video: 'video.webm', problems: [], pageErrors: [], consoleErrors: [], failedRequests: [] }] };
  const dir = join(project.root, '.forge/evidence/mobile-verify/checkout--phone');
  mkdirSync(dir, {recursive: true});
  mkdirSync(join(project.root, '.forge/runs'), {recursive: true});
  writeFileSync(join(project.root, '.forge/runs/runs.jsonl'), JSON.stringify(run) + '\n');
  writeFileSync(join(dir, 'screenshot.png'), image);
  writeFileSync(join(dir, 'video.webm'), readFileSync(path('docs/designs/forge-opencode/evidence/chat.webm')));
  await mobile.goto(origin + '/#/r/' + project.id + '/runs/mobile-verify');
  await mobile.getByRole('button', { name: 'Watch video' }).click();
  await mobile.locator('video[src^="blob:"]').waitFor();
  await mobile.waitForFunction(() => document.querySelector('video')?.readyState >= 2);
  await mobile.keyboard.press('Escape');
  console.log('Signed-in mobile previews loaded a text note, image and evidence video.');
  const latest = (await api('remote')).devices.at(-1);
  await api('devices/' + latest.id, 'DELETE');
  await mobile.getByLabel('Password').waitFor();
  assert.equal(await mobile.evaluate(path => fetch(path).then(r => r.status), fileLink), 401);
  await mobile.close();
  console.log('Mobile without service workers delivered one prompt and restored the reply after reload. Device revocation forced sign-in.');
  const owner = await browser.newPage();
  await owner.goto(url + '/#/settings');
  const verify = owner.getByRole('button', { name: 'Verify Tailscale' });
  await verify.click();
  const link = owner.getByText('https://' + host, { exact: true });
  await link.waitFor();
  await owner.route('**/api/remote/setup', route => route.fulfill({ status: 400, json: { error: 'Port already occupied' } }));
  await verify.click();
  await owner.getByText('Port already occupied').waitFor();
  assert.equal(await link.count(), 0);
  assert.equal(await owner.getByText('Private link ready').count(), 0);
  console.log('A failed recheck hides the saved link. A duplicate engine was refused.');
  await owner.getByRole('button', { name: 'Remove device' }).click();
  await owner.getByText('Device removed.').waitFor();
  await field.waitFor();
  assert.equal(await page.evaluate(note => fetch(note).then(r => r.status), note), 401);
  assert.deepEqual(errors, []);
  console.log('Device removal, forced sign-in and denial of media passed.');

  const pair = owner.getByRole('button', { name: 'Pair device' });
  const qr = owner.getByRole('img', { name: 'Pairing QR code' });
  await pair.click();
  await qr.waitFor();
  const cancelled = owner.waitForResponse(r => r.url().includes('/api/remote/pair/') && r.request().method() === 'DELETE');
  await owner.keyboard.press('Escape');
  assert.ok((await cancelled).ok());
  assert.equal((await api('remote')).pairingId, null);

  await pair.click();
  await qr.waitFor();
  await owner.reload();
  for (let i = 0; i < 30 && (await api('remote')).pairingId; i++) await wait(100);
  assert.equal((await api('remote')).pairingId, null);
  const invitation = owner.waitForResponse(r => r.url().endsWith('/api/remote/pair'));
  await pair.click();
  const response = await invitation;
  assert.equal(response.headers()['cache-control'], 'no-store');
  const { url: pairing, id: pairingId } = await response.json();
  const qrImage = (await qr.screenshot()).toString('base64');
  const scan = await browser.newPage({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
  await scan.route('https://setup.invalid/**', route => route.fulfill({
    contentType: 'text/html', body: readFileSync(path('web/dist/mobile.html')),
  }));
  await scan.route('https://' + host + '/**', route => route.fulfill({
    contentType: 'text/html', body: '<script>location.replace(' + JSON.stringify(origin + '/') + ' + location.hash)</script>',
  }));
  await scan.addInitScript(data => {
    if (location.hostname !== 'setup.invalid') return;
    navigator.mediaDevices.getUserMedia = async () => {
      const frame = new Image();
      frame.src = 'data:image/png;base64,' + data;
      await frame.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 512;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      const stream = canvas.captureStream(10);
      setInterval(() => ctx.drawImage(frame, 0, 0, 512, 512), 100);
      return stream;
    };
  }, qrImage);
  const requests = [];
  scan.on('request', request => requests.push(request.url()));
  await scan.goto('https://setup.invalid/');
  await scan.getByRole('button', { name: 'Scan QR code' }).click();
  const signedIn = scan.getByRole('heading', { name: 'Headquarters' });
  await signedIn.waitFor();
  await owner.getByText(/Paired test-device/).waitFor();
  assert.ok(!scan.url().includes('pair=') && requests.every(url => !url.includes('pair=')));
  const [paired] = (await api('remote')).devices;
  assert.equal(paired.pairingId, pairingId);
  await scan.reload();
  await signedIn.waitFor();
  const replay = scan.waitForResponse(r => r.url().endsWith('/api/login'));
  await scan.evaluate(hash => { location.hash = hash }, new URL(pairing).hash);
  assert.equal((await replay).status(), 401);
  await scan.getByText(/Pairing failed/).waitFor();
  await scan.getByRole('button', { name: 'Continue with existing sign-in' }).click();
  await signedIn.waitFor();
  await scan.reload();
  await signedIn.waitFor();
  assert.equal((await api('remote')).devices.length, 1);
  await api('devices/' + paired.id, 'DELETE');
  await scan.reload();
  await scan.getByLabel('Password').waitFor();
  console.log('QR cancellation, camera decoding, pairing, persistence, replay refusal and revocation passed.');
} finally {
  await browser?.close();
  proxy?.closeAllConnections();
  proxy?.close();
  app.kill();
  if (app.exitCode === null && !app.signalCode) await new Promise(resolve => app.once('exit', resolve));
  rmSync(tmp, { recursive: true, force: true });
}
