# Round 4 Tasks: Audio Browser

- [x] **T4.1 Audio metadata parser** (R4.1)
  - `src/lib/audio-metadata.ts`.
  - Acceptance: synthetic-buffer tests for WAV (incl. large LIST before data), AIFF, FLAC, MP3 CBR + Xing, ID3v2 skip, corrupt → null, unsupported → `{ format }`.

- [x] **T4.2 Recursive audio scanner** (R4.2)
  - `src/lib/audio-scanner.ts`.
  - Acceptance: temp-dir tests for depth, ignores, `Recorded` included, project association, dedupe, unavailable location, cap/truncation.

- [x] **T4.3 Preview player** (R4.4)
  - `src/lib/audio-player.ts`, `src/lib/audio-preview-state.ts`.
  - Acceptance: tests for command builders (env-var path, no shell interpolation, unsupported platform → undefined) and `shouldKill` expiry guard. No real spawn in tests.

- [x] **T4.4 Browse Audio UI** (R4.3)
  - `src/browse-audio.tsx`, `src/components/audio-detail.tsx`.
  - Acceptance: lint, build, strict tsc pass.

- [x] **T4.5 Recursive location audio counts** (R4.5)
  - `src/lib/fs-scan.ts` (+ label only in `src/manage-locations.tsx`).
  - Acceptance: Round 2 `scanLocationSummary` tests still pass or are updated only where the recursive audio count intentionally changed.

- [x] **T4.6 Verification** (R4.6)
  - `npm run fix-lint`, `npm run lint`, `npm test`, `npm run build`, `npx tsc --noEmit`, all clean. Tick tasks and record any design deviation here.

## Deviations

- Manage Locations supplies a project depth and receives a six-level audio count. Calls that omit the project depth retain the Round 1 root-only audio count.
- The Round 2 summary fixture now expects four audio files, including the three nested files the recursive scan discovers.
