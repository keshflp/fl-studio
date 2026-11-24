# Round 1 Tasks — Foundation, Portable Backups & Manage Locations

- [x] **T1.1 — Pure path identity & directory health utilities** (Refs: R1.1)
  - Create `src/lib/paths.ts` with `normalizePathForCompare`, `pathsEqual`, `isSubpath`, and `getPathHealth`.
  - Acceptance: Unit tests verify Windows/POSIX normalization, trailing slashes, root paths, duplicate detection, and all 4 `PathHealth` states (`available`, `missing`, `not-directory`, `inaccessible`).

- [x] **T1.2 — Pure filesystem scan & location summary module** (Refs: R1.1, R1.4)
  - Create `src/lib/fs-scan.ts` (containing pure `AUDIO_FILE_EXTENSIONS`, `PRIMARY_IGNORED_FOLDERS`, `listFlpFiles`, `listAudioFiles`, `listProjectFolders`, `scanLocationSummary`) and re-export scan functions from `src/utils.ts` for backward compatibility.
  - Ensure `listProjectFolders` gracefully skips unreadable subdirectories instead of aborting the whole scan.
  - Acceptance: Unit tests verify loose `.flp` counting, immediate child project folder counting, ignored folder filtering, audio counting, and unavailable directory handling.

- [x] **T1.3 — Portable collaborator backups** (Refs: R1.2)
  - Create `src/lib/backup-io.ts` for pure path-parameterized backup read/write.
  - Update `src/backup.ts` to use `environment.supportPath` (`join(environment.supportPath, "backups", "collaborators-backup.json")`) and remove the hardcoded checkout path.
  - Update `src/backup-collaborators.ts` with error handling and accurate success/failure toasts.
  - Update `package.json` command title `"Back Up Collaborators"` -> `"Back up Collaborators"` to resolve the Raycast lint warning.
  - Acceptance: Unit tests verify backup write/read/missing/corrupt behavior in a temp directory; `ray lint` reports zero warnings on `package.json`.

- [x] **T1.4 — Location icon catalog & updated LocationForm** (Refs: R1.3)
  - Update `src/models/location.ts` so `LocationFormValues` includes optional `icon`.
  - Create `src/lib/location-icons.ts` with all 15 icon options, `resolveLocationIcon`, and `getLocationIconLabel`.
  - Update `src/components/location-form.tsx` to include the `Icon` dropdown and use `pathsEqual` for duplicate validation.
  - Acceptance: `ray build` compiles with strict TypeScript; `LocationForm` preserves `id` on edit and validates duplicate paths cross-platform.

- [x] **T1.5 — Complete Manage Locations command** (Refs: R1.3, R1.4)
  - Update `src/manage-locations.tsx` with `LocationListItem`, live async `scanLocationSummary` counts, truthful `Scanning...` / numeric / `Unavailable` metadata, warning accessories for unavailable locations, full action panel (`ShowInFinder`, `Open`, `CopyToClipboard`, `Refresh Counts`, `Edit`, `Add`, `Remove`), and `Try Again` recovery action on `loadError`.
  - Acceptance: `ray build` and `ray lint` pass cleanly; all R1.4 states and actions are implemented.

- [x] **T1.6 — Automated test suite & full lint/build verification** (Refs: R1.5)
  - Create `tests/ts-resolve.mjs` (Node 24 `registerHooks` `.js` -> `.ts` resolver) and `tests/round-1-foundation.test.mjs` covering T1.1–T1.3.
  - Run `npm run fix-lint`, `npm run lint`, `npm test`, and `npm run build` and verify all pass with 0 errors and 0 warnings.
  - Acceptance: `npm test`, `npm run lint`, and `npm run build` all exit 0 cleanly.
