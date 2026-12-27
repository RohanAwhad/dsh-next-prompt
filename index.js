import { conversationLines, predict } from './host/prediction.js';

/** @typedef {import('@deepseek-ai/cordis').Context} Context */
/** @typedef {import('@deepseek-ai/dsh-session').Session} Session */
/** @typedef {import('./host/prediction.js').ReplyKey} ReplyKey */
/** @typedef {import('./host/prediction.js').Route} Route */
/** @typedef {import('./host/prediction.js').Offer} Offer */
/** @typedef {{key: ReplyKey, controller: AbortController, done: Promise<Offer | undefined>}} Job */
/** @typedef {{session: Session, seq: number, turn: number, open?: {human: boolean, route?: Route}, job?: Job}} Row */

export const inject = ['agents', 'sessions', 'llm', 'connection'];
const PATH = '/api/dsh-next-prompt/v1/result';
const HEADERS = { 'Cache-Control': 'private, no-store' };
const EVENTS = new Set(['turn/start', 'user/message', 'assistant/message', 'turn/end']);

/** @param {URLSearchParams} p @returns {ReplyKey | undefined} */
function readKey(p) {
  const sessionId = p.get('sessionId'), turn = p.get('turn'), endSeq = p.get('endSeq');
  if (p.size !== 3 || !sessionId || sessionId.length > 256 || !turn || !endSeq) return;
  if (/[^0-9]/u.test(turn) || /[^0-9]/u.test(endSeq) || !Number.isSafeInteger(+turn) || !Number.isSafeInteger(+endSeq)) return;
  return { sessionId, turn: +turn, endSeq: +endSeq };
}

/** Wait for work without making abort wait for the adapter (or cancel another reader's work).
 * @template T @param {Promise<T>} work @param {AbortSignal} signal @returns {Promise<T | undefined>} */
function whileLive(work, signal) {
  if (signal.aborted) return Promise.resolve(undefined);
  /** @type {PromiseWithResolvers<undefined>} */
  const stop = Promise.withResolvers();
  const abort = () => stop.resolve(undefined);
  signal.addEventListener('abort', abort, { once: true });
  return Promise.race([work, stop.promise]).finally(() => signal.removeEventListener('abort', abort));
}

/** @param {Row} row */
function retire(row) {
  const job = row.job;
  row.job = undefined;
  job?.controller.abort();
}

/** Capture the immutable surface at commit, then do the request work outside the foreground driver.
 * @param {Context} ctx @param {Session} session @param {Job} job @param {Route} route */
async function fromCut(ctx, session, job, route) {
  const current = session.requestContext();
  if (current?.provider !== route.provider || current.model !== route.model) return;
  const messages = session.deriveMessages();
  const { signal } = job.controller;
  return ctx.agents.withoutInitiator(() => whileLive(Promise.resolve().then(() => {
    if (!signal.aborted) return predict(ctx.llm, { key: job.key, route, lines: conversationLines(messages) }, signal);
  }), signal));
}

/** @param {Context} ctx @param {Row} row @param {ReplyKey} key @param {Route} route */
function start(ctx, row, key, route) {
  /** @type {PromiseWithResolvers<Offer | undefined>} */
  const result = Promise.withResolvers();
  const controller = new AbortController();
  const job = { key, controller, done: result.promise };
  row.job = job; // Readers, including reentrant ones, can only join this reservation.
  const timer = setTimeout(() => controller.abort(), 15_000);
  /** @param {Offer | undefined} offer */
  function finish(offer) {
    clearTimeout(timer);
    const publish = row.job === job && !controller.signal.aborted && offer;
    if (!publish && row.job === job) row.job = undefined;
    result.resolve(publish || undefined);
  }
  // Derivation, middleware and iteration can reject. Neither model output nor errors go to logs.
  fromCut(ctx, row.session, job, route).then(finish, () => finish(undefined));
}

/** @param {Context} ctx */
export function apply(ctx) {
  /** @type {Map<string, Row>} */
  const rows = new Map();
  let live = true;
  ctx.effect(() => () => {
    live = false;
    for (const row of rows.values()) retire(row);
    rows.clear();
  });
  ctx.on('session/disposed', session => {
    const row = rows.get(session.id);
    if (row?.session !== session) return;
    rows.delete(session.id);
    retire(row);
  });
  ctx.on('session/event', (session, event) => {
    if (!live || !EVENTS.has(event.type) || session.header.origin === 'subagent' || (session.header.delegationDepth ?? 0) > 0) return;
    // This release publishes synchronously and forbids same-Session append reentry; only the head is live.
    if (ctx.sessions.get(session.id) !== session || !session.isOwnSeq(event.seq) || event.seq < session.firstLiveSeq || event.seq !== session.seq - 1) return;
    let row = rows.get(session.id);
    if (row?.session !== session) {
      if (row) retire(row);
      row = { session, seq: -1, turn: -1 };
      rows.set(session.id, row);
    }
    if (event.seq <= row.seq) return;
    row.seq = event.seq; // Never retry a processed terminal, even if its inference failed.
    switch (event.type) {
      case 'turn/start':
        if (event.data.turn <= row.turn) return;
        retire(row);
        row.turn = event.data.turn;
        row.open = { human: false };
        return;
      case 'user/message':
        if (event.surfaceOp !== 'append' || event.data.role !== 'user') return;
        retire(row);
        if (row.open && event.data.source?.kind === 'user') row.open = { human: true }; // Steering needs a subsequent answer.
        return;
      case 'assistant/message': {
        if (!row.open || event.data.turn !== row.turn || event.surfaceOp !== 'append') return;
        const { message, interrupted } = event.data;
        const { provider, model } = message.source;
        row.open.route = !interrupted && message.role === 'assistant' && message.source.kind === 'model'
          && typeof provider === 'string' && provider.trim() && typeof model === 'string' && model.trim()
          ? { provider, model } : undefined;
        return;
      }
      case 'turn/end': {
        const { turn, reason } = event.data;
        if (turn < row.turn || (turn === row.turn && !row.open && reason?.kind === 'completed')) return;
        const route = turn === row.turn && row.open?.human && row.open.route;
        row.turn = turn;
        row.open = undefined;
        retire(row);
        // A user fork is an independent live Agent; subagents were filtered at admission.
        if (reason?.kind === 'completed' && route && ctx.agents.list().some(agent => agent.session === session)) {
          start(ctx, row, { sessionId: session.id, turn, endSeq: event.seq }, route);
        }
      }
    }
  });

  // Owner-only GET /api/dsh-next-prompt/v1/result?sessionId=…&turn=…&endSeq=… never starts inference.
  // 200: current offer; 204: no matching result; 400: malformed key. Connection owns authentication.
  ctx.connection.fetch.register({
    path: PATH, methods: ['GET'], requestBody: 'buffered',
    async fetch(request) {
      const key = readKey(new URL(request.url).searchParams);
      if (!key) return new Response(null, { status: 400, headers: HEADERS });
      const row = rows.get(key.sessionId), job = row?.job;
      const empty = () => new Response(null, { status: 204, headers: HEADERS });
      if (!row || !job || job.key.turn !== key.turn || job.key.endSeq !== key.endSeq || ctx.sessions.get(row.session.id) !== row.session) return empty();
      const offer = await whileLive(job.done, request.signal);
      if (!offer || request.signal.aborted || job.controller.signal.aborted || rows.get(key.sessionId)?.job !== job
        || ctx.sessions.get(row.session.id) !== row.session) return empty();
      return Response.json(offer, { headers: HEADERS });
    },
  });
}
