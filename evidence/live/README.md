# Live next-prompt verification — PASS

The real `enmaas-openai/gpt-6.2-astra` route answered synthetic chats in a disposable DSH `0.2.1-rc.5` Web profile. The plugin was not installed in the user's profile. The [request counts and timings](result.json) are from the passing release run, not the scripted model.

[Watch the 8.64-second native walkthrough](walkthrough.mp4) · [Ghost text](before-tab.png) · [After Tab](after-tab.png) · [Edited, before Send](after-edit.png) · [After “Thanks.”](ambiguous-close.png)

| Check | Observed |
|---|---|
| Production model path | 7 admitted user messages; 8 foreground streams, including one extra tool step; 6 predictions, exactly one per enabled completed turn. Every one of the 14 real requests finished with HTTP 200. The final send was made with the plugin disabled. |
| Preview vs. input | The model suggested “How often should I water each herb? Keep it to two short sentences.” Tab inserted that exact text. Neither acceptance nor editing admitted a message. Only explicit Send admitted the edited gardening question. |
| Ambiguous conversation | After the user said “Thanks.”, the model still produced “How often should I water the planter?” This is an example of a contextual prediction, not an accuracy claim for other conversations. |
| Editor ownership | Matching-prefix acceptance, native Undo, Escape, a highlighted command, a no-highlight command popup, and forward/reverse navigation left other controls and drafts intact. |
| Stale results and recovery | A genuinely completed model result had its **browser delivery** held while a different chat and a newer turn completed. It could not overwrite their drafts. A separate test dropped one browser GET after the provider succeeded; typing still worked and reopening recovered the exact cached suggestion with no new inference. |
| Regression and teardown | 30/30 component and package tests, no skips; product-off smoke passed; six offline native cases passed both headless and headed. Real bundle deselection removed the shortcut and read route. The test browsers, Hosts, and temporary profiles were cleaned up. |

The six prediction streams took **1.408–2.104 s** (median **1.813 s**) in this sample. These are stream timings, not a latency SLA. Genuine provider outages, hangs and malformed responses are not deliberately caused on the live service; the deterministic suites exercise those failures. The strict no-highlight *composer menu* is covered offline; the live no-highlight check exercises a command popup.

An earlier attempt made 14 real requests and passed its chat assertions, but failed the release gate when the recorder tried to save through an already-closed browser connection. The fix retains the flushed local WebM before deleting the temporary profile. An offline regression decodes the beginning and end of a two-color recording. The entire gate was then rerun: **28 real requests across the two attempts**, with only the second counted as the release pass. No plugin runtime change was needed.
