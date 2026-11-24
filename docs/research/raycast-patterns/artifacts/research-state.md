# Research state — 2026-10-16

Historical record of the original research run; file names, counts, and checkout observations below are snapshots from that run. The reference has since been renamed and generalized as [Useful Raycast Patterns](../useful-raycast-patterns.md).

Status: COMPLETE. One 1,033-word guide and a supporting source ledger delivered. Both independent GLM researchers and one bounded DeepSeek corroboration completed; full terminal results read. Final links, source accuracy, word count and read-only boundary checks passed. Parent wrote only within `docs/research/raycast-field-guide/`. No implementation, builds, installs, commits, exports, services, or external messages.

## Delegation

Live `orchestrator_capabilities` confirmed provider `opencode`, route `closedrouter/glm-5.3-flash`, options `variant=max`, `agent=build`; exact DeepSeek route `closedrouter/deepseek-v4.1-flash` also offers `max`. Both GLM calls used max/build. One nested DeepSeek call used max/build. At most three researchers were active concurrently; one nested level. No reasoning downgrade or model routing rejection.

- Forms/images/list: taskId `node:delegated-task:command%3Amcp%3A2645e93f-984d-49e5-9f17-bdbce9bef060%3Adelegate-task%3Afield-guide-20261016-forms-r1`; childThreadId `thread:delegated-task:command%3Amcp%3A2645e93f-984d-49e5-9f17-bdbce9bef060%3Adelegate-task%3Afield-guide-20261016-forms-r1`; clientRequestId `field-guide-20261016-forms-r1`.
- Persistence/async/Windows: taskId `node:delegated-task:command%3Amcp%3A2645e93f-984d-49e5-9f17-bdbce9bef060%3Adelegate-task%3Afield-guide-20261016-utils-r1`; childThreadId `thread:delegated-task:command%3Amcp%3A2645e93f-984d-49e5-9f17-bdbce9bef060%3Adelegate-task%3Afield-guide-20261016-utils-r1`; clientRequestId `field-guide-20261016-utils-r1`.

Utils round completed at 2026-10-16T10:34:41Z; task_status summary misleadingly returned its earlier progress sentence. Recovered the complete terminal assistant result via t3_thread_read afterPosition=60, item position=98, maxCharsPerItem=20000, textTruncated=false, nextTextOffset=null. No nested task or routing rejection. Corrected worker errors: utils useForm is imported in both forms; several claimed line numbers were character offsets; Windows Quick Look release notes explicitly include audio (not merely generic Quick Look). Parent rechecked material claims against actual source and primary pages.

Forms round completed at 2026-10-16T10:37:17Z; task_status again returned an earlier progress sentence. Full terminal result recovered via t3_thread_read afterPosition=66, item position=116, maxCharsPerItem=22000, textTruncated=false, nextTextOffset=null. Parent rechecked the example mismatch: the live docs reject existing directories, while installed API declaration example is correct. Rejected the worker's claim that both have the bug. Blank/null dropdown selection remains undocumented; no first-item behavior guarantee enters the guide.

Nested task ID (recovered from forms activity subagentId): `node:delegated-task:command%3Amcp%3Ae90b3e73-df9b-4174-882a-3e91c5e1a7fc%3Adelegate-task%3Afield-guide-dropdown-corroboration-20261016-r1`; childThreadId `thread:delegated-task:command%3Amcp%3Ae90b3e73-df9b-4174-882a-3e91c5e1a7fc%3Adelegate-task%3Afield-guide-dropdown-corroboration-20261016-r1`; clientRequestId `field-guide-dropdown-corroboration-20261016-r1`. Provider opencode / closedrouter/deepseek-v4.1-flash / variant=max / agent=build verified in delegate call and live catalog. Scope: absent Dropdown value contract and other Windows Form caveats; no further nesting. Completed 2026-10-16T10:36:06Z. Initial mode=wait transport returned `MCP error -32001: Request timed out`; worker recovered existing thread instead of duplicating task. Parent independently read full terminal item position=29, maxCharsPerItem=7000, not truncated. Parent task_status returned `task_not_found` because this task belongs to the forms child, not root; completed state verified in both forms activity and nested thread's terminal run. No model routing rejection or reasoning downgrade.

