# Round 3 Tasks: Project Organization

- [ ] **T3.1 Model, parser, repository** (R3.1)
  - `src/models/project-record.ts`, `src/repositories/project-record-parse.ts`, `src/repositories/project-records.ts`.
  - Acceptance: tests for tag normalization, empty-record detection, valid parse, invalid JSON, wrong shape, duplicate ids.

- [ ] **T3.2 Matching and relinking** (R3.2)
  - `src/lib/project-records.ts` with `projectRecordKey`, `relativeProjectPath`, `matchProjectRecords`, `upsertProjectRecord`.
  - Acceptance: tests for exact match, Windows case-insensitive match, location path edit keeps the match, unique-name relink, ambiguous-name skip, no relink when any location is unavailable, unmatched records retained, upsert deletes empty records.

- [ ] **T3.3 Search engine extensions** (R3.4.3, R3.4.5, R3.4.6)
  - `#tag` tokens and favorite ordering in `src/lib/project-search.ts`.
  - Acceptance: new tests pass; every Round 2 test passes unchanged.

- [ ] **T3.4 Hook, form, Search Projects integration** (R3.3, R3.4)
  - `src/hooks/use-project-records.ts`, `src/components/project-details-form.tsx`, `src/search-projects.tsx`.
  - Acceptance: lint, build, strict tsc pass. Relinked records persist once per scan.

- [ ] **T3.5 Collaborator project view** (R3.5)
  - `src/components/collaborator-projects.tsx`, `src/manage-collaborators.tsx`.
  - Acceptance: lint, build, strict tsc pass.

- [ ] **T3.6 Verification** (R3.6)
  - `npm run fix-lint`, `npm run lint`, `npm test`, `npm run build`, `npx tsc --noEmit`, all clean. Tick these tasks and note any deviation from the design in this file.
