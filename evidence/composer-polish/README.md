# INT-002 — Native composer polish verification

**PASS — M-002 and final integrated build.** [Issue #3](https://github.com/RohanAwhad/dsh-next-prompt/issues/3), [approved intent](<../../.hai/state.yaml#L109-L131>), and [spec v0.2.0](../../spec.md). R-007–010 cover DEC-005–008; the original suggestion and native Tab behavior are preserved.

| Actual headed Harness capture | Before Tab | After Tab |
|---|---|---|
| Light, 1340×880 | [Pale preview, toolbar keycap, disabled Send](light-before-tab.png) | [Editable text in place, nothing sent](light-after-tab.png) |
| Dark, 760×880 | [Three wrapped preview lines](dark-wrapped-before-tab.png) | [The same three lines as native draft text](dark-wrapped-after-tab.png) |
| Light, 414×880 | [Tab and Insert stack within the same toolbar row](compact-before-tab.png) | [Native controls do not move](compact-after-tab.png) |

- **33/33 component tests**, no skips. All **10 native scenarios** passed headless and again in a separately started headed browser. The tests used the installed DSH `0.2.1-rc.5` Web composer in isolated profiles and a scripted local adapter, not the personal profile or a live model.
- The ghost uses the native placeholder ink and replaces its paint without changing the real textbox. In both themes the wrapped text matched the accepted native glyph positions and line breaks. The preview retained a **42 CSS px** toolbar and **8 CSS px** bottom inset in these captures.
- Both the short Latin and mixed Arabic/Latin drafts kept their positions after Tab. Native control layout stayed unchanged at 440, 414, 390 and 360 CSS px. At 414 and 390 the full hint used a stacked layout. If even that cannot fit in the native gap, the hint does not cover or reflow the controls.
- Before acceptance the native draft was empty and Send disabled. Trusted Tab inserted the exact text without an admission, turn, model request, or new read. Native undo, menus, focus, late results, and unload restoration passed. Both fixture profiles and processes were cleaned up.

The first independent round found RTL and narrow-row defects. The second found a hidden hint in the intermediate-width gap. The third reran the full suite on the corrections with both earlier reports retained locally, and passed without retries.

Tested base `ebeb31a02c1078c135a018e31836cfb65da7fd0c`, accepted spec commit `281421f9df9f31b408ecf153e41a37ec78d96219`, and reviewed staging tree `add5611273d832058b189b6ef317a8d82fefd627` before adding this release evidence and the final devlog entry. The full local round-three report has SHA-256 `8423a4c7c9fe2e26298fca008e45220b35e2eab0f091948a1821493fa4d8fbcb`. Only these synthetic captures and their [SHA-256 manifest](screenshots.sha256) are published; raw logs and profiles are not.
