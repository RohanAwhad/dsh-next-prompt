# INT-002 independent spec review — PASS

**PASS** — task-17, round 1, canonical v0.2.0. Spec approval only: no browser/fixture, model, install, deployment, or Git write was run. M-002 implementation and native verification are pending.

## Review evidence

- Worktree verification matched all four supplied identity fields and reported `source_changes: []`. HEAD and local `refs/remotes/origin/main` were `ebeb31a02c1078c135a018e31836cfb65da7fd0c`; both that base and the original setup ancestor were confirmed with local refs. The only pre-review working change was the canonical spec. Offline checkpoint validator: `valid: 2 intents, 8 decisions, 2 instructions, 2 research, 1 assumptions, 1 observations, 0 unapproved actions, 11 evidence, 1 open questions`. The captured-through ID is the H8 checkpoint and is current for this review. Both execution-file hashes were rechecked after reading; the source-copy spec hash from the worktree helper is **not** the hash approved here.
- Read [canonical spec:19–97](<../spec.md#L19-L97>), [checkpoint evidence:12–79](<../.hai/state.yaml#L12-L79>), [approved records:81–131](<../.hai/state.yaml#L81-L131>) and [agent context:133–160](<../.hai/state.yaml#L133-L160>). Independently read `git -C "$W" show "$BASE:spec.md"` (v0.1.1, especially lines 58–84 and 90–110) and compared it with [current UCs and tests:99–134](<../spec.md#L99-L134>). R/F/UC/SD identifiers and once-per-reply, same-route/bounded text-only input, authenticated cache, ambiguity, transaction, failure, menu precedence, and replay semantics are preserved. H4 remains the original single feature; H8 deliberately makes this polish one separate delta. H7's issue creation is a completed observation, not rollout approval. ASM-001 remains explicitly soft, not authority to weaken the prior prefix/undo regression.
- Opened the [approved mockup](</Users/rawhad/.dsh/attachments/v1/objects/f9/f91ac09df727dd054d5661095b39e9cb98366f72eb6c540bb5ca6658f76a3277>), SHA-256 `f91ac09df727dd054d5661095b39e9cb98366f72eb6c540bb5ca6658f76a3277`. The visible decisions are all present: pale text where typing starts instead of the placeholder, outlined Tab with Insert before the model, one row with a small lower inset, disabled Send until actual text, same text and native caret after Tab, hint gone. The image illustrates the approved behavior; it does not fix literal pixels, text sample, device scale, or model name.
- Installed conversation package was resolved by Host Inspect (`Config`, `include:ui-conversation`). [Shipped client:19185–19234](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L19185-L19234>) mounts the overlay before the draft, [19266–19285](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L19266-L19285>) mounts the right seat immediately before the model in standard controls, and [20092–20123](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L20092-L20123>) declares both as session lists. [Editor/placeholder:18294–18367](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L18294-L18367>) and [card CSS:18900–18902](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L18900-L18902>) distinguish the accessible textbox, visual placeholder, and capped text scrollport. The zero-height overlay can borrow the native line origin and matching theme ink; wrapped space must come from the text region, not the toolbar. SD-006 is a scoped, reversible styling option on the pinned release, not a fabricated slot/API, reparenting or an editor replacement. Eligibility is by occurrence and effect cleanup, not by session ID alone. T-05, not source inspection, decides paint parity.
- [Native insert:14940–14950](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L14940-L14950>) checks the current revision; [native Send:19146–19159](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L19146-L19159>) is a separate path. [Fixed input:1396–1447](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-shortcuts/lib/client.js#L1396-L1447>) runs after the local editor; [trigger arbitration:1191–1215](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-input-trigger/lib/client.js#L1191-L1215>) can pass with no highlight while still open. [Existing Client:121–145](<../client.js#L121-L145>) verifies live guards and a painted offer, and consumes only after insertion. [Existing Client:148–195](<../client.js#L148-L195>) deliberately paints below the placeholder and uses a left spacer; those are the obsolete mechanics to replace, not behaviors to grandfather into tests. Native textbox name, focus, selection, editing, Undo, navigation, and Send remain host-owned; scope includes restoring placeholder and sizing on dismissal, invalidation, and teardown.
- [Prior native evidence:5–19](<native-verification.md#L5-L19>) establishes M-001 only. [Current scenario driver:145–246](<../test/fixtures/scenarios.mjs#L145-L246>) has trusted key, visible/empty distinction, exact edited Send/Undo, ambiguous tool-step cadence, highlighted/no-match menu, session/reload, failure, disable, and unauthenticated read checks. Retain these; a ghost and a focused hint now need distinct assertions. T-05 supplies before/after screenshots, measurements and admission evidence rather than dropping T-04 evidence. [Provenance test:53–61](<../test/bundle.test.mjs#L53-L61>) still expects the old state intentionally at this base; T-03 directs the exact replacement checkpoint hash and ordered IDs without dropping the setup proof.
- [Runner:8–58](<../test/native.mjs#L8-L58>) already accepts the ordered modes, generates unique evidence subdirectories, and bounds automated runs. Extend its scenario dispatch, not the production Host. [Runtime:95–119](<../test/fixtures/runtime.mjs#L95-L119>), [197–230](<../test/fixtures/runtime.mjs#L197-L230>) and [250–305](<../test/fixtures/runtime.mjs#L250-L305>) pin the real shell/version, disposable environment, scripted Host, OS network denial with browser-only loopback, and credential-safe auth. [Cleanup:169–195](<../test/fixtures/runtime.mjs#L169-L195>) is owned and awaited. Node version and local Playwright resolution were confirmed, along with `ffmpeg`, `ffprobe`, CLI, Chrome and `sandbox-exec` executable paths; no Host or browser was started. No fixture or personal profile was changed.

## Verified normative trace

| Requirement | Authority independently verified | Acceptance |
|---|---|---|
| R-001 | INT-001 / DEC-001 (H1): one background guess from conversation after the whole reply, not from steps/tokens/typing | F-001/005; T-01/04; UC-002/005/006 |
| R-002 | INT-001 / DEC-002 (H1): ghost plus small Tab hint, distinguishable from draft; location/focus refined by R-007/008 | F-002/003; T-02/04/05; UC-001/003/007/009 |
| R-003 | INT-001 / DEC-003 (H1): native editable insertion, never submission | F-003/004; T-02/04/05; UC-001/003/004/007 |
| R-004 | INT-001 / DEC-004 (H2): still offer one best guess for an unclear next turn; operational failure is not confidence filtering | F-001/002; T-01/04; UC-002/006 |
| R-005 | INT-001 / INS-001 (H3): separate repository, GitHub origin/sync and checkpoint already done | Local origin and ancestry, exact state validation; T-03 |
| R-006 | INT-001 / INS-002 (H4) plus INT-002 (H8): original feature stays whole; one subsequent polish intent | Stable prior IDs; exact ordered approved intents; T-03 |
| R-007 | INT-002 / DEC-005 (H5/H7/H8): empty ghost occupies typing origin in native placeholder ink, without duplicate placeholder | F-002/005; T-02/05; UC-007/008/010 |
| R-008 | INT-002 / DEC-006 (H6/H7/H8): focused/ready Tab keycap and localized Insert just before model; not another control | F-002–004; T-02/03/05; UC-007/009 |
| R-009 | INT-002 / DEC-007 (H5–H8): native toolbar height/inset and wrapped text within text region, no extra row or clearance | F-002/005; T-05; UC-008/010 |
| R-010 | INT-002 / DEC-008 (H7/H8) and INT-001 / DEC-003 (H1): in-place, exact editable draft; hide hint; ghost does not enable Send, Tab never sends | F-002–005; T-02/04/05; UC-001/007–010 |

## Findings

| ID | Category | Scope, evidence, impact and action |
|---|---|---|
| SR-002-01 | WARN | R-008 / SD-006. My live Client right-seat Inspect timed out; source independently establishes the seat and render order, not the current GUI. [Shipped standard controls:19275–19285](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js#L19275-L19285>) are host-hidden during native activity. Confirm mounted, visible standard-controls placement in the candidate fixture, respect native takeover, and do not infer running UI success from Inspect. |
| SR-002-02 | WARN | R-007–010 / DEC-005–008, T-05. [Native responsive layout:63–69](</Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/README.md#L63-L69>) can compact or wrap the controls. Use the same stable host control mode within each paired comparison and a width where the hint fits; choose the long text to force editor wrap rather than forcing a native toolbar breakpoint. Measure card-relative text and vertical row/inset, not illustrative pixels. In the restore pass, also compare the original textbox's accessible name and value before, during, and after the visual placeholder suppression; the keyboard check alone is not that observation. |
| SR-002-03 | WARN | T-04/05, UC-006/010. [Existing disable:319–342](<../test/fixtures/runtime.mjs#L319-L342>) actually deselects the bundle; blindly appending UC-007–010 after the old sequence will not exercise a live candidate. Order active cases first, share teardown while preserving both the painted-ghost and pending-job assertions, or use separate fresh fixtures. Keep the bounded command modes and both native checks. |

No HUMAN_ESCALATION or SPEC_BLOCKER. The warnings concern independent runtime proof or fixture execution, not missing permission or a changed product contract.

## SPEC_APPROVED

```yaml
workspace:
  source_root: /Users/rawhad/1_Projects/dsh_plugins/dsh-next-prompt
  worktree_root: /Users/rawhad/1_Projects/dsh_plugins/dsh-next-prompt/.hai-worktrees/INT-002-composer-polish
  branch: hai/INT-002-composer-polish
  base_commit: ebeb31a02c1078c135a018e31836cfb65da7fd0c
session_id: session-887a4e6b-c121-447c-98c7-994348780f98
spec_path: /Users/rawhad/1_Projects/dsh_plugins/dsh-next-prompt/.hai-worktrees/INT-002-composer-polish/spec.md
spec_version: v0.2.0 (reviewed working-tree revision, not a commit)
spec_sha256: 91d6a745ec18a7a5eb906945f8e2344e2ccce9bdd41bf0eb8bad5bef0ed8d3ba
hai_state_path: /Users/rawhad/1_Projects/dsh_plugins/dsh-next-prompt/.hai-worktrees/INT-002-composer-polish/.hai/state.yaml
hai_state_sha256: 1b6f92fd371f41e5fca92e575dc1b4e6f6214eed315fec67abfca129fe414aca
hai_captured_through: a4233cd0-9d77-416d-a9be-ffdb04e0b03d
hai_version_or_commit: schema 0.1; reviewed worktree bytes match the state at ebeb31a02c1078c135a018e31836cfb65da7fd0c
```

- **Trace coverage:** All ten R IDs and both applicable active intents, all eight decisions and both instructions, mapped in the verified table above. Stable F-001–005, UC-001–006 and T-01–04 are retained; UC-007–010 and T-05 extend them.
- **Automated tests:** [Exact coverage matrix:121–127](<../spec.md#L121-L127>). Run all `test/*.test.mjs` for T-01 (Host, R-001/004, F-001/005, UC-002/005/006), T-02 (bridge/client, R-001–004/007–010, F-002–005, UC-001–010), T-03 (package/history, R-005/006 and R-002/008) plus the offline fixture guards. Both commands against [the native runner](<../test/native.mjs>) must exercise T-04 (R-001–004, F-001–005, UC-001–006) and T-05 (R-007–010, F-002–005, UC-007–010).
- **Manual use cases (ordered steps and objective outcomes):** [UC-001–006:105–110](<../spec.md#L105-L110>) and [UC-007–010:111–114](<../spec.md#L111-L114>), only in the headed isolated fixture. Review exact editable/no-send then explicit edited Send; ambiguity/cadence; prefix/Undo/mismatch/Escape; menu/popup/reverse/outside focus; obsolete reads and cached reload; failure/unload. For the polish verify both-theme mockup pairs, wrapped origin/height/inset, focus/eligibility and native traversal, and placeholder/size/accepted-draft restoration.
- **Done gates, in order:** (1) verify workspace/ancestry, exact spec and checkpoint inputs, validator and GUI-only scope; include in-scope untracked files when recording the tested snapshot. (2) Syntax and full component/fixture-guard suite, zero skips. (3) Both native modes pass T-04/T-05. [The paired comparison and artifact gate:129–134](<../spec.md#L129-L134>) requires measured line rectangles/wrap, theme ink, row/offset, Send/focus/selection, counters and restoration; retain actual baseline, before/after and restoration screenshots in both themes (short and wrapped), labeled by mode/theme/width/state, with redacted measurements and events. (4) Independent build reviewer repeats the gates and checks the headed UCs, screenshots and cleanup, then records verdict for the exact tested snapshot. Do not use prior or mock images as current evidence.
- **Unresolved soft assumption:** ASM-001 (preserve draft, use matching suffix, Escape/mismatch dismissal) remains the regression choice. If native wrapping makes it incompatible, return the failing case through spec repair before altering SD-004 or the tests; do not change R-001/003/004.
- **Reviewer PASS evidence:** this round, exact hashes above, checkpoint validation, prior spec and source comparison, mockup, package/fixture/test inspection and findings SR-002-01–03. No tests executed in this spec review; command paths were inspected. This handoff grants no install, live model, external traffic, profile rollout, commit or push authorization.

### Exact command list (build/review, not run in this spec turn)

Run as Bash with cwd set to `workspace.worktree_root`. Equivalent to [canonical gates:140–167](<../spec.md#L140-L167>) with both reviewed hashes pinned and the inherited offline fixture's disallowed debug/transport environment cleared. Do not acquire missing dependencies as a substitute for a gate.

```bash
set -eu
W=/Users/rawhad/1_Projects/dsh_plugins/dsh-next-prompt/.hai-worktrees/INT-002-composer-polish
BASE=ebeb31a02c1078c135a018e31836cfb65da7fd0c
SETUP=811cdf19d86548f878729ec92fc68f50871a8a4d
test "$(pwd -P)" = "$W"
python3 /Users/rawhad/.dsh/skills/hai-build-loop/scripts/worktree.py verify --worktree-root "$W"
test "$(git -C "$W" symbolic-ref --short HEAD)" = hai/INT-002-composer-polish
test "$(git -C "$W" remote get-url origin)" = https://github.com/RohanAwhad/dsh-next-prompt.git
git -C "$W" merge-base --is-ancestor "$SETUP" refs/remotes/origin/main
git -C "$W" merge-base --is-ancestor "$BASE" refs/remotes/origin/main
printf '%s  %s\n' 91d6a745ec18a7a5eb906945f8e2344e2ccce9bdd41bf0eb8bad5bef0ed8d3ba "$W/spec.md" 1b6f92fd371f41e5fca92e575dc1b4e6f6214eed315fec67abfca129fe414aca "$W/.hai/state.yaml" | shasum -a 256 -c -
TSX_DISABLE_CACHE=1 npm --offline --logs-max=0 --prefix "$W/.hai" run validate-state -- "$W/.hai/state.yaml"
git -C "$W" diff --exit-code "$BASE" -- .hai apps packages index.js host package.json cordis.patch.yml
test -z "$(git -C "$W" ls-files --others --exclude-standard -- .hai apps packages index.js host package.json cordis.patch.yml)"
unset DSH_NEXT_PROMPT_LIVE DEBUG DEBUG_FILE PWDEBUG NODE_DEBUG NODE_DEBUG_NATIVE NODE_OPTIONS NODE_USE_ENV_PROXY SELENIUM_REMOTE_URL SSLKEYLOGFILE
node --check "$W/index.js"
node --check "$W/client.js"
node --check "$W/test/live.mjs"
node --check "$W/test/fixtures/live-scenarios.mjs"
node --test --test-concurrency=1 "$W"/test/*.test.mjs
export DSH_TEST_CLI='/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
export DSH_TEST_CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
export DSH_TEST_PLAYWRIGHT="$(node -p 'require.resolve("playwright", {paths: [process.argv[1]]})' "$W/.hai")"
test -x "$DSH_TEST_CLI"
test -x "$DSH_TEST_CHROME"
node "$W/test/native.mjs" --verify --output "$W/logs/hai-build-loop/M-002-native"
node "$W/test/native.mjs" --manual --exercise --output "$W/logs/hai-build-loop/M-002-native"
```

The two native entries produce independent `verify-*` and `manual-*` capture directories under the stated output parent. Use their evidence for the headed checklist; the historic paid runner is syntax-only and must not be launched.
