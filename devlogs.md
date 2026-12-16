# Devlog

## 2026-12-16 — First intent checkpoint

- Initialized a standalone repository for the next-prompt plugin. [INT-001](.hai/state.yaml) is the only project intent.
- Recorded one background guess per completed reply, ghost text with a Tab hint, acceptance into an editable draft, and the user's choice to always show the best guess.
- Checked the quoted evidence against the admitted user and assistant messages in the source DSH session. Used its native archive because the stock HAI fetcher reads OpenCode SQLite. Raw transcripts and the viewer runtime stay local.
- Implementation has not started. Verify that the composer can accept Tab without disrupting menus or keyboard navigation before choosing the integration.
