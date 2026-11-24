# Round 6 Design: macOS Support

Smallest design: no new commands, no platform abstraction layer. Each requirement lands in the module that already owns the behavior, using the existing `platform = process.platform` parameter pattern so tests can run both OSes on either machine.

## Changes by module

| Req | Module | Change |
|---|---|---|
| M1 | `src/lib/paths.ts` | In `normalizePathForCompare`, on `darwin` return `trimmed.normalize("NFC").toLowerCase()`. `isSubpath` already routes through it. The `win32` branch is untouched. |
| M1 | `src/lib/project-records.ts` | `projectRecordKey` folds `darwin` the same way. Stored `relativePath` keeps the on-disk spelling. |
| M2 | `src/lib/project-search.ts` | NFC-normalize the query and every field before lowercasing. Browse Audio inherits this through `filterAndSortProjects`. |
| M3 | `src/lib/paths.ts` | `getPathHealth(path, platform)` maps `EPERM`/`EACCES` on `darwin` to the M3 message. Export a `accessDeniedMessage(platform)` helper for the package toast in `src/components/project-package-actions.tsx`. |
| M4 | `src/lib/audio-player.ts` | `buildPreviewCommand` uses `/usr/bin/afplay`. Add `canPreview(extension, platform)` with per-OS allowlists (Windows list = current behavior: every scanned format). `startPreview` waits up to 750 ms for `exit`: a non-zero exit rejects with "This file could not be played." Otherwise it resolves as now. `stopPreview` darwin branch is unchanged apart from the explicit `SIGTERM`. |
| M4 | `src/browse-audio.tsx` | Replace `CAN_PREVIEW` with `canPreview(file.extension, process.platform)` per row. |
| M5 | `src/lib/project-package.ts`, `src/lib/zip.ts` | Add `.DS_Store`, `._*`, `Icon\r` to the full-folder skip rule. `zip.ts` NFC-normalizes entry names before encoding. |
| M6 | `src/lib/backup-bundle.ts`, `src/restore-data.tsx`, `src/manage-locations.tsx` | `isForeignPath(path, platform)`: on `darwin`, `!posix.isAbsolute(path)`; on `win32`, the path has no drive letter or UNC root (`/^[a-z]:[\\/]|^\\\\/i` fails). `win32.isAbsolute("/Users/a")` is `true` (measured), so it cannot be used. `foreignLocationCount` counts with it. Preview prints the count. Manage Locations: if `isForeignPath` for the current OS, show the M6.3 message instead of the generic missing-folder text. |
| M7 | `src/lib/dataless.ts` (only if the premise holds) | `isDataless(stat, platform)` = `darwin && size > 0 && blocks === 0`. Called by `parseFlpFile`, `parseAudioFile`, and `collectPackageEntries`. |
| M8 | `README.md`, `docs/progress-2026-11-24.md` | Support matrix, macOS setup, permission note, preview format table, unverified labels. |

## Decisions

- **Case-fold on macOS, not `realpath`.** `realpath` would also resolve symlinks and `/private/var` aliases. Whether it returns on-disk case on APFS is unmeasured, and it costs a syscall per path. Image-Line does not support case-sensitive volumes, so folding is safe for FL Studio folders. Trade-off: two folders that differ only by case on a case-sensitive volume would merge. Accepted and documented.
- **No FL Studio version discovery.** `open(path)` delegates to LaunchServices on macOS and the file association on Windows (docs). This already picks the user's chosen FL Studio and needs no bundle ids or install paths. Raycast does offer an `appPicker` preference type (docs), so an "Open With" preference is a cheap follow-up if MAC-2 shows the wrong version opening.
- **Gate by manifest, not runtime flags.** Formats a platform cannot play are hidden per row (M4.2). Whole-OS support is gated by the `platforms` field at release time (M8.3). No feature-flag system.
- **750 ms early-exit window.** An unsupported or corrupt file makes `afplay` exit almost immediately (inferred, verify in MAC-4). A playing file keeps the process alive. The window delays the toast slightly and changes nothing else.

## Verification

