# INT-001: native verification

**M-001 and final integrated verdict: PASS.** Independent review of [spec v0.1.0](../spec.md) covered R-001–006 and UC-001–006 on the shipped DSH Web composer, version `0.2.1-rc.5`, with Chrome on macOS.

| Gate | Result |
|---|---|
| State, syntax, Host, Client and package checks | Passed; 24 tests, zero skips |
| Native browser verification | All six scenarios passed in a fresh, network-isolated profile |
| Headed browser exercise | The same six passed in a second fresh profile with trusted keyboard input |

[Before Tab: the suggestion is visible but the draft is empty](before-tab.png) · [After Tab: ordinary editable text](after-tab.png)

The native message and turn counts stayed at one when Tab accepted “What would the teal bench cost?” Only after the text was edited to “What would the teal bench weigh?” and Send was pressed did the second message enter history. No prediction ran between tool steps or on keystrokes. The verifier also exercised ambiguity, prefix acceptance and undo, dismissal, competing menus, late responses across sessions, error recovery, and unloading the bundle. See the [independent counter and artifact audit](native-counts.txt).

## Provenance and limits

- Tested base: `811cdf19d86548f878729ec92fc68f50871a8a4d`. Spec commit: `9768c5b75509e1c40692b01d6424b108a6df9de3`. Staged source/test tree reviewed: `5e2f13976fd2915d1fdb8402053e755bb5be0f9e` (before adding release evidence and the devlog).
- Full local reviewer report: `logs/hai-build-loop/M-001-integration.md`, SHA-256 `692f8cf6ebc65c89e1369fd4619ff008fe701d98e3a07dad81f4a5c7bd6abd9c`. The audit retains names/hashes of the local artifacts. Only synthetic screenshots and the audit are published here; raw session and runtime logs remain local.
- All browser and Host fixtures were cleaned up. The tests used an in-process scripted model, not a live provider or the personal Desktop profile. They prove the integration, not the quality, latency or cost of real completions.
- Both spec-review warnings were closed. One nonblocking documentation nit remains: repo-relative links in the README assume a linked checkout, not a standalone tarball.
