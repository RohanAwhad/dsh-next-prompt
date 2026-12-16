import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { cases, resultPath } from './cases.mjs';

/** Native browser driver and observations. No Session or editor method is stubbed. */
export function scenarios(f, records, log, shot) {
  const { page } = f;
  const editor = page.locator('[data-composer-input][contenteditable="true"]:visible').first();
  const card = editor.locator('xpath=ancestor::*[@data-composer-card][1]');
  const ghost = card.locator('[data-next-prompt-ghost]'), hint = card.locator('[data-next-prompt-hint]');
  const list = card.locator('[data-trigger-menu] [role=listbox]');
  const group = page.locator('[data-row-key^="workspace:"]').filter({ hasText: 'Native Fixture' }).first();
  const newButton = group.getByRole('button', { name: /new (session|chat|conversation)/i });
  const wire = [];
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin !== f.origin || url.pathname !== resultPath) return;
    const entry = { sessionId: url.searchParams.get('sessionId'), turn: Number(url.searchParams.get('turn')),
      endSeq: Number(url.searchParams.get('endSeq')), status: response.status() };
    wire.push(entry);
    log('browser result read', entry);
  });
  async function until(fn, label, ms = 9000) {
    const end = Date.now() + ms;
    for (;;) {
      f.assertOffline();
      const value = await fn();
      if (value) return value;
      assert.ok(Date.now() < end, `Timed out: ${label}`);
      await delay(30);
    }
  }
  const sid = () => editor.evaluate(el => el.closest('[data-conversation-session]').dataset.conversationSession);
  const native = () => editor.textContent();
  const side = key => records.filter(r => r.adapter === 'side' && (!key || r.example === key)).length;
  const admitted = row => row.event === 'user/message' && row.kind === 'user';
  const count = event => records.filter(r => event === 'user/message' ? admitted(r) : r.event === event).length;
  const counts = () => ({ users: count('user/message'), starts: count('turn/start'), ends: count('turn/end'), side: side() });
  const signal = (example, adapter, lane = 'side', from = 0) => until(() => records.slice(from).find(r =>
    r.adapter === adapter && r.lane === lane && r.example === example), `${example}: adapter ${lane}/${adapter}`);
  async function ready() {
    await until(async () => await editor.isVisible() || await group.isVisible(), 'native editor or synthetic workspace', 15000);
    if (!await editor.isVisible()) { await group.hover(); await newButton.click(); }
    await editor.waitFor({ state: 'visible' });
    log('real editor ready', { sessionId: await sid() });
  }
  async function selectSession(id) {
    if (await group.getAttribute('aria-expanded') === 'false') await group.click();
    await page.locator(`[data-row-key=${JSON.stringify('session:' + id)}]`).click();
    await until(async () => await sid() === id, 'native session switch');
  }
  async function newSession() {
    const old = await sid(); await group.hover(); await newButton.click();
    await until(async () => await editor.isVisible() && await sid() !== old, 'new native session'); return sid();
  }
  async function type(text) { await editor.focus(); await page.keyboard.type(text); }
  async function clear() {
    await editor.focus(); await page.keyboard.press('Meta+a'); await page.keyboard.press('Backspace');
    await until(async () => await native() === '', 'native editor cleared');
  }
  const draft = s => until(async () => await native() === s, `native input exactly ${JSON.stringify(s)}`);
  const show = s => until(async () => await ghost.isVisible() && await ghost.textContent() === s && await hint.isVisible() &&
    /Tab/i.test(await hint.textContent()), `visible ghost + hint ${JSON.stringify(s)}`);
  const hidden = () => until(async () => await ghost.count() === 0 && await hint.count() === 0, 'no painted ghost/hint');
  async function press(key) {
    const handle = await page.evaluateHandle(code => ({ result: new Promise(resolve => {
      const watch = event => {
        if (event.code !== code) return;
        window.removeEventListener('keydown', watch, true); clearTimeout(timer);
        setTimeout(() => resolve({ code, shift: event.shiftKey, trusted: event.isTrusted,
          editor: event.target.matches?.('[data-composer-input]') === true, consumed: event.defaultPrevented }), 0);
      };
      const timer = setTimeout(() => { window.removeEventListener('keydown', watch, true); resolve({ missing: true }); }, 2500);
      window.addEventListener('keydown', watch, { capture: true, passive: true });
    }) }), key.split('+').at(-1));
    await page.keyboard.press(key); const event = await handle.evaluate(h => h.result); await handle.dispose();
    log('physical key', event); assert.equal(event.trusted, true); return event;
  }
  async function snapshot() {
    if (!await editor.isVisible()) return { editor: false, counts: counts() };
    const state = await editor.evaluate(e => {
      const c = e.closest('[data-composer-card]'), s = getSelection(), a = document.activeElement;
      const l = c.querySelector('[data-trigger-menu] [role=listbox]');
      const r = document.createRange(); r.selectNodeContents(e); let offset = null;
      if (s?.anchorNode && e.contains(s.anchorNode)) { r.setEnd(s.anchorNode, s.anchorOffset); offset = r.toString().length; }
      return { sessionId: e.closest('[data-conversation-session]').dataset.conversationSession, focus: a === e,
        active: a?.getAttribute('aria-label') ?? a?.tagName, draft: e.textContent, collapsed: s?.isCollapsed, offset,
        ghost: c.querySelector('[data-next-prompt-ghost]')?.textContent ?? null, hint: c.querySelector('[data-next-prompt-hint]')?.textContent ?? null,
        menu: l ? { highlight: l.getAttribute('aria-activedescendant'), options: l.querySelectorAll('[role=option]').length } : null };
    });
    return { ...state, counts: counts() };
  }
  const observe = async label => log(label, await snapshot());
  async function geometry(prefix) {
    const bounds = await card.evaluate((c, hasPrefix) => {
      const rects = node => {
        if (!node) return [];
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), glyphs = [];
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          const r = document.createRange(); r.selectNodeContents(text); glyphs.push(...r.getClientRects());
        }
        return glyphs.filter(x => x.width && x.height).map(x => ({ x: x.x, y: x.y, r: x.right, b: x.bottom }));
      };
      const rendered = rects(c.querySelector('[data-next-prompt-ghost]'));
      const native = rects(c.querySelector(hasPrefix ? '[data-composer-input]' : '[data-composer-placeholder]'));
      const overlaps = rendered.some(a => native.some(b => Math.min(a.r, b.r) - Math.max(a.x, b.x) > 1.5 && Math.min(a.b, b.b) - Math.max(a.y, b.y) > 1.5));
      return { rendered, native, overlaps };
    }, prefix);
    log('native text geometry', bounds); assert.ok(bounds.rendered.length); if (prefix) assert.ok(bounds.native.length);
    assert.equal(bounds.overlaps, false);
  }
  async function put(key) { if (await native() !== '') await clear(); await type(cases[key][0]); await draft(cases[key][0]); }
  async function sendDraft(key) {
    const id = await sid(), from = records.length; await draft(cases[key][0]);
    await card.getByRole('button', { name: /^send(?: message)?$/i }).click();
    const user = await until(() => records.slice(from).find(r => admitted(r) && r.sessionId === id), `${key}: real user admission`);
    assert.equal(user.example, key); log('explicit native send', { key, id, seq: user.seq }); return { key, id, from };
  }
  async function send(key) { await put(key); return sendDraft(key); }
  async function end(t) {
    const e = await until(() => records.slice(t.from).find(r => r.sessionId === t.id && r.event === 'turn/end'), `${t.key}: committed turn end`);
    assert.equal(e.kind, 'completed'); await page.getByText(cases[t.key][1], { exact: true }).first().waitFor();
    return { sessionId: t.id, turn: e.turn, endSeq: e.seq };
  }
  async function offer(key) {
    const t = await send(key), k = await end(t); await show(cases[key][2]);
    const reads = await until(() => wire.find(r => r.sessionId === k.sessionId && r.endSeq === k.endSeq && r.turn === k.turn && r.status === 200), `${key}: authenticated offer read`);
    return { t, k, reads };
  }
  const params = k => new URLSearchParams(Object.entries(k).map(([n, v]) => [n, String(v)])).toString();
  async function probe(k, expected) {
    const r = await f.context.request.get(f.origin + resultPath + '?' + params(k), { maxRedirects: 0, timeout: 3000 });
    const code = r.status(), value = code === 200 ? await r.json() : undefined;
    await r.dispose(); log('explicit authenticated probe', { ...k, code });
    if (expected !== undefined) assert.equal(code, expected);
    return { code, value };
  }
  async function fresh(k, text) {
    assert.equal(await sid(), k.sessionId);
    const { code, value } = await probe(k);
    if (code === 200) { assert.equal(value.text, text); await show(text); }
    else { assert.equal(code, 204); await hidden(); }
    assert.equal(await sid(), k.sessionId);
  }
  const focused = async () => assert.equal(await editor.evaluate(e => e === document.activeElement), true);
  async function nativeTraversal(key = 'Tab') {
    const before = await snapshot(), e = await press(key);
    assert.equal(e.consumed, false); await draft(before.draft); return e;
  }
  const uc = {};
  uc['UC-001'] = async () => {
    const { k } = await offer('bench'); await editor.focus(); await show(cases.bench[2]); await draft(''); await focused(); await geometry(false);
    const before = counts(); await observe('UC-001 before Tab: ghost only'); await shot('UC-001-before-tab');
    const e = await press('Tab'); assert.ok(e.editor && e.consumed); await draft(cases.bench[2]); await hidden(); await focused();
    await observe('UC-001 after Tab: native draft only'); await shot('UC-001-after-tab');
    await page.keyboard.press('ArrowLeft'); for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.type('weigh'); await draft(cases.edited[0]); assert.deepEqual(counts(), before);
    const claim = await probe(k, 200); assert.equal(claim.value.text, cases.bench[2]); assert.deepEqual(claim.value.key, k);
    const sent = await sendDraft('edited'); await end(sent); await show(cases.edited[2]);
    assert.equal(count('user/message'), before.users + 1); assert.equal(count('turn/start'), before.starts + 1);
    const inputs = records.slice(sent.from).filter(r => admitted(r) && r.sessionId === sent.id);
    assert.deepEqual(inputs.map(r => r.example), ['edited']); await observe('UC-001 only explicit edited Send admitted a turn');
  };
  uc['UC-002'] = async () => {
    const n = side(), t = await send('thanks'); await signal('thanks', 'hold', 'foreground', t.from);
    const seen = event => records.slice(t.from).some(r => r.event === event && r.sessionId === t.id);
    assert.ok(seen('step/end') && seen('tool/result') && !seen('turn/end')); assert.equal(side(), n);
    await observe('UC-002 between two real model steps: zero new side calls'); await f.release('thanks'); await end(t); await show(cases.thanks[2]);
    assert.equal(side(), n + 1); const p = cases.thanks[2].slice(0, 3); await type(p); await show(cases.thanks[2].slice(p.length));
    assert.equal(side(), n + 1); await observe('UC-002 ambiguous guess; typing made no call');
  };
  uc['UC-003'] = async () => {
    await offer('prefix'); const s = cases.prefix[2], p = s.slice(0, 7), n = counts();
    await type(p); await draft(p); await show(s.slice(p.length)); await geometry(true); await shot('UC-003-prefix');
    assert.ok((await press('Tab')).consumed); await draft(s); await page.keyboard.press('Meta+z'); await draft(p); await hidden();
    assert.deepEqual(counts(), n); await observe('UC-003 native Undo returned to the matching prefix');
    const held = await send('delayed'), k = await end(held); await signal('delayed', 'hold', 'side', held.from);
    const unrelated = 'I prefer my own draft.'; await type(unrelated); await draft(unrelated); await f.release('delayed'); await signal('delayed', 'finish', 'side', held.from);
    await until(() => wire.find(r => r.sessionId === k.sessionId && r.endSeq === k.endSeq && r.status === 200), 'delayed result reached browser');
    await draft(unrelated); await hidden(); await observe('UC-003 delayed result did not replace the user’s draft');
    await offer('escape'); await editor.focus(); const pre = counts(); await press('Escape'); await hidden(); await draft(''); await nativeTraversal();
    assert.equal((await snapshot()).focus, false); assert.deepEqual(counts(), pre); await observe('UC-003 Escape retired; bare Tab traversed');
  };
  uc['UC-004'] = async () => {
    await offer('menu'); const n = counts(); await type('/mod'); await list.waitFor();
    const selected = list.locator('[role=option][aria-selected=true]'); await selected.waitFor(); assert.match(await selected.innerText(), /model/i);
    await hidden(); await observe('UC-004 native slash highlight'); assert.ok((await press('Tab')).consumed);
    const popup = card.locator('[data-composer-overlay] input[type=text]:visible'); await popup.waitFor();
    await until(() => popup.evaluate(e => e === document.activeElement), 'native command popup owns focus'); await hidden(); await observe('UC-004 command popup owns Tab');
    await card.locator('[data-composer-overlay] [role=option][aria-selected=true]').waitFor(); assert.ok((await press('Tab')).consumed);
    await popup.waitFor({ state: 'hidden' }); assert.notEqual(await native(), cases.menu[2]); assert.deepEqual(counts(), n);
    await offer('noMatch'); const total = side(), s = cases.noMatch[2], p = '/zzfixtureonly'; assert.ok(s.startsWith(p));
    const rpc = new URL('/api/skills/list', f.origin).href, gate = Promise.withResolvers(); let hits = 0;
    const hold = async route => { hits++; await gate.promise; await route.fallback(); }; await page.route(rpc, hold);
    try {
      await page.reload({ waitUntil: 'domcontentloaded' }); await editor.waitFor(); await until(() => hits, 'real skills catalog request pending');
      await editor.focus(); await show(s); await type(p); await draft(p); await list.waitFor();
      await until(async () => !await list.getAttribute('aria-activedescendant') && !await list.locator('[role=option][aria-selected=true]').count(), 'open native menu with no selection');
      await hidden(); const initial = counts(); await observe('UC-004 eligible prefix; real native menu open without a highlight'); await shot('UC-004-no-highlight');
      const e = await nativeTraversal(); assert.ok(e.editor); assert.equal((await snapshot()).focus, false); assert.deepEqual(counts(), initial);
      if (await list.isVisible()) { const bounds = await card.boundingBox(); await page.mouse.click(Math.max(1, bounds.x - 6), Math.max(1, bounds.y - 8)); }
      await editor.focus(); await page.keyboard.press('Meta+ArrowRight');
    } finally { gate.resolve(); await page.unroute(rpc, hold); }
    await show(s.slice(p.length)); await draft(p); assert.equal(side(), total); await observe('UC-004 same offer eligible after menu closes');
    const toolbar = card.locator('button[aria-haspopup=listbox]:visible').first(); await toolbar.focus();
    const x = await nativeTraversal(); assert.equal(x.editor, false); await nativeTraversal('Shift+Tab'); await draft(p);
    await observe('UC-004 forward/reverse navigation outside editor did not accept');
  };
  uc['UC-005'] = async () => {
    const old = await send('old'), ak = await end(old); await signal('old', 'hold', 'side', old.from); await hidden();
    const aid = old.id, bid = await newSession(); assert.notEqual(bid, aid); await draft(''); await hidden();
    const { k: bk } = await offer('b'); assert.equal(bk.sessionId, bid); await show(cases.b[2]); assert.notEqual(await ghost.textContent(), cases.old[2]);
    await observe('UC-005 A held while B completed'); await selectSession(aid);
    assert.ok(!records.slice(old.from).some(r => r.adapter === 'abort' && r.example === 'old'), 'older A aborted before supersession');
    const { k: nk } = await offer('newer'); await signal('old', 'abort', 'side', old.from); await f.release('old');
    const late = await signal('old', 'finish', 'side', old.from); assert.ok(late.late); await probe(ak, 204);
    await show(cases.newer[2]); assert.equal((await probe(nk, 200)).value.text, cases.newer[2]);
    const n = counts(); await page.reload({ waitUntil: 'domcontentloaded' });
    // A reload restores an existing chat. Initial workspace setup may create a new one.
    await editor.waitFor({ state: 'visible' }); await until(async () => await sid() === aid, 'reloaded existing A');
    await fresh(nk, cases.newer[2]); await selectSession(bid); await fresh(bk, cases.b[2]);
    await page.getByText(cases.b[1], { exact: true }).first().waitFor(); assert.deepEqual(counts(), n);
    await observe('UC-005 reopening history did not trigger inference or lose replies');
  };
  uc['UC-006'] = async () => {
    const before = side(), failed = await send('fail'), fk = await end(failed); const ff = await signal('fail', 'finish', 'side', failed.from);
    assert.equal(ff.kind, 'error'); await until(() => wire.find(r => r.sessionId === fk.sessionId && r.endSeq === fk.endSeq && r.status === 204), 'failed side read settled 204');
    await hidden(); await type('Editing after the failure.'); await draft('Editing after the failure.'); assert.equal(side(), before + 1);
    await observe('UC-006 error did not block edits or retry');
    const { k: rk } = await offer('recover'); await editor.focus(); assert.ok((await press('Tab')).consumed);
    await draft(cases.recover[2]); await hidden(); const acceptedId = await sid();
    await newSession(); const held = await send('unload'), hk = await end(held); await signal('unload', 'hold', 'side', held.from); await hidden();
    const sideBeforeDisable = side(); await f.disable(); await signal('unload', 'abort', 'side', held.from); await f.release('unload');
    const fin = await signal('unload', 'finish', 'side', held.from); assert.ok(fin.late); await probe(hk, 404); await probe(rk, 404);
    await until(async () => await page.locator('[data-next-prompt-room]').count() === 0, 'client layout seat actually unmounted');
    const reads = wire.length; await selectSession(acceptedId); await draft(cases.recover[2]); await hidden(); await editor.focus();
    const noHandler = await nativeTraversal(); assert.ok(noHandler.editor && !noHandler.consumed); assert.equal((await snapshot()).focus, false);
    await editor.focus(); await page.keyboard.press('Meta+ArrowRight'); await type(' Edited.'); await draft(cases.recover[2] + ' Edited.');
    const t = await send('disabled'); await end(t); await hidden(); assert.equal(side(), sideBeforeDisable); assert.equal(wire.length, reads, 'no new reads after unload');
    await observe('UC-006 retained editable draft and native send/navigation after unload');
  };
  return {
    async ready() {
      await ready();
      const response = await fetch(f.origin + resultPath + '?sessionId=unauth&turn=0&endSeq=0', { redirect: 'error', signal: AbortSignal.timeout(3000) });
      assert.equal(response.status, 401); await response.body?.cancel(); log('anonymous read denied', { status: response.status });
    },
    async smoke() {
      const t = await send('bench'); await end(t); await draft(''); await hidden(); assert.equal(side(), 0);
      await observe('smoke: real reply with the product not selected');
    },
    async run(id) { assert.ok(Object.hasOwn(uc, id), `Unknown use case: ${id}`); log(`BEGIN ${id}`); await uc[id](); f.assertOffline(); log(`END ${id}`); },
    snapshot,
  };
}
