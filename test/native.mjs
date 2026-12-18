import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { boot, ensureEvidenceDirectory } from './fixtures/runtime.mjs';

const { values } = parseArgs({ options: {
  verify: { type: 'boolean' }, manual: { type: 'boolean' }, smoke: { type: 'boolean' },
  exercise: { type: 'boolean' }, output: { type: 'string' },
} });
const modes = ['verify', 'manual', 'smoke'].filter(name => values[name]);
assert.ok(modes.length === 1 && (!values.exercise || values.manual),
  'Use --verify, --manual [--exercise], or --smoke; optionally --output <directory under logs/>');
const [mode] = modes;
const parent = ensureEvidenceDirectory(values.output ?? process.env.DSH_TEST_OUTPUT ?? 'logs/native-selfcheck');
const output = mkdtempSync(join(parent, `${mode}-`));
const controller = new AbortController();
const { signal } = controller;
const stop = () => controller.abort(new Error('Native fixture interrupted'));
const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
for (const name of signals) process.once(name, stop);
let fixture;
const scrub = text => fixture ? fixture.redact(text) : String(text)
  .replace(/https?:\/\/[^\s]*[?&]token=[^\s]+/gi, '[launch URL omitted]')
  .replace(/(?:dsh-auth-[\w-]+=)?v[12]\.[\w-]+\.[\w-]+/g, '[cookie omitted]');
const log = (line, detail) => {
  const clean = scrub(detail === undefined ? String(line) : `${line} ${JSON.stringify(detail)}`);
  appendFileSync(join(output, 'steps.log'), `${new Date().toISOString()} ${clean}\n`, { mode: 0o600 });
  console.log(clean);
};

async function main() {
  const records = [];
  const automated = mode === 'verify' || values.exercise;
  const deadline = mode === 'manual' && !automated ? undefined : setTimeout(() => controller.abort(new Error('Native fixture exceeded its time budget')), 300_000);
  const closed = Promise.withResolvers();
  const closeOnSignal = () => closed.resolve();
  signal.addEventListener('abort', closeOnSignal, { once: true });
  let terminal;
  try {
    log(`Evidence: ${output}`);
    fixture = await boot({ output, smoke: mode === 'smoke', manual: mode === 'manual', signal, onRecord: row => records.push(row) });
    const { scenarios } = await import('./fixtures/scenarios.mjs');
    let frame = 0;
    const shot = async label => {
      const file = `${String(++frame).padStart(2, '0')}-${mode}-${label.replace(/[^a-zA-Z0-9_-]/g, '-')}.png`;
      const page = fixture.page, address = new URL(page.url());
      assert.ok(address.origin === fixture.origin && !address.searchParams.has('token'), 'Refusing to capture an unclean fixture page');
      const visibleText = await page.locator('body').innerText({ timeout: 3000 });
      assert.ok(fixture.redact(visibleText) === visibleText, 'Refusing to capture a credential in visible text');
      const sensitiveFields = page.locator('input[type=password], input[autocomplete~="current-password"], input[autocomplete~="new-password"], input[autocomplete~="one-time-code"]');
      await page.screenshot({ path: join(output, file), fullPage: true, animations: 'disabled', caret: 'initial', mask: [sensitiveFields] });
      log('Screenshot', { file });
    };
    const driver = scenarios(fixture, records, log, shot);
    // Keep the real UC-006 unload last, after Flash restores the scripted session.
    const ids = ['UC-001', 'UC-002', 'UC-003', 'UC-004', 'UC-005', 'UC-007', 'UC-008', 'UC-009', 'UC-010', 'UC-011', 'UC-012', 'UC-006'];
    const exercise = async () => { for (const id of ids) await driver.run(id); fixture.assertOffline(); };
    const diagnose = async error => {
      await Promise.allSettled([driver.snapshot().then(s => log('State at failure', s)), shot('failure')]);
      throw error;
    };
    await driver.ready().then(undefined, diagnose);
    if (automated) {
      await Promise.race([exercise().then(undefined, diagnose), closed.promise]);
      signal.throwIfAborted();
      log('All native scenarios completed.');
    } else if (mode === 'manual') {
      log(`Use the open, authenticated fixture browser at ${fixture.origin}. Controls: all, run UC-001…UC-012, release <gate>, disable, quit (or Ctrl-C).`);
      terminal = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
      const commands = async () => {
        for await (const line of terminal) {
          const [cmd, arg] = line.trim().split(/\s+/);
          if (cmd === 'quit') return;
          if (cmd === 'all') await exercise().then(undefined, diagnose);
          else if (cmd === 'run' && ids.includes(arg)) await driver.run(arg).then(undefined, diagnose);
          else if (cmd === 'release' && arg) await fixture.release(arg);
          else if (cmd === 'disable') await fixture.disable();
          else log('Controls: all, run UC-001…UC-012, release <gate>, disable, quit.');
        }
      };
      await Promise.race([commands(), closed.promise]);
    } else {
      await driver.smoke().then(undefined, diagnose);
      fixture.assertOffline();
      log('Native offline smoke: authenticated shell and deterministic foreground reply verified.');
    }
  } finally {
    terminal?.close();
    clearTimeout(deadline);
    signal.removeEventListener('abort', closeOnSignal);
    try { await fixture?.close(); } finally { for (const name of signals) process.off(name, stop); }
  }
}

await main().then(undefined, error => {
  log(`Native run failed: ${error?.stack ?? error}`);
  process.exitCode = 1;
});
