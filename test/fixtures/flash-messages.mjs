import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { catalogModelInfo, DeepSeekAdapter, resolveAdapterOptions } from '@deepseek-ai/dsh-llm-deepseek';
import { cases, flashCases, flashRoute } from './cases.mjs';

const baseURL = 'https://native-flash.invalid';
const flashName = 'DeepSeek Flash';
const encode = new TextEncoder();
const frame = (type, data = {}) => encode.encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
const historyFor = example => JSON.stringify(flashCases.slice(0, flashCases.indexOf(example) + 1).flatMap(key => [
  { role: 'user', text: cases[key][0] }, { role: 'assistant', text: cases[key][1] },
]));

/** Install a Host-local Messages transport. Only the pinned adapter produces DSH chunks. */
export function installFlash({ root, turns, record, routes }) {
  const options = resolveAdapterOptions({ baseURL, models: [{ id: flashRoute.model, name: flashName, inputModalities: ['text'] }] });
  const originalFetch = globalThis.fetch;
  let next = 0;
  function check(ok, code) {
    if (ok) return;
    record({ flash: 'fault', code });
    throw new Error(`Flash fixture: ${code}`);
  }
  class ObservedFlash extends DeepSeekAdapter {
    async *generate(opts, connection) {
      routes();
      check(opts.provider === flashRoute.provider && opts.model === flashRoute.model, 'unexpected-adapter-route');
      const last = opts.messages.at(-1);
      const side = opts.messages.length === 1 && last?.role === 'user' && !last.id && !last.source;
      const lane = side ? 'side' : 'foreground';
      const input = side ? last : opts.messages.findLast(row => row.role === 'user' && row.source?.kind === 'user');
      const example = flashCases.find(key => input?.content.some(b => b.type === 'text' && b.text === (side ? historyFor(key) : cases[key][0])));
      const legacy = side && example === 'flash-legacy';
      const turn = turns.get(example);
      check(Boolean(turn), 'no-matching-admitted-turn');
      let request = opts;
      if (legacy) {
        check(opts.reasoningEffort === 'off', 'legacy-control-missing-original-off');
        request = { ...opts };
        delete request.reasoningEffort;
      }
      let block, outputTokens;
      for await (const chunk of super.generate(request, connection)) {
        if (chunk.type === 'block-end') block = chunk.block.type;
        if (chunk.type === 'usage') outputTokens = chunk.usage.outputTokens;
        if (chunk.type === 'finish') {
          const terminal = turn[lane];
          check(Boolean(terminal), 'finish-without-wire');
          const capped = side && example !== 'flash-offer';
          check(chunk.reason.kind === (capped ? 'max-tokens' : 'stop'), 'unexpected-translated-finish');
          check(block === (legacy ? 'reasoning' : 'text') && outputTokens === (capped ? 128 : 8), 'unexpected-translated-block-or-usage');
          record({ flash: 'finish', ...terminal, wireStop: capped ? 'max_tokens' : 'end_turn', kind: chunk.reason.kind, block, outputTokens });
        }
        yield chunk;
      }
    }
  }
  const adapter = new ObservedFlash({
    options: () => options,
    providerName: 'DeepSeek Official',
    discoverModels: provider => options.models.map(model => catalogModelInfo(provider, model)),
    resolveAuth: async () => ({ headers: {} }),
    resolveUserId: () => 'native-flash-fixture',
    prepareExtensions: async () => ({ fields: {}, accept: async () => {} }),
  });

  const fetchMessages = async (url, init) => {
    check(url === `${baseURL}/v1/messages` && init?.method === 'POST', 'unexpected-fetch');
    check(typeof init.body === 'string' && init.redirect === 'error', 'unexpected-fetch-options');
    const headers = new Headers(init.headers);
    check(!['authorization', 'x-api-key', 'cookie'].some(name => headers.has(name)), 'unexpected-credentials');
    const body = await new Response(init.body).json().catch(() => check(false, 'invalid-messages-json'));
    check(body?.model === flashRoute.model && body.stream === true, 'unexpected-wire-route-or-mode');
    const id = headers.get('x-deepseek-harness-session-id');
    const side = id === null, lane = side ? 'side' : 'foreground';
    const last = body.messages?.at(-1);
    check(last?.role === 'user' && Array.isArray(last.content), 'missing-wire-user-input');
    const example = flashCases.find(key => last.content.some(b => b.type === 'text' && b.text === (side ? historyFor(key) : cases[key][0])));
    const turn = turns.get(example);
    check(Boolean(turn), 'no-matching-wire-turn');
    check(!turn[lane], 'duplicate-wire-attempt');
    check(side ? turn.endSeq !== undefined && Boolean(turn.foreground) : id === turn.sessionId && turn.endSeq === undefined, 'wrong-turn-boundary');
    const legacy = side && example === 'flash-legacy';
    const thinking = body.thinking?.type, outputConfig = Object.hasOwn(body, 'output_config');
    const effort = body.output_config?.effort ?? null, maxTokens = body.max_tokens;
    check(thinking === (!side || legacy ? 'enabled' : 'disabled') && outputConfig === (!side || legacy) &&
      effort === (!side ? 'max' : legacy ? 'high' : null), 'wrong-wire-reasoning');
    check(Number.isSafeInteger(maxTokens) && (side ? maxTokens === 128 : maxTokens > 128), 'wrong-wire-token-cap');
    if (side) {
      check(body.messages.length === 1 && last.content.length === 1 && last.content[0].type === 'text' &&
        Buffer.byteLength(last.content[0].text) <= 16 * 1024 && typeof body.system === 'string' && body.system.startsWith('Predict one concise message') &&
        !Object.hasOwn(body, 'tools') && !Object.hasOwn(body, 'tool_choice'), 'unexpected-side-input');
    }
    const key = { sessionId: turn.sessionId, turn: turn.turn, ...(side ? { endSeq: turn.endSeq } : {}) };
    const wire = { example, lane, ...flashRoute, ...key, request: ++next };
    turn[lane] = wire;
    record({ flash: 'wire', ...wire, thinking, effort, outputConfig, maxTokens, legacy });
    const capped = side && example !== 'flash-offer';
    const type = legacy ? 'thinking' : 'text';
    const value = legacy ? 'Synthetic reasoning consumed the cap.' : cases[example][side ? 2 : 1];
    async function* messages() {
      yield frame('message_start', { message: { id: `msg_native_${wire.request}`, type: 'message', role: 'assistant',
        model: flashRoute.model, content: [], stop_reason: null, usage: { input_tokens: 12, output_tokens: 0 } } });
      yield frame('content_block_start', { index: 0, content_block: { type, [type]: '' } });
      yield frame('content_block_delta', { index: 0, delta: { type: `${type}_delta`, [type]: value } });
      yield frame('content_block_stop', { index: 0 });
      if (!side && example === 'flash-offer') {
        const deadline = Date.now() + 20_000;
        while (!existsSync(join(root, `${example}.release`))) {
          check(Date.now() < deadline, 'foreground-release-deadline');
          await sleep(20, undefined, { signal: init.signal });
        }
      }
      yield frame('message_delta', { delta: { stop_reason: capped ? 'max_tokens' : 'end_turn', stop_sequence: null }, usage: { output_tokens: capped ? 128 : 8 } });
      yield frame('message_stop');
    }
    return new Response(ReadableStream.from(messages()), { headers: { 'content-type': 'text/event-stream' } });
  };
  globalThis.fetch = fetchMessages;
  return { adapter, restore() { if (globalThis.fetch === fetchMessages) globalThis.fetch = originalFetch; } };
}
