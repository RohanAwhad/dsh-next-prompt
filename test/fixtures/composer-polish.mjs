import assert from 'node:assert/strict';

export const wide = { width: 1340, height: 880 };
export const narrow = { width: 760, height: 880 };
export const themes = ['light', 'dark'];

export async function useTheme(page, theme) {
  await page.emulateMedia({ colorScheme: theme });
  await page.waitForFunction(expected => matchMedia(`(prefers-color-scheme: ${expected})`).matches &&
    getComputedStyle(document.documentElement).colorScheme === expected, theme);
}

/** Read Chrome's actual AX textbox, not the visual placeholder or a plugin node. */
async function textbox(f, sessionId) {
  const cdp = await f.context.newCDPSession(f.page);
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const selector = `[data-conversation-session=${JSON.stringify(sessionId)}] [data-composer-input][contenteditable=true]`;
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  assert.ok(nodeId, 'Native textbox must exist in the measured Session');
  const { nodes: [node] } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
  await cdp.detach();
  assert.ok(node && !node.ignored && node.role?.value === 'textbox' && node.name?.value, 'Expected a named, exposed native textbox');
  return { name: node.name.value, value: node.value?.value ?? '' };
}

/** Measure the actual DOM for this card, at rest after native layout and font loading. */
export async function measureComposer(f, card) {
  const state = await card.evaluate(async c => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const base = c.getBoundingClientRect();
    const relative = r => ({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height });
    const bounds = el => relative(el.getBoundingClientRect());
    const paints = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const ink = el => {
      let opacity = 1;
      for (let node = el; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
      return { color: getComputedStyle(el).webkitTextFillColor, opacity };
    };
    const text = el => {
      if (!el) return null;
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), glyphs = [], lines = [];
      let start = 0, first;
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        const r = document.createRange();
        for (let i = 0; i < node.length;) {
          const next = i + (node.data.codePointAt(i) > 0xffff ? 2 : 1);
          r.setStart(node, i); r.setEnd(node, next);
          const b = relative(r.getBoundingClientRect());
          if (b.w > 0 && b.h > 0) {
            first ??= node.parentElement;
            glyphs.push({ start: start + i, end: start + next, ...b });
            const line = lines.at(-1);
            if (line?.y === b.y) {
              line.end = start + next;
              line.x = Math.min(line.x, b.x);
              line.right = Math.max(line.right, b.x + b.w);
              line.bottom = Math.max(line.bottom, b.y + b.h);
            } else lines.push({ start: start + i, end: start + next, x: b.x, y: b.y, right: b.x + b.w, bottom: b.y + b.h });
          }
          i = next;
        }
        start += node.length;
      }
      return { value: el.textContent, painted: paints(el) && glyphs.length > 0, ink: ink(first ?? el),
        direction: getComputedStyle(first ?? el).direction, glyphs, lines };
    };
    const editor = c.querySelector('[data-composer-input]');
    const scroll = c.querySelector('[data-input-scroll]');
    // The pinned host mounts its toolbar immediately after the native scrollport.
    const row = scroll.nextElementSibling;
    const commands = row.querySelector('button[aria-haspopup=listbox]');
    const access = row.querySelector('button[aria-label^="Access mode, current:"]');
    const model = row.querySelector('button[aria-label^="Select model"]');
    const send = row.querySelector('button[aria-label="Send message"]');
    const controls = { commands, access, model, send };
    if (Object.values(controls).some(el => !el || !paints(el))) throw new Error('Expected the visible native command/access/model/Send row');
    const controlBounds = Object.fromEntries(Object.entries(controls).map(([key, el]) => [key, bounds(el)]));
    const ghost = c.querySelector('[data-next-prompt-ghost]'), hint = c.querySelector('[data-next-prompt-hint]');
    const box = bounds(editor), css = getComputedStyle(editor);
    const insetLeft = parseFloat(css.paddingLeft) + parseFloat(css.borderLeftWidth);
    const insetRight = parseFloat(css.paddingRight) + parseFloat(css.borderRightWidth);
    const keycap = hint?.querySelector('kbd'), keyStyle = keycap && getComputedStyle(keycap);
    let ghostBlock = ghost, preModelSeat = hint?.parentElement;
    while (ghostBlock && ['inline', 'contents'].includes(getComputedStyle(ghostBlock).display)) ghostBlock = ghostBlock.parentElement;
    while (preModelSeat && !preModelSeat.contains(model)) preModelSeat = preModelSeat.parentElement;
    return {
      sessionId: c.closest('[data-conversation-session]').dataset.conversationSession,
      theme: getComputedStyle(document.documentElement).colorScheme,
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, scale: visualViewport.scale },
      card: bounds(c), background: getComputedStyle(c).backgroundColor, row: bounds(row), controls: controlBounds,
      compact: row.hasAttribute('data-model-compact'),
      bottom: base.height - Math.max(...Object.values(controlBounds).map(b => b.y + b.h)),
      scroll: bounds(scroll), contentHeight: scroll.scrollHeight, scrollWidth: scroll.scrollWidth, clientWidth: scroll.clientWidth,
      font: [css.fontFamily, css.fontSize, css.lineHeight, css.letterSpacing],
      usable: { x: box.x + insetLeft, w: box.w - insetLeft - insetRight },
      placeholder: text(c.querySelector('[data-composer-placeholder]')), ghost: text(ghost), draft: text(editor),
      ghostInOverlay: Boolean(ghost?.closest('[data-composer-overlay]')), ghostWidth: ghostBlock && bounds(ghostBlock).w,
      disabled: send.disabled,
      hint: hint && paints(hint) ? {
        box: bounds(hint), text: hint.innerText.replace(/\s/g, ''), key: keycap?.innerText,
        outlined: keyStyle && ((parseFloat(keyStyle.borderTopWidth) > 0 && !['none', 'hidden'].includes(keyStyle.borderTopStyle)) ||
          (parseFloat(keyStyle.outlineWidth) > 0 && keyStyle.outlineStyle !== 'none')),
        preModel: Boolean(preModelSeat && preModelSeat !== row && row.contains(preModelSeat) && !preModelSeat.contains(send)),
        modelFollows: Boolean(hint.compareDocumentPosition(model) & Node.DOCUMENT_POSITION_FOLLOWING),
      } : null,
    };
  });
  const ax = await textbox(f, state.sessionId);
  // Chromium may expose Lexical's empty line-break sentinel as the textbox value.
  const axEmptyLineBreak = state.draft.value === '' && ax.value === '\n';
  return { ...state, ax: axEmptyLineBreak ? { ...ax, value: '' } : ax, axEmptyLineBreak };
}

