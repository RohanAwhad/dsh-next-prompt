import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const artifact = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
function client(globals = {}) {
  let plugin;
  runInNewContext(artifact, { AbortController, URL, URLSearchParams, NodeFilter: { SHOW_TEXT: 4 }, ...globals,
    window: { __ModuleLoader__: { load: m => { plugin = m.factory(name => { assert.equal(name, 'react'); return {}; }); } } } });
  return plugin.testing;
}
function store(initial) {
  const listeners = new Set();
  let value = initial;
  return { getSnapshot: () => value, listeners,
    subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
    set(next) { value = next; for (const f of [...listeners]) f(); },
  };
}
const sessionId = 's & ? / 🐳';
const key = (seq, turn = 2) => ({ sessionId, turn, endSeq: seq });
const event = (type, seq, data = {}) => ({ type: 'event', event: { type, seq, data: type === 'user/message' ? { role: 'user', ...data } : data,
  ...(type === 'user/message' ? { surfaceOp: 'append' } : {}) } });
const end = (seq, reason = 'completed', turn = 2) => event('turn/end', seq, { turn, reason: { kind: reason } });
const wrap = (rev, kind, entries) => ({ revision: rev, entries, change: { kind, entries } });
const payload = (key, text = 'What would the teal bench cost?') => ({ v: 1, key, text });
const flush = () => new Promise(resolve => setImmediate(resolve));
const sessionState = () => ({ openState: 'open', removed: false, running: false, pendingSubmissions: [] });
const draftState = draft => ({ draft, draftRev: 4, attachmentIds: [], occurrences: [], queue: [], phase: 'plain' });

function reader(entries) {
  const generation = store({ id: 1 }), session = store(sessionState()), eventSource = store(wrap(1, 'replace', entries));
  const binding = { sessionId, session, eventSource };
  let current = binding;
  const reads = [];
  const feed = client().offerFeed(binding, generation, () => binding === current, (key, signal) =>
    new Promise((resolve, reject) => reads.push({ key, signal, resolve, reject })));
  return { feed, reads, session, eventSource, generation, replaceBinding: () => { current = { ...binding }; } };
}

test('same-origin read respects the mount prefix and encodes the exact key; no redirect, polling, or body', async () => {
  let url, options, calls = 0, status = 200;
  const offer = payload(key(11));
  const { readExisting, validOffer } = client({ document: { baseURI: 'http://fixture.local/tenant/' },
    fetch: async (u, o) => { calls++; url = u; options = o; return { status, json: () => offer }; } });
  const signal = new AbortController().signal;
  assert.equal(await readExisting(key(11), signal), offer);
  assert.equal(url.origin + url.pathname, 'http://fixture.local/tenant/api/dsh-next-prompt/v1/result');
  assert.deepEqual([...url.searchParams], [['sessionId', sessionId], ['turn', '2'], ['endSeq', '11']]);
  assert.deepEqual({ ...options }, { method: 'GET', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal });
  assert.equal(validOffer(offer, key(11)), true);
  for (status of [204, 400, 401, 403, 500]) assert.equal(await readExisting(key(11), signal), undefined);
  assert.equal(calls, 6);
});

test('validate the full offer key and exact native-insertable single-line text, counting code points', () => {
  const { validOffer } = client(), k = key(11), ok = payload(k, '🪴'.repeat(512));
  assert.equal(validOffer(ok, k), true);
  assert.equal(validOffer(payload(k, '<b>plain text</b>'), k), true);
  for (const bad of [null, { ...ok, v: 2 }, { ...ok, key: { ...k, sessionId: 'B' } }, { ...ok, key: key(10) },
    { ...ok, key: key(11, 3) }, { ...ok, key: null }, {}, ...['', '  ', ' padded ', '\n', 'x\ny', 'a\x7fb', '\uFFFC',
      'a\uFFFCb', '\uE100\uE11D', 'a\uE10Db', '\uD800', '🪴'.repeat(513)].map(text => payload(k, text))]) {
    assert.equal(validOffer(bad, k), false);
  }
});

