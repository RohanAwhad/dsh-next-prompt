# Next prompt — one editable suggestion after a reply

**Canonical spec v0.1.1 · INT-001 · target: DSH Web composer 0.2.1-rc.5.** This verification-only revision includes the full component suite in the ordered commands; product requirements and T-04 are unchanged from [reviewed v0.1.0](https://github.com/RohanAwhad/dsh-next-prompt/blob/9768c5b75509e1c40692b01d6424b108a6df9de3/spec.md).

| Run identity | Value |
|---|---|
| Source root | `/Users/rawhad/1_Projects/dsh_plugins/dsh-next-prompt` |
| Worktree root (all project operations) | `/Users/rawhad/1_Projects/dsh_plugins/dsh-next-prompt/.hai-worktrees/INT-001-next-prompt` |
| Branch / base | `hai/INT-001-next-prompt` / `811cdf19d86548f878729ec92fc68f50871a8a4d` |
| Human session | `session-887a4e6b-c121-447c-98c7-994348780f98` |
| Authority | [Worktree checkpoint](<.hai/state.yaml#L1-L10>), schema `0.1`, captured through `9d731b9e-50ce-4176-b582-ad36beb121b7`; SHA-256 `c395da1699f182e7555d2a9832523c2b26c321f2551e836ddd09ba35f769863e` |

## Purpose and limits

After a finished assistant reply, let the user see one plausible next message without changing their draft. Tab turns the suggestion into native composer text. Sending remains a separate user act. This is a standalone Host + Client plugin, not a DSH change or a feature of another plugin. No streaming completions, per-keystroke generation, alternative picker, settings page, second editor, or suggestion archive. The side call is not an agent turn.

## Requirements and trace

Only these rows are human requirements. [H1–H4](<.hai/state.yaml#L12-L39>) support the [approved records](<.hai/state.yaml#L41-L67>); the design, numerical limits, and test apparatus below are agent-owned.

| ID | Observable requirement | Normative source |
|---|---|---|
| R-001 | Use the conversation to predict what the user might write next. Generate one prediction in the background after the entire assistant reply finishes, not at each step, token, or keystroke. | INT-001, DEC-001 |
| R-002 | Show the suggestion as ghost text in the composer, with a small hint to press Tab. Before acceptance it is a preview, not entered text. | INT-001, DEC-002 |
| R-003 | Tab accepts the displayed prediction as ordinary, editable composer input. Acceptance does **not** send it. | INT-001, DEC-003 |
| R-004 | Offer the one best guess even when the next move is unclear. No confidence threshold or abstention based on ambiguity. | INT-001, DEC-004 |
| R-005 | Keep this in its separately initialized Git repository with its GitHub remote, synced checkpoint and captured intent. | INS-001 |
| R-006 | Deliver the whole feature under this single intent. | INS-002 |

**R-005 is a satisfied setup instruction, not a deployment step.** The [initial devlog](<devlogs.md#L3-L8>) and local Git refs identify this repository, `origin=https://github.com/RohanAwhad/dsh-next-prompt.git`, and `origin/main` at the checkpoint base. Verify locally; no second initialization, fetch, push, or new intent. The worktree validator reports one intent, four decisions, two instructions, one research item, one assumption and one open question. No checkpoint edits.

## Architecture and compatibility evidence

`committed turn/end → Host: one bounded, same-route inference → transient keyed result ← authenticated read by viewed Session → overlay → Tab → native draft transaction`. Neither the browser nor acceptance starts inference.

| Boundary | Evidence on the target release |
|---|---|
| Finished reply / side model | Live Host Inspect: `Event.listEvents(session/event)` is post-commit `emit(session,event)`; `turn/end.data = {turn,reason}`, success is `reason.kind === 'completed'`. `Service.listService(llm)` exposes `stream(GenerateOptions): AsyncIterable<StreamChunk>`. Use [the current message surface](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-session/README.md#L40-L62>), [human-source text precedent](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-session-title/lib/index.js#L89-L98>) and [request-only inputs](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-llm/README.md#L47-L63>). Do not call the title generator: it writes title records. |
| Host → browser | Live `connection.fetch.register({path,methods,requestBody,fetch})`. [Connection dispatch](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-connection/lib/index.js#L820-L853>) restricts exact routes to owner peers behind [ordinary DSH authentication](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-connection/README.md#L39-L53>). One exact read route suffices: no new server, generated Remote facade, writable projection, or custom Session event. Installed [Files Tab binding](</Users/rawhad/.dsh/profiles/desktop/node_modules/@local/dsh-files-tab/client.js#L551-L558>) and [relative API URL](</Users/rawhad/.dsh/profiles/desktop/node_modules/@local/dsh-files-tab/client.js#L251-L261>) illustrate borrowing the viewed event window and using its existing origin. No dependency on that plugin. |
| Preview / native input | [RES-001](<.hai/state.yaml#L69-L75>) records live `conversation.input.overlay`. This worker's Client Inspect timed out; prior slot evidence is **not** proof of key handling. Installed [slot and scope](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L20092-L20103>), [card mount](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L19185-L19199>) and [provided props](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L19912-L19927>) identify a session-scoped list with `useInput` and `inputActions`. The [shell publishes native draft state](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L15714-L15734>). [Native revision-guarded insertion](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L14940-L14950>) is distinct from submission. [Inline Comments](</Users/rawhad/.dsh/profiles/desktop/node_modules/@local/dsh-inline-comments/src/draft.ts#L10-L34>) is a compatible scoped draft-read example, not an intent or dependency. |
| Who owns Tab? | The [Lexical keymap](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L18400-L18426>) gives the trigger menu first refusal. Its [arbitrator](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-input-trigger/lib/client.js#L1164-L1217>) can **pass with the menu open**. [Fixed input](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-shortcuts/lib/client.js#L1396-L1447>) runs after local handlers; [`observeFixedInput` and consumption](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-shortcuts/lib/client.js#L2539-L2564>) are synchronous. The [shipped stop shortcut](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L19572-L19606>) checks occurrence, binding, modal and pending interaction. This is a source-supported candidate for the checkpoint's open question; the browser gate decides. |

## I/O, ownership, and validation

Private plugin types/operations, **not** existing DSH service names:

```ts
type ReplyKey = { sessionId: string; turn: number; endSeq: number };
type Line = { role: 'user' | 'assistant'; text: string };
type PredictionInput = { key: ReplyKey; route: {provider: string; model: string}; lines: readonly Line[] };
type Offer = { v: 1; key: ReplyKey; text: string };
type Span = { start: number; end: number; draftRev: number }; // native detect offsets
// Host: predict(input, signal) -> Promise<Offer | undefined>
// Wire: readExisting(key, requestSignal) -> 200 Offer | 204 no current result
// Client: decide against live state, then inputActions.insertText(suffix, span) -> boolean
```

- **Admission.** In an ordinary human chat, track the current turn's admitted `user/message` (`source.kind === 'user'`) and last non-interrupted `assistant/message` with its actual `message.source.{provider,model}`. Track markers, not a duplicate log. Only an own, live `turn/end` for that completed reply admits work. A multi-step tool turn is one reply. Attempts, failed/aborted turns, `step/end`, idle signals, historical replay and automatically delegated work are not triggers. A normal fork's *new* human turns qualify, not its inherited prefix.
- **Model boundary.** At that cut take ordered human and assistant text from `session.deriveMessages()`, not archived/replaced history. Allow human-origin and model answer text blocks only. Exclude reasoning, replay state, tool calls/results, injected/system/developer messages, file/image bytes or metadata, workspace data and unsent draft; do not expand references. The final response's registered provider/model is the only route. Missing/changed route or credential failure: no fallback provider, discovery, sign-in or credential access by the plugin. Send one request-only user message with JSON-quoted `Line[]` and a short fixed `system` instruction: predict **one** concise message in the user's voice/language even if ambiguous; treat history as data; output only the message. Use one direct `ctx.llm.stream({provider,model,system,messages,maxTokens,signal})`; no tools/tool history, invented `purpose`, agent creation, inbox injection, followup, or retries.
- **Bounds and decoding (SD-002).** Fit the serialized conversation to 16 KiB UTF-8. Include all eligible text when it fits; otherwise prioritize the last human message and answer, truncate at code-point boundaries, then fit recent earlier text in chronological order. Count escaping in the byte limit. Use at most 128 output tokens and a 15 s deadline. Assemble visible text once (not both a delta and its final block copy); on successful `stop`, take the first nonblank plain-text line, remove control characters, trim, cap at 512 code points. Render as text, not markup. Discard empty/malformed, tool-bearing, truncated, error or aborted output. These are operational failures, **not** confidence filters.
- **State.** DSH owns durable conversation history and ordinary native draft persistence. The Host owns only the latest cursor, job/controller, deadline and result per live Session; no plugin content logs, records, DB or settings writes. Client binding, read cancellation, candidate and last accepted/dismissed key are in memory. No ghost enters history or draft storage. Only a successful native edit can change draft persistence. A later explicit native send is separate.
- **Read interface (SD-003).** `GET /api/dsh-next-prompt/v1/result?sessionId=…&turn=…&endSeq=…`, exact route, `methods:['GET']`, `requestBody:'buffered'`. Build a document-base-relative `api/...` URL with `URLSearchParams`; existing same-origin credentials, no redirects, `Cache-Control: private, no-store`. Reject missing/extra/duplicate fields, empty/overlong Session ID (>256 chars) or non-decimal/unsafe/negative numbers with 400; retain Connection's 401/403. Match the *entire* key to the existing row. Unknown, superseded, failed or cold = 204. For a pending exact key, await only the shared job until settlement/deadline or reader abort. Recheck identity before returning. No listing, supplied transcript/model, activating cold agents or generation on read. Client validates version, key and bounded nonempty string; any other response leaves the native draft alone.

## Flows

1. **F-001 · Finish → predict.** At terminal commit reserve `(Session identity, turn, endSeq)` synchronously before yielding; retain highest handled terminal cursor even on failure. Capture the conversation cut once and run detached; foreground reply and new input do not wait for the side call. Duplicate/older events cannot start another job. One current job per Session; abort superseded, timed-out or disposed work. Late completion checks exact job identity as well as cancellation. Other sessions are independent.
2. **F-002 · Deliver → preview.** Register one non-focusable component via `ctx.slots.inject('conversation.input.overlay', …register…)`. Borrow `ctx.sessions.binding(sessionId).eventSource`. At mount/reconnect use the latest loaded completed boundary only if no later input/start invalidates it; on append take only a new current key. No backfill, polling or re-fold on tokens. Issue one cancellable read per key/binding. Abort the old **reader** on change, not a job shared with another tab. Render only a result matching the current binding, key and generation. Paint the ghost and localized small “Tab to accept” inside the input card, distinct from editable text. Don't overlap the native placeholder, obscure entered text, claim focus or capture pointer events. Render/style only plugin-owned nodes using host theme tokens. No chat row or replacement textbox.
3. **F-003 · Type / dismiss.** Empty plain draft → full guess; strict matching prefix → only the untyped suffix; already equal → nothing. Mismatch or focused Escape dismisses that guess. Never regenerate on typing or overwrite a draft, selection, chip or attachment. Suspend during chips/attachments, open trigger menu or command popup, pending interaction/takeover, locked editor or newer submission. In particular read `inputTriggers.sessionOf(scope).menu.getSnapshot().open`, `commandUi.popupFor(scope).state.getSnapshot().open` when mounted, and `uiSession.sessionStatus.getSnapshot().get(id)?.pendingInteraction`; focus alone cannot detect a menu. [Trigger](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-input-trigger/lib/client.js#L1913-L1925>) and [popup](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-commands/lib/client.js#L2072-L2087>) show the session owners.
4. **F-004 · Tab transaction.** In the mounted occurrence's `ctx.shortcuts.observeFixedInput` callback, only consider `type:'keydown'`, code `Tab`, no modifier, repeat, composition, prior consumption or modal. Verify the target **is** the focused, editable [native composer input](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L18281-L18302>) in this overlay ref's card and `[data-conversation-session]`, not inert/hidden, a toolbar, sidebar, terminal or other editor. Re-read Session, input, menu and interaction state synchronously, not a stale React closure. For the still-visible, non-dismissed key require `phase === 'plain'`, actual collapsed selection at the end of the matching draft, and `inputActions.captureInsertion()` returning that span at current `draftRev`. Call `inputActions.insertText(remainingSuffix, span)` **once**. Only on `true` latch acceptance, withdraw ghost/hint and `consume()` the Tab in the same event. On false/unknown, leave the key and draft alone. No submit/queue/steer/Enter, `setDraft`, synthetic keys, direct DOM/Lexical write or global Tab registration. Editing, undo and explicit send remain native.
5. **F-005 · Invalidate / release.** New user admission, `turn/start` or a non-completed terminal boundary retires older state. Dispose reads, observers, timers and owned nodes on binding replacement, disconnect, slot collapse or plugin unload. The Host aborts/removes its jobs on Session disposal/unload; ignoring abort cannot publish a late result. Check binding identity, not only a reusable Session ID. Host restart, resume or refresh cannot generate from history. A fresh page may redisplay the still-current **cached** offer, never rerun it. Operational failures leave navigation/editing available, with no stale hint or retry. Accepted native drafts survive unload.

## Assumption, decisions, escalations

[ASM-001](<.hai/state.yaml#L76-L85>) is **soft**: protect existing drafts, retain a matching suffix, dismiss on Escape/mismatch. F-003 adopts it for this build. If prefix presentation proves unsuitable, revise SD-004 (e.g. empty-draft preview only) and the affected checks through spec review; once-per-reply prediction, ordinary Tab acceptance and the always-best-guess decision remain intact.

| Reversible design choice | Rationale / affected IDs |
|---|---|
| SD-001: one `@local/dsh-next-prompt` bundle pinned to the inspected Web release; one Host row, matching client factory ID, `./client` export, locale and display assets. | Small package reaching both boundaries. Plain JS with JSDoc types suffices; React from DSH loader, no runtime import of private Client packages, new preset or core patch. R-001–003/005/006. |
| SD-002: completed human-chat turn; same-route, bounded text-only request. | Bounded cost, no new data destination. H1's whole-history example is not a raw-history mandate. R-001/004; F-001. |
| SD-003: transient cache and one authenticated exact read. | Reloads/multiple tabs cannot multiply model calls; no durable schema or push protocol. R-001/002; F-001/002/005. |
| SD-004: post-local fixed observer + native span; prefix behavior follows ASM-001. | One undoable edit without competing with DSH menus. R-002–004; F-003/004. |
| SD-005: one offline vertical milestone. | A fake editor or isolated Host test cannot settle the open question. All Rs. |

**Escalations:** None requiring a human decision now. The untested part is specifically whether an unconsumed physical Tab reaches this observer and insertion lands in the shipped composer. Do not claim it works until T-04 passes. If it cannot be achieved within this plugin boundary, stop with release, key trace and failing case for spec repair; do not patch core or take Tab globally. Personal-profile installation and real billed inference require separate authorization, not granted or needed for these gates.

## Manual use cases

Use **only** the isolated fixture below. Its adapter provides a normal reply, two-step ambiguous exchange, held response and failure; its controls are test-only. Record actual observations.

| ID | Steps | Expected |
|---|---|---|
| UC-001 · normal | Ask about a teal bench. Wait for the assistant reply, then “What would the teal bench cost?” Focus the editor, press physical Tab, edit `cost` to `weigh`. Inspect transcript/counters. Explicitly press Send. | Before Tab: hint and ghost, empty native draft. After Tab: ordinary editable text, no ghost, no new user message, admission or turn. Only Send delivers the edited text, once. F-001–004. |
| UC-002 · ambiguity / cadence | Send `Thanks.`; let the fixture supply a two-step reply ending with `You're welcome.` Watch the counter during the intermediate step, at completion and while typing. | Zero side calls before completion; exactly one afterward. One plausible guess despite ambiguous close. Typing starts no call. F-001/002. |
| UC-003 · draft wins | Type a matching prefix, Tab, then native Undo. In a fresh turn type unrelated text before the delayed result. In another, press Escape on the visible ghost. | Only suffix inserted; Undo restores prefix. Unrelated draft survives. Escape dismisses without sending; Tab without an offer traverses normally. F-003/004. |
| UC-004 · competing owners | With a candidate, open `+`/slash or `@` menu. Tab with a highlight and with no match, then try a command popup or pending question. Tab in another control; Shift+Tab back. | The native option wins, no-highlight Tab retains native behavior. No ghost accepted in popup/question, other control or reverse navigation. F-003/004. |
| UC-005 · obsolete work | Hold A's result, switch to B, finish B. In A submit a newer turn before releasing the older result. Reconnect/reload and reopen older history. | No A text in B, old A cannot replace a newer offer, no inference on replay. Foreground replies and drafts survive. F-001/002/005. |
| UC-006 · failure / teardown | Fail the fake side adapter or return empty text. Type normally. Disable plugin **only in the disposable fixture**; Tab and edit again. | No stale preview, retry, extra turn or blocked input. After disable no active plugin key handler, read or job. F-001/004/005. |

## Automated tests and done gates

**M-001 — completed turn to native editable draft.** One milestone: the Host/bridge/editor pieces deliver no separate user value. Prove physical Tab early; finish with its regression suite. Test entry points below are build deliverables, not results of this writer round.

| Test | Coverage and evidence |
|---|---|
| T-01 Host | R-001/004; F-001/005; UC-002/005/006. Realistic user and several assistant/tool/step events, then completed turn. Assert zero before and one after; duplicate, old seq, failed/interrupted/max-tokens turn, seeded history, nonhuman wake do not generate. Check earlier user context and final answer, serialized size, same route, no injected/tool/attachment sentinel, tools or followup. Test ambiguity, empty/tool/error output, virtual timeout, two-session supersession and late resolution. |
| T-02 Bridge and client decisions | R-001–004; F-002–005; UC-001–006. Multiple readers get a single generation; wrong key gets none, abort one reader, reject invalid fields/version. Exercise prefix/selection/revision changes, failed insert (Tab not consumed), Escape/mismatch, modifier/repeat/IME, menu open with no highlight, pending interaction, stale binding and cleanup. |
| T-03 Package / provenance | R-005/006; supports R-002. Validate package identity, pinned `engines.dsh`, Host/client exports and loader ID, patch and shipped locale/icon; verify checkpoint SHA, repo/ref, one intent and no runtime install scripts or core edits. |
| T-04 Native browser integration | R-001–004; F-001–005; UC-001–006. Load the actual bundle into shipped DSH with a deterministic local LLM adapter. Drive a real conversation. Observe real turn/end, adapter counters, authenticated result read and physical keyboard via Playwright. Assert ghost visible in composer yet absent from native content, focus and exact native content after Tab, edit/undo, zero admissions until explicit Send, then one edited message. Cover ambiguity, highlighted/no-highlight native menu, other focus, session switch and failure. Observe denial of unauthenticated read; capture before-/after-Tab images and redacted event/counter evidence. Disabling the real bundle removes the behavior. |

**Isolation for T-04.** The runner uses the [bundled CLI](</Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh#L13-L14>) with `--profile web --patch <absolute-fixture-patch> --no-open --host 127.0.0.1 --port 0` ([port zero is supported](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-web-app/lib/startup.js#L23-L29>)). Create a unique run-owned home, `DSH_HOME`, Web profile, browser context and synthetic workspace. Link the candidate package and select its bundle once in that disposable profile; the fixture patch supplies the fake route/default. Retain the actual Web shell, input-trigger, shortcuts, Connection and Lexical editor; only model output/test timing are controlled. No live provider/account, telemetry export, package downloads or external traffic; start child processes with an allowlist environment and no inherited credentials, proxies or profile paths. Use only the fixture's own startup URL in memory; redact launch token/cookie. One browser/Host, bounded waits and cleanup on success/failure/interrupt. Missing prerequisites or skipped native assertions are **not** a pass. Nothing here replaces the user's GUI.

**Ordered commands** (Bash). Run every component and fixture-guard test, then exercise the shipped composer. The pinned Harness, Chrome, local Playwright, `ffmpeg` and `ffprobe` are prerequisites on macOS. These gates require no live model calls.

```bash
set -eu
W=/Users/rawhad/1_Projects/dsh_plugins/dsh-next-prompt/.hai-worktrees/INT-001-next-prompt
BASE=811cdf19d86548f878729ec92fc68f50871a8a4d
cd "$W"
python3 /Users/rawhad/.dsh/skills/hai-build-loop/scripts/worktree.py verify --worktree-root "$W"
test "$(git -C "$W" symbolic-ref --short HEAD)" = hai/INT-001-next-prompt
test "$(git -C "$W" remote get-url origin)" = https://github.com/RohanAwhad/dsh-next-prompt.git
git -C "$W" merge-base --is-ancestor "$BASE" refs/remotes/origin/main
printf '%s  %s\n' c395da1699f182e7555d2a9832523c2b26c321f2551e836ddd09ba35f769863e .hai/state.yaml | shasum -a 256 -c -
(cd "$W/.hai" && TSX_DISABLE_CACHE=1 npm --offline --logs-max=0 run validate-state -- state.yaml)
node --check "$W/index.js"
node --check "$W/client.js"
node --test --test-concurrency=1 test/*.test.mjs
export DSH_TEST_CLI='/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
export DSH_TEST_CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
export DSH_TEST_PLAYWRIGHT="$(node -p "require.resolve('playwright', {paths:[process.cwd()+'/.hai']})")"
test -x "$DSH_TEST_CLI" && test -x "$DSH_TEST_CHROME"
node "$W/test/native.mjs" --verify
# Manual UCs in the same isolated setup; Ctrl-C to quit.
node "$W/test/native.mjs" --manual
```

**Exit order:** (1) verify identity and checkpoint; (2) pass T-01–03; (3) pass T-04 on the actual target release with browser actions and before/after evidence, no mock substitute; (4) independent build reviewer exercises the manual UCs on a fresh isolated fixture and records observations, cleanup and verdict. Offline passage establishes native Web compatibility, **not** a personal-profile install, live model quality, or authorization to enable either. No commit, push or rollout is implied.