Read task_status and full terminal t3_thread_read before accepting findings. Each new review round needs a new delegate_task/clientRequestId, not a message to child storage.

## Established evidence

- No applicable filesystem AGENTS.md found on ancestor chain or beneath docs; user-supplied AGENTS instruction: be pithy. Do not create/edit AGENTS.md.
- Installed `@raycast/api` 2.4.1, `@raycast/utils` 2.3.1. Manifest ranges match; Windows and macOS advertised, Windows is current acceptance target.
- Git status shows untracked project files; HEAD does not exist. No commits created.
- `docs/progress-2026-10-16.md` and latest user corrections are current authority. Historical memory's Locations greeting and retired discovery proposal are superseded. Only targeted MEMORY.md sections read; no personal records or session corpus read.
- User runtime reports: add several paths/icons and recover saved row after optional-icon fix. Broader persistence/edit/remove/error/Windows release behavior remains unproven.
- Current code: Locations UI Add only, existing edit form/update/remove hook; save-before-state; invalid stored data preserved; missing and saved-empty both load as [] today. Collaborators exposes CRUD/copy/retry; loader restores validated machine-specific backup only when storage is absent. No personal backup data read.
- Installed utils 2.3.1 catches storage setter/remover errors without rethrow; caller success cannot rely solely on its setter promise. Existing repository direct writes remain appropriate. FilePicker Windows directory-only semantics match current props. FileIcon is separate from Image.Source.
- Read-only app inventory: Raycast.Raycast 2.8.0.0 X64; shell Node v24.18.1. No app invocation; actual in-app runtime not inspected.

## Source entry points

- Primary docs: https://developers.raycast.com/ ; selected precise pages and installed/local source anchors are in source-ledger.md.
- Key verified pages: https://developers.raycast.com/api-reference/user-interface/form#form.filepicker ; https://developers.raycast.com/utilities/react-hooks/useform ; https://developers.raycast.com/api-reference/storage ; https://developers.raycast.com/utilities/react-hooks/uselocalstorage ; https://developers.raycast.com/utilities/react-hooks/usepromise ; https://developers.raycast.com/utilities/react-hooks/usecachedpromise ; https://developers.raycast.com/api-reference/user-interface/icons-and-images ; https://www.raycast.com/changelog/windows%2F0-50 . Full selected ledger in source-ledger.md.
- Local: `package.json`, `tsconfig.json`, `src/`, `tests/collaborators.test.mjs`, `docs/progress-2026-10-16.md`, installed package declarations/source.

## Final verification / remaining uncertainty

- field-guide.md: 1,033 whitespace-separated words (target 900–1200); one main guide, no extra guides.
- 41 relative Markdown links across the artifacts/guide resolve. All 20 distinct selected primary URLs were opened/read during research. Material installed-source anchors and doc mismatches checked directly.
- SHA-256 baseline: all 27 source/test/asset/root configuration/other-doc files unchanged; same inventory, no additions outside the research folder in those trees. No builds/tests invoked; existing tests write temporary files outside the authorized boundary.
- All three delegated tasks terminal; no active child work or pending questions. Both root task_status responses had stale summaries; their full terminal messages supplied actual findings. Nested task ownership limitation and transport timeout are recorded above; no duplicate delegation was launched.
- No further research actions remain. Stop; do not extend into implementation or recurring work.

Keep discovery/grouping, alias/drive identity, first-run default, recovery, and Windows preview unresolved where evidence is absent. Next learner checkpoint remains edit existing location name/icon, preserving id/path and confirming reopened persistence.