test('borrow only the latest completed cursor: coalesce readers, skip tokens, prepends and settled/duplicate events', async () => {
  const r = reader([end(2), event('user/message', 3), event('turn/start', 4), end(10), event('step/note', 11)]);
  let changes = 0;
  const offA = r.feed.subscribe(() => changes++), offB = r.feed.subscribe(() => changes++);
  assert.deepEqual({ ...r.reads[0].key }, key(10));
  assert.equal(r.reads.length, 1);
  offA(); assert.equal(r.reads[0].signal.aborted, false);
  r.reads[0].resolve(payload(key(10))); await flush();
  assert.equal(changes, 1);
  const offer = r.feed.current();
  assert.equal(offer.text, 'What would the teal bench cost?');
  const changesToIgnore = [ ['append', [{ type: 'transient', event: { type: 'assistant/live-chunk', seq: 11 } }]],
    ['settle-assistant', []], ['prepend', [end(1)]], ['append', [end(8)]], ['append', [end(10)]],
    ['append', [{ type: 'event', event: { type: 'user/message', seq: 12, surfaceOp: 'replace', data: { role: 'user' } } }]] ];
  let revision = 1;
  for (const [kind, entries] of changesToIgnore) {
    r.eventSource.set({ revision: ++revision, change: { kind, entries }, get entries() { assert.fail('re-materialized history for a delta'); } });
  }
  assert.equal(r.feed.current(), offer); assert.equal(r.reads.length, 1);
  r.feed.dismiss(offer); assert.equal(r.feed.current(), undefined);
  offB();
  assert.equal(r.eventSource.listeners.size + r.session.listeners.size + r.generation.listeners.size, 0);
  r.eventSource.set(wrap(++revision, 'replace', [end(10)]));
  const off = r.feed.subscribe(() => {});
  assert.equal(r.reads.length, 1, 'dismissal survives a remount of the same binding'); off();
});

test('new user/start/failed end and an older replacement can never resurrect a retired result', async () => {
  const r = reader([end(10), event('user/message', 11)]);
  const off = r.feed.subscribe(() => {});
  assert.equal(r.reads.length, 0, 'mount after input does not backfill an older completed reply');
  for (const [i, boundary] of [end(12), event('turn/start', 13), end(15), end(16, 'aborted')].entries()) {
    r.eventSource.set(wrap(i + 2, 'append', [boundary]));
  }
  assert.equal(r.reads.length, 2);
  for (const read of r.reads) { assert.equal(read.signal.aborted, true); read.resolve(payload(read.key)); }
  await flush(); assert.equal(r.feed.current(), undefined);
  r.eventSource.set(wrap(6, 'replace', [end(10)]));
  assert.equal(r.reads.length, 2);
  r.eventSource.set(wrap(11, 'append', [end(17)])); // revision gap takes the complete window
  assert.equal(r.reads.length, 3);
  r.reads[2].resolve(payload(key(16))); await flush();
  assert.equal(r.feed.current(), undefined); off();
});

test('disconnect, same-id binding replacement, failed read and final release fence late promises', async () => {
  const r = reader([end(9)]), off = r.feed.subscribe(() => {});
  r.generation.set(undefined); assert.equal(r.reads[0].signal.aborted, true);
  r.generation.set({ id: 2 });
  r.reads[0].resolve(payload(key(9), 'obsolete'));
  r.reads[1].reject(new Error('offline')); await flush();
  assert.equal(r.feed.current(), undefined); assert.equal(r.reads.length, 2);
  r.eventSource.set(wrap(2, 'append', [end(12)]));
  r.replaceBinding(); r.reads[2].resolve(payload(key(12))); await flush();
  assert.equal(r.feed.current(), undefined);
  r.session.set(sessionState()); assert.equal(r.reads[2].signal.aborted, true);
  off(); assert.equal(r.eventSource.listeners.size, 0);
  const s = reader([end(22)]), close = s.feed.subscribe(() => {});
  close(); assert.equal(s.reads[0].signal.aborted, true);
  s.reads[0].resolve(payload(key(22))); await flush(); assert.equal(s.feed.current(), undefined);
});

