import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export const route = { provider: 'enmaas-openai', model: 'gpt-6.2-astra' };
const resultPath = '/api/dsh-next-prompt/v1/result';
const digest = s => createHash('sha256').update(s, 'utf8').digest('hex');
const same = (a, b) => a.sessionId === b.sessionId && a.turn === b.turn && a.endSeq === b.endSeq;
const keyFrom = url => ({ sessionId: url.searchParams.get('sessionId'), turn: Number(url.searchParams.get('turn')), endSeq: Number(url.searchParams.get('endSeq')) });
const admitted = r => r.event === 'user/message' && r.kind === 'user';
const starts = lane => row => row.adapter === 'start' && row.lane === lane;
export const counts = rows => ({ users: rows.filter(admitted).length, turns: rows.filter(r => r.event === 'turn/start').length,
  ends: rows.filter(r => r.event === 'turn/end').length, foreground: rows.filter(starts('foreground')).length, side: rows.filter(starts('side')).length });

function checkedOffer(value, key) {
  assert.ok(value?.v === 1 && value.key && same(value.key, key), 'Authenticated offer did not match the completed boundary');
  const text = value.text;
  assert.ok(typeof text === 'string' && text.length && text.trim() === text && [...text].length <= 512 &&
    !/[\p{Cc}\p{Cs}\u2028\u2029\uE100-\uE11D\uFFFC]/u.test(text), 'Expected one nonempty, native-insertable model line');
  return text;
}

