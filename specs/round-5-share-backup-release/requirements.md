# Round 5 Requirements: Packaging, Sharing, Full Backup/Restore, Release Readiness

## Goal
Finish the product direction in `docs/progress-2026-10-16.md`. The user can package a project into a ZIP and send it, or individual audio files, to collaborators through Gmail, the default mail app, or Discord. They can back up and restore all extension data. The extension is documented and ready to hand to a friend on Windows.

## Honest integration boundary
Raycast extensions cannot attach files to a `mailto:` link, a Gmail compose URL, or Discord without OAuth apps and bot tokens. This round uses the honest local path: create the ZIP, copy the file to the clipboard (`Clipboard.copy({ file })`), and open a prefilled compose window or Discord, so the user pastes the attachment. No sign-in, no network API, no tokens. Local features stay usable offline.

## Scope
- Pure-Node ZIP writer, project packaging, share flow (projects + audio), combined backup/restore, README/CHANGELOG/manifest polish, final cross-round audit.
- Tests in `tests/round-5-share-backup.test.mjs`.

## Requirements

### R5.1 ZIP writer
1. `src/lib/zip.ts` SHALL stream entries to a temporary file next to the destination and rename it on success. It SHALL remove the temp file on failure.
2. Already-compressed formats (`.mp3 .flac .ogg .oga .opus .m4a .aac .wma .zip`) SHALL be stored (method 0); everything else deflated (method 8, `zlib`). CRC-32 SHALL be computed while streaming (own table implementation; do not rely on `zlib.crc32`).
3. Entry names SHALL use `/`, be relative, and set the UTF-8 flag (bit 11). Entry modification times SHALL use the file's mtime (DOS format).
4. Archives SHALL be ZIP64-free: if total input or any entry is ≥ 4 GiB or there are ≥ 65,535 entries, fail early with a clear message before writing.
5. Output SHALL open in Windows Explorer, macOS Archive Utility, and Node-based readers. Tests verify by parsing the central directory and inflating entries with `zlib`.

### R5.2 Package Project
1. Search Projects SHALL offer **Package Project** (submenu): **Latest Version + Renders** (latest `.flp` + direct audio files) and **Full Project Folder** (every file under the project folder recursively, skipping `Backup`, `.git`, `node_modules`). Loose-file projects package only the file.
2. Output: `<Downloads>/<project name>.zip` (`os.homedir()/Downloads`, created if missing). On collision append ` (2)`, ` (3)`, and so on. Never overwrite.
3. Progress toast while packaging. On success the toast offers **Show in Explorer/Finder** and **Copy File**. On failure, a toast with the reason.

### R5.3 Share with Collaborators
1. Search Projects **Share with Collaborators…** and Browse Audio **Share with Collaborators…** SHALL push a form: Recipients (`TagPicker` of collaborators; for projects, preselect assigned collaborators from Round 3 records), Package (projects only: Latest + Renders / Full Folder), Send Via (`Gmail`, `Default Mail App`, `Discord`), Message (`TextArea`, optional).
2. On submit: build the ZIP (projects) or use the audio file as-is, `Clipboard.copy({ file })`, then open:
   - Gmail: `https://mail.google.com/mail/?view=cm&fs=1&to=<emails>&su=<subject>&body=<body>`
   - Default Mail App: `mailto:<emails>?subject=…&body=…` (RFC 6068 encoding)
   - Discord: `discord://` (fallback `https://discord.com/app` if opening fails)
   with subject `<project or file name>` and body `<message>` + a blank line + `Attachment copied to clipboard: <file name>`.
3. A HUD SHALL say `File copied. Paste it into the message.` Recipients are required for email modes and optional for Discord.
4. When no collaborators exist, the form SHALL show an empty-state description and a **Manage Collaborators** action (`launchCommand`).
5. URL building SHALL be a pure function in `src/lib/share-links.ts`, unit tested for encoding of spaces, `&`, `#`, `+`, non-ASCII, and multiple recipients.

### R5.4 Full backup and restore
1. Backup format `fl-studio-backup.json`: `{ "format": "fl-studio-raycast-backup", "version": 1, "exportedAt": ISO string, "locations": Location[], "collaborators": Collaborator[], "projectRecords": ProjectRecord[] }`, validated with the existing per-entity validators.
2. The `backup-collaborators` command keeps its name (stable command id) but becomes **Back Up Extension Data**: writes the combined file to the existing support-path `backups/` folder atomically, plus a timestamped copy `fl-studio-backup-YYYYMMDD-HHmmss.json`, keeping the newest 10 timestamped copies. Toast offers Show in Explorer/Finder.
3. New view command **Restore Extension Data**: file picker (default the latest backup), preview of counts per entity, a mode dropdown **Merge** (by id; incoming wins) or **Replace**, `confirmAlert`, then save each entity. Before writing, it takes an automatic safety backup of current data. Invalid files show the validation error and change nothing.
4. Empty-storage auto-restore (existing collaborator behavior) SHALL read the combined backup first, then fall back to the legacy `collaborators-backup.json`.

### R5.5 Release readiness
1. `README.md`: what each command does, setup (Projects folder preference, Manage Locations), Windows-first notes, playback notes, the sharing boundary, backup/restore, privacy (all local).
2. `CHANGELOG.md` in Raycast format with an `## [Initial Release] - {PR_MERGE_DATE}` entry.
3. `package.json`: accurate descriptions for all commands, the new Restore command, `keywords`, and keep `platforms` honest (Windows and macOS both supported by the code paths; note macOS untested in README).
4. Update `docs/` with a new dated progress note (`docs/progress-2026-11-24.md`) summarizing Rounds 1–5, what was verified, and the runtime checks Rishi should still do on Windows.

### R5.6 Final audit
1. Read every command end to end. Fix real bugs, dead code, stale comments, and any leftover placeholder rows or copy. Keep fixes minimal.
2. `npm test`, `npm run lint`, `npm run build`, `npx tsc --noEmit` all pass with 0 errors and 0 warnings.