export function logComposer(log, label, state) {
  const lines = part => part && { ...part, glyphs: part.glyphs.length };
  log('native composer measurements', { label, ...state, placeholder: lines(state.placeholder), ghost: lines(state.ghost), draft: lines(state.draft) });
}

const near = (label, a, b) => assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1, `${label}: ${a} vs ${b} CSS px`);
const sameBounds = (label, a, b) => {
  for (const key of ['x', 'y', 'w', 'h']) near(`${label}.${key}`, a[key], b[key]);
};
const ends = box => ({ x: box.x + box.w, y: box.y + box.h });

function nativeRow(base, next) {
  assert.deepEqual(next.viewport, base.viewport);
  assert.equal(next.theme, base.theme);
  assert.deepEqual(next.font, base.font);
  assert.equal(next.compact, base.compact, 'Hint must not cause a native toolbar breakpoint');
  near('card width', next.card.w, base.card.w);
  near('text origin', next.usable.x, base.usable.x);
  near('usable text width', next.usable.w, base.usable.w);
  const growth = next.scroll.h - base.scroll.h;
  sameBounds('native row', next.row, { ...base.row, y: base.row.y + growth });
  near('only native text region may grow', next.card.h, base.card.h + growth);
  near('bottom below lowest control', next.bottom, base.bottom);
  for (const [key, box] of Object.entries(base.controls)) {
    sameBounds(`native ${key}`, next.controls[key], { ...box, y: box.y + growth });
  }
  assert.ok(next.scrollWidth <= next.clientWidth + 1, 'No horizontal text spill');
}

export function assertEmpty(state) {
  assert.ok(state.placeholder?.painted && state.placeholder.ink.opacity > 0 && state.placeholder.lines.length, 'Normal placeholder must be painted');
  assert.ok(!state.ghost?.painted && !state.hint && state.disabled, 'Empty native composer has no offer/hint or enabled Send');
  assert.equal(state.draft.value, ''); assert.equal(state.ax.value, '');
}

export function assertRestored(base, state) {
  assertEmpty(state);
  assert.equal(base.compact, false, 'Restoration cases use the expanded native toolbar');
  nativeRow(base, state);
  sameBounds('restored native scrollport', state.scroll, base.scroll);
  assert.equal(state.contentHeight, base.contentHeight);
  assert.deepEqual(state.ax, base.ax);
  assert.equal(state.placeholder.value, base.placeholder.value);
  assert.deepEqual(state.placeholder.ink, base.placeholder.ink);
  for (const key of ['x', 'y', 'right', 'bottom']) near(`restored placeholder ${key}`, state.placeholder.lines[0][key], base.placeholder.lines[0][key]);
}

