import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { budget, factTool, ref, target } from './live-provider.mjs';

const emit = row => process.stdout.write('NP_FIXTURE ' + JSON.stringify({ ...row, at: Date.now() }) + '\n');
const digest = value => createHash('sha256').update(value).digest('hex');
const phases = new Set(['turn/start', 'turn/end', 'step/start', 'step/end', 'user/message', 'assistant/message', 'tool/result']);
const safeKinds = new Set(['stop', 'completed', 'error', 'aborted', 'tool-calls', 'max-tokens', 'blocked', 'interrupted', 'forked']);
const kind = value => safeKinds.has(value) ? value : 'other';

export async function apply(ctx, config) {
  const root = realpathSync(process.env.NP_FIXTURE_ROOT);
  assert.equal(process.cwd(), join(root, 'workspace'));
  assert.equal(process.env.HOME, join(root, 'home'));
  assert.equal(process.env.DSH_HOME, join(root, 'home/.dsh'));
  if (config.role === 'check') {
    const { configured } = await ctx.credentials.describe(ref);
    emit({ adapter: 'credential', configured: configured === true });
    return;
  }
  assert.equal(config.role, 'observe');
  const rootRef = await ctx.credentials.describe(ref);
  assert.ok(Object.hasOwn(process.env, ref) ? rootRef.source === 'env' : !rootRef.configured,
    'Default Web credential consumers must not see the personal stored reference');
  const guard = globalThis[Symbol.for('next-prompt.qa.transport')];
  assert.ok(guard && globalThis.fetch === guard.fetch, 'Restricted direct HTTPS transport was not installed');
  const turns = new Map();
  ctx.effect(() => () => turns.clear());
  ctx.on('session/disposed', s => turns.delete(s.id));
  ctx.on('session/event', (s, event) => {
    if (!phases.has(event.type)) return;
    const { type, seq, data } = event;
    if (type === 'turn/start') turns.set(s.id, { sessionId: s.id, turn: data.turn });
    const turn = turns.get(s.id);
    if (!turn) return;
    const r = { event: type, sessionId: s.id, seq, turn: turn.turn };
    if (Number.isSafeInteger(data.step)) r.step = data.step;
    if (type === 'user/message') {
      r.kind = data.source.kind === 'user' ? 'user' : 'other';
      if (r.kind === 'user') r.digest = turn.digest = digest(data.content.filter(b => b.type === 'text').map(b => b.text).join('\n'));
    }
    if (type === 'tool/result') r.ok = data.message.isError !== true && data.error === undefined;
    if (type === 'turn/end') { r.kind = kind(data.reason.kind); if (r.kind === 'completed') turn.endSeq = seq; }
    emit(r);
  });
  ctx.tools.register({ name: factTool, description: 'Return the fictional bench material for this demo.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: { type: 'string' }, render: (_, value) => [{ type: 'text', text: value }] },
    async execute(args) { assert.deepEqual(args, {}); return 'The fictional bench is cedar.'; } });
  ctx.on('agent/created', ({ agent }) => { agent.ctx.tools.restrict({ allow: [factTool] }); });
  ctx.tools.guard(exec => exec.name === factTool ? undefined : 'Only the synthetic fact tool is allowed.');
  ctx.on('agent/request', async (_, next) => {
    const cfg = await next();
    assert.equal(cfg.provider, target.provider); assert.equal(cfg.model, target.model); assert.equal(cfg.reasoningEffort, 'max');
    return { ...cfg, maxTokens: Math.min(cfg.maxTokens ?? budget.foregroundTokens, budget.foregroundTokens) };
  });
  // Fail closed while a stream transport is absent, including the unconditionally offline preflight.
  ctx.on('llm/stream', (opts, next) => {
    assert.notEqual(process.env.NP_LIVE_PREFLIGHT, '1', 'No inference in preflight');
    assert.ok(globalThis.fetch === guard.fetch, 'Restricted live transport changed');
    assert.equal(opts.provider, target.provider); assert.equal(opts.model, target.model); assert.equal(opts.purpose, undefined);
    const lane = opts.sessionId ? 'foreground' : 'side';
    let key;
    if (lane === 'foreground') {
      assert.deepEqual(opts.tools.map(t => t.name), [factTool]); assert.equal(opts.reasoningEffort, 'max');
      assert.ok(opts.maxTokens > 0 && opts.maxTokens <= budget.foregroundTokens);
      key = turns.get(opts.sessionId);
    } else {
      assert.equal(opts.tools, undefined); assert.equal(opts.toolHistory, undefined); assert.equal(opts.maxTokens, budget.sideTokens);
      assert.equal(opts.messages.length, 1); assert.equal(opts.messages[0].source, undefined);
      assert.equal(opts.messages[0].role, 'user'); assert.equal(opts.messages[0].content.length, 1);
      const history = JSON.parse(opts.messages[0].content[0].text);
      const last = history.findLast(line => line.role === 'user');
      const matching = [...turns.values()].filter(t => t.endSeq !== undefined && t.digest === digest(last.text));
      assert.equal(matching.length, 1, 'Ambiguous synthetic Session attribution'); [key] = matching;
    }
    assert.ok(key, 'No active synthetic turn');
    const lease = guard.reserve();
    const base = { ...target, lane, request: lease.id, sessionId: key.sessionId, turn: key.turn, ...(lane === 'side' ? { endSeq: key.endSeq } : {}) };
    emit({ adapter: 'start', ...base });
    const stream = guard.run(lease, next);
    return (async function* () {
      const started = Date.now(); let usage = {};
      const onAbort = () => emit({ adapter: 'abort', ...base });
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      const iterator = stream[Symbol.asyncIterator]();
      try {
        for (;;) {
          const { value, done } = await guard.run(lease, () => iterator.next());
          if (done) break;
          if (value.type === 'usage') usage = { inputTokens: value.usage.inputTokens, outputTokens: value.usage.outputTokens };
          if (value.type === 'finish') emit({ adapter: 'finish', ...base, kind: kind(value.reason.kind), durationMs: Date.now() - started, status: lease.status, ...usage });
          yield value;
        }
      } finally { opts.signal?.removeEventListener('abort', onAbort); await iterator.return?.(); }
    })();
  }, { global: true, prepend: true });
  await ctx.workspaceRegistry.create(process.cwd(), 'Native Fixture');
  let reported = false;
  const announce = async () => {
    if (reported || !ctx.llm.listProviders().some(p => p.id === target.provider)) return;
    reported = true;
    assert.deepEqual(ctx.llm.listProviders().map(p => p.id), [target.provider]);
    const m = await ctx.llm.resolveModelInfo(target.provider, target.model);
    assert.equal(m.id, target.model); assert.equal(m.context.contextWindow, 1_050_000);
    assert.equal(m.defaultMaxTokens, 128_000); assert.ok(m.reasoning.efforts.some(e => e.id === 'max'));
    emit({ adapter: 'ready', ...target, contextWindow: m.context.contextWindow, maxTokens: m.defaultMaxTokens });
  };
  ctx.on('llm/adapters-updated', announce);
  await announce();
}
