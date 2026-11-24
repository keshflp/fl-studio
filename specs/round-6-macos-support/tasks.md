# Round 6 Tasks: macOS Support

Order matters. S0 is measurement only and comes first. Each slice keeps Windows checks green.

- [ ] **S0 Baseline on macOS (no product changes)** (M9)
  - On `m4p`, in an isolated checkout of `arun/complete-extension` (T3 worktree, not the user's checkouts), run `npm ci`, `npm test`, `npm run lint`, `npm run build`, `npx tsc --noEmit`. Record Node, macOS, and CPU versions and every failure here.
  - Measure the M7 premise (MAC-12) if an evicted iCloud file is available. Otherwise mark it inconclusive.
  - Acceptance: a recorded baseline. Failures become inputs to S1-S6, not silent fixes.

- [ ] **S1 Path identity** (M1)
  - `src/lib/paths.ts`, `src/lib/project-records.ts`, tests.
  - First write the darwin case and NFC tests and watch them fail on the current code. Then implement. Update the one existing expectation `pathsEqual("/Music/Projects", "/music/projects", "darwin") === false` and record why (Image-Line source).
  - Acceptance: new tests pass, `win32` tests unchanged, full suite green on Windows and `m4p`.

- [ ] **S2 Unicode search** (M2)
  - `src/lib/project-search.ts`, tests. Failing NFD test first.
  - Acceptance: Round 2 ranking tests unchanged and green.

- [ ] **S3 Access-denied messages** (M3)
  - `src/lib/paths.ts`, `src/components/project-package-actions.tsx`, tests for the darwin mapping and the unchanged win32 message.

- [ ] **S4 Audio preview adapter** (M4)
  - `src/lib/audio-player.ts` (absolute `afplay`, `canPreview`, injected spawn seam, 750 ms early exit), `src/browse-audio.tsx`, tests. No real spawn in tests.

- [ ] **S5 ZIP hygiene** (M5)
  - `src/lib/project-package.ts`, `src/lib/zip.ts`, tests.

- [ ] **S6 Cross-OS restore** (M6)
  - `src/lib/backup-bundle.ts`, `src/restore-data.tsx`, `src/manage-locations.tsx`, tests for both directions.

- [ ] **S7 Dataless guard (gated on S0 / MAC-12)** (M7)
  - Implement only if the premise was measured true. Otherwise tick this with "dropped: <measurement>".

- [ ] **S8 Docs** (M8)
  - README support matrix, macOS setup, permission note, preview formats per OS. Every native claim stays marked unverified. Update `docs/progress-2026-11-24.md`.

- [ ] **S9 Native acceptance** (M9, needs Rishi's go-ahead for `ray develop` on `m4p`)
  - Run WIN-1..11 on this Windows machine and MAC-1..12 on `m4p` against scratch folders. Record versions and pass/fail/inconclusive with evidence in `docs/`.
  - Only then change "unverified" labels to "verified on <OS/version>". If any MAC check fails at release time, fix it or remove `macOS` from `platforms` (M8.3).

Gate for every slice: `npm test`, `npm run lint`, `npm run build`, `npx tsc --noEmit` pass with 0 errors and 0 warnings on Windows. From S1 on, they must also pass on `m4p`.
