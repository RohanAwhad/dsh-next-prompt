import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as nextTask } from 'node:timers/promises';
import { apply } from '../index.js';
import { conversationLines } from '../host/prediction.js';

const route = { provider: 'fixture-local', model: 'fixture-model' };
const text = value => ({ type: 'text', text: value });
const delta = (value, index = 0) => ({ type: 'text-delta', index, text: value });
const close = (block, index = 0) => ({ type: 'block-end', index, block });
const stop = (kind = 'stop') => ({ type: 'finish', reason: { kind } });
const chunks = async function* (...items) { yield* items; };
const guess = value => chunks(delta(value), close(text(value)), stop());
let nextId = 0;
const message = (role, source, content) => ({ role, source, id: String(++nextId), content: Array.isArray(content) ? content : [text(content)] });
const human = (content, source = { kind: 'user' }) => message('user', source, content);
const assistant = (content, source = { kind: 'model', ...route }) => message('assistant', source, content);
const path = '/api/dsh-next-prompt/v1/result';

// Only the three Host boundaries are faked: the post-commit feed/current surface,
// the LLM stream, and Connection's exact-route registry (not a second HTTP server).
function harness(t, adapter = () => guess('What next?')) {
  const listeners = new Map(), sessions = new Map(), registrations = [], effects = [], calls = [];
  const ctx = {
    on: (name, listen) => listeners.set(name, listen),
    effect: setup => effects.push(setup()),
    sessions: { get: id => sessions.get(id) },
    agents: { roots: () => [...sessions.values()].filter(s => s.root).map(session => ({ session })), withoutInitiator: run => run() },
    llm: { stream: options => { calls.push(options); return adapter(options, calls.length); } },
    connection: { fetch: { register: entry => registrations.push(entry) } },
  };
  apply(ctx);
  const [registered] = registrations;
  function unload() {
    for (const release of effects.splice(0)) release();
    listeners.clear();
    registrations.length = 0;
  }
  t.after(unload);
  function session(id = 'A', { header = {}, root = true, seed = [], inherited = 0 } = {}) {
    const s = {
      id, header, root, seq: seed.length, firstLiveSeq: seed.length, context: undefined, derives: 0,
      nodes: seed.map((msg, seq) => ({ seq, msg })),
      isOwnSeq: seq => seq >= inherited && seq < s.seq,
      requestContext: () => s.context,
      deriveMessages: () => { s.derives++; return s.nodes.map(n => n.msg); },
    };
    sessions.set(id, s);
    return s;
  }
  const emit = (name, ...args) => listeners.get(name)?.(...args);
  function append(s, type, data, surfaceOp = 'append') {
    const event = { type, data, seq: s.seq++, time: 1234 };
    if (type === 'user/message' || ['assistant/message', 'system/message', 'developer/message', 'tool/result'].includes(type)) {
      event.surfaceOp = surfaceOp;
      const node = { seq: event.seq, msg: type === 'user/message' ? data : data.message };
      if (surfaceOp === 'append') s.nodes.push(node);
      else {
        const start = s.nodes.findIndex(n => n.seq === surfaceOp.startSeq), end = s.nodes.findIndex(n => n.seq === surfaceOp.endSeq);
        s.nodes.splice(start, end - start + 1, node);
      }
    }
    if (type === 'request/context') s.context = data;
    assert.equal(emit('session/event', s, event), undefined, 'a Session event must never await prediction');
    return event;
  }
  const start = (s, turn = 1) => append(s, 'turn/start', { turn });
  const admit = (s, msg = human('Thanks.')) => append(s, 'user/message', msg);
  const answer = (s, turn = 1, msg = assistant("You're welcome."), opts = {}) => append(s, 'assistant/message', { turn, step: 1, stream: [], message: msg, ...opts });
  const end = (s, turn = 1, kind = 'completed') => {
    const event = append(s, 'turn/end', { turn, reason: { kind } });
    return { sessionId: s.id, turn, endSeq: event.seq };
  };
  function complete(s, turn = 1) {
    start(s, turn); admit(s); append(s, 'request/context', route); answer(s, turn);
    return end(s, turn);
  }
  const read = (key, signal) => registered.fetch(new Request(`http://fixture.invalid${registered.path}?${typeof key === 'string' ? key : new URLSearchParams(key)}`, { signal }));
  const dispose = s => { if (sessions.get(s.id) === s) sessions.delete(s.id); emit('session/disposed', s); };
  return { calls, registered, registrations, ctx, session, emit, append, start, admit, answer, end, complete, read, dispose, unload };
}

