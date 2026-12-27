window.__ModuleLoader__.load({
  id: '@rohanawhad/dsh-next-prompt',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const OVERLAY = 'conversation.input.overlay';
    const RIGHT = 'conversation.input.right';
    const NS = 'nextPrompt';
    const number = n => Number.isSafeInteger(n) && n >= 0;
    const sameKey = (a, b) => a === b || (!!a && !!b && a.sessionId === b.sessionId && a.turn === b.turn && a.endSeq === b.endSeq);

    /** @typedef {{sessionId:string, turn:number, endSeq:number}} ReplyKey */
    /** @typedef {{v:1, key:ReplyKey, text:string}} Offer */
    function validOffer(value, key) {
      const text = value?.text;
      return value?.v === 1 && !!key && typeof key.sessionId === 'string' && key.sessionId.length > 0 && key.sessionId.length <= 256 &&
        number(key.turn) && number(key.endSeq) && sameKey(value.key, key) && typeof text === 'string' && text.length <= 1024 &&
        text.length > 0 && text.trim() === text && [...text].length <= 512 &&
        !/[\p{Cc}\p{Cs}\u2028\u2029\uE100-\uE11D\uFFFC]/u.test(text);
    }

    async function readExisting(key, signal) {
      const url = new URL('api/dsh-next-prompt/v1/result', document.baseURI);
      url.search = new URLSearchParams({ sessionId: key.sessionId, turn: key.turn, endSeq: key.endSeq });
      const response = await fetch(url, { method: 'GET', mode: 'same-origin', credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal });
      return response.status === 200 ? response.json() : undefined;
    }

    // Only three durable boundaries matter. A token append never materializes the loaded window.
    function latestBoundary(entries, sessionId) {
      for (let i = entries.length - 1; i >= 0; i--) {
        const { type, event } = entries[i];
        if (type !== 'event' || !number(event.seq)) continue;
        if (event.type === 'turn/end') {
          const key = event.data.reason?.kind === 'completed' && number(event.data.turn)
            ? { sessionId, turn: event.data.turn, endSeq: event.seq } : undefined;
          return { seq: event.seq, key };
        }
        if (event.type === 'turn/start' || (event.type === 'user/message' && event.surfaceOp === 'append' && event.data.role === 'user')) return { seq: event.seq };
      }
    }

    /** One borrowed reader per mounted binding; never acquire/open a Session or generate on read. */
    function offerFeed(binding, generation, isCurrent, read = readExisting) {
      const { sessionId, session, eventSource } = binding;
      const listeners = new Set();
      let offs, epoch, key, retired, controller, offer, revision = -1, watermark = -1;
      function publish(next) {
        if (offer === next) return;
        offer = next;
        for (const listener of [...listeners]) listener();
      }
      function clear() {
        controller?.abort();
        controller = key = undefined;
        publish(undefined);
      }
      function sync() {
        const nextEpoch = generation.getSnapshot();
        const state = session.getSnapshot();
        if (epoch !== nextEpoch || !isCurrent() || state.removed || state.openState !== 'open') {
          clear();
          revision = -1;
          epoch = nextEpoch;
        }
        if (!epoch || !isCurrent() || state.removed || state.openState !== 'open') return;
        const window = eventSource.getSnapshot();
        if (revision === window.revision) return;
        const full = revision < 0 || window.revision !== revision + 1 || window.change.kind === 'replace';
        revision = window.revision;
        if (!full && window.change.kind !== 'append') return;
        const boundary = latestBoundary(full ? window.entries : window.change.entries, sessionId);
        if (!full && (!boundary || boundary.seq <= watermark)) return;
        const next = boundary && boundary.seq >= watermark ? boundary.key : undefined;
        if (boundary) watermark = Math.max(watermark, boundary.seq);
        if (sameKey(next, key)) return;
        clear();
        key = next;
        if (!key || sameKey(retired, key)) return;
        const reader = controller = new AbortController();
        read(key, reader.signal).then(value => {
          if (controller === reader && isCurrent() && generation.getSnapshot() === nextEpoch && validOffer(value, next)) publish(value);
        }, () => {}); // Failed, malformed or cancelled reads leave the draft and Tab alone.
      }
      return {
        subscribe(listener) {
          listeners.add(listener);
          if (listeners.size === 1) {
            offs = [eventSource.subscribe(sync), generation.subscribe(sync), session.subscribe(sync)];
            sync();
          }
          return () => {
            listeners.delete(listener);
            if (listeners.size) return;
            offs.forEach(off => off());
            clear();
            revision = -1;
          };
        },
        current() {
          return isCurrent() && epoch === generation.getSnapshot() ? offer : undefined;
        },
        dismiss(expected) {
          if (offer === undefined || expected !== offer) return;
          retired = offer.key;
          publish(undefined);
        },
      };
    }

    function endSelection(editor, draft) {
      const doc = editor.ownerDocument;
      const sel = doc.getSelection();
      if (!sel?.isCollapsed || sel.rangeCount !== 1 || !editor.contains(sel.anchorNode) || editor.textContent !== draft) return false;
      const before = doc.createRange();
      before.selectNodeContents(editor);
      before.setEnd(sel.anchorNode, sel.anchorOffset);
      return before.toString() === draft;
    }

    // A mismatch retires the offer; temporary owners (even an empty open menu) only suspend it.
    function preview(feed, input, session, blocked) {
      const offer = feed.current();
      if (!offer || blocked || session.running || session.removed || session.openState !== 'open' || session.pendingSubmissions.length ||
          input.phase !== 'plain' || input.queue.length || input.attachmentIds.length || input.occurrences.length) return;
      if (!offer.text.startsWith(input.draft)) { feed.dismiss(offer); return; }
      const suffix = offer.text.slice(input.draft.length);
      if (suffix) return { offer, suffix, draft: input.draft, rev: input.draftRev };
    }

    function insertionSpan(actions, { draft, rev }) {
      const span = actions.captureInsertion();
      if (span && number(rev) && span.draftRev === rev && span.start === draft.length && span.end === span.start) return span;
    }

    function handleKey(event, editor, live, painted, actions, feed) {
      if (event.type !== 'keydown') return;
      const { gesture: g, context } = event;
      if ((g.code !== 'Tab' && g.code !== 'Escape') || g.control || g.alt || g.shift || g.meta || g.repeat || g.composing ||
          g.defaultPrevented || context.modal !== null || context.region !== 'editable' || context.target !== editor || editor.ownerDocument.activeElement !== editor) return;
      const next = live();
      if (!next || next.offer !== painted?.offer || next.rev !== painted.rev || next.suffix !== painted.suffix) return;
      if (g.code === 'Escape') { feed.dismiss(next.offer); return; }
      if (!endSelection(editor, next.draft)) return;
      const span = insertionSpan(actions, next);
      if (span && actions.insertText(next.suffix, span) === true) {
        feed.dismiss(next.offer);
        event.consume();
      }
    }

    // A paint-only mirror starts at the native line origin, including after scrolling.
    function textLayout(anchor, editor, scroll, draft) {
      if (editor.textContent !== draft || !scroll.clientWidth || !scroll.clientHeight) return;
      const base = anchor.getBoundingClientRect(), box = editor.getBoundingClientRect(), clip = scroll.getBoundingClientRect();
      const clipLeft = clip.left + scroll.clientLeft, clipTop = clip.top + scroll.clientTop;
      const css = getComputedStyle(editor), px = prop => parseFloat(css[prop]) || 0;
      const left = px('borderLeftWidth') + px('paddingLeft'), right = px('borderRightWidth') + px('paddingRight');
      const top = px('borderTopWidth') + px('paddingTop'), width = box.width - left - right;
      if (width <= 0) return;
      const line = editor.firstElementChild ?? editor;
      if (draft) {
        const doc = editor.ownerDocument;
        const tail = doc.createTreeWalker(editor, NodeFilter.SHOW_TEXT).lastChild();
        if (!tail) return;
        const range = doc.createRange();
        range.setStart(tail, tail.length);
        range.collapse(true);
        const caret = range.getBoundingClientRect();
        if (!caret.height || caret.bottom <= clipTop || caret.top >= clipTop + scroll.clientHeight) return;
      }
      const { fontFamily, fontSize, fontWeight, fontStyle, fontStretch, fontKerning, fontFeatureSettings,
        letterSpacing, wordSpacing, lineHeight, textAlign, whiteSpace, wordBreak, overflowWrap, tabSize } = getComputedStyle(line);
      return {
        clip: { left: clipLeft - base.left, top: clipTop - base.top, width: scroll.clientWidth, height: scroll.clientHeight },
        body: { left: box.left + left - clipLeft, top: box.top + top - clipTop, width,
          fontFamily, fontSize, fontWeight, fontStyle, fontStretch, fontKerning, fontFeatureSettings,
          letterSpacing, wordSpacing, lineHeight, textAlign, whiteSpace, wordBreak, overflowWrap, tabSize },
        heightInset: css.boxSizing === 'border-box' ? top + px('paddingBottom') + px('borderBottomWidth') : 0,
      };
    }

    // Only this painted occurrence may hide its empty placeholder or size its native text region.
    function presentationCSS(id, empty, height) {
      const scroll = `[data-composer-card]:has(> [data-composer-overlay] [data-next-prompt-paint="${id}"]) > [data-input-scroll]`;
      return `${empty ? `${scroll} > * > [data-composer-placeholder] { visibility: hidden; }` : ''}
        ${height > 0 ? `${scroll} > * > [data-composer-input] { height: ${height}px; }` : ''}`;
    }

    function hintsByCard() {
      const cards = new WeakMap();
      return card => {
        if (!cards.has(card)) {
          let binding;
          const listeners = new Set();
          cards.set(card, {
            current: () => binding,
            publish(next) {
              if (next === binding) return;
              binding = next;
              for (const notify of [...listeners]) notify();
            },
            subscribe(notify) { listeners.add(notify); return () => listeners.delete(notify); },
          });
        }
        return cards.get(card);
      };
    }

    function observeComposer({ ctx, binding, actions, feed, anchor, painted, update }) {
      const { sessionId, session, ctx: scope } = binding;
      const card = anchor.closest('[data-composer-card]');
      const scroll = card?.querySelector(':scope > [data-input-scroll]');
      const editor = scroll?.querySelector('[data-composer-input]');
      if (!editor || anchor.closest('[data-composer-overlay]')?.parentElement !== card || ctx.sessions.binding(sessionId) !== binding) return;
      const occurrence = card.closest('[data-conversation-session]');
      const input = scope.get('conversation').input.for(scope).state;
      const menu = () => ctx.get('inputTriggers')?.sessionOf(scope).menu;
      const popup = () => ctx.get('commandUi')?.popupFor(scope).state;
      const status = ctx.uiSession.sessionStatus;
      const doc = editor.ownerDocument;
      function live() {
        if (!feed.current() || ctx.sessions.binding(sessionId) !== binding || !occurrence || occurrence.dataset.conversationSession !== sessionId ||
            editor.closest('[data-conversation-session]') !== occurrence || editor.closest('[data-composer-card]') !== card ||
            anchor.closest('[data-composer-card]') !== card || !anchor.isConnected || !editor.isConnected || !editor.isContentEditable ||
            editor.closest('[inert], [hidden], [aria-hidden="true"], [aria-disabled="true"]') || editor.hasAttribute('data-composer-composing') ||
            !editor.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
        return preview(feed, input.getSnapshot(), session.getSnapshot(), menu()?.getSnapshot().open || popup()?.getSnapshot().open ||
          status.getSnapshot().get(sessionId)?.pendingInteraction !== undefined);
      }
      function refresh() {
        const next = live();
        if (!next || (doc.activeElement === editor && !endSelection(editor, next.draft))) { update(null); return; }
        const layout = textLayout(anchor, editor, scroll, next.draft);
        update(layout ? { ...next, binding, layout, ready: doc.activeElement === editor && !!insertionSpan(actions, next) } : null);
      }
      const onSelection = () => { if (doc.activeElement === editor) refresh(); };
      const off = [feed, input, session, menu(), popup(), status].filter(Boolean).map(store => store.subscribe(refresh));
      off.push(ctx.shortcuts.observeFixedInput(event => handleKey(event, editor, live, painted.current, actions, feed)));
      const resize = new ResizeObserver(refresh);
      resize.observe(editor);
      resize.observe(scroll);
      const mutation = new MutationObserver(refresh);
      const attrs = { attributes: true, attributeFilter: ['inert', 'hidden', 'aria-hidden', 'aria-disabled', 'contenteditable', 'data-composer-composing'] };
      mutation.observe(editor, { ...attrs, characterData: true, childList: true, subtree: true });
      for (let node = editor.parentElement; node && occurrence?.contains(node); node = node.parentElement) mutation.observe(node, attrs);
      doc.addEventListener('selectionchange', onSelection);
      editor.addEventListener('focus', refresh);
      editor.addEventListener('blur', refresh);
      scroll.addEventListener('scroll', refresh);
      refresh();
      return () => {
        off.forEach(dispose => dispose());
        mutation.disconnect();
        resize.disconnect();
        doc.removeEventListener('selectionchange', onSelection);
        editor.removeEventListener('focus', refresh);
        editor.removeEventListener('blur', refresh);
        scroll.removeEventListener('scroll', refresh);
        painted.current = null;
      };
    }

    function Overlay({ ctx, binding, feed, inputActions, hintFor }) {
      const id = React.useId(), anchor = React.useRef(null), body = React.useRef(null);
      const painted = React.useRef(null), hint = React.useRef(null);
      const [view, update] = React.useState(null), [height, setHeight] = React.useState(0);
      React.useLayoutEffect(() => {
        const card = anchor.current.closest('[data-composer-card]');
        if (!card) return;
        const channel = hint.current = hintFor(card);
        const dispose = observeComposer({ ctx, binding, feed, actions: inputActions, anchor: anchor.current, painted, update });
        return () => { dispose?.(); channel.publish(undefined); hint.current = null; };
      }, [ctx, binding, feed, inputActions, hintFor]);
      const visible = view?.binding === binding && feed.current() === view.offer ? view : null;
      const showing = visible !== null;
      React.useLayoutEffect(() => {
        if (!body.current) return;
        const text = body.current;
        const resize = new ResizeObserver(() => setHeight(text.getBoundingClientRect().height));
        resize.observe(text);
        return () => resize.disconnect();
      }, [showing]);
      React.useLayoutEffect(() => {
        const measured = body.current?.getBoundingClientRect().height ?? 0;
        setHeight(measured);
        painted.current = measured > 0 ? visible : null;
        hint.current?.publish(painted.current?.ready ? binding : undefined);
      });
      return h('div', { ref: anchor, 'aria-hidden': true, style: { position: 'absolute', inset: '0 0 auto', pointerEvents: 'none', userSelect: 'none' } }, visible &&
        h(React.Fragment, null,
          h('div', { 'data-next-prompt-paint': id, style: { ...visible.layout.clip, position: 'absolute', overflow: 'hidden' } },
            h('div', { ref: body, dir: 'auto', style: { ...visible.layout.body, position: 'absolute', color: 'var(--dsw-alias-label-caption, var(--dsw-alias-label-tertiary))' } },
              visible.draft && h('span', { style: { color: 'transparent' } }, visible.draft),
              h('span', { 'data-next-prompt-ghost': '' }, visible.suffix))),
          h('style', null, presentationCSS(id, visible.draft === '', height ? height + visible.layout.heightInset : 0))));
    }

    function hintPosition(row, model, label, occupied, compact = false) {
      if (!model.width || !model.height || !label.width || !label.height) return null;
      const right = model.left - (compact ? 0.5 : 6), left = right - label.width;
      const top = model.top + (model.height - label.height) / 2, bottom = top + label.height;
      if (left < row.left + 4 || top < row.top || bottom > row.bottom || occupied.some(rect =>
        rect.width && rect.height && rect.right + (compact ? 0.5 : 3) > left && rect.left < right && rect.bottom > top && rect.top < bottom)) return null;
      return { left, top };
    }

    function Hint({ binding, hintFor, t }) {
      const anchor = React.useRef(null), label = React.useRef(null), stacked = React.useRef(null);
      const [ready, setReady] = React.useState(null), [position, setPosition] = React.useState(null);
      const eligible = Boolean(binding && ready === binding), tab = t('tab'), insert = t('insert');
      React.useLayoutEffect(() => {
        const card = anchor.current.closest('[data-composer-card]');
        if (!card) return;
        const hint = hintFor(card), sync = () => setReady(hint.current());
        const off = hint.subscribe(sync);
        sync();
        return off;
      }, [hintFor]);
      React.useLayoutEffect(() => {
        if (!eligible) { setPosition(null); return; }
        const frame = anchor.current, text = label.current, compactText = stacked.current;
        const row = frame.closest('[data-composer-card]')?.querySelector(':scope > [data-input-scroll]')?.nextElementSibling;
        if (!row?.contains(frame)) { setPosition(null); return; }
        // Skip slot wrappers. The pinned right seat and the following model share one native group.
        const refresh = () => {
          let model, group = frame.parentElement;
          while (group && group !== row) {
            model = group.lastElementChild?.querySelector('button[aria-haspopup="menu"]');
            if (model && (frame.compareDocumentPosition(model) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
            group = group.parentElement;
          }
          const bounds = frame.getBoundingClientRect();
          let next = null;
          if (group && group !== row && model && bounds.width && bounds.height) {
            const rowBox = row.getBoundingClientRect(), modelBox = model.getBoundingClientRect();
            const occupied = [row.firstElementChild, ...group.children].filter(node => node && !node.contains(frame) && !node.contains(model))
              .map(node => node.getBoundingClientRect());
            const regular = hintPosition(rowBox, modelBox, text.getBoundingClientRect(), occupied);
            const point = regular ?? hintPosition(rowBox, modelBox, compactText.getBoundingClientRect(), occupied, true);
            if (point) next = { left: (point.left - bounds.left) * frame.clientWidth / bounds.width,
              top: (point.top - bounds.top) * frame.clientHeight / bounds.height, compact: !regular };
          }
          setPosition(old => old?.left === next?.left && old?.top === next?.top && old?.compact === next?.compact ? old : next);
        };
        const resize = new ResizeObserver(refresh);
        for (const node of [frame, text, compactText, row, ...row.children]) resize.observe(node);
        const mutation = new MutationObserver(refresh);
        mutation.observe(row, { attributes: true, attributeFilter: ['data-model-compact', 'hidden'], childList: true, subtree: true });
        refresh();
        return () => { resize.disconnect(); mutation.disconnect(); };
      }, [eligible, tab, insert]);
      function renderLabel(compact) {
        const shown = position?.compact === compact;
        return h('span', { ref: compact ? stacked : label, 'data-next-prompt-hint': shown ? '' : undefined, style: {
          position: 'absolute', left: shown ? position.left : 0, top: shown ? position.top : 0,
          visibility: shown ? 'visible' : 'hidden', display: 'inline-flex', alignItems: 'center',
          flexDirection: compact ? 'column' : 'row', gap: compact ? '1px' : '4px', whiteSpace: 'nowrap',
          color: 'var(--dsw-alias-label-secondary)', fontSize: compact ? '9px' : '11px', lineHeight: compact ? '10px' : '16px',
        } }, h('kbd', { style: { font: 'inherit', fontSize: compact ? '10px' : '11px', lineHeight: compact ? '11px' : '14px',
          paddingInline: compact ? '2px' : '4px', borderRadius: '4px', border: '1px solid var(--dsw-alias-border-l2)' } }, tab),
        ' ', h('span', { style: compact ? { letterSpacing: '-0.2px' } : undefined }, insert));
      }
      return h('span', { ref: anchor, 'aria-hidden': true, style: { position: 'absolute', inset: 0, pointerEvents: 'none', userSelect: 'none' } },
        eligible && h(React.Fragment, null, renderLabel(false), renderLabel(true)));
    }

    function apply(ctx) {
      const feeds = new WeakMap(), hintFor = hintsByCard();
      const inject = id => ({ binding: ctx.sessions.binding(id) });
      ctx.effect(() => ctx.locale.register(NS, { en: { tab: 'Tab', insert: 'Insert' }, zh: { tab: 'Tab', insert: '插入' } }));
      ctx.slots.inject(RIGHT, () => ctx.slots.register({ name: RIGHT, id: 'next-prompt-hint', order: 10, locale: NS, inject },
        props => h(Hint, { ...props, hintFor })));
      ctx.slots.inject(OVERLAY, () => ctx.slots.register({ name: OVERLAY, id: 'next-prompt', order: 10, inject }, function Entry(props) {
        const gen = ctx.connection.generation;
        const epoch = React.useSyncExternalStore(gen.subscribe, gen.getSnapshot);
        const { binding } = props;
        if (!epoch || !binding || ctx.sessions.binding(props.sessionId) !== binding) return null;
        if (!feeds.has(binding)) feeds.set(binding, offerFeed(binding, gen, () => ctx.sessions.binding(props.sessionId) === binding));
        return h(Overlay, { ...props, key: `${props.sessionId}:${epoch.id}`, ctx, hintFor, feed: feeds.get(binding) });
      }));
    }

    return { inject: ['slots', 'sessions', 'uiSession', 'uiSession.sessionStatus', 'conversation', 'connection', 'shortcuts', 'locale'], apply,
      testing: { validOffer, readExisting, offerFeed, endSelection, preview, handleKey, textLayout, presentationCSS, hintsByCard, hintPosition, observeComposer } };
  },
});
