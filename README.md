# DSH Next Prompt

A DeepSeek Harness plugin that offers a draft of **your next message** after the assistant finishes a reply. It makes one background prediction, including when the next move is unclear. It does not autocomplete on every keystroke.

**Tab accepts; it does not send.** The ghost text is not part of your draft until you accept it. Edit the accepted text, undo it, or send it with the composer's normal controls. You can also type a matching prefix and accept the rest. An unrelated draft is left alone. Escape dismisses the suggestion.

## Enable it intentionally

The bundle targets DSH `0.2.1-rc.5`. Checking out this branch does not install anything. To enable it in a profile, ask Harness to install this checkout's absolute directory as a local bundle using Plugin Manager. Keep the directory in place while linked. Disable the bundle in Plugin Manager to stop new predictions.

**Model usage:** enabling the plugin adds one model call per eligible completed reply, even if you ignore the offer. It uses the provider and model that answered that reply; normal usage charges may apply. The request includes recent human/assistant text from the conversation (up to 16 KiB serialized), not unsent drafts, hidden reasoning, tool results, or attachment contents. Suggestions are transient. If prediction fails, the composer keeps working without a suggestion.

- [Canonical checkpoint: INT-001](.hai/state.yaml) — approved behavior and verbatim evidence.
- [Spec and offline test commands](spec.md#automated-tests-and-done-gates) — native composer and authenticated bridge checks.
- [Devlog](devlogs.md) — project history.

## Test with or without a live model

Run `node --test --test-concurrency=1 test/*.test.mjs` for the component suite, and `node test/native.mjs --verify` for the native composer with a scripted model. Neither spends model credits. The macOS recorder regression launches local Chrome and requires `ffmpeg` and `ffprobe` on `PATH`.

The separate live check uses a temporary Harness Web profile and real EnMaaS `gpt-6.2-astra` responses to fictional gardening prompts. It requires the pinned macOS Harness, Chrome, local Playwright dependencies, and a configured `ENMAAS_API_KEY` reference. **Only run it when real model usage is authorized:**

```sh
DSH_NEXT_PROMPT_LIVE=1 node test/live.mjs --verify --output logs/live-qa
```

It plans eight foreground model calls (including a tool step) and six predictions per run, with no retries and a 24-call ceiling. It saves screenshots, a recording, and a result summary locally. It never installs the plugin into your personal profile. See the [verified live results and walkthrough](evidence/live/README.md).

## Read the checkpoint

The YAML is readable directly on GitHub. In this working copy, the local HAI viewer is also installed:

```sh
cd .hai
npm run validate-state -- state.yaml
npm run render-state -- state.yaml --view summary
npm run dev
```

On a fresh checkout, use `/hai-checkpoint-intent` to materialize the viewer from the installed skill. The project state is versioned; the stock viewer, its dependencies, and raw session transcripts stay local.