// These stubs model the public subscriptions, scoped DOM reads and post-local keyboard event.
// They exercise the registered transaction, not a substitute for the physical-browser gate.
function composer() {
  const candidate = payload(key(8), '/unlisted follow-up'), value = store(candidate);
  const feed = { subscribe: value.subscribe, current: value.getSnapshot, dismiss: expected => { if (expected === value.getSnapshot()) value.set(undefined); } };
  const input = store(draftState('/unlisted')), session = store(sessionState()), status = store(new Map());
  const menu = store({ open: false }), popup = store({ open: false });
  const rect = (left, top, width, height) => ({ left, right: left + width, top, bottom: top + height, width, height });
  const occurrence = { dataset: { conversationSession: sessionId }, contains: () => true };
  const regs = new Map(), observerCount = { live: 0 };
  const events = { addEventListener(k, f) { regs.set(k, f); }, removeEventListener(k, f) { assert.equal(regs.get(k), f); regs.delete(k); } };
  const room = { hidden: true, style: {} };
  const scroll = { ...events, getBoundingClientRect: () => rect(2, 6, 160, 25) };
  const placeholder = { rect: rect(10, 9, 125, 17) };
  const card = { closest: () => occurrence, querySelector(s) { return { '[data-composer-input]': editor, '[data-composer-placeholder]': placeholder,
    '[data-input-scroll]': scroll, '[data-next-prompt-room]': room }[s]; }, querySelectorAll: () => [{ getBoundingClientRect: () => rect(2, 50, 24, 24) }] };
  const anchor = { closest: () => card, firstElementChild: { getBoundingClientRect: () => rect(10, 21, 120, 44) }, getBoundingClientRect: () => rect(2, 5, 160, 0) };
  const text = { parentElement: {}, get length() { return editor.textContent.length; } };
  const selection = { isCollapsed: true, rangeCount: 1, anchorNode: text, anchorOffset: 9 };
  const doc = { ...events, getSelection: () => selection, createTreeWalker: () => ({ lastChild: () => text }),
    createRange() { let element, offset;
      return { selectNodeContents(el) { element = el; }, setEnd(_, n) { offset = n; }, toString() { return editor.textContent.slice(0, offset); },
        setStart() {}, collapse() {}, getBoundingClientRect: () => element?.rect ?? rect(79, 10, 0, 18) }; }, };
  const editor = { ...events, ownerDocument: doc, isConnected: true, isContentEditable: true, visible: true, composing: false,
    textContent: '/unlisted', checkVisibility() { return this.visible; }, contains: node => node === text,
    hasAttribute: () => editor.composing, getBoundingClientRect: () => rect(2, 6, 160, 25),
    closest(s) { return s === '[data-composer-card]' ? card : s === '[data-conversation-session]' ? occurrence : null; } };
  doc.activeElement = editor;
  const observer = class { constructor() { observerCount.live++; } observe() {} disconnect() { observerCount.live--; } };
  const api = client({ ResizeObserver: observer, MutationObserver: observer,
    getComputedStyle: () => ({ paddingTop: '2px', paddingLeft: '8px', paddingRight: '6px', direction: 'ltr', lineHeight: '24px', fontSize: '14px', rowGap: '12px' }) });
  const binding = { sessionId, session, ctx: { get: () => ({ input: { for: () => ({ state: input }) } }) } };
  let current = binding, handler, span, insertOK = true, accepts = 0, consumes = 0;
  const ctx = { sessions: { binding: () => current }, get: name => name === 'commandUi' ? { popupFor: () => ({ state: popup }) } : { sessionOf: () => ({ menu }) },
    uiSession: { sessionStatus: status }, shortcuts: { observeFixedInput: f => { handler = f; return () => { handler = undefined; }; } } };
  const painted = { current: null };
  const insertions = [];
  const actions = { captureInsertion: () => span ?? { start: input.getSnapshot().draft.length, end: input.getSnapshot().draft.length, draftRev: input.getSnapshot().draftRev },
    insertText(suffix, at) { accepts++; insertions.push([suffix, at]); return insertOK; }, submit: () => assert.fail('submitted'), setDraft: () => assert.fail('replaced draft') };
  const close = api.observeComposer({ ctx, binding, actions, feed, anchor, painted, update: view => { painted.current = view; } });
  const press = (key = 'Tab', flags = {}, context = {}) => handler?.({ type: 'keydown', gesture: { code: key, ...flags },
    context: { target: editor, modal: null, region: 'editable', ...context }, consume() { consumes++; } });
  const type = draft => { editor.textContent = draft; selection.anchorOffset = draft.length; input.set({ ...input.getSnapshot(), draft, draftRev: input.getSnapshot().draftRev + 1 }); };
  return { api, anchor, editor, room, input, session, status, menu, popup, value, painted, selection, text, doc, press, type, close,
    regs, observerCount, insertions, counts: () => [accepts, consumes], fail: b => { insertOK = !b; }, span: s => { span = s; }, replaceBinding: () => { current = { ...binding }; } };
}

test('matching prefix inserts just the visible suffix with a fresh native span, once; never sends', () => {
  const c = composer(); assert.equal(c.painted.current.suffix, ' follow-up');
  c.press(); c.press();
  assert.deepEqual(c.insertions, [[' follow-up', { start: 9, end: 9, draftRev: 4 }]]);
  assert.deepEqual(c.counts(), [1, 1]); assert.equal(c.painted.current, null);
  c.type('/unlisted'); assert.equal(c.painted.current, null); c.close();
});