/** A–B are disposable chats. Only the observer supplies admissions/model calls; every edit, key and Send is native. */
export async function exercise(f, rows, { signal, mark, shot, note, phase }) {
  const { page } = f;
  const origin = new URL(f.origin);
  assert.ok(origin.protocol === 'http:' && origin.hostname === '127.0.0.1' && origin.port && !origin.search, 'Refusing a non-fixture target');
  assert.ok(rows.some(r => r.adapter === 'ready' && r.provider === route.provider && r.model === route.model), 'No real configured route ready');
  const editor = page.locator('[data-composer-input][contenteditable=true]:visible').first();
  const card = editor.locator('xpath=ancestor::*[@data-composer-card][1]');
  const ghost = card.locator('[data-next-prompt-ghost]'), hint = card.locator('[data-next-prompt-hint]');
  const plus = card.locator('button[aria-haspopup=listbox]:visible').first();
  const group = page.locator('[data-row-key^="workspace:"]').filter({ hasText: 'Native Fixture' }).first();
  const add = group.getByRole('button', { name: /new (session|chat|conversation)/i });
  const sid = () => editor.evaluate(e => e.closest('[data-conversation-session]').dataset.conversationSession);
  const inputText = () => editor.textContent();
  const focused = () => editor.evaluate(e => e === document.activeElement);
  const wire = [], turns = [];
  let hostFault;
  page.on('response', res => {
    const u = new URL(res.url());
    if (u.origin === origin.origin && u.pathname === resultPath) wire.push({ ...keyFrom(u), status: res.status() });
  });
  const healthy = () => { signal.throwIfAborted(); f.assertOffline(); if (hostFault) throw hostFault; };
  async function until(fn, label, ms = 12_000) {
    const deadline = Date.now() + ms;
    for (;;) {
      healthy(); const value = await fn(); if (value) return value;
      assert.ok(Date.now() < deadline, `Timed out: ${label}`); await delay(40, undefined, { signal });
    }
  }
  const draft = text => until(async () => await inputText() === text, 'exact native draft');
  const painted = locator => locator.evaluateAll(nodes => nodes.some(node => node.checkVisibility({ opacityProperty: true, visibilityProperty: true })));
  const hidden = () => until(async () => !await painted(ghost) && !await painted(hint), 'ghost and Tab hint withdrawn');
  const show = text => until(async () => await painted(ghost) && await ghost.textContent() === text, 'visible exact real suggestion');
  const showHint = () => until(async () => await painted(hint) && await hint.locator('kbd').textContent() === 'Tab' &&
    (await hint.textContent()).replace(/\s/g, '') === 'TabInsert', 'focused native Tab Insert hint');
  const stable = before => assert.deepEqual(counts(rows), before, 'Editing, navigation or replay caused an admission or model call');
  async function clear() {
    await editor.focus(); if (await inputText() !== '') { await page.keyboard.press('Meta+a'); await page.keyboard.press('Backspace'); }
    await draft('');
  }
  async function type(text, paced = false) { await editor.focus(); await page.keyboard.type(text, { delay: paced ? 40 : 0 }); }
  async function key(key) {
    // Observe a real CDP-delivered key after local and fixed-input listeners; never dispatch a DOM event.
    const watch = await page.evaluateHandle(code => ({ result: new Promise(resolve => {
      const fn = e => { if (e.code !== code) return; window.removeEventListener('keydown', fn, true); clearTimeout(timer);
        setTimeout(() => resolve({ trusted: e.isTrusted, editor: e.target.matches?.('[data-composer-input]') === true, consumed: e.defaultPrevented }), 0); };
      const timer = setTimeout(() => { window.removeEventListener('keydown', fn, true); resolve({ trusted: false }); }, 2000);
      window.addEventListener('keydown', fn, { capture: true, passive: true });
    }) }), key.split('+').at(-1));
    try { await page.keyboard.press(key); const event = await watch.evaluate(h => h.result); assert.ok(event.trusted, 'Expected trusted physical key'); return event; }
    finally { await watch.dispose(); }
  }
  async function read(k) {
    const u = new URL(resultPath, origin); u.search = new URLSearchParams(k);
    const response = await f.context.request.get(u.href, { maxRedirects: 0, maxRetries: 0, timeout: 18_000 });
    try { const status = response.status(); return { status, text: status === 200 ? checkedOffer(await response.json(), k) : null }; }
    finally { await response.dispose(); }
  }
  async function send(name, text, { edited = false, tool = false, enabled = true } = {}) {
    phase(name); healthy();
    assert.ok(turns.length < 7, 'Seven-send budget exhausted');
    const sessionId = await sid(), before = counts(rows), from = rows.length, at = Date.now();
    if (!edited) { await clear(); await type(text); }
    await draft(text); stable(before);
    await card.getByRole('button', { name: /^send(?: message)?$/i }).click();
    const user = await until(() => rows.slice(from).find(r => admitted(r) && r.sessionId === sessionId), 'native admission');
    assert.ok(user.digest === digest(text), 'A different message was admitted');
    if (edited) mark('edited-message-admitted');
    const end = await until(() => rows.slice(from).find(r => r.sessionId === sessionId && r.event === 'turn/end'), 'real foreground terminal event', 70_000);
    assert.equal(end.kind, 'completed', 'Real foreground turn did not complete');
    const key = { sessionId, turn: end.turn, endSeq: end.seq };
    const committed = rows.slice(from, rows.indexOf(end) + 1);
    assert.equal(committed.filter(admitted).length, 1);
    assert.equal(committed.filter(starts('side')).length, 0, 'Prediction started before terminal commit');
    assert.equal(committed.filter(starts('foreground')).length, tool ? 2 : 1, 'Unexpected real model step count');
    assert.equal(committed.filter(r => r.event === 'step/end').length, tool ? 2 : 1);
    assert.equal(committed.filter(r => r.event === 'tool/result').length, tool ? 1 : 0);
    if (tool) {
      assert.equal(committed.find(r => r.event === 'tool/result').ok, true, 'Actual fixture fact tool did not succeed');
      assert.ok(committed.findIndex(r => r.event === 'tool/result') < committed.findLastIndex(r => r.event === 'step/end'), 'No committed tool result between foreground steps');
    }
    const result = { name, key, foreground: tool ? 2 : 1, foregroundMs: Date.now() - at, enabled };
    turns.push(result);
    if (enabled) {
      const start = await until(() => rows.slice(from).find(starts('side')), 'actual side request');
      assert.ok(same(start, key), 'Side request was not for this committed instance');
      assert.ok(start.provider === route.provider && start.model === route.model, 'Prediction changed route');
      const finish = await until(() => rows.slice(from).find(r => r.adapter === 'finish' && r.request === start.request && r.lane === 'side'), 'real side finish', 20_000);
      assert.equal(finish.kind, 'stop', 'Actual prediction did not stop successfully');
      result.request = start.request; result.sideMs = finish.durationMs; result.postCompletionMs = finish.at - end.at;
      assert.ok(Number.isFinite(result.sideMs) && result.sideMs >= 0 && result.postCompletionMs >= 0, 'Invalid real stream timing');
    }
    assert.deepEqual(counts(rows), { users: before.users + 1, turns: before.turns + 1, ends: before.ends + 1,
      foreground: before.foreground + result.foreground, side: before.side + Number(enabled) });
    return result;
  }
  async function displayed(t) {
    await until(() => wire.some(r => same(r, t.key) && r.status === 200), 'keyed Web read');
    const result = await read(t.key); assert.equal(result.status, 200, 'Live lookup unavailable');
    await show(result.text); await draft(''); t.offerChars = [...result.text].length;
    return result.text;
  }
  async function select(id) {
    if (await group.getAttribute('aria-expanded') === 'false') await group.click();
    await page.locator(`[data-row-key=${JSON.stringify('session:' + id)}]`).click(); await until(async () => await sid() === id, 'selected previous fixture chat');
  }

  phase('setup');
  await until(async () => await editor.isVisible() || await group.isVisible(), 'synthetic workspace', 15_000);
  if (!await editor.isVisible()) { await group.hover(); await add.click(); }
  await editor.waitFor(); const a = await sid();
  stable({ users: 0, turns: 0, ends: 0, foreground: 0, side: 0 });
  const first = await send('A1 · normal', 'I have a sunny windowsill and two small pots. Suggest two easy herbs for a first indoor garden. Answer in two short sentences.');
  const guess = await displayed(first), beforeTab = counts(rows);
  await editor.focus(); await show(guess); await showHint(); mark('before-tab'); await shot('before-tab'); await delay(1300, undefined, { signal }); // visible video beat, not an assertion
  const tab = await key('Tab'); assert.ok(tab.editor && tab.consumed); await draft(guess); await hidden(); assert.ok(await focused()); stable(beforeTab);
  mark('after-tab'); await shot('after-tab'); await delay(900, undefined, { signal });
  // Only fixed, benign synthetic text is ever sent; an unpredictable suggestion could start with a slash command or reference.
  const gardenQuestion = 'Can both herbs share one planter on a $20 budget?';
  const edited = guess === gardenQuestion ? 'Which herb needs the sunnier pot?' : gardenQuestion;
  await page.keyboard.press('Meta+a'); await type(edited, true);
  await draft(edited); stable(beforeTab); mark('after-edit'); await shot('after-edit'); await delay(900, undefined, { signal });
  note('Tab accepted the exact model text; native edit changed it; admissions still 1.');
  const second = await send('A2 · edited Send', edited, { edited: true }); mark('edited-send-complete');
  const follow = await displayed(second), beforePrefix = counts(rows), chars = [...follow];
  assert.ok(chars.length >= 2, 'This actual offer cannot exercise a strict nonempty prefix');
  const prefix = chars.slice(0, Math.min(9, Math.floor(chars.length / 2))).join('');
  await type(prefix); await draft(prefix); await show(follow.slice(prefix.length)); await showHint(); stable(beforePrefix);
  assert.ok((await key('Tab')).consumed); await draft(follow); await page.keyboard.press('Meta+z'); await draft(prefix); await hidden(); stable(beforePrefix);
  note('Only explicit Send admitted the edit. Matching prefix accepted once; native Undo restored the prefix.');

  const amb = await send('A3 · ambiguous close', 'Thanks.'); const ambiguous = await displayed(amb), unchanged = counts(rows);
  await shot('ambiguous-close'); note('Unprompted follow-up after “Thanks.”: real rendered suggestion, empty draft, one side request.');
  phase('native owners');
  await plus.click(); const list = card.locator('[data-trigger-menu] [role=listbox]'); await list.waitFor(); await hidden();
  const modelOption = list.getByRole('option').filter({ hasText: /\bModel\b/i }).first(); await modelOption.hover();
  await until(async () => await modelOption.getAttribute('aria-selected') === 'true', 'native model command highlighted');
  const pick = await key('Tab'); assert.ok(pick.editor && pick.consumed);
  const search = card.locator('[data-composer-overlay] input[type=text]:visible'); await search.waitFor();
  await search.fill('no-model-matches-this-phrase'); await until(async () => !await card.locator('[data-composer-overlay] [role=option][aria-selected=true]').count(), 'open no-highlight model popup');
  await hidden(); const popupKey = await key('Tab'); assert.equal(popupKey.editor, false); await draft('');
  if (await search.isVisible()) { await search.focus(); await key('Escape'); }
  await editor.focus(); await show(ambiguous); await showHint(); await plus.focus();
  await show(ambiguous); await until(async () => !await painted(hint), 'hint withdrawn on blur');
  assert.equal((await key('Tab')).editor, false); await key('Shift+Tab'); await draft(''); stable(unchanged);
  await editor.focus(); await show(ambiguous); await key('Escape'); await hidden(); await draft('');
  const traversed = await key('Tab'); assert.ok(traversed.editor && !traversed.consumed && !await focused()); stable(unchanged);
  note('Native highlighted command and no-highlight popup owned their keys; other-focus Tab and reverse navigation left the draft alone; Escape retired the offer.');

  // Hold the delivery of ONE genuine authenticated response, not the model or its payload.
  const resume = Promise.withResolvers(); let held, inflight, disposition;
  const match = u => u.origin === origin.origin && u.pathname === resultPath && u.searchParams.get('sessionId') === a && Number(u.searchParams.get('endSeq')) > amb.key.endSeq;
  const intercept = r => {
    inflight = (async () => {
      const key = keyFrom(new URL(r.request().url()));
      const response = await r.fetch({ maxRedirects: 0, maxRetries: 0, timeout: 20_000 });
      try {
        assert.equal(response.status(), 200, 'Held read must be real and successful'); held = { key, text: checkedOffer(await response.json(), key) };
        await resume.promise;
        if (r.request().failure()) disposition = 'browser cancelled obsolete read';
        else { await r.fulfill({ response }); disposition = 'released original response'; }
      } finally { await response.dispose(); }
    })().then(undefined, e => { hostFault = e; });
    return inflight;
  };
  await page.route(match, intercept, { times: 1 });
  let newer, newest, b;
  try {
    const old = await send('A4 · held real read', 'Give me one simple way to label the two herb pots. One sentence, please.');
    await until(() => held, 'controlled delivery of the genuine response'); assert.ok(same(held.key, old.key)); await hidden(); await draft('');
    await group.hover(); await add.click(); await until(async () => await editor.isVisible() && await sid() !== a, 'second new chat'); b = await sid();
    await draft(''); await hidden();
    const other = await send('B1 · real tool turn', 'Call the fixture_fact tool exactly once to look up its fact. Then explain the fact in a single short sentence.', { tool: true });
    assert.ok(other.key.sessionId === b); await displayed(other);
    note('B completed two real foreground steps and one successful fact-tool result; no prediction before turn end and exactly one after it.');
    await select(a); newer = await send('A5 · supersession', 'What is a simple watering check for my windowsill herbs? Answer in one sentence.');
    newest = await displayed(newer); assert.equal((await read(old.key)).status, 204, 'Superseded A key is still available');
  } finally { resume.resolve(); await page.unroute(match, intercept); await inflight; }
  healthy(); await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
  await show(newest); await draft(''); note(`A stayed separate from B; superseded exact key returned 204; ${disposition}. Only HTTP delivery timing was controlled.`);
  const noCalls = counts(rows), own = newest.startsWith('My own') ? 'Different native draft.' : 'My own native draft.';
  await type(own); await draft(own); await hidden(); await clear(); await hidden(); stable(noCalls);
  phase('reload and disable');
  async function reopenA() {
    await page.reload({ waitUntil: 'domcontentloaded' }); await editor.waitFor();
    await until(async () => await sid() === a, 'reloaded existing chat A');
  }
  await reopenA(); const cached = await read(newer.key);
  assert.equal(cached.status, 200, 'A5 must still be cached before injecting a delivery failure');
  assert.ok(cached.text === newest); await show(newest); await draft(''); stable(noCalls);
  note('Mismatch preserved the draft; reopening the same chat returned 200 without inference.');

  phase('controlled client read failure; provider succeeded');
  const exact = new URL(resultPath, origin); exact.search = new URLSearchParams(newer.key);
  const isRead = req => req.method() === 'GET' && req.url() === exact.href;
  const matchA5 = url => url.href === exact.href;
  const okReads = () => wire.filter(r => same(r, newer.key) && r.status === 200).length;
  const beforeFailure = okReads(), failures = []; let attempts = 0;
  const countRead = req => { if (isRead(req)) attempts++; };
  const failed = req => { if (isRead(req)) failures.push(req.failure()?.errorText); };
  const abortOne = route => isRead(route.request()) ? route.abort('failed') : route.fallback();
  page.on('request', countRead); page.on('requestfailed', failed);
  try {
    await page.route(matchA5, abortOne, { times: 1 }); await reopenA();
    await until(() => failures.length, 'one controlled A5 browser GET failure'); await hidden();
    const ownText = 'Still editing this draft.'; await type(ownText); await draft(ownText);
    const normalTab = await key('Tab'); assert.ok(normalTab.editor && !normalTab.consumed && !await focused()); await draft(ownText);
    await clear(); await hidden(); await delay(500, undefined, { signal });
    assert.deepEqual([attempts, ...failures], [1, 'net::ERR_FAILED']); assert.equal(okReads(), beforeFailure);
    assert.ok(await sid() === a); stable(noCalls);
    await reopenA(); await show(newest); await draft('');
    assert.deepEqual([attempts, failures.length, okReads() - beforeFailure], [2, 1, 1]); assert.ok(await sid() === a); stable(noCalls);
    note('Controlled client read failure; provider succeeded. One failed A5 GET, no retry or admission while editing; one normal reopen restored the identical cached offer (200), with no model call.');
  } finally { page.off('request', countRead); page.off('requestfailed', failed); await page.unroute(matchA5, abortOne); }
  await f.disable(); await until(async () => !await page.locator('[data-next-prompt-ghost], [data-next-prompt-hint]').count(), 'actual client deselection');
  assert.equal((await read(newer.key)).status, 404); await hidden(); await editor.focus();
  const noHandler = await key('Tab'); assert.ok(noHandler.editor && !noHandler.consumed && !await focused()); stable(noCalls);
  const readsAfterUnload = wire.length;
  await send('A6 · disabled', 'Give one short sentence about making a paper garden label.', { enabled: false });
  await delay(500, undefined, { signal }); await hidden(); assert.equal(wire.length, readsAfterUnload);
  const total = counts(rows); assert.deepEqual(total, { users: 7, turns: 7, ends: 7, foreground: 8, side: 6 });
  note('Real bundle deselected: 404, normal Tab, one foreground send, no new result read or side call.');
  return { total, turns: turns.map(({ key, ...facts }) => ({ ...facts, chat: key.sessionId === a ? 'A' : 'B', turn: key.turn, endSeq: key.endSeq })),
    ambiguous, controlled: disposition, reloadStatus: cached.status };
}
