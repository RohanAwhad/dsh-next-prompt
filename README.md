# DSH Next Prompt

A proposed DeepSeek Harness plugin that drafts the user's next chat message. After each finished assistant reply, it predicts one follow-up from the conversation and shows its best guess as ghost text. Tab accepts the suggestion into the composer for editing; it does not send it.

**Status:** intent captured; no plugin is implemented or installed.

- [Canonical checkpoint: INT-001](.hai/state.yaml) — approved behavior, verbatim evidence, and the editor details still to verify.
- [Devlog](devlogs.md) — project history.

## Read the checkpoint

The YAML is readable directly on GitHub. In this working copy, the local HAI viewer is also installed:

```sh
cd .hai
npm run validate-state -- state.yaml
npm run render-state -- state.yaml --view summary
npm run dev
```

On a fresh checkout, use `/hai-checkpoint-intent` to materialize the viewer from the installed skill. The project state is versioned; the stock viewer, its dependencies, and raw session transcripts stay local.
