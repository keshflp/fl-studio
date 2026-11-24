# Round 3 Tasks: Project Organization

- [x] **T3.1 Model, parser, repository** (R3.1)
  - `src/models/project-record.ts`, `src/repositories/project-record-parse.ts`, `src/repositories/project-records.ts`.
  - Acceptance: tests for tag normalization, empty-record detection, valid parse, invalid JSON, wrong shape, duplicate ids.

- [x] **T3.2 Matching and relinking** (R3.2)
  - `src/lib/project-records.ts` with `projectRecordKey`, `relativeProjectPath`, `matchProjectRecords`, `upsertProjectRecord`.
  - Acceptance: tests for exact match, Windows case-insensitive match, location path edit keeps the match, unique-name relink, ambiguous-name skip, no relink when any location is unavailable, unmatched records retained, upsert deletes empty records.

- [x] **T3.3 Search engine extensions** (R3.4.3, R3.4.5, R3.4.6)
  - `#tag` tokens and favorite ordering in `src/lib/project-search.ts`.
  - Acceptance: new tests pass; every Round 2 test passes unchanged.

- [x] **T3.4 Hook, form, Search Projects integration** (R3.3, R3.4)
  - `src/hooks/use-project-records.ts`, `src/components/project-details-form.tsx`, `src/search-projects.tsx`.
  - Acceptance: lint, build, strict tsc pass. Relinked records persist once per scan.

- [x] **T3.5 Collaborator project view** (R3.5)
  - `src/components/collaborator-projects.tsx`, `src/manage-collaborators.tsx`.
  - Acceptance: lint, build, strict tsc pass.

- [x] **T3.6 Verification** (R3.6)
  - `npm run fix-lint`, `npm run lint`, `npm test`, `npm run build`, `npx tsc --noEmit`, all clean. Tick these tasks and note any deviation from the design in this file.

## Deviations

- `saveRecords` also accepts an updater. Relinks and edits are queued against the latest successful write.
- Relinking preserves `updatedAt`. A user edit sets it. Whitespace-only notes are cleared, and other notes retain their original formatting.
- Tag and collaborator filter options come from saved records, including projects in unavailable locations. Add Tag lists available tags the project lacks. Remove Tag lists its assigned tags.
- The project form retains stored collaborator IDs that are absent from the picker. If locations fail to load, the collaborator view labels unresolved rows “Locations unavailable.”