export function assertPair(base, before, after, value, wrapped, { direction = 'ltr', responsive = false, compact = false } = {}) {
  assertEmpty(base);
  assert.equal(base.compact, compact, 'Baseline must exercise the expected native toolbar size');
  nativeRow(base, before); nativeRow(base, after);
  if (responsive) for (const state of [before, after]) {
    assert.deepEqual(state.row, base.row);
    assert.deepEqual(state.controls, base.controls);
    assert.deepEqual(state.scroll, base.scroll);
    assert.equal(state.bottom, base.bottom);
  }
  assert.equal(before.sessionId, base.sessionId); assert.equal(after.sessionId, base.sessionId);
  assert.deepEqual(before.ax, base.ax); assert.deepEqual(after.ax, { name: base.ax.name, value });
  assert.ok(before.ghost?.painted && before.ghostInOverlay, 'Ghost must be painted in the native overlay');
  assert.ok(!before.placeholder?.painted, 'Do not paint placeholder underneath the ghost');
  assert.equal(before.draft.value, ''); assert.equal(before.disabled, true);
  assert.equal(after.disabled, false); assert.ok(!after.ghost?.painted && !after.hint && !after.placeholder?.painted);
  assert.equal(before.ghost.value, value); assert.equal(after.draft.value, value);
  assert.deepEqual(before.ghost.ink, base.placeholder.ink, 'Exact native placeholder ink, including effective opacity');
  assert.deepEqual(after.draft.ink, base.draft.ink, 'Accepted text uses the normal native draft ink');
  assert.notDeepEqual(after.draft.ink, before.ghost.ink);
  assert.equal(before.ghost.direction, direction);
  assert.equal(after.draft.direction, direction);
  for (const edge of ['y', 'bottom']) near(`native placeholder and ghost baseline ${edge}`, before.ghost.lines[0][edge], base.placeholder.lines[0][edge]);
  if (direction === 'rtl') near('RTL preview begins at the native right edge', before.ghost.lines[0].right, base.usable.x + base.usable.w);
  else near('LTR preview begins at the native left edge', before.ghost.lines[0].x, base.placeholder.lines[0].x);
  near('ghost uses the whole editor text width', before.ghostWidth, before.usable.w);
  assert.equal(before.ghost.lines.length > 1, wrapped, 'Expected actual native line wrapping only in the wrapped case');
  const breaks = part => part.lines.map(({ start, end }) => [start, end]);
  assert.deepEqual(breaks(before.ghost), breaks(after.draft), 'Computed DOM line-break offsets must match exactly');
  assert.equal(before.ghost.glyphs.length, after.draft.glyphs.length);
  for (const [i, glyph] of before.ghost.glyphs.entries()) {
    const accepted = after.draft.glyphs[i];
    assert.equal(accepted.start, glyph.start); assert.equal(accepted.end, glyph.end);
    sameBounds(`glyph at offset ${glyph.start}`, glyph, accepted);
  }
  for (const [state, part] of [[before, before.ghost], [after, after.draft]]) {
    for (const line of part.lines) {
      assert.ok(line.x >= state.usable.x - 1 && line.right <= state.usable.x + state.usable.w + 1, 'Text fits the native editor width');
      assert.ok(line.y >= state.scroll.y - 1 && line.bottom <= ends(state.scroll).y + 1 && line.bottom <= state.row.y, 'All measured text lines stay above the controls and in the native text region');
    }
  }
  sameBounds('preview and accepted scrollport', before.scroll, after.scroll);
  sameBounds('preview and accepted toolbar', before.row, after.row);
  if (wrapped) assert.ok(before.scroll.h > base.scroll.h + 1);
  else near('one line needs no extra space', before.scroll.h, base.scroll.h);
  const h = before.hint, model = before.controls.model;
  assert.ok(h?.outlined && h.key === 'Tab' && h.text === 'TabInsert' && h.preModel && h.modelFollows, 'Expected outlined Tab and Insert in the native pre-model seat');
  assert.ok(ends(h.box).x <= model.x && h.box.y < ends(model).y && ends(h.box).y > model.y &&
    h.box.y >= before.row.y && ends(h.box).y <= ends(before.row).y, 'Hint fits immediately before the model, on the same native row');
}

export function assertThemeChange(light, dark) {
  assert.equal(light.theme, 'light'); assert.equal(dark.theme, 'dark');
  assert.notEqual(light.background, dark.background, 'Fixture followed native system-themed card colors');
  assert.notDeepEqual(light.placeholder.ink, dark.placeholder.ink, 'Native placeholder ink actually changed with system preference');
}
