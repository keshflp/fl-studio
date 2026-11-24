# Round 2 Requirements — Deep Project Discovery, `.flp` Metadata Parser & Power Search

## Goal
Upgrade **Search Projects** and **Open Latest Project** into a fast, deeply reliable FL Studio project browser with recursive folder discovery, native binary `.flp` metadata parsing (BPM, FL Studio version, title, artist, genre, comments), deterministic substring + fuzzy + typo-tolerant search (resolving the `rari` / `john ferrari` matching bug), multi-version `.flp` selection, and a toggleable detail inspector.

## Scope
- Pure binary `.flp` header & metadata parser (`src/lib/flp-parser.ts`).
- Recursive, deduplicated, health-aware project scanner (`src/lib/project-scanner.ts`).
- Deterministic project search/scoring engine (`src/lib/project-search.ts`).
- Upgraded `Search Projects` command (`src/search-projects.tsx`) + multi-version picker component (`src/components/project-versions.tsx`).
- Upgraded `Open Latest Project` command (`src/open-latest-project.tsx`).
- Unit tests in `tests/round-2-projects.test.mjs`.

## Exclusions
- Persistent project tags, notes, favorites, and collaborator assignments (Round 3).
- Full `Browse Audio` overhaul and audio playback (Round 4).
- Project ZIP packaging and email/Discord sharing (Round 5).

## Requirements

### R2.1 — Binary `.flp` Metadata Parsing
1. WHEN given a valid `.flp` file path or buffer, THE SYSTEM SHALL parse the `FLhd` header (`channelCount`, `ppq`) and `FLdt` event stream to extract:
   - `bpm` (supporting both modern 4-byte event `156` in thousandths of BPM and legacy 2-byte event `66` integer BPM),
   - `flVersion` (event `199`),
   - `title` (event `194`), `comment` (event `195`), `genre` (event `206`), and `artist` (event `207`), decoding both UTF-16LE (FL Studio 11.5+) and ASCII/UTF-8 cleanly with null terminators stripped.
2. WHEN reading an `.flp` file from disk, THE SYSTEM SHALL bound the read size (up to 512 KB) so large multi-megabyte project files parse quickly without loading full embedded audio/plugin blobs.
3. WHEN an `.flp` file is unreadable, truncated, or not a valid `FLhd`/`FLdt` file, THE SYSTEM SHALL return `null` without throwing.

### R2.2 — Recursive & Deduplicated Project Discovery
1. WHEN scanning a location for projects, THE SYSTEM SHALL discover:
   - Loose `.flp` files directly in the location root (each represented as a `kind: "file"` project), and
   - Project folders up to `maxDepth` (default `3`) containing one or more `.flp` files (each represented as a `kind: "folder"` project containing all `.flp` versions sorted newest-first and any direct sibling audio files).
2. WHEN a folder contains `.flp` files, THE SYSTEM SHALL treat that folder as a project root and stop recursing deeper into its subdirectories (preventing backup/stems subfolders from spawning duplicate projects).
3. WHEN scanning the primary FL Studio Projects folder, THE SYSTEM SHALL skip `Backup`, `Templates`, `Project bones`, `Sliced audio`, and `Recorded`; across all locations it SHALL skip `.git` and `node_modules`.
4. WHEN multiple registered locations overlap (e.g., one is equal to or a subpath of another), THE SYSTEM SHALL deduplicate discovered projects by canonical normalized path so no project appears twice.
5. WHEN a location is unavailable or a subdirectory cannot be read, THE SYSTEM SHALL report that location's `PathHealth` cleanly without failing scans of other locations or sibling folders.

### R2.3 — Reliable Search Matching (Fixing `rari` / `john ferrari`)
1. WHEN the user types a search query in `Search Projects`, THE SYSTEM SHALL perform controlled filtering (`filtering={false}`) with multi-token matching across project name, `.flp` filenames, and location name (and extensible metadata fields for Round 3).
2. WHEN a query token is a literal substring of a project name (for example `"rari"` against `"john ferrari"` and `"shit rari"`), THE SYSTEM SHALL ALWAYS include that project in results.
3. WHEN ranking matches, THE SYSTEM SHALL rank exact matches > word-prefix matches > literal substring matches > ordered subsequence matches > typo-tolerant matches (edit distance <= 1 for tokens of length >= 4), breaking ties by the active sort order.

### R2.4 — Upgraded `Search Projects` UI & Multi-Version Picker
1. WHEN viewing `Search Projects`, THE SYSTEM SHALL display each location as a `List.Section` whose `subtitle` shows the visible project count (e.g. `"12 projects"` / `"1 project"`), NOT the raw directory path.
2. WHEN the user toggles Details (`⌘D` / `Ctrl+D`), THE SYSTEM SHALL show a `List.Item.Detail` pane displaying lazily parsed `.flp` metadata (BPM, FL Studio Version, Title, Artist, Genre, Comments when present), Latest File, Version Count, Audio Renders count, Last Modified, and Full Path.
3. WHEN a project folder has more than one `.flp` file, THE SYSTEM SHALL provide a **Choose Version** action (`Action.Push`) listing every `.flp` version with its modified date and opening the selected version on action.
4. WHEN using the search bar dropdown, THE SYSTEM SHALL allow filtering by **All Locations** or any individual registered location, and provide **Sort By** actions (`Newest`, `Oldest`, `Name A–Z`) in the ActionPanel.
5. WHEN acting on a project row, THE SYSTEM SHALL provide: Open Project, Choose Version (when >1 `.flp`), Toggle Details, Show in Explorer/Finder (`Action.ShowInFinder`), Open Project Folder (`Action.Open`, for folder projects), Copy Path, Sort By submenu, and Refresh Projects.
6. WHEN all locations have no matching projects, THE SYSTEM SHALL display an honest `List.EmptyView` distinguishing between no projects found on disk vs. no search matches (with a Refresh or Open Manage Locations/Preferences recovery action).

### R2.5 — Upgraded `Open Latest Project`
1. WHEN `Open Latest Project` runs, THE SYSTEM SHALL scan the primary FL Studio Projects folder and all registered additional locations (skipping unavailable locations gracefully), open the single most recently modified `.flp`, and show a HUD message with the opened project name (and BPM if parsed from the `.flp`).
2. WHEN no `.flp` files are found across available locations, THE SYSTEM SHALL show a failure toast with an action to Open Extension Preferences.

### R2.6 — Verification & Quality Gates
1. `npm test` SHALL include comprehensive unit tests in `tests/round-2-projects.test.mjs` covering `.flp` binary parsing (modern BPM, legacy BPM, UTF-16LE & ASCII strings, invalid/corrupt files), recursive discovery, ignored folders, overlapping-location deduplication, and search matching (explicitly asserting `"rari"` matches both `"john ferrari"` and `"shit rari"` plus typo tolerance).
2. `npm run lint` and `npm run build` SHALL pass with 0 errors and 0 warnings.
