window.__ModuleLoader__.load({
  id: '@local/dsh-next-prompt',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const OVERLAY = 'conversation.input.overlay';
    const ROOM = 'conversation.input.left';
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

    function handleKey(event, editor, live, painted, actions, feed) {
      if (event.type !== 'keydown') return;
      const { gesture: g, context } = event;
      if ((g.code !== 'Tab' && g.code !== 'Escape') || g.control || g.alt || g.shift || g.meta || g.repeat || g.composing ||
          g.defaultPrevented || context.modal !== null || context.region !== 'editable' || context.target !== editor || editor.ownerDocument.activeElement !== editor) return;
      const next = live();
      if (!next || next.offer !== painted?.offer || next.rev !== painted.rev || next.suffix !== painted.suffix) return;
      if (g.code === 'Escape') { feed.dismiss(next.offer); return; }
      if (!endSelection(editor, next.draft)) return;
      const span = actions.captureInsertion();
      if (!span || !number(next.rev) || span.draftRev !== next.rev || span.start !== next.draft.length || span.end !== span.start) return;
      if (actions.insertText(next.suffix, span) === true) {
        feed.dismiss(next.offer);
        event.consume();
      }
    }

    /** Borrow only geometry: no writes to the native input, placeholder, selection or layout. */
    function textLayout(anchor, editor, draft) {
      const doc = editor.ownerDocument;
      const card = anchor.closest('[data-composer-card]');
      const base = anchor.getBoundingClientRect(), box = editor.getBoundingClientRect();
      const css = getComputedStyle(editor);
      const left = box.left + parseFloat(css.paddingLeft), right = box.right - parseFloat(css.paddingRight);
      const line = parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.4;
      let top = box.top + parseFloat(css.paddingTop), indent = 0, direction = css.direction;
      const range = doc.createRange();
      if (draft) {
        const tail = doc.createTreeWalker(editor, NodeFilter.SHOW_TEXT).lastChild();
        if (!tail || editor.textContent !== draft) return;
        range.setStart(tail, tail.length);
        range.collapse(true);
        const caret = range.getBoundingClientRect();
        const clip = card.querySelector('[data-input-scroll]').getBoundingClientRect();
        if (!caret.height || caret.bottom <= clip.top || caret.top >= clip.bottom) return;
        direction = getComputedStyle(tail.parentElement).direction;
        top = caret.top - (line - caret.height) / 2;
        indent = direction === 'rtl' ? right - caret.right : caret.left - left;
      } else {
        const placeholder = card.querySelector('[data-composer-placeholder]');
        if (placeholder) {
          range.selectNodeContents(placeholder);
          const bounds = range.getBoundingClientRect();
          top = Math.max(top, bounds.bottom + (line - bounds.height) / 2 + 2, bounds.bottom + 2);
        }
      }
      return { left: left - base.left, top: top - base.top, width: right - left, textIndent: Math.max(0, indent), direction,
        fontFamily: css.fontFamily, fontSize: css.fontSize, fontWeight: css.fontWeight, letterSpacing: css.letterSpacing, lineHeight: `${line}px` };
    }

    // The overlay is a zero-height anchor. Only our own optional in-card seat reserves overflow;
    // native controls keep their place in the toolbar, and no host placeholder needs hiding.
    function reserveRoom(anchor) {
      const card = anchor.closest('[data-composer-card]');
      const room = card?.querySelector('[data-next-prompt-room]');
      if (!room) return;
      const body = anchor.firstElementChild;
      const scroll = card.querySelector('[data-input-scroll]');
      const extra = body && scroll ? body.getBoundingClientRect().bottom - scroll.getBoundingClientRect().bottom - parseFloat(getComputedStyle(card).rowGap) : 0;
      room.hidden = !(extra > 0);
      if (!room.hidden) {
        const buttonHeight = Math.max(0, ...Array.from(card.querySelectorAll('button'), el => el.getBoundingClientRect().height));
        room.style.height = `${Math.ceil(2 * (extra + 3) + buttonHeight)}px`;
      }
    }

    function observeComposer({ ctx, binding, actions, feed, anchor, painted, update }) {
      const { sessionId, session, ctx: scope } = binding;
      const card = anchor.closest('[data-composer-card]');
      const editor = card?.querySelector('[data-composer-input]');
      if (!editor || ctx.sessions.binding(sessionId) !== binding) return;
      const occurrence = card.closest('[data-conversation-session]');
      const input = scope.get('conversation').input.for(scope).state;
      const menu = () => ctx.get('inputTriggers')?.sessionOf(scope).menu;
      const popup = () => ctx.get('commandUi')?.popupFor(scope).state;
      const status = ctx.uiSession.sessionStatus;
      const doc = editor.ownerDocument;
      function live() {
        if (!feed.current() || ctx.sessions.binding(sessionId) !== binding || !occurrence || occurrence.dataset.conversationSession !== sessionId ||
            editor.closest('[data-conversation-session]') !== occurrence || editor.closest('[data-composer-card]') !== card || !editor.isConnected || !editor.isContentEditable ||
            editor.closest('[inert], [hidden], [aria-hidden="true"], [aria-disabled="true"]') || editor.hasAttribute('data-composer-composing') ||
            !editor.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
        return preview(feed, input.getSnapshot(), session.getSnapshot(), menu()?.getSnapshot().open || popup()?.getSnapshot().open ||
          status.getSnapshot().get(sessionId)?.pendingInteraction !== undefined);
      }
      function refresh() {
        const next = live();
        if (!next || (doc.activeElement === editor && !endSelection(editor, next.draft))) { update(null); return; }
        const layout = textLayout(anchor, editor, next.draft);
        update(layout ? { ...next, binding, layout } : null);
      }
      const onSelection = () => { if (doc.activeElement === editor) refresh(); };
      const off = [feed, input, session, menu(), popup(), status].filter(Boolean).map(store => store.subscribe(refresh));
      off.push(ctx.shortcuts.observeFixedInput(event => handleKey(event, editor, live, painted.current, actions, feed)));
      const resize = new ResizeObserver(refresh);
      resize.observe(editor);
      const mutation = new MutationObserver(refresh);
      const attrs = { attributes: true, attributeFilter: ['inert', 'hidden', 'aria-hidden', 'aria-disabled', 'contenteditable', 'data-composer-composing'] };
      mutation.observe(editor, { ...attrs, characterData: true, childList: true, subtree: true });
      for (let node = editor.parentElement; node && occurrence?.contains(node); node = node.parentElement) mutation.observe(node, attrs);
      doc.addEventListener('selectionchange', onSelection);
      editor.addEventListener('focus', refresh);
      editor.addEventListener('blur', refresh);
      card.querySelector('[data-input-scroll]')?.addEventListener('scroll', refresh);
      refresh();
      return () => {
        off.forEach(dispose => dispose());
        mutation.disconnect();
        resize.disconnect();
        doc.removeEventListener('selectionchange', onSelection);
        editor.removeEventListener('focus', refresh);
        editor.removeEventListener('blur', refresh);
        card.querySelector('[data-input-scroll]')?.removeEventListener('scroll', refresh);
        const room = card.querySelector('[data-next-prompt-room]');
        if (room) room.hidden = true;
        painted.current = null;
      };
    }

    function Overlay({ ctx, binding, feed, inputActions, t }) {
      const anchor = React.useRef(null), painted = React.useRef(null);
      const [view, update] = React.useState(null);
      React.useLayoutEffect(() => observeComposer({ ctx, binding, feed, actions: inputActions, anchor: anchor.current, painted, update }), [ctx, binding, feed, inputActions]);
      const visible = view?.binding === binding && feed.current() === view.offer ? view : null;
      React.useLayoutEffect(() => { painted.current = visible; reserveRoom(anchor.current); });
      return h('div', { ref: anchor, style: { position: 'absolute', inset: '0 0 auto', pointerEvents: 'none', userSelect: 'none' } }, visible &&
        h('div', { style: { ...visible.layout, position: 'absolute', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: 'var(--dsw-alias-label-secondary)' } },
          h('span', { 'data-next-prompt-ghost': '' }, visible.suffix),
          h('small', { 'data-next-prompt-hint': '', style: { display: 'inline-block', marginInlineStart: '0.7em', textIndent: 0,
            fontSize: '0.78em', lineHeight: 1.3, whiteSpace: 'nowrap', color: 'var(--dsw-alias-label-tertiary)' } }, t('accept'))));
    }

    function apply(ctx) {
      const feeds = new WeakMap();
      ctx.effect(() => ctx.locale.register(NS, { en: { accept: 'Tab to accept' }, zh: { accept: '按 Tab 采纳' } }));
      ctx.slots.inject(ROOM, () => ctx.slots.register({ name: ROOM, id: 'next-prompt-clearance' }, () =>
        h('span', { 'data-next-prompt-room': '', hidden: true, 'aria-hidden': true, style: { width: 0, pointerEvents: 'none' } })));
      ctx.slots.inject(OVERLAY, () => ctx.slots.register({ name: OVERLAY, id: 'next-prompt', order: 10, locale: NS,
        inject: id => ({ binding: ctx.sessions.binding(id) }),
      }, function Entry(props) {
        const gen = ctx.connection.generation;
        const epoch = React.useSyncExternalStore(gen.subscribe, gen.getSnapshot);
        const { binding } = props;
        if (!epoch || !binding || ctx.sessions.binding(props.sessionId) !== binding) return null;
        if (!feeds.has(binding)) feeds.set(binding, offerFeed(binding, gen, () => ctx.sessions.binding(props.sessionId) === binding));
        return h(Overlay, { ...props, key: `${props.sessionId}:${epoch.id}`, ctx, feed: feeds.get(binding) });
      }));
    }

    return { inject: ['slots', 'sessions', 'uiSession', 'conversation', 'connection', 'shortcuts', 'locale'], apply,
      testing: { validOffer, readExisting, offerFeed, endSelection, preview, handleKey, textLayout, reserveRoom, observeComposer } };
  },
});
