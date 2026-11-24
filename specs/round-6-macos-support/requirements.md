# Round 6 Requirements: macOS Support

## Goal
Make every command behave correctly on macOS (Apple silicon, Raycast for Mac) without changing Windows behavior. Ship nothing to the store until native acceptance on both OSes passes. The manifest already advertises `"platforms": ["Windows", "macOS"]`, and today that macOS claim is unverified.

Evidence labels used below: **measured** (observed in this repo or on this machine), **docs** (official Raycast, Image-Line, or Apple source, linked in design.md), **inferred** (reasoned from code or docs, not observed), **unverified** (a native claim that holds only after its acceptance check passes).

## Audit summary (per command)

| Command | macOS verdict | Why |
|---|---|---|
| Open Latest Project | Ships unchanged after shared adapters (M1, M3) | Opens the `.flp` with the OS default handler via Raycast `open(path)` (measured, `src/utils.ts`). No executable paths or version discovery exist. |
| Search Projects | Needs adapters (M1, M2, M3, M5, M7) | Path identity, Unicode search, access errors, ZIP hygiene, dataless iCloud files. |
| Browse Audio | Needs adapter (M4); some formats gated | The `afplay` path exists but relies on `PATH`, plays unsupported formats silently, and reports success before the player can fail. |
| Manage Collaborators | Ships unchanged | Pure LocalStorage and UI (measured). |
| Manage Locations | Needs adapters (M1, M3, M6) | Access-denied message, case-insensitive dedupe, paths restored from another OS. |
| Back up Extension Data | Ships unchanged | Writes under `environment.supportPath` (docs), hard link with exclusive-copy fallback (measured on Windows). |
| Restore Extension Data | Needs adapter (M6) | Windows backups carry Windows location paths. |

Already portable: the `.flp` parser (byte-level, OS-independent, inferred), the audio header parser, the ZIP writer, share URLs (`mailto:`, Gmail, `discord://`), the backup bundle format, project-record identity (relative path + location id), the primary location id `fl-studio-projects` (constant, so primary-folder metadata survives a Windows-to-Mac restore), and every unit test that takes an explicit `platform` argument.

Windows-specific: the PowerShell `MediaPlayer` preview script, `taskkill`, the `[uri]` path conversion (measured: handles `#` and `%`), "Show in Explorer" labels, and Windows path tests (`win32` fixtures). These stay as they are and keep their coverage.

## Scope
Shared adapters for macOS path identity, access errors, audio preview, ZIP hygiene, cross-OS restore, an optional dataless-file guard, docs, and a two-OS native acceptance run.

## Exclusions
- Store publishing, pushing, or PRs (release boundary).
- FL Studio version discovery, executable paths, or an "Open With" app preference. The OS default handler is the most portable launcher. Revisit only if acceptance shows the wrong FL Studio version opening when several are installed.
- Intel Macs and macOS older than the acceptance host (listed as untested, not blocked).
- Any visual redesign (visuals gate). Labels already switch Explorer/Finder by platform.

## Requirements

### M1 Path identity on macOS
1. WHEN comparing or deduplicating paths on `darwin`, THE SYSTEM SHALL fold case and apply Unicode NFC, so `/Users/a/Beats` and `/users/a/beats`, or NFD and NFC spellings of `Café`, count as one location or project. Basis: Image-Line states "Case-sensitive file systems are not supported!" (docs). APFS default volumes are case-insensitive (inferred).
2. Project-record keys on `darwin` SHALL use the same folding, so a record survives a case-only or normalization-only difference.
3. Windows comparison rules SHALL stay byte-for-byte unchanged (existing `win32` tests pass unmodified).

### M2 Unicode-insensitive search
1. WHEN searching projects or audio, THE SYSTEM SHALL compare NFC-normalized query tokens with NFC-normalized fields, so typing `café` finds a folder stored as NFD `cafe\u0301`. This applies on every platform, and the existing ranking tests stay unchanged.

