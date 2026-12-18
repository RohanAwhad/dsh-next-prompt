import assert from 'node:assert/strict';
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { LlmAdapter } from '@deepseek-ai/dsh-llm';
import { cases, flashCases, flashRoute, route } from './cases.mjs';
import { installFlash } from './flash-messages.mjs';

const record = row => process.stdout.write('NP_FIXTURE ' + JSON.stringify(row) + '\n');
const text = m => m?.content?.filter(b => b.type === 'text').map(b => b.text).join('\n') ?? '';
const lookup = s => Object.keys(cases).find(k => cases[k][0] === s);
const samples = new Set(Object.entries(cases).filter(([key]) => !flashCases.includes(key)).flatMap(([, sample]) => sample).filter(Boolean));
const relevant = new Set(['turn/start', 'step/start', 'user/message', 'assistant/message', 'tool/result', 'step/end', 'turn/end']);
export const inject = ['llm', 'workspaceRegistry'];

export async function apply(ctx) {
  const root = realpathSync(process.env.NP_FIXTURE_ROOT);
  assert.equal(process.cwd(), join(root, 'workspace'));
  assert.equal(process.env.HOME, join(root, 'home'));
  assert.equal(process.env.DSH_HOME, join(root, 'home/.dsh'));
  const turns = new Map(), active = new Map(), flashTurns = new Map();
  const routes = () => assert.deepEqual(ctx.llm.listProviders().map(p => p.id).sort(), [flashRoute.provider, route.provider], 'only the two local fixture routes may be active');
  const flash = installFlash({ root, turns: flashTurns, record, routes });
  let live = true, next = 0;
  ctx.effect(() => () => { flash.restore(); live = false; turns.clear(); active.clear(); flashTurns.clear(); });
  ctx.on('session/disposed', s => {
    turns.delete(s.id); active.delete(s.id);
    for (const [example, t] of flashTurns) if (t.sessionId === s.id) flashTurns.delete(example);
  });
  ctx.on('session/event', (session, e) => {
    if (!relevant.has(e.type)) return;
    const d = e.data, id = session.id;
    if (e.type === 'turn/start') { turns.set(id, d.turn); active.delete(id); }
    const r = { event: e.type, sessionId: id, seq: e.seq, turn: d.turn ?? turns.get(id), step: d.step };
    if (e.type === 'user/message') {
      r.kind = d.source?.kind === 'user' ? 'user' : 'other';
      const value = text(d);
      if (r.kind === 'user') active.set(id, lookup(value) ?? 'other');
      if (samples.has(value)) r.text = value;
    }
    if (e.type === 'assistant/message' && samples.has(text(d.message))) r.text = text(d.message);
    if (e.type === 'turn/end') r.kind = d.reason.kind;
    r.example = active.get(id);
    if (flashCases.includes(r.example)) {
      if (e.type === 'user/message' && r.kind === 'user') flashTurns.set(r.example, { sessionId: id, turn: r.turn });
      if (e.type === 'assistant/message') {
        const source = d.message?.source;
        r.flashRoute = source?.provider === flashRoute.provider && source?.model === flashRoute.model;
      }
      if (e.type === 'turn/end' && r.kind === 'completed') {
        const t = flashTurns.get(r.example);
        if (t?.sessionId === id && t.turn === r.turn) t.endSeq = e.seq;
      }
    }
    record(r);
  });

  class Scripted extends LlmAdapter {
    providerInfo() { return { id: route.provider, name: 'Offline fixture' }; }
    async listModels() { return [{ provider: route.provider, id: route.model, name: 'Scripted fixture', inputModalities: ['text'] }]; }
    async resolveModel(p, m) {
      assert.equal(p, route.provider); assert.equal(m, route.model);
      return { ...(await this.listModels())[0], context: { contextWindow: 65536 } };
    }
    async *stream(opts) {
      routes(); assert.equal(opts.provider, route.provider); assert.equal(opts.model, route.model);
      const m = opts.messages.at(-1);
      const side = opts.messages.length === 1 && m?.role === 'user' && !m.id && !m.source;
      let key, lastHuman = -1;
      if (side) {
        const history = JSON.parse(text(m)); assert(Array.isArray(history));
        key = lookup(history.findLast(row => row.role === 'user')?.text);
      } else {
        lastHuman = opts.messages.findLastIndex(row => row.role === 'user' && row.source?.kind === 'user');
        key = lookup(text(opts.messages[lastHuman]));
      }
      const example = key ?? 'other', lane = side ? 'side' : 'foreground', request = ++next;
      const base = { lane, example, request, ...(!side && opts.sessionId ? { sessionId: opts.sessionId } : {}) };
      const mark = (adapter, other = {}) => record({ ...base, adapter, ...other });
      mark(lane);
      const toolStep = !side && key === 'thanks' && !opts.messages.slice(lastHuman + 1).some(row => row.role === 'tool');
      const stubborn = side && ['old', 'unload'].includes(key);
      const hold = stubborn || (side && key === 'delayed') || (!side && key === 'thanks' && !toolStep);
      let aborted = !!opts.signal?.aborted;
      const onAbort = () => { aborted = true; mark('abort'); };
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      try {
        if (hold) {
          mark('hold');
          const deadline = Date.now() + 60_000;
          while (live && !existsSync(join(root, `${key}.release`))) {
            if (aborted && !stubborn) break;
            assert(Date.now() < deadline, 'fixture release deadline expired');
            await sleep(20);
          }
          if (!live) return;
        }
        const kind = toolStep ? 'tool-calls' : 'stop';
        // The consumer may close on the first post-abort yield. Produce the actual
        // obsolete text in that chunk, not a block-start with no content.
        if (stubborn && aborted) {
          mark('finish', { kind, late: true });
          yield { type: 'block-end', index: 0, block: { type: 'text', text: cases[key][2] } };
          yield { type: 'finish', reason: { kind } };
          return;
        }
        if (side && key === 'fail') {
          mark('finish', { kind: 'error' });
          yield { type: 'finish', reason: { kind: 'error', failure: { code: 'FIXTURE', message: 'Intentional scripted failure' } } };
          return;
        }
        if (toolStep) {
          const id = 'fixture-step-' + request;
          assert(opts.tools?.some(t => t.name === 'working_directory'), 'normal working_directory tool must be registered');
          yield { type: 'block-start', index: 0, blockType: 'tool-call' };
          yield { type: 'tool-call-delta', index: 0, id, name: 'working_directory', argumentsDelta: '{}' };
          yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name: 'working_directory', arguments: '{}' } };
        } else {
          const t = key ? cases[key][side ? 2 : 1] : (side ? 'What would you like to try next?' : 'This is a local fixture reply.');
          yield { type: 'block-start', index: 0, blockType: 'text' };
          yield { type: 'text-delta', index: 0, text: t };
          yield { type: 'block-end', index: 0, block: { type: 'text', text: t } };
        }
        yield { type: 'usage', usage: { inputTokens: 12, outputTokens: 8 } };
        mark('finish', { kind, ...(aborted ? { late: true } : {}) });
        yield { type: 'finish', reason: { kind } };
      } finally { opts.signal?.removeEventListener('abort', onAbort); }
    }
  }
  ctx.llm.registerAdapter([route.provider], new Scripted());
  ctx.llm.registerAdapter([flashRoute.provider], flash.adapter);
  await ctx.workspaceRegistry.create(process.cwd(), 'Native Fixture');
  routes(); record({ adapter: 'ready', ...route });
}