### Unit (run on both OSes, no native side effects)
- `paths`: darwin case-fold and NFC equality, `isSubpath` with mixed case, win32 fixtures unchanged.
- `project-records`: darwin key folding. A record matches a folder that differs only by case or normalization.
- `project-search`: NFD field matched by NFC query. Round 2 ranking tests unchanged.
- `audio-player`: `/usr/bin/afplay` command, `canPreview` matrix for both OSes, early-exit rejection using a fake spawn seam (inject `spawn` as a parameter, defaulting to `child_process.spawn`).
- `project-package`/`zip`: macOS junk skipped. An NFD source name is stored as NFC.
- `backup-bundle`: foreign-path count for both directions.
- Gate check: `npm test`, `npm run lint`, `npm run build`, `npx tsc --noEmit` pass on Windows and on `m4p`.

### Native acceptance (isolated)
Rules: use a scratch folder (`~/FLS-Acceptance` or `%USERPROFILE%\FLS-Acceptance`) holding copies of a few real `.flp` files plus synthetic audio. Never point the extension at a live library. Do not edit FL Studio settings. `ray develop` installs a dev build into the user's Raycast. On `m4p` (daily driver) that needs Rishi's explicit go-ahead first. Record OS, Raycast, and FL Studio versions and CPU mode (Activity Monitor "Kind: Apple") with each run. Each check records pass, fail, or inconclusive with a screenshot or console line.

| ID | Check | WIN | MAC |
|---|---|---|---|
| 1 | Set the Projects preference to the scratch folder. Search Projects lists nested projects with correct counts. | WIN-1 | MAC-1 |
| 2 | Open Latest Project opens the newest `.flp` in FL Studio. The HUD shows the BPM. On Mac, FL Studio runs natively. | WIN-2 | MAC-2 |
| 3 | A `.flp` saved on Mac parses BPM and version in the detail pane. A Windows-saved `.flp` parses on Mac. | WIN-3 | MAC-3 |
| 4 | Play WAV, AIFF, MP3, and FLAC. Stop works. Replace (play another) stops the first. A corrupt file shows a failure toast. OGG has no Play action on Mac. | WIN-4 | MAC-4 |
| 5 | Show in Explorer/Finder, Open Project Folder, Copy Path. | WIN-5 | MAC-5 |
| 6 | Register a location typed with different case as the primary. It is rejected as a duplicate on Mac (M1). | n/a | MAC-6 |
| 7 | Remove Raycast's Documents permission, refresh, see the M3 message. Restore the permission. | n/a | MAC-7 |
| 8 | Package both modes. The archive extracts in Explorer and in Archive Utility, with no `.DS_Store` and composed Unicode names. | WIN-8 | MAC-8 |
| 9 | Share via Mail/default mail, Gmail (browser), and Discord. Paste the attachment. Record which targets accept a pasted file. | WIN-9 | MAC-9 |
| 10 | Back up, then restore a Windows backup on Mac. The foreign-location count shows, tags reattach after editing the path, and primary-folder tags carry over. | WIN-10 | MAC-10 |
| 11 | Unplug an external drive location (`/Volumes/...` or a drive letter). The location shows unavailable and other locations still scan. | WIN-11 | MAC-11 |
| 12 | M7 premise only: an evicted iCloud file reports `blocks === 0`. Measure with `node -e` before implementing M7. | n/a | MAC-12 |

## Sources
- Raycast manifest (`platforms`, `appPicker`, per-platform preference defaults): https://developers.raycast.com/information/manifest
- Raycast utilities (`open`, `showInFinder`, `getApplications`): https://developers.raycast.com/api-reference/utilities
- Raycast keyboard (cross-platform shortcuts, Common bindings): https://developers.raycast.com/api-reference/keyboard
- Raycast clipboard (`Clipboard.copy({ file })`, no platform notes): https://developers.raycast.com/api-reference/clipboard
- Installed SDK: `@raycast/api` 2.4.1 (measured). Its types carry no platform annotations (measured, grep).
- FL Studio requirements, macOS 10.15+, Apple silicon or Intel, "Case-sensitive file systems are not supported!": https://support.image-line.com/action/knowledgebase?ans=82
- FL Studio default user data folder on macOS, no iCloud user data folder, native Apple silicon from 20.8.4 (search summaries of Image-Line manual pages; fetch directly before quoting in README): https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/envsettings_files.htm
- Core Audio FLAC and Opus support since macOS 10.13 (WWDC 2017 session 501, secondary sources): https://en.wikipedia.org/wiki/MacOS_High_Sierra