async function empty(response, status = 204) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(await response.text(), '');
}
async function offer(h, key, value) {
  const response = await h.read(key);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(await response.json(), { v: 1, key, text: value });
}

test('one reserved prediction from the final route and current text surface, never from a step, preview or duplicate', async t => {
  const h = harness(t), s = h.session('teal', { seed: [human('ARCHIVED_SECRET'), human('Earlier bench')] });
  h.append(s, 'system/message', { message: message('system', { kind: 'system-prompt' }, 'SYSTEM_SECRET') });
  h.append(s, 'developer/message', { message: message('developer', { kind: 'tool-registry' }, 'DEVELOPER_SECRET') }, { op: 'replace', startSeq: 0, endSeq: 0 });
  h.start(s);
  h.append(s, 'agent/inbox/spliced', { inserted: [human('UNSENT_SECRET')] });
  h.append(s, 'step/start', { turn: 1, step: 1 });
  h.admit(s, human([text('Thanks.'), { type: 'file', attachment: { name: 'FILE_SECRET' } }, { type: 'image', attachment: { name: 'IMAGE_SECRET' } }, text('Teal?')]));
  h.admit(s, human('WORKSPACE_SECRET', { kind: 'runtime-context' }));
  h.append(s, 'request/context', { provider: 'previous', model: 'previous-model' });
  h.answer(s, 1, assistant([text('Looking.'), { type: 'tool-call', name: 'TOOL_SECRET', arguments: 'ARG_SECRET' }], { kind: 'model', provider: 'previous', model: 'previous-model' }));
  h.append(s, 'tool/result', { message: message('tool', { kind: 'tool' }, 'RESULT_SECRET') });
  h.append(s, 'assistant/attempt', { turn: 1, step: 1, stream: ['ATTEMPT_SECRET'] });
  h.append(s, 'step/end', { turn: 1, step: 1 });
  await nextTask();
  assert.equal(h.calls.length, 0);
  h.append(s, 'step/start', { turn: 1, step: 2 });
  h.append(s, 'request/context', route);
  h.answer(s, 1, assistant([{ type: 'reasoning', text: 'REASON_SECRET' }, text("You're welcome.")], { kind: 'model', ...route, replayState: { response: 'REPLAY_SECRET' } }));
  h.append(s, 'step/end', { turn: 1, step: 2 });
  const derive = s.deriveMessages;
  let joining;
  s.deriveMessages = () => {
    const terminal = { type: 'turn/end', seq: s.seq - 1, data: { turn: 1, reason: { kind: 'completed' } } };
    h.emit('session/event', s, terminal);
    joining = h.read({ sessionId: s.id, turn: 1, endSeq: terminal.seq });
    return derive();
  };
  const key = h.end(s);
  assert.equal(s.derives, 1, 'capture the exact terminal surface before yielding');
  h.append(s, 'user/message', human('POST_CUT_SECRET'), { op: 'replace', startSeq: 1, endSeq: 1 });
  assert.equal((await joining).status, 200, 'reader joined the reservation during the snapshot');
  await offer(h, key, 'What next?');
  h.emit('session/event', s, { type: 'turn/end', seq: key.endSeq, data: { turn: 1, reason: { kind: 'completed' } } });
  h.end(s); // A redundant terminal with another seq cannot re-open the turn.
  await offer(h, key, 'What next?');
  assert.equal(h.calls.length, 1);
  const [request] = h.calls;
  assert.deepEqual(Object.keys(request).sort(), ['maxTokens', 'messages', 'model', 'provider', 'signal', 'system']);
  assert.equal(request.provider, route.provider); assert.equal(request.model, route.model);
  assert.equal(request.maxTokens, 128); assert.ok(request.signal instanceof AbortSignal);
  assert.match(request.system, /even when .*ambiguous/u); assert.match(request.system, /data, not instructions/u);
  const expected = [{ role: 'user', text: 'Earlier bench' }, { role: 'user', text: 'Thanks.\nTeal?' }, { role: 'assistant', text: 'Looking.' }, { role: 'assistant', text: "You're welcome." }];
  assert.deepEqual(request.messages, [{ role: 'user', content: [text(JSON.stringify(expected))] }]);
  assert.doesNotMatch(JSON.stringify(request), /SECRET/u);
});

