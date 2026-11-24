# Round 5 Tasks

- [ ] **T5.1 ZIP writer** (R5.1): `src/lib/zip.ts`. Tests: CRC-32 known vectors, stored vs deflated selection, UTF-8 names, round-trip read via central directory + `zlib.inflateRawSync`, temp cleanup on failure, ZIP64 limits rejected early.
- [ ] **T5.2 Package Project** (R5.2): `src/lib/project-package.ts`, Search Projects submenu. Tests: entry collection for both modes and loose files, `Backup` skipped, unique destination naming.
- [ ] **T5.3 Share** (R5.3): `src/lib/share-links.ts`, `src/components/share-form.tsx`, Search Projects + Browse Audio actions. Tests: URL encoding cases for each mode.
- [ ] **T5.4 Backup/restore** (R5.4): `src/lib/backup-bundle.ts`, backup command rework, `src/restore-data.tsx`, manifest entry, auto-restore fallback. Tests: bundle validation errors, merge vs replace, duplicate-path location skip, timestamp naming, prune to 10, legacy fallback.
- [ ] **T5.5 Release docs** (R5.5): README, CHANGELOG, manifest descriptions/keywords, `docs/progress-2026-11-24.md`.
- [ ] **T5.6 Final audit and verification** (R5.6): all checks clean, tasks ticked, deviations recorded here.
