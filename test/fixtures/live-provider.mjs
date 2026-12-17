// This file and the live observer are copied only into a disposable QA profile.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { lstatSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const gate = 'DSH_NEXT_PROMPT_LIVE';
export const ref = 'ENMAAS_API_KEY';
export const target = Object.freeze({ provider: 'enmaas-openai', model: 'gpt-6.2-astra' });
export const baseURL = 'https://api.enmaas.devshift.net/v1';
export const factTool = 'fixture_fact';
export const budget = Object.freeze({ calls: 24, foregroundTokens: 2048, sideTokens: 128 });
/** This fixture confines direct native HTTPS; it is neither a proxy nor a replacement adapter. */
export function createTransport(nativeFetch, preflight) {
  const contexts = new AsyncLocalStorage();
  let starts = 0;
  return {
    reserve() {
      assert.ok(!preflight && starts < budget.calls, 'Live inference is disabled or its run budget is exhausted');
      return { id: ++starts, spent: false };
    },
    run: (lease, fn) => contexts.run(lease, fn),
    async fetch(input, init) {
      const lease = contexts.getStore();
      const href = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      assert.ok(lease && !lease.spent && href === baseURL + '/responses' && method === 'POST' && init?.dispatcher === undefined,
        'Fixture rejected unauthorized destination, method, dispatcher or repeat request');
      lease.spent = true;
      // Do not inspect headers, request bodies, or response content. TLS remains Node's default.
      const response = await nativeFetch(input, { ...init, redirect: 'error' });
      lease.status = response.status;
      return response;
    },
  };
}

// Loaded via a fixed --import in the isolated Host, before the native SDK or any HTTP consumer.
if (process.env.NP_LIVE_CHILD === '1' && !globalThis[Symbol.for('next-prompt.qa.transport')]) {
  const root = realpathSync(process.env.NP_FIXTURE_ROOT);
  assert.equal(process.cwd(), join(root, 'workspace')); assert.equal(process.env.DSH_HOME, join(root, 'home/.dsh'));
  const guard = createTransport(globalThis.fetch.bind(globalThis), process.env.NP_LIVE_PREFLIGHT === '1');
  globalThis[Symbol.for('next-prompt.qa.transport')] = guard;
  globalThis.fetch = guard.fetch;
}

const declaration = { id: target.model, name: 'GPT-6.2 Astra', contextWindow: 1_050_000, maxTokens: 128_000,
  input: ['text', 'image'], reasoningEfforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' } };

/** Only the official resolver opens the store. This boundary checks path identity and permissions, not contents. */
export function credentialLocation(env, profile) {
  assert.equal(env[gate], '1', `Live QA requires explicit ${gate}=1`);
  const actualHome = realpathSync(join(homedir(), '.dsh'));
  if (env.DSH_HOME) assert.equal(realpathSync(env.DSH_HOME), actualHome, 'Unexpected launch DSH_HOME');
  const fromEnv = Object.hasOwn(env, ref);
  const store = fromEnv ? join(profile, '.fixture-env-only.yaml') : join(actualHome, '.credentials.yaml');
  if (!fromEnv) {
    const entry = lstatSync(store);
    assert.ok(entry.isFile() && entry.uid === process.getuid() && (entry.mode & 0o077) === 0 && store === realpathSync(store),
      'The native store must be an owner-only regular file under the real DSH home');
  }
  return { actualHome, store, fromEnv };
}

/** Defend the actual home, including lockfiles and atomic-renaming parents. The browser gets no read exception. */
export function privateHomePolicy({ actualHome, store, fromEnv }, browser = false) {
  const deny = `(deny file-write* file-read-data (subpath ${JSON.stringify(actualHome)}))`;
  return deny + (browser || fromEnv ? '' : `(allow file-read-data (literal ${JSON.stringify(store)}))`);
}

/** Reuse the offline exclusions but never load the scripted adapter, and never rebind the default Web credentials. */
export function livePatch(offlineRows, store) {
  const rows = offlineRows.filter(r => r.id && r.id !== 'agent-default-model' && r.id !== 'preset-standard');
  return [...rows, ...['llm-retry', 'tool-working-directory', 'preset-cordis', 'preset-ptc', 'preset-minimal'].map(id => ({ id, disabled: true })),
    { id: 'agent-default-model', config: { ...target, reasoningEffort: 'max' } },
    { id: 'preset-standard', config: { id: 'standard', order: 1, plugins: [
      { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { complete: true, includeRuntimeContext: false,
        prefix: 'You are helping plan a fictional community project. Answer briefly in plain text.' } },
    ] } },
    { insert: [
      { id: 'next-prompt-live-route', name: 'cordis:group', group: true,
        isolate: { credentials: true, authorization: true, settings: true }, config: [
          { id: 'native-live-credentials', name: '@deepseek-ai/dsh-credentials-local', config: { path: store, watch: false } },
          { id: 'native-live-pi', name: '@deepseek-ai/dsh-llm-pi-ai', inject: ['credentials'], config: { providers: {
            [target.provider]: { api: 'openai-responses', baseURL, apiKeyEnv: ref, models: [declaration],
              retryPolicy: { mode: 'normal', maxRetries: 0 }, timeoutMs: 60_000, streamIdleTimeoutMs: 60_000 },
          } } },
          { id: 'native-live-credential-check', name: './live-observer.mjs', inject: ['credentials'], config: { role: 'check' } },
        ] },
      { id: 'native-live-observer', name: './live-observer.mjs', inject: ['agents', 'credentials', 'llm', 'tools', 'workspaceRegistry'], config: { role: 'observe' } },
    ] },
  ];
}
