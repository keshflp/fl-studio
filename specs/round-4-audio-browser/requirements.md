# Round 4 Requirements: Browse Audio (Discovery, Metadata, Preview Playback)

## Goal
Replace the placeholder Browse Audio command (shallow, root-only) with a real audio browser. It covers recursive discovery across the primary Projects folder and saved locations, header metadata (duration, sample rate, bit depth, channels), project association, the same search engine as Search Projects, and in-Raycast preview playback on Windows and macOS. Manage Locations audio counts become recursive and honest.

## Scope
- Pure audio header parser `src/lib/audio-metadata.ts`.
- Recursive audio scanner `src/lib/audio-scanner.ts`.
- Preview player `src/lib/audio-player.ts` (process spawn/kill, pure command builders).
- Rewritten `src/browse-audio.tsx` plus `src/components/audio-detail.tsx`.
- Recursive audio count in `src/lib/fs-scan.ts` `scanLocationSummary` (Manage Locations already renders `audioCount`).
- Tests in `tests/round-4-audio.test.mjs`.

## Exclusions
- Project tags/notes/favorites/collaborators (Round 3, running in parallel; do not touch its files).
- ZIP packaging, sharing, backups (Round 5).
- Waveform rendering, audio editing, transcoding.
- New commands or preferences (`package.json` stays unchanged).

## Requirements

### R4.1 Audio metadata parsing
1. THE SYSTEM SHALL parse, from bounded reads (no full-file load): WAV (RIFF/RIFX and RF64 `ds64` where present: `fmt ` chunk for channels, sample rate, bit depth; `data` chunk size for duration), AIFF/AIFC (`COMM` chunk: channels, frames, bits, 80-bit extended sample rate), FLAC (`STREAMINFO`: sample rate, channels, bits, total samples), and MP3 (skip ID3v2, first MPEG frame header for sample rate, channels, bitrate; duration from Xing/Info frame count when present, else CBR estimate from audio byte length).
2. Result type: `{ format, durationSeconds?, sampleRate?, bitDepth?, channels?, bitrateKbps? }`. Unknown or unsupported formats (ogg, opus, m4a, aac, wma) return `{ format }` only. Corrupt or truncated input returns `null` without throwing.
3. WAV parsing SHALL walk chunks by seeking (so large `LIST`/`JUNK`/`bext` chunks before `data` work) and never read more than 256 KB total.

### R4.2 Recursive audio discovery
1. THE SYSTEM SHALL scan the primary Projects folder and saved locations (deduplicated with `getProjectLocations` and canonical paths, primary first), recursively to depth 6, for files in `AUDIO_FILE_EXTENSIONS`.
2. Skip `.git` and `node_modules` everywhere. In the primary location also skip `Backup`, `Templates`, and `Project bones`. `Recorded` and `Sliced audio` contain real audio and ARE scanned.
3. Each audio file SHALL record `{ id (canonical path), name, path, extension, size, modifiedAt, locationId, locationName, projectName?, projectFolder? }`. `projectName` is the name of the nearest ancestor folder (within the location) that directly contains a `.flp`.
4. Overlapping locations SHALL not produce duplicate files. Unreadable subfolders SHALL be skipped. An unavailable location SHALL report its `PathHealth` without failing others.
5. THE SYSTEM SHALL cap results at 5,000 files per location and report `truncated: true` so the UI can say so honestly.

### R4.3 Browse Audio UI
1. Sections per location with subtitle `"N files"` (visible count). An unavailable location shows a warning row like Search Projects.
2. Controlled search (`filtering={false}`) reusing `filterAndSortProjects` from `src/lib/project-search.ts` (adapt each file as `{ name, locationName, files: [], extraTerms: [projectName, extension] }`). Do not modify `project-search.ts`.
3. Dropdown with `List.Dropdown.Section`s: **Locations** (All + each) and **Formats** (each extension present, e.g. `WAV`). One active filter at a time.
4. Row: file icon, title = file name, subtitle = project name when present, accessories = duration (once parsed, detail pane only is fine) and modified date.
5. Toggle Details (`⌘D`/`Ctrl+D` like Search Projects) shows lazily parsed metadata: Format, Duration (`m:ss`), Sample Rate (`44.1 kHz`), Bit Depth, Channels (Mono/Stereo/N), Bitrate, Size (`MB`), Project, Last Modified, Full Path.
6. Actions: **Play Preview** (primary), **Stop Preview** (`⌘.`/`Ctrl+.`), **Open in Default App**, **Show in Explorer/Finder**, **Copy File** (`Clipboard.copy({ file })`, success/failure toast), **Copy Path**, **Open Project** when `projectFolder` is known (opens newest `.flp` there via `listFlpFiles` + `openProject`), Sort By submenu (Newest, Oldest, Name A–Z), Refresh.
7. Honest `List.EmptyView` for no audio on disk vs no matches vs locations unavailable, with Refresh and Open Extension Preferences actions. When any location is truncated, show a non-selectable notice row or section subtitle `"5000+ files"`.

### R4.4 Preview playback
1. Windows: spawn `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -Command <script>` that uses `PresentationCore`'s `System.Windows.Media.MediaPlayer` to play the file until `NaturalDuration` elapses (poll with a cap of the parsed duration + 2 s, or 10 minutes when unknown). The path SHALL be passed through an environment variable, never interpolated into the script.
2. macOS: spawn `afplay <path>` (argument array, no shell).
3. The child SHALL be detached and unref'd. `LocalStorage` key `audio-preview:v1` stores `{ pid, path, startedAt, expiresAt }`. Play stops any recorded preview first. Stop kills the recorded pid (Windows `taskkill /PID <pid> /T /F`; macOS `process.kill(pid)`) only when `Date.now() < expiresAt`, then clears the key. This prevents killing a recycled pid.
4. Play shows a HUD/toast `Playing <name>`; Stop shows `Stopped preview`. Spawn failure shows a failure toast with the reason.
5. Other platforms: Play Preview is hidden; Open in Default App remains.

### R4.5 Manage Locations counts
1. `scanLocationSummary` SHALL return a recursive `audioCount` using the Round 4 audio scanner rules (same ignores, depth, cap) while keeping its signature compatible with `manage-locations.tsx`. A truncated count may render as `5000+`; changing the label in `manage-locations.tsx` is allowed only for that.

### R4.6 Quality gates
1. Tests with synthetic buffers/files: WAV (16-bit stereo 44.1k, 24-bit, with a big `LIST` chunk before `data`), AIFF (80-bit rate decode), FLAC STREAMINFO, MP3 CBR and Xing, ID3v2 skip, corrupt/truncated → `null`, unsupported → `{ format }`. Scanner: recursion depth, ignores (primary-only vs global), `Recorded` included, project association, overlapping dedupe, unavailable location, cap/truncation. Player: pure command builders (env-var path, argument arrays), expiry guard logic. No test may spawn a real player.
2. `npm test`, `npm run lint`, `npm run build`, `npx tsc --noEmit` pass with 0 errors and 0 warnings. All Round 1 and 2 tests still pass.
