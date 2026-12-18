import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { cases, flashRoute, resultPath } from './cases.mjs';
import { assertEmpty, assertPair, assertRestored, assertThemeChange, logComposer, measureComposer, narrow, themes, useTheme, wide } from './composer-polish.mjs';

/** Native browser driver and observations. No Session or editor method is stubbed. */
export function scenarios(f, records, log, shot) {
  const { page } = f;
  const editor = page.locator('[data-composer-input][contenteditable="true"]:visible').first();
  const card = editor.locator('xpath=ancestor::*[@data-composer-card][1]');
  const ghost = card.locator('[data-next-prompt-ghost]'), hint = card.locator('[data-next-prompt-hint]');
  const sendButton = card.getByRole('button', { name: /^send(?: message)?$/i });
  const access = card.getByRole('button', { name: /^Access mode, current:/ });
  const model = card.getByRole('button', { name: /^Select model/ });
  const list = card.locator('[data-trigger-menu] [role=listbox]');
  const group = page.locator('[data-row-key^="workspace:"]').filter({ hasText: 'Native Fixture' }).first();
  const newButton = group.getByRole('button', { name: /new (session|chat|conversation)/i });
  const wire = []; let readsStarted = 0;
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin === f.origin && url.pathname === resultPath) readsStarted++;
  });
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
  const painted = locator => locator.evaluateAll(nodes => nodes.some(node => node.checkVisibility({ opacityProperty: true, visibilityProperty: true })));
  const show = s => until(async () => await painted(ghost) && await ghost.textContent() === s, `visible ghost ${JSON.stringify(s)}`);
  const showHint = () => until(async () => await painted(hint) && await hint.locator('kbd').textContent() === 'Tab' &&
    (await hint.textContent()).replace(/\s/g, '') === 'TabInsert', 'visible Tab Insert hint');
  const noHint = () => until(async () => !await painted(hint), 'no painted hint');
  const hidden = () => until(async () => !await painted(ghost) && !await painted(hint), 'no painted ghost/hint');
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
  async function prefixGeometry() {
    const bounds = await card.evaluate(c => {
      const rects = node => {
        if (!node) return [];
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), glyphs = [];
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          const r = document.createRange(); r.selectNodeContents(text); glyphs.push(...r.getClientRects());
        }
        return glyphs.filter(x => x.width && x.height).map(x => ({ x: x.x, y: x.y, r: x.right, b: x.bottom }));
      };
      const rendered = rects(c.querySelector('[data-next-prompt-ghost]'));
      const native = rects(c.querySelector('[data-composer-input]'));
      const overlaps = rendered.some(a => native.some(b => Math.min(a.r, b.r) - Math.max(a.x, b.x) > 1.5 && Math.min(a.b, b.b) - Math.max(a.y, b.y) > 1.5));
      return { rendered, native, overlaps };
    });
    log('native prefix/suffix geometry', bounds); assert.ok(bounds.rendered.length && bounds.native.length);
    assert.equal(bounds.overlaps, false);
  }
  async function put(key) { if (await native() !== '') await clear(); await type(cases[key][0]); await draft(cases[key][0]); }
  async function sendDraft(key) {
    const id = await sid(), from = records.length; await draft(cases[key][0]);
    await sendButton.click();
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
    const { k } = await offer('bench'); await editor.focus(); await showHint(); await draft(''); await focused();
    assert.ok(await sendButton.isDisabled());
    const before = counts(); await observe('UC-001 before Tab: ghost only'); await shot('UC-001-before-tab');
    const e = await press('Tab'); assert.ok(e.editor && e.consumed); await draft(cases.bench[2]); await hidden(); await focused();
    assert.ok(await sendButton.isEnabled());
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
    await type(p); await draft(p); await show(s.slice(p.length)); await showHint(); await prefixGeometry(); await shot('UC-003-prefix');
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
    let readCount;
    try {
      await page.reload({ waitUntil: 'domcontentloaded' }); await editor.waitFor(); await until(() => hits, 'real skills catalog request pending');
      await editor.focus(); await show(s); await showHint(); readCount = readsStarted;
      await type(p); await draft(p); await list.waitFor();
      await until(async () => !await list.getAttribute('aria-activedescendant') && !await list.locator('[role=option][aria-selected=true]').count(), 'open native menu with no selection');
      await hidden(); const initial = counts(); await observe('UC-004 / UC-009 eligible prefix; real native menu open without a highlight'); await shot('UC-004-no-highlight');
      const e = await nativeTraversal(); assert.ok(e.editor); assert.equal((await snapshot()).focus, false); assert.deepEqual(counts(), initial);
      if (await list.isVisible()) { const bounds = await card.boundingBox(); await page.mouse.click(Math.max(1, bounds.x - 6), Math.max(1, bounds.y - 8)); }
      await editor.focus(); await page.keyboard.press('Meta+ArrowRight');
    } finally { gate.resolve(); await page.unroute(rpc, hold); }
    await show(s.slice(p.length)); await showHint(); await draft(p); assert.equal(side(), total); assert.equal(readsStarted, readCount);
    await observe('UC-004 / UC-009 hint and same suffix returned after menu closed, without another read');
    const toolbar = card.locator('button[aria-haspopup=listbox]:visible').first(); await toolbar.focus(); await noHint();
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
  async function failedOffer() {
    const before = side(), t = await send('fail'), k = await end(t);
    const fail = await signal('fail', 'finish', 'side', t.from);
    assert.equal(fail.kind, 'error'); assert.equal(side(), before + 1);
    await until(() => wire.find(r => r.sessionId === k.sessionId && r.endSeq === k.endSeq && r.status === 204), 'failed side read settled 204');
    await draft(''); await hidden(); return k;
  }
  async function capture(label) {
    const measured = await measureComposer(f, card);
    logComposer(log, label, measured); await shot(label);
    return measured;
  }
  async function pair(label, key, options) {
    await clear(); await hidden();
    const empty = await capture(`${label}-no-offer`); assertEmpty(empty);
    const value = cases[key][2];
    await offer(key); await editor.focus(); await showHint(); await draft('');
    const before = counts(), reads = readsStarted, painted = await capture(`${label}-before-tab`);
    assert.ok(await sendButton.isDisabled());
    const event = await press('Tab'); assert.ok(event.editor && event.consumed);
    await draft(value); await hidden(); assert.ok(await sendButton.isEnabled());
    const accepted = await capture(`${label}-after-tab`);
    const state = await snapshot();
    assert.ok(state.focus && state.collapsed); assert.equal(state.offset, value.length);
    assert.deepEqual(state.counts, before); assert.equal(readsStarted, reads);
    log('same offer accepted exactly once without admission, reply, inference or read', { label, before, after: state.counts, reads, caret: state.offset });
    assertPair(empty, painted, accepted, value, key === 'wrapped', options);
    return empty;
  }
  async function pairAllThemes(id, key, size) {
    await page.setViewportSize(size);
    const baselines = [];
    for (const theme of themes) {
      await useTheme(page, theme);
      baselines.push(await pair(`${id}-${theme}-${size.width}x${size.height}`, key));
    }
    assertThemeChange(...baselines);
    return baselines;
  }
  uc['UC-007'] = async () => {
    await page.setViewportSize(wide); await failedOffer();
    await pairAllThemes('UC-007', 'short', wide);
  };
  uc['UC-008'] = async () => {
    await page.setViewportSize(wide); await failedOffer();
    await useTheme(page, 'light');
    const reference = await pair('UC-008-light-1340x880-rtl', 'rtl', { direction: 'rtl' });
    const wrapped = await pairAllThemes('UC-008', 'wrapped', narrow);
    for (const state of wrapped) assert.ok(state.usable.w < reference.usable.w - 1, 'Narrow fixture must actually narrow the text area');
    await useTheme(page, 'light');
    for (const width of [440, 414, 390, 360]) {
      await page.setViewportSize({ ...wide, width }); await failedOffer();
      const phone = await pair(`UC-008-light-${width}x880-compact`, 'short', { responsive: true, compact: width === 360 });
      assert.equal(phone.viewport.width, width);
      assert.ok(phone.row.h === reference.row.h && phone.usable.w < wrapped[0].usable.w);
    }
    await page.setViewportSize(wide); await useTheme(page, 'dark');
  };
  uc['UC-009'] = async () => {
    await offer('short'); await editor.focus(); await showHint();
    const value = cases.short[2], before = counts(), readCount = readsStarted;
    const point = await hint.evaluate(h => {
      const b = h.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
      const hit = document.elementFromPoint(x, y);
      const interactive = 'button, a[href], [role=button], input, select, textarea, [tabindex], [contenteditable]';
      return { x, y, passive: h.tabIndex < 0 && !h.matches(interactive) && !h.querySelector(interactive),
        untargetable: Boolean(hit && !h.contains(hit) && !hit.closest(interactive)) };
    });
    assert.ok(point.passive && point.untargetable, 'The keycap and label are not an extra focus stop or pointer target');
    await page.mouse.click(point.x, point.y); await draft(''); await show(value);
    await access.focus(); assert.equal((await snapshot()).focus, false); await noHint(); await show(value);
    assert.equal((await nativeTraversal()).editor, false);
    await editor.focus(); await showHint();
    const back = await nativeTraversal('Shift+Tab'); assert.ok(back.editor && back.shift); assert.equal((await snapshot()).focus, false);
    await noHint(); await show(value);
    const accessItem = page.getByText('Read Only', { exact: true });
    const modelItem = page.getByRole('menuitem', { name: /\bModel\b.*\bScripted fixture\b/i });
    for (const [control, item] of [[access, accessItem], [model, modelItem]]) {
      await control.focus(); await control.click(); await item.waitFor({ state: 'visible' });
      await noHint(); assert.equal((await press('Escape')).editor, false);
      await item.waitFor({ state: 'hidden' });
      await draft(''); await editor.focus(); await showHint();
    }
    assert.deepEqual(counts(), before); assert.equal(readsStarted, readCount);
    await observe('UC-009 blur/reverse/pointer/access/model left one cached offer; refocus restored the hint');
  };
  uc['UC-010'] = async () => {
    await page.setViewportSize(wide); await useTheme(page, 'dark'); await failedOffer();
    const a = await sid(), aBase = await capture('UC-010-dark-1340x880-empty-A');
    await page.setViewportSize(narrow); await failedOffer();
    const narrowBase = await capture('UC-010-dark-760x880-empty');
    await offer('wrapped'); await editor.focus(); await showHint();
    const wrapped = await capture('UC-010-dark-760x880-before-escape');
    assert.ok(wrapped.ghost.painted && wrapped.ghost.lines.length > 1);
    const before = counts(); await press('Escape'); await hidden();
    assertRestored(narrowBase, await capture('UC-010-dark-760x880-after-escape'));
    assert.ok((await nativeTraversal()).editor); assert.equal((await snapshot()).focus, false); assert.deepEqual(counts(), before);
    await page.setViewportSize(wide);
    await until(async () => {
      const bounds = await card.boundingBox(); return bounds && Math.abs(bounds.width - aBase.card.w) <= 1;
    }, 'native card back at its wide baseline after sidebar reflow');
    const blank = await newSession(); await failedOffer();
    const blankBase = await capture('UC-010-dark-1340x880-empty-B');
    await selectSession(a); const { k: shown } = await offer('short');
    await editor.focus(); await showHint(); await selectSession(blank); await hidden();
    const selected = await capture('UC-010-dark-1340x880-switched-to-empty-B');
    assert.equal(selected.sessionId, blank); assertRestored(blankBase, selected);
    await selectSession(a); await show(cases.short[2]);
    const failed = await failedOffer(); await probe(shown, 204);
    assertRestored(aBase, await capture('UC-010-dark-1340x880-failed-A'));
    const n = counts(), from = wire.length;
    await page.reload({ waitUntil: 'domcontentloaded' }); await editor.waitFor(); await until(async () => await sid() === a, 'reloaded failed Session A');
    await until(() => wire.slice(from).some(r => r.sessionId === a && r.endSeq === failed.endSeq && r.status === 204), 'reconnect failed result stayed 204');
    await hidden(); assertRestored(aBase, await capture('UC-010-dark-1340x880-reconnected-A'));
    assert.deepEqual(counts(), n);
    await observe('UC-010 Escape, session switch, invalidation and reconnect restored native presentation; deselection is shared with UC-006');
  };
  const scriptedModel = card.getByRole('button', { name: /^Select model, current Scripted fixture$/i });
  const flashModel = card.getByRole('button', { name: /^Select model, current DeepSeek Flash\b/i });
  const flashMenuItem = page.getByRole('menuitem', { name: /^Model.*DeepSeek Flash/i });
  const maxMenuItem = page.getByRole('menuitem', { name: /^Effort.*Max\b/i });
  let scriptedSession, flashSession;
  async function assertFlashMax() {
    assert.equal(await sid(), flashSession);
    await flashModel.click();
    await flashMenuItem.waitFor(); await maxMenuItem.waitFor();
    await page.keyboard.press('Escape'); await flashMenuItem.waitFor({ state: 'hidden' });
  }
  const flashWireCount = lane => records.filter(r => r.flash === 'wire' && r.lane === lane).length;
  const flashCounts = () => ({ ...counts(), scriptForeground: records.filter(r => r.adapter === 'foreground').length,
    foreground: flashWireCount('foreground'), prediction: flashWireCount('side'), reads: readsStarted, responses: wire.length });
  const byKey = (row, k) => row.sessionId === k.sessionId && row.turn === k.turn && row.endSeq === k.endSeq;
  async function flashTurn(example, status) {
    await assertFlashMax();
    const before = flashCounts(), t = await send(example);
    const rows = () => records.slice(t.from).filter(r => r.example === example && r.sessionId === t.id);
    const observation = (phase, lane) => until(() => rows().find(r => r.flash === phase && r.lane === lane), `${example}: real ${lane} ${phase}`);
    const foreground = await observation('wire', 'foreground');
    assert.deepEqual([foreground.provider, foreground.model, foreground.thinking, foreground.outputConfig, foreground.effort],
      [flashRoute.provider, flashRoute.model, 'enabled', true, 'max']);
    if (example === 'flash-offer') {
      assert.ok(!records.slice(t.from).some(r => r.sessionId === t.id && r.event === 'turn/end'));
      assert.equal(rows().filter(r => r.flash === 'finish').length, 0);
      assert.equal(flashWireCount('side'), before.prediction); assert.equal(side(), before.side);
      assert.equal(readsStarted, before.reads); await hidden();
      log('Flash foreground terminal held', { example, sessionId: t.id, turn: foreground.turn, predictions: 0 });
      await f.release(example);
    }
    const k = await end(t), sideRequest = await observation('wire', 'side');
    const foreFinish = await observation('finish', 'foreground'), sideFinish = await observation('finish', 'side');
    const legacy = example === 'flash-legacy';
    assert.deepEqual([sideRequest.provider, sideRequest.model, sideRequest.thinking, sideRequest.outputConfig, sideRequest.effort, sideRequest.maxTokens, sideRequest.legacy],
      [flashRoute.provider, flashRoute.model, legacy ? 'enabled' : 'disabled', legacy, legacy ? 'high' : null, 128, legacy]);
    assert.equal(foreground.turn, k.turn); assert.ok(byKey(sideRequest, k) && byKey(sideFinish, k));
    assert.equal(foreFinish.request, foreground.request); assert.equal(sideFinish.request, sideRequest.request);
    assert.deepEqual([foreFinish.wireStop, foreFinish.kind], ['end_turn', 'stop']);
    assert.deepEqual([sideFinish.wireStop, sideFinish.kind, sideFinish.block, sideFinish.outputTokens],
      status === 200 ? ['end_turn', 'stop', 'text', 8] : ['max_tokens', 'max-tokens', legacy ? 'reasoning' : 'text', 128]);
    const committed = rows().find(r => r.event === 'turn/end' && r.seq === k.endSeq);
    assert.ok(rows().some(r => r.event === 'assistant/message' && r.turn === k.turn && r.flashRoute === true), 'real assistant event committed the exact Flash route');
    const ordering = [foreground, foreFinish, committed, sideRequest, sideFinish].map(r => records.indexOf(r));
    assert.ok(ordering.every((index, i) => index >= 0 && (!i || index > ordering[i - 1])), 'foreground finish, real turn commit and side call must be ordered');
    const read = await until(() => wire.slice(before.responses).find(r => byKey(r, k)), `${example}: keyed authenticated result`);
    assert.equal(read.status, status);
    const after = flashCounts();
    assert.deepEqual(after, { ...before, users: before.users + 1, starts: before.starts + 1, ends: before.ends + 1,
      foreground: before.foreground + 1, prediction: before.prediction + 1, reads: before.reads + 1, responses: before.responses + 1 });
    log('Flash completed: one foreground, one same-route prediction, one keyed read', { example, ...k, status, foreground: 1, prediction: 1, reads: 1 });
    return after;
  }
  uc['UC-011'] = async () => {
    scriptedSession = await sid(); await scriptedModel.waitFor();
    flashSession = await newSession(); await scriptedModel.click();
    await page.getByRole('menuitem', { name: /^Model.*Scripted fixture/i }).click();
    await page.getByRole('menuitemradio', { name: /^DeepSeek Flash$/i }).click();
    await flashModel.click();
    await page.getByRole('menuitem', { name: /^Effort/i }).click();
    await page.getByRole('menuitemradio', { name: /^Max\b/i }).click();
    const n = await flashTurn('flash-offer', 200), expected = cases['flash-offer'][2];
    await draft(''); await editor.focus(); await show(expected); await showHint(); assert.ok(await sendButton.isDisabled());
    await shot('UC-011-flash-max-before-tab');
    const event = await press('Tab'); assert.ok(event.editor && event.consumed);
    await draft(expected); await hidden(); assert.ok(await sendButton.isEnabled());
    const accepted = await snapshot();
    assert.ok(accepted.focus && accepted.collapsed); assert.equal(accepted.offset, expected.length);
    assert.deepEqual(flashCounts(), n);
    await shot('UC-011-flash-max-after-tab');
    await page.keyboard.type(' In more detail, please.'); await draft(expected + ' In more detail, please.');
    await assertFlashMax(); assert.deepEqual(flashCounts(), n);
    log('UC-011 Flash/Max preserved; Tab inserted and edited without sending or reading', { sessionId: flashSession, caret: accepted.offset, nativeEdit: true, counts: n });
  };
  uc['UC-012'] = async () => {
    for (const example of ['flash-legacy', 'flash-truncated']) {
      const n = await flashTurn(example, 204);
      await draft(''); await editor.focus(); await hidden(); assert.ok(await sendButton.isDisabled());
      await shot(`UC-012-${example}-before-tab`);
      const event = await nativeTraversal(); assert.ok(event.editor && !event.consumed);
      assert.equal((await snapshot()).focus, false); await hidden();
      await shot(`UC-012-${example}-after-tab`);
      await type('Native editing still works.'); await draft('Native editing still works.');
      await assertFlashMax(); assert.deepEqual(flashCounts(), n);
      log('UC-012 204 left native Tab and editing; no retry, fallback or read', { example, sessionId: flashSession, nativeEdit: true, counts: n });
    }
    assert.deepEqual(wire.filter(r => r.sessionId === flashSession).map(r => r.status), [200, 204, 204]);
    await selectSession(scriptedSession); await scriptedModel.waitFor();
    log('Original Scripted session restored before unload', { sessionId: scriptedSession });
  };
  uc['UC-006'] = async () => {
    await page.setViewportSize(wide);
    const before = side(); await failedOffer();
    await type('Editing after the failure.'); await draft('Editing after the failure.'); assert.equal(side(), before + 1);
    await observe('UC-006 error did not block edits or retry');
    const { k: rk } = await offer('recover'); await editor.focus(); await showHint(); assert.ok((await press('Tab')).consumed);
    await draft(cases.recover[2]); await hidden(); const acceptedId = await sid();
    const paintedId = await newSession(); await failedOffer();
    const base = await measureComposer(f, card); assertEmpty(base);
    const restoreLabel = `UC-010-${base.theme}-${wide.width}x${wide.height}`;
    logComposer(log, `${restoreLabel}-unload-baseline`, base); await shot(`${restoreLabel}-unload-baseline`);
    const { k: paintedKey } = await offer('wrapped');
    await newSession(); const held = await send('unload'), hk = await end(held);
    await signal('unload', 'hold', 'side', held.from); await hidden();
    await selectSession(paintedId); await show(cases.wrapped[2]); await editor.focus(); await showHint();
    const painting = await capture(`${restoreLabel}-before-disable`);
    assert.ok(painting.ghost?.painted && painting.hint && !painting.placeholder?.painted);
    assert.ok(!records.slice(held.from).some(r => r.adapter === 'abort' && r.example === 'unload'), 'The held job remains pending until actual deselection');
    const sideBeforeDisable = side(); await f.disable(); await signal('unload', 'abort', 'side', held.from); await f.release('unload');
    const fin = await signal('unload', 'finish', 'side', held.from); assert.ok(fin.late);
    await probe(hk, 404); await probe(rk, 404); await probe(paintedKey, 404);
    await until(async () => !await page.locator('[data-next-prompt-ghost], [data-next-prompt-hint]').count(), 'client presentation actually unmounted');
    assertRestored(base, await capture(`${restoreLabel}-disabled-restored`));
    await editor.focus(); assert.ok((await nativeTraversal()).editor); assert.equal((await snapshot()).focus, false);
    await observe('UC-010 actual deselection removed a painted ghost and restored the empty composer and native Tab');
    const reads = readsStarted, responses = wire.length;
    await selectSession(acceptedId); await draft(cases.recover[2]); await hidden(); await editor.focus();
    const noHandler = await nativeTraversal(); assert.ok(noHandler.editor && !noHandler.consumed); assert.equal((await snapshot()).focus, false);
    await editor.focus(); await page.keyboard.press('Meta+ArrowRight'); await type(' Edited.'); await draft(cases.recover[2] + ' Edited.');
    const t = await send('disabled'); await end(t); await hidden(); assert.equal(side(), sideBeforeDisable);
    assert.deepEqual([readsStarted, wire.length], [reads, responses], 'no new reads after unload');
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
