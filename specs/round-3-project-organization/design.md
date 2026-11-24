# Round 3 Design: Project Organization

Follow the existing layering: model (pure) → repository (LocalStorage + validation) → hook (React state, awaited writes) → command UI. Pure logic lives in `src/lib` or `src/models` so `node --test` can import it through `tests/ts-resolve.mjs` without `@raycast/api`.

## Files (Round 3 owns these; touch nothing else)
- New `src/models/project-record.ts` (pure): `ProjectRecord`, `ProjectRecordValues`, `normalizeTags`, `isEmptyRecord`, `DEFAULT_TAGS`.
- New `src/repositories/project-record-parse.ts` (pure): `parseProjectRecords(text, subject)`; mirrors `collaborator-records.ts`.
- New `src/repositories/project-records.ts`: `PROJECT_RECORDS_STORAGE_KEY = "project-records:v1"`, `loadProjectRecords`, `saveProjectRecords`.
- New `src/lib/project-records.ts` (pure): `projectRecordKey`, `matchProjectRecords`, `upsertProjectRecord`.
- New `src/hooks/use-project-records.ts`.
- New `src/components/project-details-form.tsx`, `src/components/collaborator-projects.tsx`.
- Edit `src/lib/project-search.ts`, `src/search-projects.tsx`, `src/manage-collaborators.tsx`.
- New `tests/round-3-organization.test.mjs`.
- Do NOT edit: `package.json`, `src/browse-audio.tsx`, `src/lib/fs-scan.ts`, `src/manage-locations.tsx`, `src/utils.ts`, any `*audio*` file. Round 4 owns those in a parallel worktree.

## Model
```ts
export type ProjectRecord = {
  id: string;
  locationId: string;
  relativePath: string; // "/"-separated, relative to the location root; loose file projects use the file's relative path
  name: string;
  tags: string[];
  note?: string;
  favorite: boolean;
  collaboratorIds: string[];
  updatedAt: number;
};
export type ProjectRecordValues = Pick<ProjectRecord, "tags" | "note" | "favorite" | "collaboratorIds">;
```

## Matching (`src/lib/project-records.ts`)
```ts
export function projectRecordKey(locationId: string, relativePath: string, platform = process.platform): string;
export function relativeProjectPath(locationPath: string, projectPath: string, platform = process.platform): string;

export type RecordMatch = {
  byProjectId: Map<string, ProjectRecord>; // DiscoveredProject.id -> record
  relinked: ProjectRecord[];               // records whose location/path/name changed and must be saved
};
export function matchProjectRecords(
  records: readonly ProjectRecord[],
  scans: readonly LocationProjectScan[],
  options?: { platform?: NodeJS.Platform },
): RecordMatch;

export function upsertProjectRecord(
  records: readonly ProjectRecord[],
  project: Pick<DiscoveredProject, "id" | "name" | "path" | "locationId">,
  locationPath: string,
  values: ProjectRecordValues,
  existing?: ProjectRecord,
  now?: number,
): ProjectRecord[]; // normalizes tags, deletes empty records, sets updatedAt
```
- Key = `locationId + "\0" + relativePath`, lowercased on win32.
- Pass 1: exact key matches. Pass 2 (only if every scan's `health.status === "available"`): for each unmatched record, candidates = unclaimed projects with case-insensitive equal name. Relink only when exactly one candidate AND exactly one unmatched record has that name.
- Never drop unmatched records.

## Search (`src/lib/project-search.ts`)
- Extend `SearchableProject` with `tags?: string[]` and `favorite?: boolean`.
- Token `#x` (length > 1): score 1000 for an exact tag, 800 for a tag prefix, else 0 (no fuzzy). A bare `#` is dropped.
- Comparator: with empty query, `favorite` desc first, then the existing sort; with a query, score desc, then `favorite` desc, then the existing sort.
- Keep all Round 2 tests passing unchanged.

## Hook
`useProjectRecords()` mirrors `useLocations`: `{ records, isReady, isLoading, loadError, reload, saveRecords(next) }`. `saveRecords` awaits `saveProjectRecords` before `setRecords`. Callers build the next array with `upsertProjectRecord`. After a scan resolves in Search Projects, call `matchProjectRecords`; if `relinked.length > 0`, persist once (guard with a ref so the same scan does not save twice).

## Search Projects UI
- Build a `projectView` per project: `{ ...project, record, tags, favorite, extraTerms: [...tags, ...collaboratorNames, note] }` and pass that into `filterAndSortProjects`.
- Dropdown values: `all`, `location:<id>`, `favorites`, `tag:<tag>`, `collaborator:<id>`, each set in a `List.Dropdown.Section`. Non-location filters apply across all sections. Sections with zero visible projects are hidden while such a filter is active.
- Accessories (when detail hidden): `{ icon: Icon.Star, tooltip: "Favorite" }`, up to two `{ tag: t }`, `{ text: "+N" }`, then the existing date.
- Actions order after Open Project / Choose Version: Edit Project Details, Toggle Favorite, Add Tag submenu, Remove Tag submenu (only when tags exist), then the existing actions.
- Records load failure: show the projects anyway, plus a failure toast once; disable editing actions with an honest message (do not overwrite stored data).

## Manage Collaborators
- Load records via `useProjectRecords` and locations via `useLocations` + `getProjectsLocation`.
- Accessory `{ text: "N projects" }` when N > 0. Action **Show Projects** pushes `CollaboratorProjects`.
- `CollaboratorProjects` resolves `join(location.path, relativePath)`. Open: if the path is a `.flp` file open it; else list `.flp` files with `listFlpFiles` and open the newest, failure toast if none or path missing. Records whose location no longer exists show subtitle "Location removed" and have no open, reveal, or copy actions.

## Platform notes
- Use `Keyboard.Shortcut.Common.*` for shortcuts. Keep `process.platform === "win32"` labels ("Show in Explorer") as existing code does.
- Raycast docs: https://developers.raycast.com/api-reference/user-interface/form (TagPicker, TextArea, Checkbox), https://developers.raycast.com/api-reference/user-interface/list (Dropdown.Section, accessories), https://developers.raycast.com/llms.txt.
