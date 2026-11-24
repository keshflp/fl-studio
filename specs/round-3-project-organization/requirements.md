# Round 3 Requirements: Project Organization (Tags, Notes, Favorites, Collaborators)

## Goal
Let the user organize discovered projects with tags (for example `starter`, `loop`, `placed`), a free-text note, a favorite flag, and assigned collaborators. This metadata must survive project moves and location path changes ("identity is not a path", see `docs/progress-2026-10-16.md`). Search Projects becomes the place where it is edited, shown, filtered, and searched.

## Scope
- Durable project records: model, validated repository, React hook.
- Pure matching that attaches records to discovered projects and relinks moved ones.
- Search Projects: edit form, quick tag/favorite actions, detail/accessory display, dropdown filters, `#tag` search tokens.
- Manage Collaborators: per-collaborator project count and a "Show Projects" list.
- Tests in `tests/round-3-organization.test.mjs`.

## Exclusions
- Browse Audio, audio parsing and playback (Round 4, running in parallel; do not touch its files).
- ZIP packaging, sharing, and multi-entity backup/restore (Round 5). Project records are not added to any backup file in this round.
- New commands or `package.json` changes.

## Requirements

### R3.1 Project records
1. THE SYSTEM SHALL persist project records in `LocalStorage` key `project-records:v1` as JSON. Each record has: `id` (UUID), `locationId`, `relativePath` (path of the project relative to its location root, `/`-separated), `name` (last seen project name), `tags` (string[]), `note` (optional string), `favorite` (boolean), `collaboratorIds` (string[]), `updatedAt` (epoch ms).
2. WHEN loading, THE SYSTEM SHALL validate the shape at runtime. Missing key means no records. Malformed JSON, wrong shape, or duplicate ids SHALL raise a clear error and leave stored data unchanged (same policy as `repositories/locations.ts`).
3. Tags SHALL be normalized: trimmed, internal whitespace collapsed, lowercased, empty values dropped, de-duplicated, sorted.
4. A record with no tags, no note, not favorite, and no collaborators SHALL be deleted rather than stored.

### R3.2 Identity that survives moves
1. A record matches a discovered project WHEN `locationId` is equal and `relativePath` is equal (case-insensitive on Windows). Because the key is relative to the location, editing a location's path (drive letter change, moved root) keeps metadata attached.
2. WHEN a record matches no discovered project, THE SYSTEM SHALL relink it IF exactly one unclaimed discovered project (any location) has the same name (case-insensitive) AND no other unmatched record has that name. The relinked record's `locationId`, `relativePath`, and `name` SHALL be persisted.
3. Unmatched records that cannot be relinked SHALL be kept unchanged (never silently deleted), because a disconnected drive must not destroy metadata.
4. Relinking SHALL only run against a scan in which every location was available. With any unavailable location, records are only matched, not relinked.

### R3.3 Editing
1. Search Projects SHALL provide **Edit Project Details** (`Keyboard.Shortcut.Common.Edit`) pushing a form with: Favorite (checkbox), Tags (`Form.TagPicker` of known tags: defaults `starter`, `loop`, `placed`, `wip`, `finished` plus every tag in use), New Tags (text field, comma separated), Collaborators (`Form.TagPicker` of saved collaborators), Note (`Form.TextArea`). Save awaits persistence, shows a failure toast and stays open on error, pops on success.
2. Search Projects SHALL provide **Toggle Favorite** (`Keyboard.Shortcut.Common.Pin`) and an **Add Tag** / **Remove Tag** submenu listing known tags, each persisting immediately with a toast on failure.
3. Manage Collaborators deletion SHALL leave project records untouched. Display code ignores collaborator ids that no longer exist.

### R3.4 Display, filter, search
1. Rows SHALL show a star icon accessory for favorites and up to two tag accessories plus a `+N` text accessory for the rest (accessories hidden when the detail pane is shown, matching current behavior).
2. The detail pane SHALL add a Tags `TagList`, Collaborators `TagList`, and Note label when present.
3. Within each location section and under every sort order: with an empty query, favorites SHALL sort before non-favorites; with a query, search score ranks first and favorites break score ties before the sort order applies.
4. The location dropdown SHALL gain dropdown sections: **Locations** (existing entries), **Favorites** (one entry), **Tags** (one entry per tag in use), **Collaborators** (one entry per collaborator with at least one project). Selecting one filters the list. An unknown or stale filter value falls back to All Locations (as now).
5. Search SHALL match tags, collaborator names, and note text through the existing `extraTerms` field. A token starting with `#` (for example `#placed`) SHALL match only tags, by exact tag or tag prefix; a bare `#` is ignored.
6. The `rari` / `john ferrari` guarantee from Round 2 SHALL still hold.

### R3.5 Collaborator view
1. Manage Collaborators rows SHALL show an accessory with the number of assigned projects when > 0.
2. **Show Projects** SHALL push a list of that collaborator's projects (name, location name, tags) resolved from records as `join(location.path, relativePath)` without a full scan, with actions Open Project (opens the newest `.flp` in that folder, or the file itself for loose projects; failure toast if missing), Show in Explorer/Finder, Copy Path.

### R3.6 Quality gates
1. Tests cover: tag normalization, record validation errors, empty-record deletion, matching by relative path (including Windows case-insensitivity), path-edit survival, unique-name relinking, ambiguous-name non-relinking, no relink with unavailable locations, `#tag` tokens, extraTerms search, favorite-first ordering.
2. `npm test`, `npm run lint`, `npm run build`, and `npx tsc --noEmit` pass with 0 errors and 0 warnings.
