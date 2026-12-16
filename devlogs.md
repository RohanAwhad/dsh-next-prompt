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
- No open blockers or warnings. The desktop profile was not modified; real provider quality, latency and cost remain untested.
