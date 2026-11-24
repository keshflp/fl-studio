# Round 2 Design — Deep Project Discovery, `.flp` Metadata Parser & Power Search

## Modules

### 1. `src/lib/flp-parser.ts` (pure Node.js)
```ts
export type FlpMetadata = {
  bpm?: number;
  flVersion?: string;
  title?: string;
  artist?: string;
  genre?: string;
  comment?: string;
  ppq?: number;
  channelCount?: number;
};
```
- `parseFlpBuffer(buffer: Buffer): FlpMetadata | null`:
  - Validates `buffer.length >= 14` and `buffer.toString("ascii", 0, 4) === "FLhd"`.
  - Reads `headerLen = buffer.readUInt32LE(4)` (typically `6`), `channelCount = buffer.readUInt16LE(10)`, `ppq = buffer.readUInt16LE(12)`.
  - Finds `FLdt` starting at `8 + headerLen`. Validates `"FLdt"` magic and reads `dataLen = buffer.readUInt32LE(offset + 4)`.
  - Loops `pos` through `Math.min(buffer.length, dataStart + dataLen)`:
    - Reads `eventId = buffer[pos++]`.
    - `eventId < 64`: `pos += 1` (byte event).
    - `eventId < 128`: reads `val = buffer.readUInt16LE(pos); pos += 2`. If `eventId === 66 && bpm === undefined && val > 0`, set `bpm = val`.
    - `eventId < 192`: reads `val = buffer.readUInt32LE(pos); pos += 4`. If `eventId === 156 && val > 0`, set `bpm = Math.round((val / 1000) * 100) / 100`.
    - `eventId >= 192`: reads VLQ length (`len |= (b & 0x7f) << shift; shift += 7` while `b & 0x80`). If `pos + len > buffer.length`, break gracefully (truncated bounded read).
      - `199`: ASCII decode (`flVersion`).
      - `194`, `195`, `206`, `207`: decode string using `decodeFlpString(slice, isUnicodeVersion)` where `isUnicodeVersion` checks if `flVersion` major >= 12 OR heuristic (even byte count >= 2 with NUL high bytes). Trim trailing `\0` and whitespace.
- `parseFlpFile(filePath: string, maxBytes = 524_288): Promise<FlpMetadata | null>`:
  - Opens file handle (`open(filePath, "r")`), reads up to `maxBytes` into a Buffer, closes handle in `finally`, calls `parseFlpBuffer`. Catches any error and returns `null`.

### 2. `src/lib/project-scanner.ts` (pure Node.js)
```ts
export type FlpFileEntry = { name: string; path: string; modifiedAt: number };
export type AudioFileEntry = { name: string; path: string; modifiedAt: number };

export type DiscoveredProject = {
  id: string; // normalizePathForCompare(path)
  name: string;
  kind: "folder" | "file";
  path: string;
  locationId: string;
  locationName: string;
  files: FlpFileEntry[]; // sorted newest-first
  latestFile: FlpFileEntry;
  audioFiles: AudioFileEntry[];
  modifiedAt: number;
};

export type LocationProjectScan = {
  location: Location;
  health: PathHealth;
  projects: DiscoveredProject[];
};
```
- `GLOBAL_IGNORED_FOLDERS = [".git", "node_modules"]`
- `PRIMARY_PROJECT_IGNORED_FOLDERS = ["Backup", "Templates", "Project bones", "Sliced audio", "Recorded"]`
- `scanLocationProjects(location: Location, options?: { isPrimary?: boolean; maxDepth?: number }): Promise<LocationProjectScan>`:
  - Checks `getPathHealth(location.path)`. If unavailable, returns `{ location, health, projects: [] }`.
  - Scans root for loose `.flp` files (`kind: "file"`, name = `basename(file.name, extname(file.name))`).
  - Recursively walks child directories up to `maxDepth` (default `3`):
    - If directory has `.flp` files -> emit `kind: "folder"` project with its `.flp` versions + direct audio files, and DO NOT recurse deeper into that project folder.
    - Else if `depth < maxDepth` -> recurse into non-ignored subdirectories (catching individual `readdir` errors).
