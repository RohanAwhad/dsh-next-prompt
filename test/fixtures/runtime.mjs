import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { accessSync, appendFileSync, constants, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';

const worktree = resolve(import.meta.dirname, '../..');
const cli = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sandbox = '/usr/bin/sandbox-exec';
const noOutbound = '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))';
const base = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'];
const candidate = '@local/dsh-next-prompt';
const prefix = 'NP_FIXTURE ';
const writePrivate = (path, text) => writeFileSync(path, text, { flag: 'wx', mode: 0o600 });
const readJSON = path => JSON.parse(readFileSync(path, 'utf8'));

/** Validate every ancestor before creating a child; diagnostics never follow output symlinks. */
export function ensureEvidenceDirectory(value) {
  const root = realpathSync(worktree), out = resolve(root, value);
  assert.ok(out.startsWith(join(root, 'logs') + sep), 'Evidence belongs inside this checkout’s logs directory');
  let current = root;
  for (const part of out.slice(root.length + 1).split(sep)) {
    current = join(current, part);
    const entry = lstatSync(current, { throwIfNoEntry: false });
    if (entry) assert.ok(entry.isDirectory() && !entry.isSymbolicLink(), 'Evidence path must be a real directory');
    else mkdirSync(current, { mode: 0o700 });
    assert.equal(realpathSync(current), current);
  }
  return out;
}

function prerequisites() {
  assert.equal(process.platform, 'darwin', 'This fixture requires macOS sandbox-exec.');
  const fromHai = createRequire(join(worktree, '.hai/package.json'));
  const playwright = fromHai.resolve('playwright');
  assert.equal(playwright, join(worktree, '.hai/node_modules/playwright/index.js'));
  for (const [key, path] of Object.entries({ DSH_TEST_CLI: cli, DSH_TEST_CHROME: chrome, DSH_TEST_PLAYWRIGHT: playwright })) {
    assert.equal(process.env[key] ?? path, path, `${key} must name the pinned local installation`);
  }
  for (const path of [cli, chrome, sandbox]) accessSync(path, constants.X_OK);
  // Playwright's driver runs here, outside the Chrome process. Don't let debug
  // output record the token exchange or redirect a launch to a remote browser.
  for (const key of ['DEBUG', 'DEBUG_FILE', 'PWDEBUG', 'NODE_DEBUG', 'NODE_DEBUG_NATIVE', 'NODE_OPTIONS', 'NODE_USE_ENV_PROXY', 'SELENIUM_REMOTE_URL', 'SSLKEYLOGFILE']) {
    assert.ok(!process.env[key], `Unset ${key} before running this offline fixture`);
  }
  return fromHai(playwright).chromium;
}

// Process UTF-8 and line boundaries independently: a pipe chunk need not end
// at either. Never log or use a partial credential line, including at EOF.
async function lines(stream, consume) {
  let tail = '';
  for await (const part of stream.setEncoding('utf8')) {
    const batch = (tail + part).split('\n');
    tail = batch.pop();
    assert.ok(tail.length <= 1024 * 1024, 'Unterminated fixture diagnostic');
    for (const line of batch) consume(stripVTControlCharacters(line.replace(/\r$/, '')));
  }
}

/**
 * Start one disposable native DSH Web. Only the runner owns process signals;
 * pass its signal during boot and always await close() in its finally block.
 * @param {{output?:string, smoke?:boolean, manual?:boolean, signal?:AbortSignal,
 *   log?:(line:string)=>void, onRecord?:(record:object)=>void}} options
 */
export async function boot({ output = 'logs/native-selfcheck/runtime', smoke = false, manual = false, signal, log = () => {}, onRecord = () => {} } = {}) {
  signal?.throwIfAborted();
  const chromium = prerequisites();
  const out = ensureEvidenceDirectory(output);
  const logPath = join(out, `runtime-${randomUUID()}.log`);
  writePrivate(logPath, '');
  const temp = realpathSync('/tmp');
  const root = mkdtempSync(join(temp, 'dsh-next-prompt-'));
  const identity = lstatSync(root);
  const workspace = join(root, 'workspace');
  const home = join(root, 'home');
  const dshHome = join(home, '.dsh');
  const profile = join(dshHome, 'profiles/web');
  const manifestPath = join(profile, 'package.json');
  const patch = join(profile, 'offline.patch.yml');
  const env = { HOME: home, CFFIXED_USER_HOME: home, TMPDIR: join(root, 'tmp'), PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8', TZ: 'UTC' };
  const hostEnv = { ...env, DSH_HOME: dshHome, NP_FIXTURE_ROOT: root, DSH_TELEMETRY_DISABLED: '1' };

  let host, hostExit, drain, context, closing, handedOff = false, fault;
  let launchURL, token, cookie, adapterReady = false;
  const started = Promise.withResolvers();
  const redact = value => {
    let text = String(value).replace(/https?:\/\/[^\s"'<>]*[?&]token=[^\s"'<>]*/gi, '[launch URL omitted]')
      .replace(/([?&]token=)[^&\s"'<>]+/gi, '$1[redacted]')
      .replace(/(?:dsh-auth-[A-Za-z0-9_-]+=)?v[12]\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[cookie omitted]');
    for (const secret of [token, cookie]) if (secret) text = text.replaceAll(secret, '[redacted]');
    return text;
  };
  const note = value => {
    const line = redact(value);
    appendFileSync(logPath, `${new Date().toISOString()} ${line}\n`);
    log(line);
  };
  const fail = message => {
    fault ??= new Error(redact(message));
    started.reject(fault);
  };
  const assertOffline = () => {
    signal?.throwIfAborted();
    if (fault) throw fault;
  };
  function stdout(line) {
    if (line.startsWith('dsh web: ')) {
      const match = /^dsh web: (http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/\?token=([A-Za-z0-9_-]{43}))$/.exec(line);
      assert.ok(match && Number(match[2]) <= 65535 && !token, 'Unexpected DSH startup announcement (URL withheld)');
      [, launchURL, , token] = match;
      note(`host listening ${new URL(launchURL).origin} (launch URL withheld)`);
    } else if (line.startsWith(prefix)) {
      const record = JSON.parse(redact(line.slice(prefix.length)));
      assert.ok(record && typeof record === 'object' && !Array.isArray(record), 'Invalid fixture record');
      if (record.adapter === 'ready') {
        assert.equal(record.provider, 'fixture-local');
        assert.equal(record.model, 'scripted');
        adapterReady = true;
      }
      note(prefix + JSON.stringify(record));
      onRecord(record);
    } else note(`host stdout: ${line}`);
    if (launchURL && adapterReady) started.resolve();
  }
  function stopGroup(sig) {
    if (host?.pid && host.exitCode === null && host.signalCode === null) process.kill(-host.pid, sig);
  }
  const close = () => closing ??= (async () => {
    try {
      if (context?.browser()?.isConnected()) await context.browser().close();
    } finally {
      if (host) {
        stopGroup('SIGTERM');
        const force = setTimeout(() => stopGroup('SIGKILL'), 6000);
        try { await hostExit; } finally { clearTimeout(force); }
        await drain;
      }
      // Only remove the exact directory mkdtemp returned, never a supplied path.
      assert.equal(dirname(root), temp);
      assert.equal(realpathSync(root), root);
      const current = lstatSync(root);
      assert.ok(current.isDirectory() && current.dev === identity.dev && current.ino === identity.ino);
      rmSync(root, { recursive: true, maxRetries: 3 });
      note(`cleanup: browser ${context ? 'closed' : 'not acquired'}; host ${host ? 'stopped' : 'not started'}; removed ${root}`);
    }
    if (handedOff && fault) throw fault;
  })();

  try {
    for (const dir of [workspace, profile, env.TMPDIR, join(root, 'artifacts')]) mkdirSync(dir, { recursive: true, mode: 0o700 });
    const bundles = smoke ? [...base] : [...base, candidate];
    const manifest = { name: 'dsh-profile-web', private: true, type: 'module', dependencies: {}, dsh: { profile: { bundles } } };
    if (!smoke) {
      assert.equal(readJSON(join(worktree, 'package.json')).name, candidate);
      mkdirSync(join(profile, 'node_modules/@local'), { recursive: true, mode: 0o700 });
      symlinkSync(worktree, join(profile, 'node_modules', candidate), 'dir');
      manifest.dependencies[candidate] = `link:${worktree}`;
    }
    writePrivate(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    writePrivate(join(profile, 'cordis.patch.yml'), '[]\n');
    for (const file of ['adapter.mjs', 'cases.mjs', 'offline.patch.yml']) copyFileSync(join(import.meta.dirname, file), join(profile, file), constants.COPYFILE_EXCL);
    const version = execFileSync(sandbox, ['-p', noOutbound, cli, '--version'], { env: hostEnv, cwd: workspace, encoding: 'utf8', timeout: 10_000 }).trim();
    assert.equal(version, '0.2.1-rc.5');
    note(`dsh ${version}; sandboxed, offline; bundles=${bundles.join(',')}; workspace=${workspace}`);
    note(`host env allowlist: ${Object.keys(hostEnv).sort().join(', ')}; browser env allowlist: ${Object.keys(env).sort().join(', ')}`);
    host = spawn(sandbox, ['-p', noOutbound, cli, '--profile', 'web', '--patch', patch, '--no-open', '--host', '127.0.0.1', '--port', '0'], {
      cwd: workspace, env: hostEnv, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    host.on('error', error => fail(error.message));
    hostExit = new Promise(done => host.once('close', (code, sig) => {
      note(`host pid=${host.pid} exit=${code} signal=${sig}`);
      if (!closing) fail(`Fixture host exited unexpectedly: ${code ?? sig}`);
      done();
    }));
    drain = Promise.all([lines(host.stdout, stdout), lines(host.stderr, line => note(`host stderr: ${line}`))]).catch(error => fail(error.message));
    const abort = () => fail('Fixture startup interrupted');
    const deadline = setTimeout(() => fail('No valid startup URL and offline adapter readiness within 45s'), 45_000);
    signal?.addEventListener('abort', abort, { once: true });
    try { await started.promise; } finally { clearTimeout(deadline); signal?.removeEventListener('abort', abort); }
    assertOffline();
    const { origin, port } = new URL(launchURL);
    const cleanRoot = `${origin}/`;
    const launcher = join(root, 'chrome-launcher');
    const allowFixture = `${noOutbound}(allow network-outbound (remote ip "localhost:${port}"))`;
    writeFileSync(launcher, `#!/bin/sh\nset -eu\ncd "$(dirname "$0")/workspace"\nexec ${sandbox} -p '${allowFixture}' '${chrome}' "$@"\n`, { flag: 'wx', mode: 0o700 });
    context = await chromium.launchPersistentContext(join(root, 'chrome-profile'), {
      executablePath: launcher, env, headless: !manual, artifactsDir: join(root, 'artifacts'), timeout: 20_000,
      handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false, acceptDownloads: false, serviceWorkers: 'block',
      viewport: { width: 1340, height: 880 }, locale: 'en-US',
      args: ['--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-quic',
        '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    });
    assertOffline();
    const browser = context.browser();
    note(`Chrome ${browser.version()}; isolated profile; network restricted to ${origin}`);
    const blocked = (kind, url) => {
      const detail = `Blocked off-origin ${kind}: ${new URL(url).origin}`;
      note(`guard: ${detail}`);
      fail(detail);
    };
    await context.route(url => url.origin !== origin && url.protocol !== 'data:', route => {
      blocked('request', route.request().url());
      return route.abort('blockedbyclient');
    });
    await context.routeWebSocket(url => url.origin !== `ws://127.0.0.1:${port}`, socket => {
      blocked('WebSocket', socket.url());
      return socket.close({ code: 1008, reason: 'offline fixture' });
    });
    context.on('console', msg => { if (['error', 'warning', 'warn'].includes(msg.type())) note(`browser ${msg.type()}: ${msg.text()}`); });
    context.on('weberror', error => note(`page error: ${error.error().message}`));
    context.on('requestfailed', req => note(`request failed: ${req.method()} ${new URL(req.url()).pathname} ${req.failure()?.errorText}`));

    // APIRequestContext shares this browser context's cookies. No browser
    // page, referrer, history, trace or screenshot ever sees the launch URL.
    const exchange = await context.request.get(launchURL, { maxRedirects: 0, maxRetries: 0, timeout: 5000 })
      .catch(error => { throw new Error(redact(error.message)); });
    launchURL = undefined;
    assert.equal(exchange.status(), 303, 'Native root token exchange must redirect');
    assert.equal(exchange.headers().location, './');
    await exchange.dispose();
    const cookies = await context.cookies(cleanRoot);
    assert.equal(cookies.length, 1);
    assert.ok(cookies[0].httpOnly && cookies[0].name.startsWith('dsh-auth-'));
    cookie = cookies[0].value;
    const page = context.pages()[0] ?? await context.newPage();
    page.setDefaultTimeout(10_000);
    const loaded = await page.goto(cleanRoot, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    assert.equal(loaded?.status(), 200, 'Native authenticated shell did not load');
    assert.equal(new URL(page.url()).search, '');
    await page.waitForFunction(() => Boolean(window.__DSH_BOOT__), null, { timeout: 10_000 });
    note('auth: exchanged once (303); browser loaded clean root (200)');
    // Every empty rc.5 Web profile starts behind this informational notice.
    const preview = page.getByRole('dialog', { name: 'Preview Notice', exact: true });
    await preview.getByRole('button', { name: 'Continue', exact: true }).click();
    await preview.waitFor({ state: 'hidden' });
    note('dismissed the native first-use Preview Notice');
    assertOffline();

    async function release(gate) {
      assertOffline();
      assert.match(gate, /^[a-z][a-z0-9_-]{0,47}$/, 'Invalid fixture gate');
      writeFileSync(join(root, `${gate}.release`), '', { mode: 0o600 });
      note(`gate released: ${gate}`);
    }
    async function disable() {
      assertOffline();
      const probe = `${origin}/api/dsh-next-prompt/v1/result?sessionId=fixture-unload-check&turn=0&endSeq=0`;
      const status = async () => {
        const response = await context.request.get(probe, { maxRedirects: 0, timeout: 3000 });
        const value = response.status();
        await response.dispose();
        return value;
      };
      const active = readJSON(manifestPath);
      assert.deepEqual(active.dsh.profile.bundles, [...base, candidate]);
      assert.equal(await status(), 204, 'Candidate route must be present before deselection');
      active.dsh.profile.bundles = active.dsh.profile.bundles.filter(id => id !== candidate);
      writeFileSync(manifestPath, JSON.stringify(active, null, 2) + '\n');
      const until = Date.now() + 15_000;
      for (;;) {
        assertOffline();
        const code = await status();
        if (code === 404) break;
        assert.ok(code === 204 && Date.now() < until, `Candidate route did not unload on profile change: ${code}`);
        await delay(100);
      }
      note('profile: deselected candidate; authenticated lookup changed 204 -> 404');
    }
    handedOff = true;
    return { page, browser, context, origin, workspace, logPath, release, disable, close, redact, assertOffline };
  } finally {
    if (!handedOff) await close();
  }
}