### M3 Honest access errors on macOS
1. WHEN a location read fails with `EPERM` or `EACCES` on `darwin`, THE SYSTEM SHALL report: "macOS blocked access to this folder. Allow Raycast under System Settings > Privacy & Security > Files and Folders, then refresh." The exact Settings path is unverified per macOS version.
2. WHEN packaging to `~/Downloads` fails with `EPERM` or `EACCES` on `darwin`, the failure toast SHALL use the same guidance.
3. Windows messages SHALL stay unchanged.

### M4 Audio preview on macOS
1. THE SYSTEM SHALL spawn `/usr/bin/afplay` by absolute path, never by relying on the extension's `PATH`.
2. Play Preview SHALL be offered on `darwin` only for `.wav .aif .aiff .aifc .mp3 .m4a .aac .flac` (Core Audio, FLAC since macOS 10.13, docs). It SHALL be hidden for `.ogg .oga .opus .wma` on `darwin`. Open in Default App remains for every file. Opus in Ogg is excluded until measured.
3. WHEN the player process exits non-zero within 750 ms of starting, THE SYSTEM SHALL show a failure toast and clear the stored preview, instead of reporting "Playing". This applies to both platforms. A Windows success path that runs longer than 750 ms is unaffected.
4. Stop SHALL send `SIGTERM` to the recorded pid only inside the existing expiry guard. A vanished process (`ESRCH`) counts as stopped.

### M5 ZIP hygiene
1. Full-folder packages SHALL skip `.DS_Store`, AppleDouble `._*` files, and `Icon\r` on every platform.
2. ZIP entry names SHALL be NFC-normalized, so archives made on a Mac extract with composed names on Windows.

### M6 Cross-OS restore
1. WHEN a restore preview includes locations whose path is not absolute for the current OS (for example `C:\…` on macOS, or `/Users/…` on Windows), THE SYSTEM SHALL say how many were saved on another OS and that their paths need editing after the restore.
2. Those locations SHALL still be restored with their ids, so tags and notes reattach once the user edits the path (identity is not a path).
3. Manage Locations SHALL show such a location as unavailable with "Saved on another computer. Edit the path to reconnect."

### M7 Dataless iCloud files (gated)
1. Premise to measure first: on macOS, an evicted ("Optimize Mac Storage") iCloud Drive file reports `stat.blocks === 0` with `size > 0`.
2. IF the premise holds, metadata parsing (`.flp` and audio) on `darwin` SHALL skip such files and show "Not downloaded", and packaging SHALL refuse with "Download the project in Finder first." This prevents an unintended download.
3. IF the premise fails, drop M7, record the measurement in tasks.md, and leave current behavior (reads trigger a download).

### M8 Docs and release gate
1. README SHALL include a support matrix (below), macOS setup (default folder `~/Documents/Image-Line/FL Studio/Projects`, docs), Files and Folders permission, preview formats per OS, and the paste-to-share boundary.
2. Every native macOS claim in README and docs SHALL stay marked unverified until its acceptance check passes.
3. Release gate: before any publish, either all MAC checks pass or `macOS` is removed from `platforms`.

### M9 Native acceptance
1. THE SYSTEM SHALL pass the isolated acceptance checks in design.md on Windows (WIN-*) and macOS (MAC-*), run against a scratch projects folder, never a live library.

## Support matrix (target; every cell unverified until acceptance)

| OS | CPU | Raycast | FL Studio | Status |
|---|---|---|---|---|
| Windows 11 (this machine) | x64 | Raycast for Windows, current | Installed version (record at acceptance) | Primary, Rounds 1-5 checks pending |
| macOS on `m4p` (record version) | Apple silicon, native arm64 (not Rosetta) | Raycast for Mac, current | 2024 or newer installed there (record version) | Target of this round |
| macOS 10.15 to 13, or Intel | any | any | 20.8.4+ (native Apple silicon from 20.8.4 per Image-Line, via search summary, not fetched directly) | Untested, not blocked |
