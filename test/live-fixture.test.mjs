import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { baseURL, budget, createTransport, credentialLocation, livePatch, privateHomePolicy, ref, target } from './fixtures/live-provider.mjs';
import { boot, retainRecording, safeLiveRecord } from './fixtures/runtime.mjs';

test('offline entry points never authorize a live run; preflight cannot reserve one call', async () => {
  assert.throws(() => credentialLocation({}, '/unused'), /explicit/u);
  await assert.rejects(boot({ preflight: true }), /explicit/u);
  await assert.rejects(boot({ smoke: true, live: true }), /not smoke/u);
  const guard = createTransport(() => assert.fail('unexpected network'), true);
  assert.throws(() => guard.reserve(), /disabled/u);
});

test('only the isolated native provider owns the reference; no other route, login flow, retry, or model controls are substituted', () => {
  const input = readFileSync(new URL('./fixtures/offline.patch.yml', import.meta.url), 'utf8');
  const template = createRequire(new URL('../.hai/package.json', import.meta.url))('yaml').parse(input);
  const rows = livePatch(template, '/synthetic/.credentials.yaml');
  const inserted = rows.flatMap(r => r.insert ?? []);
  const group = inserted.find(r => r.group);
  assert.deepEqual(group.isolate, { credentials: true, authorization: true, settings: true });
  const [credentials, adapter, check] = group.config;
  assert.equal(credentials.name, '@deepseek-ai/dsh-credentials-local');
  assert.deepEqual(credentials.config, { path: '/synthetic/.credentials.yaml', watch: false });
  assert.equal(check.config.role, 'check'); assert.equal(adapter.name, '@deepseek-ai/dsh-llm-pi-ai');
  assert.deepEqual(adapter.inject, ['credentials']); assert.deepEqual(Object.keys(adapter.config.providers), [target.provider]);
  const p = adapter.config.providers[target.provider];
  assert.equal(p.api, 'openai-responses'); assert.equal(p.baseURL, baseURL); assert.equal(p.apiKeyEnv, ref);
  assert.equal(p.headers, undefined); assert.equal(p.reasoning, undefined); assert.equal(p.models.length, 1);
  assert.equal(p.models[0].id, target.model); assert.equal(p.retryPolicy.maxRetries, 0);
  assert.deepEqual(rows.find(r => r.id === 'agent-default-model').config, { ...target, reasoningEffort: 'max' });
  assert.ok(rows.find(r => r.id === 'llm-retry').disabled); assert.ok(rows.find(r => r.id === 'llm-pi-ai').disabled);
  assert.ok(!rows.some(r => r.id === 'credentials'), 'Do not replace the default browser credential source');
  assert.ok(!JSON.stringify(rows).includes('./adapter.mjs')); assert.ok(input.includes('./adapter.mjs'));
});

test('exact direct HTTPS POST, no redirect or discovery, no extra dispatcher, one send per stream, fixed total', async () => {
  const sent = [], url = baseURL + '/responses';
  const guard = createTransport(async (input, init) => { sent.push([input, init.redirect]); return new Response(null, { status: 200 }); }, false);
  const run = () => {
    const lease = guard.reserve();
    return { lease, call: (href, init = { method: 'POST' }) => guard.run(lease, () => Promise.resolve().then(() => guard.fetch(href, init))) };
  };
  await assert.rejects(guard.fetch(url, { method: 'POST' }), /unauthorized/u);
  const { lease, call } = run();
  for (const bad of [baseURL + '/models', url + '?token=x', 'http://api.enmaas.devshift.net/v1/responses',
    'https://api.enmaas.devshift.net.attacker.invalid/v1/responses', 'https://attacker.invalid/v1/responses', url + '#frag']) await assert.rejects(call(bad));
  await assert.rejects(call(url, { method: 'GET' })); await assert.rejects(call(url, { method: 'POST', dispatcher: {} }));
  await call(url, { method: 'POST', redirect: 'follow' }); await assert.rejects(call(url));
  assert.deepEqual(sent, [[url, 'error']]); assert.equal(lease.status, 200);
  const rest = Array.from({ length: budget.calls - 1 }, () => run());
  assert.throws(() => guard.reserve(), /exhausted/u);
  await Promise.all(rest.map(r => r.call(url))); assert.equal(sent.length, budget.calls);
  assert.equal(new Set(rest.map(r => r.lease.id)).size, rest.length);
});

test('Host diagnostics cannot put error bodies, headers, raw text or arbitrary routes into evidence', () => {
  const row = { adapter: 'finish', lane: 'side', ...target, request: 1, durationMs: 5, status: 200, kind: 'stop', inputTokens: 12, outputTokens: 4 };
  assert.ok(safeLiveRecord(row));
  assert.ok(safeLiveRecord({ event: 'tool/result', ok: true, turn: 2, step: 1, seq: 6 }));
  for (const bad of [{ headers: {} }, { text: 'synthetic private content' }, { replayState: {} }, { model: 'unverified' }, { request: -1 },
    { status: '200 private' }, { sessionId: '/private/path' }, { digest: 'not-a-hash' }, { kind: 'raw SDK error body' }]) assert.ok(!safeLiveRecord({ ...row, ...bad }));
});

