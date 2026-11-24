# Round 2 Tasks — Deep Project Discovery, `.flp` Metadata Parser & Power Search

- [x] **T2.1 — Pure binary `.flp` metadata parser** (Refs: R2.1)
  - Create `src/lib/flp-parser.ts` with `parseFlpBuffer` and `parseFlpFile` (bounded 512 KB read, modern event 156 BPM, legacy event 66 BPM, version 199, UTF-16LE/ASCII title/artist/genre/comment, safe `null` fallback).
  - Acceptance: Unit tests construct synthetic binary `.flp` buffers and verify BPM (modern & legacy), FL version, UTF-16LE and ASCII text fields, truncated/corrupt buffers, and missing files.

- [x] **T2.2 — Recursive & deduplicated project scanner** (Refs: R2.2)
  - Create `src/lib/project-scanner.ts` with `scanLocationProjects` and `scanAllLocationsProjects` (recursive up to `maxDepth`, stop at project folder root, sibling audio detection, ignored folders, cross-location path deduplication, per-location `PathHealth`).
  - Acceptance: Unit tests verify loose `.flp`s, immediate & nested project folders, stopping recursion at project roots, ignored folders, overlapping-location deduplication, and unavailable location handling.

- [x] **T2.3 — Deterministic project search & ranking engine** (Refs: R2.3)
  - Create `src/lib/project-search.ts` with `scoreTokenAgainstText`, `filterAndSortProjects`, and `ProjectSortOrder`.
  - Acceptance: Unit tests verify exact > prefix > substring > subsequence > typo-tolerant ranking, multi-token queries, sort orders (`newest`, `oldest`, `name`), and explicitly verify `"rari"` matches both `"john ferrari"` and `"shit rari"`.

- [x] **T2.4 — Multi-version picker & upgraded `Search Projects` command** (Refs: R2.3, R2.4)
  - Create `src/components/project-versions.tsx`.
  - Upgrade `src/search-projects.tsx` with controlled search (`filtering={false}`), location filter dropdown, sort submenu, section project-count subtitles, toggleable detail pane with lazy `.flp` metadata loading, multi-version picker action, `ShowInFinder`, `Open` folder, `CopyToClipboard`, Refresh, and honest empty/error views.
  - Acceptance: `ray build` and `ray lint` pass cleanly with strict TypeScript.

- [x] **T2.5 — Upgraded `Open Latest Project` command** (Refs: R2.5)
  - Update `src/open-latest-project.tsx` to scan primary + saved locations via `scanAllLocationsProjects`, open the latest `.flp`, and show a HUD with project name (+ BPM if parsed), with clean error toast & Open Preferences action on failure.
  - Acceptance: `ray build` and `ray lint` pass cleanly.

- [x] **T2.6 — Unit tests & full verification** (Refs: R2.6)
  - Create `tests/round-2-projects.test.mjs` covering T2.1–T2.3.
  - Run `npm run fix-lint`, `npm run lint`, `npm test`, and `npm run build` and ensure all pass with 0 errors and 0 warnings.
  - Acceptance: All Round 1 + Round 2 tests pass; `ray lint` and `ray build` exit 0 cleanly.