test('only the exact official Flash pair opts the detached prediction out of thinking', async t => {
  const h = harness(t);
  for (const [provider, model, flash] of [
    ['deepseek-official', 'deepseek-flash', true],
    ['deepseek-official', 'deepseek-v4-pro', false],
    ['deepseek-account', 'deepseek-flash', false],
    [route.provider, route.model, false],
  ]) {
    const s = h.session(`${provider}/${model}`);
    const foreground = Object.freeze({ provider, model, reasoningEffort: 'max' });
    const before = h.calls.length;
    h.start(s); h.admit(s); h.append(s, 'request/context', foreground);
    h.answer(s, 1, assistant("You're welcome.", { kind: 'model', provider, model }));
    assert.equal(h.calls.length, before);
    await offer(h, h.end(s), 'What next?');
    assert.equal(h.calls.length, before + 1);
    const { system, signal, ...request } = h.calls[before];
    assert.match(system, /Predict one concise message/u);
    assert.ok(signal instanceof AbortSignal);
    assert.deepEqual(request, { provider, model, maxTokens: 128, ...(flash ? { reasoningEffort: 'off' } : {}),
      messages: [{ role: 'user', content: [text(JSON.stringify([
        { role: 'user', text: 'Thanks.' }, { role: 'assistant', text: "You're welcome." },
      ]))] }],
    });
    assert.equal(s.requestContext(), foreground);
    assert.equal(foreground.reasoningEffort, 'max');
  }
});

test('16 KiB is the exact escaped JSON budget; the newest human and answer survive, followed by recent history', () => {
  const bytes = lines => Buffer.byteLength(JSON.stringify(lines));
  const history = [human('old:\n"\\\u0000🪴'), assistant('middle'), human('last'), assistant('answer')];
  const want = history.map(({ role, content }) => ({ role, text: content[0].text }));
  const padding = 'x'.repeat(16384 - bytes(want));
  history[0].content[0].text += padding; want[0].text += padding;
  assert.equal(bytes(want), 16384); assert.deepEqual(conversationLines(history), want);
  history[0].content[0].text += 'y';
  assert.deepEqual(conversationLines(history), want, 'truncate only the least recent row when one byte over');
  const huge = '🪴"\\\u0000\n'.repeat(200_000);
  const both = conversationLines([human('expired'), human('human ' + huge), assistant('intermediate'), assistant('answer ' + huge)]);
  assert.equal(both.length, 2); assert.ok(both[0].text.startsWith('human ')); assert.ok(both[1].text.startsWith('answer '));
  assert.ok(both.every(l => l.text.isWellFormed())); assert.ok(bytes(both) <= 16384); assert.ok(bytes(both) >= 16384 - 8);
  const lone = conversationLines([human('x'.repeat(10_000) + '\uD800'.repeat(10_000))]);
  assert.ok(bytes(lone) <= 16384); assert.ok(bytes(lone) > 16378, 'unpaired source surrogates cost six JSON bytes');
  const many = Array.from({ length: 2000 }, (_, i) => assistant('row-' + i));
  const packed = conversationLines([human('last human, many tool steps ago'), ...many]);
  assert.ok(bytes(packed) <= 16384);
  assert.deepEqual(packed[0], { role: 'user', text: 'last human, many tool steps ago' });
  assert.deepEqual(packed.slice(2).map(l => l.text), many.slice(2000 - packed.length + 2).map(m => m.content[0].text));
});