test('OS denies writes, other stored data, and all browser reads of the source home', { skip: process.platform !== 'darwin' }, t => {
  const temp = realpathSync(tmpdir()), actualHome = mkdtempSync(join(temp, 'np-fictional-home-'));
  const identity = lstatSync(actualHome), store = join(actualHome, '.credentials.yaml'), other = join(actualHome, '.other');
  t.after(() => {
    assert.equal(dirname(realpathSync(actualHome)), temp); assert.equal(lstatSync(actualHome).ino, identity.ino);
    rmSync(actualHome, { recursive: true });
  });
  writeFileSync(store, 'fictional', { flag: 'wx', mode: 0o600 }); writeFileSync(other, 'fictional', { flag: 'wx', mode: 0o600 });
  for (const browser of [false, true]) {
    const policy = '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))' + privateHomePolicy({ actualHome, store, fromEnv: false }, browser);
    const script = `const a=require('node:assert/strict'),f=require('node:fs'); const [s,o]=process.argv.slice(1);\n${browser ? 'a.throws(()=>f.readFileSync(s), /EPERM|EACCES/);' : "a.equal(f.readFileSync(s,'utf8'),'fictional');"}\na.throws(()=>f.readFileSync(o), /EPERM|EACCES/);a.throws(()=>f.writeFileSync(s,'changed'), /EPERM|EACCES/);a.throws(()=>f.writeFileSync(s+'.lock','x'), /EPERM|EACCES/);`;
    execFileSync('/usr/bin/sandbox-exec', ['-p', policy, process.execPath, '-e', script, store, other], { env: { HOME: temp, PATH: '/usr/bin:/bin' }, timeout: 5000 });
  }
  assert.equal(readFileSync(store, 'utf8'), 'fictional');
});

test('persistent Chrome produces a playable WebM after close, without inference or network', { skip: process.platform !== 'darwin', timeout: 30_000 }, async t => {
  const temp = realpathSync(tmpdir()), root = mkdtempSync(join(temp, 'np-recording-probe-')), identity = lstatSync(root);
  t.after(() => {
    assert.equal(dirname(realpathSync(root)), temp); assert.equal(lstatSync(root).ino, identity.ino);
    rmSync(root, { recursive: true });
  });
  const dir = join(root, 'recordings'), dest = join(root, 'live.webm'), launcher = join(root, 'chrome');
  mkdirSync(dir, { mode: 0o700 });
  const policy = '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))';
  writeFileSync(launcher, `#!/bin/sh\nexec /usr/bin/sandbox-exec -p '${policy}' '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' "$@"\n`, { mode: 0o700, flag: 'wx' });
  const chromium = createRequire(new URL('../.hai/package.json', import.meta.url))('playwright').chromium;
  const context = await chromium.launchPersistentContext(join(root, 'profile'), { executablePath: launcher, headless: false,
    env: { HOME: root, CFFIXED_USER_HOME: root, TMPDIR: root, PATH: '/usr/bin:/bin' }, timeout: 12_000,
    args: ['--no-proxy-server', '--disable-background-networking', '--use-mock-keychain', '--no-first-run'],
    viewport: { width: 320, height: 240 }, recordVideo: { dir, size: { width: 320, height: 240 } } });
  const rgbPixels = (path, input) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', path, '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], { input, timeout: 5000 });
  const isRed = ([r, g, b]) => r > g + 100 && r > b + 100;
  const isBlue = ([r, g, b]) => b > g + 100 && b > r + 100;
  let source;
  try {
    const page = context.pages()[0]; assert.equal(page.url(), 'about:blank'); source = await page.video().path();
    await page.bringToFront();
    // A tiny moving marker keeps a static swatch painting. The public screencast shares the recorder's JPEG feed.
    await page.setContent('<style>i{display:block;width:4px;height:4px;background:white;animation:tick .2s linear infinite alternate}@keyframes tick{to{transform:translateX(50px)}}</style><i></i>');
    const paints = new EventEmitter();
    await page.screencast.start({ onFrame: frame => { paints.emit('paint', frame); } });
    for (const [color, matches] of [['red', isRed], ['blue', isBlue]]) {
      await page.evaluate(color => { document.documentElement.style.backgroundColor = color; }, color);
      const signal = AbortSignal.timeout(5000);
      let first, rgb, samples = 0;
      for (;;) {
        const [frame] = await once(paints, 'paint', { signal }).then(undefined, () =>
          assert.fail(`No sustained ${color} recorder frames: samples=${samples}, firstMatch=${first ?? 'none'}, lastRGB=${rgb?.join(',') ?? 'none'}`));
        rgb = rgbPixels('pipe:0', frame.data); samples++;
        if (!matches(rgb)) { first = undefined; continue; }
        first ??= frame.timestamp;
        if (frame.timestamp - first >= 80) break; // Spans distinct 40 ms encoding buckets, not just two callbacks.
      }
    }
    await page.screencast.stop();
  } finally { await context.close(); }
  retainRecording(dir, source, dest);
  assert.throws(() => retainRecording(dir, source, dest), { code: 'EEXIST' });
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'format=format_name,duration:stream=codec_name,nb_read_frames,width,height', '-of', 'json', dest], { encoding: 'utf8', timeout: 5000 }));
  const stream = probe.streams[0];
  assert.match(probe.format.format_name, /webm/u); assert.equal(stream.codec_name, 'vp8');
  assert.ok(Number(stream.nb_read_frames) > 2 && Number(probe.format.duration) > 0);
  const pixels = rgbPixels(dest);
  const swatches = Array.from({ length: pixels.length / 3 }, (_, i) => pixels.subarray(3 * i, 3 * i + 3));
  const red = swatches.findIndex(isRed), blue = swatches.findLastIndex(isBlue);
  assert.ok(red >= 0 && blue > red && blue === swatches.length - 1,
    `Both ordered paints, including the last frame, must survive teardown: red=${red}, blue=${blue}, frames=${swatches.length}, finalRGB=${swatches.at(-1)?.join(',')}`);
  t.diagnostic(`ffprobe: ${stream.codec_name}, ${stream.width}x${stream.height}, ${stream.nb_read_frames} frames, ${probe.format.duration}s; decoded red frame ${red}, final blue frame ${blue}`);
});