- `scanAllLocationsProjects(locations: Location[], primaryLocationId: string, maxDepth = 3): Promise<LocationProjectScan[]>`:
  - Scans all locations in parallel, then deduplicates across locations using a `seen = new Set<string>()` keyed by `normalizePathForCompare(project.path)` (primary location first, then custom locations in registration order).
- Also update `scanLocationSummary` in `src/lib/fs-scan.ts` (or keep consistent) so Manage Locations project counts match the recursive discovery count!

### 3. `src/lib/project-search.ts` (pure Node.js)
```ts
export type ProjectSortOrder = "newest" | "oldest" | "name";
export type SearchableProject = {
  name: string;
  locationName: string;
  files: { name: string }[];
  extraTerms?: string[]; // extensible for Round 3 tags/collaborators/metadata
};
```
- `scoreTokenAgainstText(token: string, text: string): number`:
  - Lowercases both.
  - Exact match: `1000`
  - Word startsWith (`split(/[\s_\-.]+/)`): `800`
  - Literal `text.includes(token)`: `600` (guarantees `"rari"` matches `"john ferrari"` & `"shit rari"`!)
  - Ordered subsequence match: `300`
  - Typo-tolerant Damerau-Levenshtein distance <= 1 for `token.length >= 4` (or <= 2 for `token.length >= 7`) against any word or sliding window: `150`
  - Otherwise `0`.
- `filterAndSortProjects<T extends SearchableProject & { modifiedAt: number }>(projects: T[], query: string, sortOrder: ProjectSortOrder): T[]`:
  - Empty query -> sort purely by `sortOrder`.
  - Non-empty query -> split on whitespace into tokens; every token must score `> 0` across `[project.name, ...project.files.map(f => f.name), project.locationName, ...(project.extraTerms ?? [])]`. Sort by descending total score, then by `sortOrder`.

### 4. UI Components
- `src/components/project-versions.tsx`:
  - Pushed `<List navigationTitle={...}>` showing all `.flp` files in a project folder, with latest badge, modified date, Open Version, Show in Explorer/Finder, Copy Path.
- `src/search-projects.tsx`:
  - Uses `useLocations()` + `getProjectsLocation()` to build deduplicated location list.
  - Uses `usePromise(scanAllLocationsProjects, [searchLocations, projectsLocation.id])` to scan all locations in one coordinated call (enabling cross-location deduplication and unified empty states!).
  - Controlled `searchText` + `filtering={false}` + `onSearchTextChange={setSearchText}`.
  - `locationFilter` (`"all"` or `location.id`) in `List.Dropdown`.
  - `sortOrder` (`"newest" | "oldest" | "name"`) via ActionPanel submenu.
  - `isShowingDetail` toggle (`⌘D` / `Ctrl+D`). When `isShowingDetail` is `true`, the selected project's `.flp` metadata is loaded lazily via `usePromise(parseFlpFile, [selectedProject?.latestFile.path], { execute: isShowingDetail && Boolean(selectedProject) })` so we NEVER parse hundreds of `.flp` files eagerly on list open!
- `src/open-latest-project.tsx`:
  - Loads saved locations via `loadLocations()` (falling back to `[]` if unavailable) + `getProjectsLocation()`.
  - Calls `scanAllLocationsProjects(...)`, picks the most recently modified project across all available locations, parses its `.flp` metadata for BPM, opens it with `openProject(latest.latestFile.path)`, and shows `showHUD(...)`.

## Verification Plan
- `tests/round-2-projects.test.mjs`: unit tests for `flp-parser.ts`, `project-scanner.ts`, `project-search.ts`.
- `npm test`, `npm run lint`, `npm run build`.
