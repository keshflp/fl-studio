# Round 5 Design

## Modules
- `src/lib/zip.ts` (pure Node): `createZip(destination: string, entries: { sourcePath: string; name: string }[]): Promise<{ path: string; bytes: number; entryCount: number }>`, plus `crc32` and `dosDateTime` helpers exported for tests. Write local header with sizes known up front for stored entries; for deflated entries use data descriptor (bit 3) so the stream is single-pass.
- `src/lib/project-package.ts` (pure Node): `collectPackageEntries(project, mode: "latest" | "full")`, `uniqueDestination(dir, baseName)`, `packageProject(project, mode, downloadsDir)`.
- `src/lib/share-links.ts` (pure): `buildShareUrl({ via, emails, subject, body }): string`.
- `src/lib/backup-bundle.ts` (pure): `BackupBundle` type, `parseBackupBundle(text)`, `mergeBundles(current, incoming, mode)`, `timestampedName(date)`, `pruneList(names, keep)`.
- `src/components/share-form.tsx`: shared by Search Projects and Browse Audio.
- `src/restore-data.tsx`: new view command.
- Edit `src/backup.ts`, `src/lib/backup-io.ts`, `src/backup-collaborators.ts`, `src/repositories/collaborators.ts`, `src/search-projects.tsx`, `src/browse-audio.tsx`, `package.json`.

## Notes
- Reuse validators: export the per-entity guards from `repositories/locations.ts`, `collaborator-records.ts`, `project-record-parse.ts` instead of duplicating them.
- Replace mode writes all three keys; Merge maps by `id`. Locations merged by id must not create duplicate canonical paths: skip incoming locations whose path equals an existing different-id location, and report the count skipped.
- Downloads path: `join(homedir(), "Downloads")`. Do not assume localized folder names.
- Clipboard file copy can throw; show a failure toast and still offer Show in Explorer/Finder.
- References: https://developers.raycast.com/llms.txt, clipboard, actions (`launchCommand`), form, feedback/toast, manifest docs, and the Raycast store "Prepare an extension for store" guide.
