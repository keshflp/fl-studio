# Round 5 Tasks

- [x] **T5.1 ZIP writer** (R5.1): `src/lib/zip.ts`. Tests: CRC-32 known vectors, stored vs deflated selection, UTF-8 names, round-trip read via central directory + `zlib.inflateRawSync`, temp cleanup on failure, ZIP64 limits rejected early.
- [x] **T5.2 Package Project** (R5.2): `src/lib/project-package.ts`, Search Projects submenu. Tests: entry collection for both modes and loose files, `Backup` skipped, unique destination naming.
- [x] **T5.3 Share** (R5.3): `src/lib/share-links.ts`, `src/components/share-form.tsx`, Search Projects + Browse Audio actions. Tests: URL encoding cases for each mode.
- [x] **T5.4 Backup/restore** (R5.4): `src/lib/backup-bundle.ts`, backup command rework, `src/restore-data.tsx`, manifest entry, auto-restore fallback. Tests: bundle validation errors, merge vs replace, duplicate-path location skip, timestamp naming, prune to 10, legacy fallback.
- [x] **T5.5 Release docs** (R5.5): README, CHANGELOG, manifest descriptions/keywords, `docs/progress-2026-11-24.md`.
- [x] **T5.6 Final audit and verification** (R5.6): all checks clean, tasks ticked, deviations recorded here.

## Deviations

- ZIPs use an atomic hard link from the finished temporary file to the final path. Node's rename can overwrite an archive created between a filename check and publication. Volumes without hard links fall back to an exclusive copy (`COPYFILE_EXCL`), which also never overwrites (`src/lib/publish-file.ts`, added in review).
- Full-folder packages skip symbolic links and junctions so the walk stays inside the project.
- Backup history uses UTC filenames. Backups in the same second take the next available timestamp. Restore writes a timestamped safety copy and leaves the main backup available in the picker. If the main backup is missing, the picker defaults to the newest timestamped copy.
- Restore stops before writing if stored data cannot be validated for the safety copy.
- Automatic recovery applies to an absent collaborator storage key. A valid combined backup takes priority, including an empty collaborator list. A missing or invalid combined backup falls back to the legacy file when available.
- Discord opens the app or web client. Choose the conversation and write the message in Discord. If the email message is blank, the compose body starts with the attachment note.
- Raycast lint requires **Back up Extension Data** as the command title. The command ID remains `backup-collaborators`.
