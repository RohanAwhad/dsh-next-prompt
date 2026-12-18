import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const root = fileURLToPath(new URL('../', import.meta.url));
const file = path => readFileSync(join(root, path), 'utf8');
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8' }).trim();
const { parse } = createRequire(new URL('../.hai/package.json', import.meta.url))('yaml'); // already used by the offline checkpoint validator
const manifest = JSON.parse(file('package.json'));

test('one pinned ESM Host + lazy raw Web factory, one patch row, no install/build hooks', async () => {
  assert.equal(manifest.name, '@local/dsh-next-prompt');
  assert.equal(manifest.type, 'module'); assert.equal(manifest.engines.dsh, '0.2.1-rc.5');
  assert.deepEqual(manifest.exports, { '.': './index.js', './client': './client.js', './locale/*.json': './locale/*.json', './icon': './icon.svg' });
  assert.equal(typeof (await import(new URL(`../${manifest.exports['.']}`, import.meta.url))).apply, 'function');
  assert.deepEqual(parse(file(manifest.dsh.bundle.patch)), [{ insert: [{ id: 'next-prompt', name: manifest.name }] }]);
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-conversation'));
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-shortcuts'));
  for (const family of ['scripts', 'dependencies', 'devDependencies', 'optionalDependencies']) assert.deepEqual(Object.keys(manifest[family] ?? {}), []);
  let registration;
  runInNewContext(file(manifest.exports['./client']), { window: { __ModuleLoader__: { load: r => { assert.equal(registration, undefined); registration = r; } } } });
  assert.equal(registration.id, manifest.name);
  const imports = [], plugin = registration.factory(name => { imports.push(name); return {}; });
  assert.deepEqual(imports, ['react']);
  const slots = [], refs = [], dictionaries = [];
  plugin.apply({ effect: f => f(), locale: { register: (ns, dict) => dictionaries.push([ns, dict]) },
    slots: { inject: (slot, f) => { refs.push(slot); f(); }, register: (row, component) => { slots.push(row); assert.equal(typeof component, 'function'); } } });
  assert.deepEqual(refs.sort(), ['conversation.input.overlay', 'conversation.input.right']);
  assert.deepEqual(slots.map(r => r.name).sort(), refs);
  const [namespace, messages] = dictionaries[0];
  assert.equal(dictionaries.length, 1);
  assert.equal(slots.find(r => r.name === 'conversation.input.right').locale, namespace);
  assert.equal(messages.en.tab, 'Tab'); assert.equal(messages.en.insert, 'Insert');
  assert.equal(messages.zh.tab, 'Tab'); assert.equal(messages.zh.insert, '插入');
});

test('actual offline package includes runtime modules, two localized descriptions and a self-contained icon only', () => {
  const [packed] = JSON.parse(run('npm', ['pack', '--dry-run', '--json', '--offline', '--ignore-scripts', '--logs-max=0']));
  const files = packed.files.map(f => f.path).sort();
  assert.deepEqual(files, ['README.md', 'package.json', 'index.js', 'host/prediction.js', 'client.js', 'cordis.patch.yml', 'locale/en.json', 'locale/zh.json', 'icon.svg'].sort());
  for (const lang of ['en', 'zh']) {
    const { meta } = JSON.parse(file(`locale/${lang}.json`));
    assert.ok(meta.title.trim()); assert.match(meta.description, /Tab/);
  }
  const svg = file('icon.svg'); assert.ok(Buffer.byteLength(svg) <= 256 * 1024);
  assert.doesNotMatch(svg, /<script|\bhref\s*=|<foreignObject/i);
  assert.equal(run('python3', ['-c', 'import xml.etree.ElementTree as E; r=E.parse("icon.svg").getroot(); assert r.get("viewBox") and len(r); print(r.tag)']), '{http://www.w3.org/2000/svg}svg');
});

test('standalone setup, checkpoint lineage and exact Host-only Flash scope', () => {
  const setup = '811cdf19d86548f878729ec92fc68f50871a8a4d';
  const base = '815beacee578674b0a5fb1ac73c8d8d394bec4dc';
  assert.equal(run('git', ['remote', 'get-url', 'origin']), 'https://github.com/RohanAwhad/dsh-next-prompt.git');
  for (const commit of [setup, base]) run('git', ['merge-base', '--is-ancestor', commit, 'refs/remotes/origin/main']);
  run('git', ['merge-base', '--is-ancestor', base, 'HEAD']);
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const previous = execFileSync('git', ['show', `${base}:.hai/state.yaml`], { cwd: root });
  assert.equal(hash(previous), '1b6f92fd371f41e5fca92e575dc1b4e6f6214eed315fec67abfca129fe414aca');
  const state = readFileSync(join(root, '.hai/state.yaml'));
  assert.equal(hash(state), '075fdfa380b69e6faaaa5089a9c03f4b37cf512b132a6b5e53c52ec404fa8b5c');
  const { intents } = parse(state.toString('utf8')).human_approved;
  assert.deepEqual(intents.map(i => i.id), ['INT-001', 'INT-002', 'INT-003']);
  assert.deepEqual(intents.slice(0, 2), parse(previous.toString('utf8')).human_approved.intents);
  assert.deepEqual(intents.flatMap(i => (i.decisions ?? []).map(d => d.id)), ['DEC-001', 'DEC-002', 'DEC-003', 'DEC-004', 'DEC-005', 'DEC-006', 'DEC-007', 'DEC-008']);
  assert.deepEqual(intents.flatMap(i => (i.instructions ?? []).map(ins => ins.id)), ['INS-001', 'INS-002']);
  assert.equal(run('git', ['diff', '--name-only', setup, '--', 'apps', 'packages']), '');
  const allowed = new Set(['.hai/state.yaml', 'spec.md', 'devlogs.md', 'host/prediction.js',
    'test/host.test.mjs', 'test/bundle.test.mjs', 'test/native.mjs',
    ...['adapter', 'cases', 'runtime', 'scenarios', 'flash-messages'].map(name => `test/fixtures/${name}.mjs`)]);
  const changed = new Set([
    run('git', ['diff', '--no-renames', '--name-only', base]),
    run('git', ['diff', '--no-renames', '--name-only', '--cached']),
    run('git', ['diff', '--no-renames', '--name-only']),
    run('git', ['ls-files', '--others', '--exclude-standard']),
  ].flatMap(list => list.split('\n')).filter(Boolean));
  assert.deepEqual([...changed].filter(path => !allowed.has(path)), [], 'Unapproved candidate paths');
});