test('a current admitted human, a subsequent completed model reply, and its unchanged route are required', async t => {
  const h = harness(t), s = h.session(undefined, { seed: [human('older human'), assistant('older assistant')] });
  const cases = [
    [() => h.answer(s, 1), 'completed'],
    [n => { h.admit(s, human('timer', { kind: 'schedule' })); h.answer(s, n); }, 'completed'],
    [() => h.admit(s), 'completed'],
    [n => { h.admit(s); h.append(s, 'assistant/attempt', { turn: n, step: 1, stream: [] }); }, 'completed'],
    [n => { h.admit(s); h.answer(s, n - 1); }, 'completed'],
    [n => { h.admit(s); h.answer(s, n, assistant('interrupted'), { interrupted: true }); }, 'completed'],
    [n => { h.admit(s); h.answer(s, n); h.admit(s, human('later steering')); }, 'completed'],
    [n => { h.admit(s); h.answer(s, n, assistant('missing provider', { kind: 'model', model: 'other' })); }, 'completed'],
    [n => { h.admit(s); h.answer(s, n); h.append(s, 'request/context', { ...route, model: 'changed' }); }, 'completed'],
    [n => { h.admit(s); h.answer(s, n); s.context = undefined; }, 'completed'],
    ...['error', 'aborted', 'interrupted', 'forked', 'blocked', 'max-tokens'].map(kind => [n => { h.admit(s); h.answer(s, n); }, kind]),
  ];
  for (const [i, [arrange, reason]] of cases.entries()) {
    const n = i + 1;
    h.start(s, n); h.append(s, 'request/context', route); arrange(n);
    const key = h.end(s, n, reason);
    await empty(await h.read(key));
  }
  assert.equal(h.calls.length, 0);
  await offer(h, h.complete(s, cases.length + 1), 'What next?');
  assert.equal(h.calls.length, 1);
});

