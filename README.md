# DSH Next Prompt

A DeepSeek Harness plugin that offers a draft of **your next message** after the assistant finishes a reply. It makes one background prediction, including when the next move is unclear. It does not autocomplete on every keystroke.

**Tab accepts; it does not send.** The ghost text is not part of your draft until you accept it. Edit the accepted text, undo it, or send it with the composer's normal controls. You can also type a matching prefix and accept the rest. An unrelated draft is left alone. Escape dismisses the suggestion.

## Enable it intentionally

The bundle targets DSH `0.2.1-rc.5`. Checking out this branch does not install anything. To enable it in a profile, ask Harness to install this checkout's absolute directory as a local bundle using Plugin Manager. Keep the directory in place while linked. Disable the bundle in Plugin Manager to stop new predictions.

**Model usage:** enabling the plugin adds one model call per eligible completed reply, even if you ignore the offer. It uses the provider and model that answered that reply; normal usage charges may apply. The request includes recent human/assistant text from the conversation (up to 16 KiB serialized), not unsent drafts, hidden reasoning, tool results, or attachment contents. Suggestions are transient. If prediction fails, the composer keeps working without a suggestion.

- [Canonical checkpoint: INT-001](.hai/state.yaml) — approved behavior and verbatim evidence.
- [Spec and offline test commands](spec.md#automated-tests-and-done-gates) — native composer and authenticated bridge checks.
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
