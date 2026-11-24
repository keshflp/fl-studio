# Round 4 Design: Audio Browser

Same layering as Rounds 1 and 2: pure modules in `src/lib` (testable via `tests/ts-resolve.mjs`, no `@raycast/api` imports), thin Raycast UI on top.

## Files (Round 4 owns these; touch nothing else)
- New `src/lib/audio-metadata.ts`, `src/lib/audio-scanner.ts`, `src/lib/audio-player.ts` (pure builders + spawn/kill), `src/lib/audio-preview-state.ts` (LocalStorage wrapper; the only Raycast import among the new lib files), `src/components/audio-detail.tsx`.
- Rewrite `src/browse-audio.tsx`.
- Edit `src/lib/fs-scan.ts` (`scanLocationSummary` audio count) and, only for the `5000+` label, `src/manage-locations.tsx`.
- New `tests/round-4-audio.test.mjs`.
- Do NOT edit: `package.json`, `src/search-projects.tsx`, `src/lib/project-search.ts`, `src/lib/project-scanner.ts`, `src/utils.ts`, `src/manage-collaborators.tsx`, any project-record/tag file. Round 3 owns those in parallel. Import from them read-only.

## `audio-metadata.ts`
```ts
export type AudioFormat = "wav" | "aiff" | "flac" | "mp3" | "ogg" | "opus" | "m4a" | "aac" | "wma";
export type AudioMetadata = {
  format: AudioFormat;
  durationSeconds?: number;
  sampleRate?: number;
  bitDepth?: number;
  channels?: number;
  bitrateKbps?: number;
};
export function parseAudioHeader(head: Buffer, fileSize: number, format: AudioFormat): AudioMetadata | null; // for MP3/FLAC/AIFF heads
export function parseAudioFile(path: string): Promise<AudioMetadata | null>; // never throws
export function formatFromExtension(ext: string): AudioFormat | undefined;
```
- WAV: read 12-byte RIFF header, then loop `read(8)` chunk headers at offsets, collecting `fmt ` (read its body) and `data` size, skipping other chunks by offset (pad odd sizes). RF64: take the data size from `ds64`. Duration = dataBytes / (sampleRate * channels * bitDepth/8). Stop after both are found or 256 KB read.
- AIFF: `FORM` + `AIFF`/`AIFC`, find `COMM`: channels u16, frames u32, bits u16, rate 80-bit IEEE extended → number.
- FLAC: `fLaC`, first metadata block type 0 STREAMINFO: 20-bit sample rate, 3-bit channels-1, 5-bit bps-1, 36-bit total samples.
- MP3: skip ID3v2 (syncsafe size, footer flag); find first frame sync `0xFFE`; decode version/layer/bitrate/sample-rate/channel mode tables; Xing/Info at the side-info offset → frames × samplesPerFrame / sampleRate; else (fileSize − audioStart) × 8 / bitrate.
- Read at most 256 KB per file in total.

## `audio-scanner.ts`
```ts
export const AUDIO_SCAN_DEPTH = 6;
export const AUDIO_SCAN_CAP = 5000;
export const PRIMARY_AUDIO_IGNORED_FOLDERS = ["Backup", "Templates", "Project bones"] as const;
export type AudioFile = {
  id: string; name: string; path: string; extension: string; size: number; modifiedAt: number;
  locationId: string; locationName: string; projectName?: string; projectFolder?: string;
};
export type LocationAudioScan = { location: Location; health: PathHealth; files: AudioFile[]; truncated: boolean };
export function scanLocationAudio(location: Location, options?: { isPrimary?: boolean; maxDepth?: number; cap?: number }): Promise<LocationAudioScan>;
export function scanAllLocationsAudio(locations: Location[], primaryLocationId: string): Promise<LocationAudioScan[]>;
```
- Reuse `AUDIO_FILE_EXTENSIONS` and `GLOBAL_IGNORED_FOLDERS` from `project-scanner.ts` and `getPathHealth`/`normalizePathForCompare` from `paths.ts`.
- Breadth-first walk. Each directory's `readdir` result tells whether it contains a `.flp`. Pass the nearest project folder down to descendants.
- Dedupe across locations by canonical file path, primary first (same approach as `scanAllLocationsProjects`).

## `audio-player.ts`
```ts
export type PreviewCommand = { file: string; args: string[]; env?: Record<string, string> };
export function buildPreviewCommand(path: string, platform: NodeJS.Platform, maxSeconds: number): PreviewCommand | undefined;
export function buildStopCommand(pid: number, platform: NodeJS.Platform): PreviewCommand | undefined; // win32: taskkill
export type PreviewState = { pid: number; path: string; startedAt: number; expiresAt: number };
export function shouldKill(state: PreviewState | undefined, now: number): state is PreviewState;
export function startPreview(path: string, durationSeconds?: number): Promise<PreviewState>; // spawn detached, unref
export function stopPreview(state: PreviewState): Promise<void>;
```
- Windows script reads `$env:FLS_PREVIEW_PATH`, does `Add-Type -AssemblyName PresentationCore`, opens `[uri]`, plays, waits until `Position >= NaturalDuration` or the deadline.
- `preview-state` persists `PreviewState` in `audio-preview:v1` with runtime validation.

## UI
- `browse-audio.tsx` mirrors `search-projects.tsx`: `useLocations`, `getProjectLocations`, `usePromise(scanAllLocationsAudio, …, { execute: isReady })`, dropdown, sort submenu, detail toggle, EmptyView matrix. `AudioDetail` lazily runs `parseAudioFile` with `usePromise`.
- Playback actions call `stopPreview` on any stored state first, then `startPreview`, then save state. Do not keep the Raycast command alive for playback; the detached child outlives the view.

## References
- https://developers.raycast.com/llms.txt
- https://developers.raycast.com/api-reference/clipboard (`Clipboard.copy({ file })`)
- https://developers.raycast.com/api-reference/user-interface/list (Dropdown.Section, Item.Detail.Metadata)
- WAV/RF64, AIFF, FLAC, MP3 frame header specs (public format docs).
