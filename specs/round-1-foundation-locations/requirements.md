# Round 1 Requirements — Foundation, Portable Backups & Manage Locations

## Goal
Harden the FL Studio Raycast extension's core storage, path handling, portable backups, lint/test infrastructure, and complete the **Manage Locations** command so every registered folder has truthful health status, real project/audio counts, customizable icons, and full management actions.

## Scope
- Cross-platform path identity & directory health utilities (`src/lib/paths.ts`).
- Portable collaborator backup path using Raycast `environment.supportPath` (plus optional legacy fallback/migration).
- Complete **Manage Locations** command (`src/manage-locations.tsx`), `LocationForm` (`src/components/location-form.tsx`), and location icon resolver (`src/lib/location-icons.ts`).
- Async location item counting (projects + audio files) for the Manage Locations detail pane.
- Test harness (`tests/`) runnable via `npm test` on Node 24, plus zero-error/zero-warning `npm run lint` and `npm run build`.

## Exclusions
- Deep recursive project search, `.flp` binary parsing, and `Search Projects` UI overhaul (Round 2).
- Project tags, notes, and durable project metadata (Round 3).
- Audio header parsing and in-Raycast audio playback preview (Round 4).
- Project ZIP packaging and multi-entity backup/restore UI (Round 5).

## Requirements

### R1.1 — Cross-Platform Path Identity & Directory Health
1. WHEN comparing two filesystem paths for equality, THE SYSTEM SHALL normalize separators and trailing slashes, and compare case-insensitively on Windows (`process.platform === "win32"`) and case-sensitively on POSIX platforms.
2. WHEN checking the health of a location path, THE SYSTEM SHALL return a structured status:
   - `"available"` when the path exists, is a directory, and is readable;
   - `"missing"` when the path does not exist (`ENOENT`);
   - `"not-directory"` when the path exists but is not a directory;
   - `"inaccessible"` when access is denied or another filesystem error occurs (`EACCES`, `EPERM`, disconnected drive, etc.), with a concise user-facing message.
3. WHEN a registered location is unavailable, THE SYSTEM SHALL preserve its saved registration, identity, name, path, and icon without throwing or removing it.

### R1.2 — Portable Collaborator Backups
1. WHEN `Back up Collaborators` runs, THE SYSTEM SHALL write the JSON backup to `<environment.supportPath>/backups/collaborators-backup.json` instead of a hardcoded user-specific checkout path.
2. WHEN `loadCollaborators()` finds no stored value in `LocalStorage`, THE SYSTEM SHALL attempt to restore from the portable backup path, and if that file does not exist, return `[]`.
3. WHEN `Back up Collaborators` succeeds, THE SYSTEM SHALL display a success toast reporting the count of backed-up records and the portable filename/path.
4. WHEN `Back up Collaborators` fails, THE SYSTEM SHALL display a failure toast with a clear error message instead of an unhandled rejection.

### R1.3 — Manage Locations: Icons & Form
1. WHEN adding or editing a location in `LocationForm`, THE SYSTEM SHALL provide an optional **Icon** dropdown with the choices: Folder (default — uses the path's native `fileIcon`), FL Studio, Google Drive, OneDrive, iCloud, Dropbox, Hard Drive, Desktop, Computer, Phone, Devices, Network, Cloud, Archive, and Trash.
2. WHEN a location has an explicit icon choice saved, THE SYSTEM SHALL render the corresponding icon in `Manage Locations`; WHEN no icon (or `"folder"`) is selected, THE SYSTEM SHALL render `{ fileIcon: location.path }` when available and fall back to `Icon.Folder` when the path is unavailable.
3. WHEN saving a location in `LocationForm`, THE SYSTEM SHALL validate that the name is non-empty, a folder is selected, and the folder path does not duplicate the primary FL Studio Projects folder or another saved location (using R1.1 path equality).
4. WHEN editing an existing location, THE SYSTEM SHALL preserve its `id` and update its `name`, `path`, and `icon` without modifying other saved locations.

### R1.4 — Manage Locations: Live Counts, Health Status & Actions
1. WHEN viewing a location in `Manage Locations`, THE SYSTEM SHALL asynchronously check its directory health and count its projects (loose `.flp` files + immediate child project folders, respecting `Backup`, `Templates`, `Project bones` on the primary Projects folder) and direct audio files.
2. WHILE a location is scanning, THE SYSTEM SHALL display `Scanning...` for project and audio counts in the detail pane.
3. WHEN a location is available, THE SYSTEM SHALL display the exact numeric project count, audio file count, and an `Available` status in the detail pane.
4. WHEN a location is unavailable, THE SYSTEM SHALL display a warning accessory on the list row and show the unavailable status and reason in the detail pane instead of crashing.
5. WHEN a user opens the Action Panel on a location row, THE SYSTEM SHALL provide:
   - Primary location: Open Extension Preferences, Show in Finder/Explorer (`Action.ShowInFinder`), Open Folder (`Action.Open`), Copy Path, Refresh Counts, Add Location.
   - Custom location: Edit Location, Show in Finder/Explorer (`Action.ShowInFinder`), Open Folder (`Action.Open`), Copy Path, Refresh Counts, Add Location, Remove Location (with destructive confirmation that files on disk stay untouched).
6. WHEN `loadLocations()` fails due to corrupted storage, THE SYSTEM SHALL render a recovery `Detail` view with a **Try Again** action that invokes `reload()`, leaving stored data untouched.

### R1.5 — Quality Gates, Manifest & Test Suite
1. WHEN `npm run lint` executes, THE SYSTEM SHALL pass with zero errors and zero warnings (including fixing `"Back up Collaborators"` Title Case in `package.json` and Prettier formatting across `src/`).
2. WHEN `npm run build` executes, THE SYSTEM SHALL compile cleanly via `ray build`.
3. WHEN `npm test` executes, THE SYSTEM SHALL run automated unit tests in `tests/*.test.mjs` covering path equality, directory health, location icon resolution, collaborator record parsing, backup read/write, and location scanning, with all tests passing.