test('declined transaction, stale revision, wrong capture or actual non-end selection cannot consume Tab', () => {
  const c = composer();
  c.span({ start: 9, end: 9, draftRev: 3 }); c.press();
  c.span({ start: 0, end: 9, draftRev: 4 }); c.press();
  c.span({ start: 0, end: 0, draftRev: 4 }); c.press(); c.span(null);
  c.selection.anchorOffset = 3; c.press(); c.selection.anchorOffset = 9;
  c.selection.isCollapsed = false; c.press(); c.selection.isCollapsed = true;
  c.selection.anchorNode = {}; c.press(); c.selection.anchorNode = c.text;
  const old = c.painted.current;
  c.type('/unlisted '); c.painted.current = old; c.press();
  assert.deepEqual(c.counts(), [0, 0]);
  c.type('/unlisted'); c.fail(true); c.press(); assert.deepEqual(c.counts(), [1, 0]);
  assert.equal(c.painted.current.suffix, ' follow-up'); c.fail(false); c.press();
  assert.deepEqual(c.counts(), [2, 1]); c.close();
});

test('an open menu with no highlight, popup, pending interaction, submission, chips, attachment or lock suspends, not dismisses', () => {
  const c = composer(), original = c.value.getSnapshot();
  for (const [s, gated] of [[c.menu, { open: true, highlighted: null }], [c.popup, { open: true }],
    [c.status, new Map([[sessionId, { pendingInteraction: { type: 'question' } }]])],
    [c.session, { ...sessionState(), pendingSubmissions: [{}] }], [c.session, { ...sessionState(), running: true }],
    [c.input, { ...draftState('/unlisted'), phase: 'submitting' }], [c.input, { ...draftState('/unlisted'), occurrences: [{}] }],
    [c.input, { ...draftState('/unlisted'), queue: [{ id: 'newer' }] }], [c.input, { ...draftState('/unlisted'), attachmentIds: ['attachment'] }]]) {
    const before = s.getSnapshot(); s.set(gated); assert.equal(c.painted.current, null); c.press();
    assert.equal(c.value.getSnapshot(), original); s.set(before); assert.equal(c.painted.current.suffix, ' follow-up');
  }
  assert.deepEqual(c.counts(), [0, 0]); c.close();
});

test('prior consumption, modifiers, repeat, IME, different focused control or replaced binding leave navigation alone', () => {
  const c = composer();
  for (const flag of ['defaultPrevented', 'meta', 'control', 'shift', 'alt', 'repeat', 'composing']) c.press('Tab', { [flag]: true });
  c.press('Enter'); c.press('Tab', {}, { region: 'terminal' }); c.press('Tab', {}, { modal: 'settings' });
  c.press('Tab', {}, { target: {} }); c.doc.activeElement = {}; c.press(); c.doc.activeElement = c.editor;
  for (const [k, bad] of [['isConnected', false], ['isContentEditable', false], ['visible', false], ['composing', true]]) {
    const prior = c.editor[k]; c.editor[k] = bad; c.press(); c.editor[k] = prior;
  }
  c.replaceBinding(); c.press(); assert.deepEqual(c.counts(), [0, 0]); c.close();
  assert.equal(c.regs.size, 0); assert.equal(c.observerCount.live, 0);
  assert.equal(c.input.listeners.size + c.menu.listeners.size + c.popup.listeners.size + c.session.listeners.size + c.value.listeners.size + c.status.listeners.size, 0);
  c.press(); assert.deepEqual(c.counts(), [0, 0]);
});

test('Escape respects focus, mismatch retires even if undone, and an equal draft shows nothing', () => {
  const c = composer(); c.doc.activeElement = {}; c.press('Escape'); assert.ok(c.value.getSnapshot());
  c.doc.activeElement = c.editor; c.press('Escape'); c.press(); assert.deepEqual(c.counts(), [0, 0]); assert.equal(c.value.getSnapshot(), undefined); c.close();
  const d = composer(); d.type('unrelated draft'); assert.equal(d.value.getSnapshot(), undefined);
  d.type(''); d.press(); assert.deepEqual(d.counts(), [0, 0]); d.close();
  const e = composer(); e.type('/unlisted follow-up'); assert.equal(e.painted.current, null); e.press(); assert.deepEqual(e.counts(), [0, 0]); e.close();
});

test('overlay starts at the measured native end; wrapping uses the full line width and cleared toolbar space', () => {
  const c = composer(), layout = c.painted.current.layout;
  assert.equal(layout.left, 8); assert.equal(layout.top, 2); assert.equal(layout.textIndent, 69);
  assert.equal(layout.width, 146, 'indent affects only the first line');
  c.type(''); const empty = c.painted.current.layout;
  assert.ok(empty.top + 5 > 26, 'full guess sits below the actual visible placeholder'); assert.equal(empty.textIndent, 0);
  c.api.reserveRoom(c.anchor); assert.equal(c.room.hidden, false); assert.ok(parseInt(c.room.style.height) > 22);
  c.anchor.firstElementChild = null; c.api.reserveRoom(c.anchor); assert.equal(c.room.hidden, true);
  c.close();
});
