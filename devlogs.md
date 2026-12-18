# Devlog

## 2026-12-16 — First intent checkpoint

- Initialized a standalone repository for the next-prompt plugin. [INT-001](.hai/state.yaml) is the only project intent.
- Recorded one background guess per completed reply, ghost text with a Tab hint, acceptance into an editable draft, and the user's choice to always show the best guess.
- Checked the quoted evidence against the admitted user and assistant messages in the source DSH session. Used its native archive because the stock HAI fetcher reads OpenCode SQLite. Raw transcripts and the viewer runtime stay local.
- Implementation has not started. Verify that the composer can accept Tab without disrupting menus or keyboard navigation before choosing the integration.

## 2026-12-16 — Spec v0.1.0 accepted on the implementation branch

- [Independent review](evidence/spec-review-01.md) passed the [single-intent spec](spec.md). Each completed reply gets one background prediction using the same model route; a read-only, authenticated bridge carries the result to the native composer.
- The build gate is a physical Tab press in the shipped editor, including a competing slash menu. Code review alone cannot verify that interaction. Tests will use an isolated profile and a local deterministic adapter.

## 2026-12-16 — M-001: next-prompt plugin verified

- Completed the Host predictor, authenticated read, and native composer overlay. The suggestion uses the model that answered the reply. Tab accepts an editable draft without sending; keystrokes never start another prediction.
- [Independent verification: PASS](evidence/native-verification.md). All 24 component/package tests and all six native scenarios passed; the scenarios ran in both a fresh headless profile and a separate headed profile. [Before Tab](evidence/before-tab.png) · [After Tab](evidence/after-tab.png).
- A preflight reload check accidentally triggered fresh-session setup. The driver now waits for the existing session identity and checks it before and after reading the cached suggestion. The original failure and subsequent runs are retained in the local evidence, not counted as reviewer passes.
- No open blockers or warnings. The desktop profile was not modified; real provider quality, latency and cost remained untested at this checkpoint.

## 2026-12-16 — Authorized live behavioral verification

- Ran the plugin in two disposable Harness profiles with the configured EnMaaS `gpt-6.2-astra` route and synthetic conversations. The first run completed the chat checks but failed the release gate when Playwright tried to save its video after closing persistent Chrome. Fixed recording finalization in the test fixture and verified the final frame in a network-denied browser regression. No plugin runtime change was needed.
- The [final release run](evidence/live/README.md) passed 30/30 tests, all offline native modes, and the gated real-provider suite. Seven explicit sends produced eight foreground model streams (one real tool step) and six suggestions. Tab and editing admitted no messages. An intentionally failed browser read recovered the identical cached real suggestion without another model request.
- Published only the [reviewed walkthrough](evidence/live/walkthrough.mp4), synthetic screenshots, and [sanitized counts](evidence/live/result.json). Full recordings, raw logs, and credentials are not published. Both temporary profiles were removed; the personal profile was not modified.

## 2026-12-16 — PR #1 review follow-up

- Aligned the spec and README on the full offline component-suite command. Added regression cases distinguishing malformed text on the selected line from malformed text after its terminator; the decoder and its privacy policy did not change.
- Documented the existing read route and kept source documentation accessible from the minimal package. Optional, content-free diagnostics are tracked separately in [issue #2](https://github.com/RohanAwhad/dsh-next-prompt/issues/2).
- The full-suite rerun exposed a timing assumption in the recorder regression (29/30 on the first attempt). It now waits for actual recorder frames from each color instead of assuming 400 ms was enough. The decoded WebM must still contain red before blue and end on blue. Four targeted reruns and the full 30-test suite passed after the fix.
- The [PR verification status](https://github.com/RohanAwhad/dsh-next-prompt/pull/1#issuecomment-7784785453) records the independent macOS T-04 result and the exact head tested.

## 2026-12-17 — Composer polish intent checkpoint

- Captured [issue #3](https://github.com/RohanAwhad/dsh-next-prompt/issues/3) as [INT-002](<.hai/state.yaml#L109-L131>): a pale inline preview, a Tab Insert keycap in the toolbar, compact spacing, and in-place draft acceptance without sending.
- The issue contains the current screenshot and approved mockup. The checkpoint preserves verbatim approval from this session and leaves INT-001 unchanged. No plugin implementation or installation changes.

## 2026-12-17 — INT-002 spec accepted

- [Spec v0.2.0](spec.md) and its [independent review](evidence/spec-review-INT-002.md) cover one Client-only milestone. The current eligible offer and native focus/selection drive the preview and toolbar hint; acceptance still uses the existing native draft transaction.
- The gate retains the original component/native tests and adds paired light/dark and wrapped measurements in a disposable Harness profile. No Host, provider, or deployment changes are in scope.

## 2026-12-17 — M-002 implementation and review fixes

- The native composer now shows the suggestion in placeholder ink and leaves the text, caret, and Send behavior native. Long previews grow the text region, not the toolbar. The toolbar shows a passive Tab Insert hint next to the model only for the focused, eligible composer.
- The first independent review found RTL text jumping on acceptance and the hint changing the native control row at phone widths. The ghost now uses the native paragraph’s content-derived direction. The hint uses the existing toolbar gap without contributing to native row sizing. Added real Arabic and 360/440 CSS-pixel regression cases.
- The second independent review found a 414px viewport where the full horizontal label did not fit. The keycap and localized label now stack within the same native row when needed. Same-card pairs at 440, 414, 390, and 360 CSS px verify that the full hint stays visible and the native controls do not move or compact because of it.
- Preserved initial fixture-only retry evidence (empty accessible line break, native access menu selector, transient responsive width) and both independent failure reports. No inference, request routing, or profile changes.
- [Independent final verification: PASS](evidence/composer-polish/README.md). All 33 component tests passed without skips and the same ten native cases passed in fresh headless and headed profiles. The reviewed light, dark wrapped, and compact before/after pairs are retained on this branch.

### Next DSH compatibility bump

- [PR #4 review item 2](https://github.com/RohanAwhad/dsh-next-prompt/pull/4#issuecomment-7807020945): recheck the [Client’s scoped composer selectors](<client.js#L183-L188>) and [pre-model seat lookup](<client.js#L320-L345>) before changing the DSH version pin. Confirm placeholder and scrollport markers, toolbar adjacency, and the model menu trigger still match. Rerun [native T-04/T-05](<spec.md#L138-L169>) including narrow toolbar and actual unload checks.

## 2026-12-18 — M-003: Official DeepSeek Flash suggestions

- [Issue #6](https://github.com/RohanAwhad/dsh-next-prompt/issues/6), [INT-003](<.hai/state.yaml#L138-L143>), and [spec v0.3.0](<spec.md#L1-L11>): only the detached `deepseek-official/deepseek-flash` prediction requests thinking off. The chat model, foreground reasoning, other routes, request bounds, and Tab acceptance are unchanged.
- Independent M-003 PASS: 34/34 component tests, zero skips, and 12/12 native scenarios in each fresh headless and headed run on DSH `0.2.1-rc.5`. The real Messages adapter sent Max for each foreground reply, while the successful side request used thinking off and the existing 128-token cap. Tab and editing started no send, read, or inference.
- The fixture-only legacy control and a capped response with partial text both returned no offer. A fixture startup failure was traced to a missing empty request-extension callback; the raw failure and fresh passes remain in local logs. No live Flash call or Desktop update; the original failure reason is still unconfirmed.
