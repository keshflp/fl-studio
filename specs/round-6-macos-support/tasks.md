# Round 6 Tasks: macOS Support

Order matters. S0 is measurement only and comes first. Each slice keeps Windows checks green.

- [x] **S0 Baseline on macOS (no product changes)** (M9)
  - `m4p` ran macOS `27.2` (`26B123`) on `arm64`, Node `v26.13.1`, npm `11.20.0`, FL Studio 2026 `26.1.5.5384` (universal `x86_64`/`arm64`), and Raycast `2.13.1.0`. `/usr/bin/afplay` was present.
  - At `330ff4c` in `/Users/kesh/.t3/scratch/fl-studio-arun-r6`, `npm ci`, `npm test`, `npm run lint`, `npm run build`, and `npx tsc --noEmit` all exited 0. Tests reported 62 passed and 0 failed.
  - M7 / MAC-12 measured **TRUE**. A read-only, depth-4 `lstatSync` and `stat -f` scan of `~/Library/Mobile Documents/com~apple~CloudDocs` found 77 dataless files (`stubName: 0`, `dataless: 77`). All three sampled MP3s had `size > 0`, `blocks: 0`, and `flags: compressed,dataless`. Local `/usr/bin/afplay` had `blocks: 80`. S7 is enabled.

- [x] **S1 Path identity** (M1)
  - `src/lib/paths.ts`, `src/lib/project-records.ts`, tests.
  - First write the darwin case and NFC tests and watch them fail on the current code. Then implement. Update the one existing expectation `pathsEqual("/Music/Projects", "/music/projects", "darwin") === false` and record why (Image-Line source).
  - Acceptance: new tests pass, `win32` tests unchanged, full suite green on Windows and `m4p`.
  - Batch A verification passed on Windows and `m4p` with 79/79 tests at `6a2a11c`.

- [x] **S2 Unicode search** (M2)
  - `src/lib/project-search.ts`, tests. Failing NFD test first.
  - Acceptance: Round 2 ranking tests unchanged and green.

- [x] **S3 Access-denied messages** (M3)
  - `src/lib/paths.ts`, `src/components/project-package-actions.tsx`, and `src/components/share-form.tsx`. Unit tests cover `EPERM` and `EACCES` on macOS and Windows.

- [x] **S4 Audio preview adapter** (M4)
  - `src/lib/audio-player.ts` (absolute `afplay`, `canPreview`, injected spawn seam, 750 ms early exit), `src/browse-audio.tsx`, tests. No real spawn in tests.

- [x] **S5 ZIP hygiene** (M5)
  - `src/lib/project-package.ts`, `src/lib/zip.ts`, tests.

- [x] **S6 Cross-OS restore** (M6)
  - `src/lib/backup-bundle.ts`, `src/restore-data.tsx`, `src/manage-locations.tsx`, tests for both directions.

- [x] **S7 Dataless guard (gated on S0 / MAC-12)** (M7)
  - FLP and audio metadata readers check block counts before opening files and show "Not downloaded" for dataless files on macOS. Both package modes and loose-file packages check all entries before ZIP creation and refuse dataless files with Finder guidance.

- [x] **S8 Docs** (M8)
  - Added the README support matrix, macOS setup, preview formats, packaging and sharing details, and cross-OS restore guidance. Recorded Round 6 progress and automated checks. Native acceptance remains unverified pending S9.

- [ ] **S9 Native acceptance** (M9, needs Rishi's go-ahead for `ray develop` on `m4p`)
  - Run WIN-1..11 on this Windows machine and MAC-1..12 on `m4p` against scratch folders. Record versions and pass/fail/inconclusive with evidence in `docs/`.
  - Only then change "unverified" labels to "verified on <OS/version>". If any MAC check fails at release time, fix it or remove `macOS` from `platforms` (M8.3).

Gate for every slice: `npm test`, `npm run lint`, `npm run build`, `npx tsc --noEmit` pass with 0 errors and 0 warnings on Windows. From S1 on, they must also pass on `m4p`.