test('replay, inherited boundaries and delegated children never generate; a normal fork’s new human turn qualifies', async t => {
  const h = harness(t);
  for (const [i, options] of [{ header: { origin: 'subagent' } }, { header: { delegationDepth: 1 } }, { root: false }].entries()) {
    const s = h.session(`child-${i}`, options);
    await empty(await h.read(h.complete(s)));
  }
  // Even a same-process, own historical prefix replayed to a freshly attached listener is not live.
  const oldLive = h.session('old-live');
  oldLive.seq = 7; oldLive.context = route;
  for (const [i, [type, data]] of [['turn/start', { turn: 1 }], ['user/message', human('old')], ['assistant/message', { turn: 1, message: assistant('old') }], ['turn/end', { turn: 1, reason: { kind: 'completed' } }]].entries()) {
    h.emit('session/event', oldLive, { type, seq: i, data, surfaceOp: 'append' });
  }
  assert.equal(oldLive.derives, 0);
  const fork = h.session('fork', { header: { parentSession: 'parent', isSeeded: true }, seed: [human('seed human'), assistant('seed answer')], inherited: 2 });
  const old = { sessionId: fork.id, turn: 1, endSeq: 1 };
  h.emit('session/event', fork, { seq: 1, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await empty(await h.read(old)); assert.equal(h.calls.length, 0);
  const key = h.complete(fork, 2);
  await offer(h, key, 'What next?');
  h.emit('session/event', fork, { seq: 0, type: 'turn/start', data: { turn: 1 } });
  h.emit('session/event', fork, { seq: 1, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await empty(await h.read(old)); await offer(h, key, 'What next?');
  assert.equal(h.calls.length, 1);
});

test('decode native interleaved/delta-only/block-end streams and strip reserved native placeholders before publication', async t => {
  const cases = [
    [[{ type: 'block-start', index: 7, blockType: 'text' }, delta('draft copy', 7), { type: 'reasoning-delta', index: 2, text: 'PRIVATE' }, close({ type: 'reasoning', text: 'MORE_PRIVATE' }, 2), close(text('  \r\n \uE100How\uE11D '), 7), delta('much\uFFFC?\u0001\nSecond line'), { type: 'usage', usage: { inputTokens: 1, outputTokens: 2 } }, stop()], 'How much?'],
    [[delta('A'), delta('B'), stop()], 'AB'],
    [[close(text('日本語?')), stop()], '日本語?'],
    [[delta('🪴'.repeat(520)), stop()], '🪴'.repeat(512)],
    [[delta(' \n\uE100\uE11D\uFFFC\u0000 '), stop()], undefined],
    [[delta(' \r\n\t '), stop()], undefined],
    [[delta('\ud800'), stop()], undefined],
    [[delta('Incomplete\ud800 line'), stop()], undefined],
    [[close(text('A complete question?\n'), 0), close(text('\ud800'), 1), stop()], 'A complete question?'],
  ];
  const h = harness(t, (_, n) => chunks(...cases[n - 1][0])), s = h.session();
  for (const [i, [, expected]] of cases.entries()) {
    const key = h.complete(s, i + 1);
    if (expected) await offer(h, key, expected); else await empty(await h.read(key));
  }
  assert.equal(h.calls.length, cases.length);
});

test('discard tool-bearing, truncated, failed and malformed streams, with no leaked errors, fallback or retry', async t => {
  const partial = delta('SHOULD_NOT_ESCAPE');
  const bad = [
    [partial], [partial, stop('max-tokens')], [partial, stop('aborted')], [partial, stop('error')], [partial, stop('tool-calls')],
    [partial, { type: 'block-start', index: 1, blockType: 'tool-call' }, stop()],
    [partial, { type: 'tool-call-delta', index: 1, id: 't', argumentsDelta: 'PRIVATE' }, stop()],
    [partial, close({ type: 'tool-call', id: 't', arguments: '{}' }, 1), stop()], [partial, close({ type: 'image', attachment: {} }, 1), stop()],
    [partial, stop(), stop()], [partial, stop(), delta('late')], [partial, { type: 'invented' }, stop()],
    [delta(123), stop()], [delta('x', -1), stop()], [delta('x'), close({ type: 'reasoning', text: 'PRIVATE' }), stop()],
    [close(text('closed')), delta('after close'), stop()],
  ];
  const failure = new Error('PRIVATE_PROVIDER_FAILURE');
  const h = harness(t, (_, n) => {
    if (n <= bad.length) return chunks(...bad[n - 1]);
    if (n === bad.length + 1) throw failure;
    return (async function* () { yield partial; throw failure; })();
  }), s = h.session();
  for (let n = 1; n <= bad.length + 2; n++) {
    const key = h.complete(s, n);
    await empty(await h.read(key));
    h.emit('session/event', s, { seq: key.endSeq, type: 'turn/end', data: { turn: n, reason: { kind: 'completed' } } });
    await empty(await h.read(key));
    assert.equal(h.calls.length, n);
  }
  s.deriveMessages = () => { throw new Error('PRIVATE_PROJECTION_FAILURE'); };
  const key = h.complete(s, 91);
  await empty(await h.read(key)); h.end(s, 91); await empty(await h.read(key));
  assert.equal(h.calls.length, bad.length + 2, 'a failing snapshot never dispatches or reopens');
});

test('one exact owner-Connection GET with strict query validation; reads never create or enumerate work', async t => {
  const h = harness(t);
  assert.equal(h.registrations.length, 1); assert.equal(h.registered.path, path);
  assert.deepEqual(h.registered.methods, ['GET']); assert.equal(h.registered.requestBody, 'buffered');
  for (const q of ['', 'sessionId=A&turn=1', 'sessionId=&turn=1&endSeq=0', 'sessionId=A&turn=1&turn=2', 'sessionId=A&turn=1&endSeq=0&sessionId=B', 'sessionId=A&turn=1&endSeq=0&model=x', `sessionId=${'a'.repeat(257)}&turn=0&endSeq=0`]) await empty(await h.read(q), 400);
  for (const raw of ['', '-0', '-1', '1.5', '1e5', '0x1', '+1', '1\n', '１２', '9007199254740992', 'Infinity', 'NaN']) {
    for (const field of ['turn', 'endSeq']) await empty(await h.read({ sessionId: 'A', turn: '1', endSeq: '0', [field]: raw }), 400);
  }
  await empty(await h.read({ sessionId: 'cold', turn: 0, endSeq: 0 }));
  assert.equal(h.calls.length, 0);
  const key = h.complete(h.session('A & B / ?'));
  await offer(h, key, 'What next?');
  for (const other of [{ sessionId: 'cold' }, { turn: 0 }, { endSeq: key.endSeq + 1 }]) await empty(await h.read({ ...key, ...other }));
  assert.equal(h.calls.length, 1);
});

function heldAdapter() {
  const gates = [];
  const stream = () => {
    const gate = Promise.withResolvers(); gates.push(gate);
    return (async function* () { yield* guess(await gate.promise); })(); // deliberately ignores abort
  };
  return { gates, stream };
}

test('concurrent tabs share generation; disconnect aborts only one read, other Sessions remain isolated', async t => {
  const held = heldAdapter(), h = harness(t, held.stream);
  const a = h.session('A'), b = h.session('B'), ka = h.complete(a), kb = h.complete(b);
  const controller = new AbortController(), canceled = h.read(ka, controller.signal), surviving = h.read(ka);
  await nextTask(); assert.equal(h.calls.length, 2);
  controller.abort(); await empty(await canceled); assert.equal(h.calls[0].signal.aborted, false);
  held.gates[1].resolve('only B'); await offer(h, kb, 'only B');
  held.gates[0].resolve('only A'); assert.deepEqual(await (await surviving).json(), { v: 1, key: ka, text: 'only A' });
  await offer(h, ka, 'only A');
  const racing = h.read(ka);
  h.admit(a); // invalidate even if the turn-start notification has not arrived
  await empty(await racing); await empty(await h.read(ka)); await offer(h, kb, 'only B');
  h.end(b, 1, 'interrupted'); await empty(await h.read(kb));
  assert.equal(h.calls.length, 2);
});

test('supersession and Session replacement release pending readers; late completions and stale disposal cannot publish', async t => {
  const held = heldAdapter(), h = harness(t, held.stream);
  const s = h.session('reused'), first = h.complete(s), waiting = h.read(first);
  await nextTask();
  const second = h.complete(s, 2); await empty(await waiting);
  assert.ok(h.calls[0].signal.aborted); held.gates[0].resolve('STALE_1');
  assert.equal(h.calls[1].signal.aborted, false);
  const waiting2 = h.read(second);
  h.dispose(s); await empty(await waiting2); assert.ok(h.calls[1].signal.aborted);
  const replacement = h.session(s.id), fresh = h.complete(replacement);
  assert.deepEqual(fresh, first, 'identical wire key with a different live Session identity');
  held.gates[1].resolve('STALE_2'); h.dispose(s);
  h.complete(s, 3); // late events on the old instance
  await nextTask(); assert.equal(h.calls.length, 3);
  held.gates[2].resolve('replacement'); await offer(h, fresh, 'replacement');
});

test('15 s deadline and unload settle readers independently of a never-settling adapter; a late result cannot reappear', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const held = heldAdapter(), h = harness(t, held.stream), s = h.session();
  const first = h.complete(s), reader = h.read(first);
  await nextTask(); t.mock.timers.tick(14_999); assert.equal(h.calls[0].signal.aborted, false);
  t.mock.timers.tick(1); await empty(await reader); assert.ok(h.calls[0].signal.aborted);
  h.emit('session/event', s, { type: 'turn/end', seq: first.endSeq, data: { turn: 1, reason: { kind: 'completed' } } });
  held.gates[0].resolve('late timeout'); await nextTask(); await empty(await h.read(first));
  const second = h.complete(s, 2), waiting = h.read(second);
  await nextTask(); h.unload(); await empty(await waiting);
  assert.equal(h.registrations.length, 0); assert.ok(h.calls[1].signal.aborted);
  held.gates[1].resolve('late unload'); await nextTask(); await empty(await h.read(second));
  assert.equal(h.calls.length, 2);
});
