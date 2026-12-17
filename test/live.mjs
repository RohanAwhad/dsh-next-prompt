import assert from 'node:assert/strict';
import { appendFileSync, closeSync, mkdtempSync, openSync, readSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { boot, ensureEvidenceDirectory } from './fixtures/runtime.mjs';
import { counts, exercise, route } from './fixtures/live-scenarios.mjs';

const usage = 'DSH_NEXT_PROMPT_LIVE=1 node test/live.mjs --verify [--output <directory under worktree logs/>]';
const { values } = parseArgs({ options: { verify: { type: 'boolean' }, output: { type: 'string' }, help: { type: 'boolean' } } });
const wallMs = 420_000, expectedStreams = 14;
const sensitive = /(?:https?:\/\/|[?&]token=|\b(?:bearer|authorization|api[_-]?key)\b|\bsk-[\w-]+|\bdsh-auth-|\bv[12]\.[\w-]{12,}\.|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\/Users\/|\/home\/)[^\s/]+|session-[a-f\d-]{24,})/i;
const recordFields = ['event', 'adapter', 'lane', 'request', 'turn', 'step', 'seq', 'endSeq', 'kind', 'ok', 'status', 'durationMs', 'inputTokens', 'outputTokens'];
const safeRecord = row => Object.fromEntries(recordFields.filter(k => row[k] !== undefined).map(k => [k, row[k]]));

function checkVideo(path) {
  const fd = openSync(path, 'r'), magic = Buffer.alloc(4);
  try { assert.equal(readSync(fd, magic, 0, 4, 0), 4); } finally { closeSync(fd); }
  assert.equal(magic.toString('hex'), '1a45dfa3', 'Expected finalized Playwright WebM');
  return statSync(path).size;
}

async function run() {
  // Both gates must be satisfied before creating a directory, opening the fixture, or resolving credentials.
  if (values.help) { console.log(usage); return; }
  if (!values.verify || process.env.DSH_NEXT_PROMPT_LIVE !== '1') { console.error(`Live QA not started. Opt in explicitly: ${usage}`); process.exitCode = 2; return; }
  const parent = ensureEvidenceDirectory(values.output ?? 'logs/live-qa'), out = mkdtempSync(join(parent, 'run-'));
  const output = relative(resolve(import.meta.dirname, '..'), out);
  const started = Date.now(), controller = new AbortController(), { signal } = controller;
  const abort = () => controller.abort(new Error('Live QA interrupted'));
  const deadline = setTimeout(() => controller.abort(new Error('Live QA wall deadline exceeded')), wallMs);
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP']; for (const s of signals) process.once(s, abort);
  const interrupted = Promise.withResolvers();
  const onAbort = () => interrupted.resolve(); signal.addEventListener('abort', onAbort, { once: true });
  const marks = [], rows = [], checks = [], screenshots = [];
  let f, running, stage = 'boot', videoBytes = 0;
  function line(text) {
    appendFileSync(join(out, 'steps.log'), `${Date.now() - started}ms ${text}\n`, { mode: 0o600 });
    console.log(text);
  }
  const note = s => { checks.push(s); line(`OK ${s}`); };
  const mark = name => { assert.ok(Number.isFinite(f.videoStartedAt), 'No recorder timeline'); marks.push({ name, videoMs: Math.max(0, Date.now() - f.videoStartedAt) }); };
  function safeText(text, max = 200) {
    if (!text || sensitive.test(text) || f && f.redact(text) !== text) return '[withheld]';
    return text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').trim().slice(0, max);
  }
  async function shot(name) {
    const url = new URL(f.page.url()); assert.ok(url.origin === f.origin && !url.search, 'Refusing to capture an unclean page');
    const body = await f.page.locator('body').innerText();
    assert.ok(!sensitive.test(body) && f.redact(body) === body, 'Refusing to capture sensitive visible text');
    const file = `${name}.png`; await f.page.screenshot({ path: join(out, file), fullPage: true, animations: 'disabled',
      mask: [f.page.locator('input[type=password], input[autocomplete~="one-time-code"]')] }); screenshots.push(file);
  }
  const phase = name => { stage = name; line(`BEGIN ${name}`); };
  async function execute() {
    line(`Live native QA · ${route.provider}/${route.model} · 7 human sends, planned 14 real streams, hard cap 24, deadline 420s`);
    f = await boot({ live: true, manual: true, recordVideo: true, output: out, signal, onRecord: r => rows.push(r) });
    assert.ok(f.videoPath === join(out, 'live.webm') && Number.isFinite(f.videoStartedAt), 'Recording unavailable; will not spend on unrecorded tests');
    signal.throwIfAborted();
    running = exercise(f, rows, { signal, mark, shot, note, phase });
    return Promise.race([running, interrupted.promise.then(() => signal.throwIfAborted())]);
  }
  // Boot owns cleanup until it returns the fixture. Never race away from a partially acquired child.
  const outcome = await execute().then(value => ({ value }), error => ({ error }));
  const stopped = await Promise.resolve().then(() => f?.close()).then(() => true, error => { outcome.error ??= error; return false; });
  if (running) await running.then(() => {}, error => { outcome.error ??= error; });
  clearTimeout(deadline); for (const s of signals) process.off(s, abort); signal.removeEventListener('abort', onAbort);
  if (signal.aborted) outcome.error ??= signal.reason;
  const totals = counts(rows), model = rows.filter(r => ['start', 'finish', 'abort'].includes(r.adapter)).map(safeRecord);
  if (!outcome.error) await Promise.resolve().then(() => {
    assert.equal(totals.foreground + totals.side, expectedStreams);
    const finishes = model.filter(r => r.adapter === 'finish');
    assert.equal(finishes.length, expectedStreams); assert.ok(finishes.every(r => r.status >= 200 && r.status < 300), 'Not every stream observed a successful real HTTP status');
    videoBytes = checkVideo(f.videoPath);
  }).then(undefined, error => { outcome.error = error; });
  const v = outcome.value;
  const stamp = name => marks.find(m => m.name === name)?.videoMs;
  const from = stamp('before-tab'), to = stamp('edited-message-admitted');
  const summary = { mode: 'live native browser, synthetic conversations', result: outcome.error ? 'FAIL' : 'PASS', route,
    budget: { maxStreams: 24, plannedStreams: expectedStreams, wallMs }, durationMs: Date.now() - started,
    totals, checks, screenshots, turns: v?.turns ?? [], model, ambiguity: v && { user: 'Thanks.', actualOffer: safeText(v.ambiguous, 512),
      observed: 'Rendered exact current response and Tab hint with an empty native draft. Usefulness is a human judgment.' },
    controlled: v?.controlled, reloadStatus: v?.reloadStatus, cleanedUp: stopped && Boolean(f),
    recording: { file: f?.videoPath ? basename(f.videoPath) : null, bytes: videoBytes || null, marks,
      recommendedClip: Number.isFinite(from) && Number.isFinite(to) ? { startMs: Math.max(0, from - 500), endMs: to + 1500 } : null },
    ...(outcome.error ? { failure: { stage, reason: safeText(String(outcome.error.message).split('\n')[0]), lastRecords: rows.slice(-12).map(safeRecord) } } : {}) };
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  if (outcome.error) { line(`FAIL ${stage}: ${summary.failure.reason}`); process.exitCode = 1; }
  else { line(`PASS live native: ${totals.users} exact admissions; ${totals.foreground} foreground streams + ${totals.side} predictions; ${screenshots.length} screenshots and finalized WebM.`); }
  line(`Evidence: ${output}/summary.json`);
}

await run();
