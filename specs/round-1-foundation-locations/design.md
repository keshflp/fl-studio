# Round 1 Design — Foundation, Portable Backups & Manage Locations

## Architecture Overview
Keep pure Node.js domain/filesystem logic separated from `@raycast/api` UI components so `node --test` can unit-test core logic directly without mocking Raycast's native runtime.

### New / Updated Modules

1. **`src/lib/paths.ts`** (pure Node.js, no `@raycast/api`)
   - `normalizePathForCompare(targetPath: string, platform?: NodeJS.Platform): string`
     - Resolves/normalizes separators (`path.normalize`), strips trailing path separators unless the path is a filesystem root (e.g., `C:\` or `/`), and lowercases on `win32`.
   - `pathsEqual(a: string, b: string, platform?: NodeJS.Platform): boolean`
     - Uses `normalizePathForCompare`. Replaces fragile `relative(a, b) === ""` calls (which can misbehave across drives or case differences).
   - `isSubpath(parent: string, child: string, platform?: NodeJS.Platform): boolean`
     - Returns true when `child` is strictly inside `parent` (useful for Round 2+ deduplication).
   - `export type PathHealth = { status: "available" } | { status: "missing" | "not-directory" | "inaccessible"; message: string };`
   - `getPathHealth(targetPath: string): Promise<PathHealth>`
     - Calls `stat(targetPath)` then `access(targetPath, constants.R_OK)`.
     - Maps `ENOENT` -> `"missing"`, non-directory -> `"not-directory"`, `EACCES`/`EPERM`/other -> `"inaccessible"`.

2. **`src/lib/location-icons.ts`** (UI helper importing `Icon`, `Image` from `@raycast/api`)
   - Defines `LOCATION_ICON_OPTIONS` array matching the exact 15 choices from `docs/progress-2026-10-16.md`:
     - `folder` ("Folder") — native `{ fileIcon: path }` when available, `Icon.Folder` fallback
     - `fl-studio` ("FL Studio") — `"fl-studio.png"`
     - `google-drive` ("Google Drive") — `Icon.Cloud`
     - `onedrive` ("OneDrive") — `Icon.Cloud`
     - `icloud` ("iCloud") — `Icon.Cloud`
     - `dropbox` ("Dropbox") — `Icon.Box`
     - `hard-drive` ("Hard Drive") — `Icon.HardDrive`
     - `desktop` ("Desktop") — `Icon.Desktop`
     - `computer` ("Computer") — `Icon.ComputerChip`
     - `phone` ("Phone") — `Icon.Mobile`
     - `devices` ("Devices") — `Icon.Monitor`
     - `network` ("Network") — `Icon.Network`
     - `cloud` ("Cloud") — `Icon.Cloud`
     - `archive` ("Archive") — `Icon.Tray`
     - `trash` ("Trash") — `Icon.Trash`
   - Note: verify every `Icon.*` enum member actually exists in `@raycast/api ^2.4.1` via `ray build` / TypeScript!
   - `resolveLocationIcon(location: Pick<Location, "path" | "icon">, isAvailable = true): Image.ImageLike`
   - `getLocationIconLabel(iconId?: string): string`

3. **`src/lib/location-scan.ts`** (pure Node.js, no `@raycast/api`)
   - `PRIMARY_IGNORED_FOLDERS = ["Backup", "Templates", "Project bones"]`
   - Reuses/centralizes `listFlpFiles`, `listProjectFolders`, `listAudioFiles` (or imports from a pure `src/lib/fs-scan.ts` while `src/utils.ts` re-exports them so existing commands stay untouched and backward-compatible).
   - `scanLocationSummary(directory: string, ignoreFolders?: string[]): Promise<LocationSummary>`
     - Checks `getPathHealth(directory)` first.
     - If unavailable, returns `{ health, projectCount: null, audioCount: null }`.
     - If available, counts projects (`rootFlps.length + projectFolders.length`) and audio files (`audioFiles.length`) in parallel.
     - Tolerates unreadable child subfolders during project folder listing instead of failing the entire location scan.

4. **`src/backup.ts`** & **`src/lib/backup-io.ts`**
   - Split pure file I/O into `src/lib/backup-io.ts` (`readCollaboratorBackupFromPath(filePath)`, `writeCollaboratorBackupToPath(filePath, collaborators)`), so unit tests can test against temp directories with zero Raycast runtime dependency.
   - `src/backup.ts` computes `getCollaboratorsBackupPath()` using `join(environment.supportPath, "backups", "collaborators-backup.json")` and delegates to `src/lib/backup-io.ts`.
   - `src/backup-collaborators.ts` wraps execution in `try / catch` and shows clear success/failure toasts.

5. **`src/models/location.ts`**
   - Update `LocationFormValues` to `Pick<Location, "name" | "path" | "icon">`.
   - Normalize empty/default `"folder"` icon to `undefined` or `"folder"` consistently so existing stored records without `icon` continue to work seamlessly.

6. **`src/components/location-form.tsx`**
   - Add `<Form.Dropdown title="Icon" {...itemProps.icon}>` with all 15 icon options (default `"folder"`).
   - Use `pathsEqual` for duplicate folder validation.
   - Keep `isSubmitting` guard, `pop()` only after `await onSave(...)` succeeds.

7. **`src/manage-locations.tsx`**
   - Render each location using a dedicated `LocationListItem` component that calls `usePromise(scanLocationSummary, [location.path, ignoreFolders])`.
   - Display `Status` (`Available` / `Missing` / `Not a folder` / `Inaccessible`), `Path`, `Icon` label, `Number of projects`, and `Number of audio files` in `List.Item.Detail.Metadata`.
   - Show warning accessory on unavailable locations.
   - Expose `Action.ShowInFinder`, `Action.Open`, `Action.CopyToClipboard`, Refresh Counts (`revalidate`), Edit, Add, Remove, and Open Extension Preferences (for primary).
   - Add `Try Again` (`reload`) action on the `loadError` `Detail` view.

8. **Test Harness (`tests/register-ts.mjs` + `tests/*.test.mjs`)**
   - Node 24 supports `node:module` `registerHooks` (or `--experimental-strip-types` natively). Because `tsconfig.json` uses `moduleResolution: "node16"` (imports end in `.js`), a small `tests/ts-resolve.mjs` helper (imported at the top of tests or via `registerHooks`) maps relative `./foo.js` -> `./foo.ts` when `.js` doesn't exist on disk.
   - Keep `"test": "node --test tests/*.test.mjs"` in `package.json` working out of the box!

## Verification Plan
- `npm test`: Unit tests for `paths.ts`, `location-scan.ts`, `backup-io.ts`, `collaborator-records.ts`.
- `npm run lint`: Zero errors, zero warnings.
- `npm run build`: Clean Raycast build (`ray build`).
