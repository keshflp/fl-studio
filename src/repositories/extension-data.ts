import { LocalStorage } from "@raycast/api";
import { getBackupsDirectory } from "../backup.js";
import { createBackupBundle, mergeBundles, type BackupBundle, type RestoreMode } from "../lib/backup-bundle.js";
import { writeBackupBundle } from "../lib/backup-io.js";
import { errorMessage } from "../utils.js";
import { parseCollaboratorRecords } from "./collaborator-records.js";
import { COLLABORATORS_STORAGE_KEY, loadCollaborators } from "./collaborators.js";
import { parseLocationRecords } from "./location-records.js";
import { LOCATIONS_STORAGE_KEY, loadLocations } from "./locations.js";
import { parseProjectRecords } from "./project-record-parse.js";
import { PROJECT_RECORDS_STORAGE_KEY, loadProjectRecords } from "./project-records.js";

const STORAGE = [
  { key: LOCATIONS_STORAGE_KEY, entity: "locations", parse: parseLocationRecords },
  { key: COLLABORATORS_STORAGE_KEY, entity: "collaborators", parse: parseCollaboratorRecords },
  { key: PROJECT_RECORDS_STORAGE_KEY, entity: "projectRecords", parse: parseProjectRecords },
] as const;

export async function backUpExtensionData() {
  const [locations, collaborators, projectRecords] = await Promise.all([
    loadLocations(),
    loadCollaborators(),
    loadProjectRecords(),
  ]);
  const bundle = createBackupBundle({ locations: locations ?? [], collaborators, projectRecords });
  return writeBackupBundle(getBackupsDirectory(), bundle);
}

// Snapshot the actual keys so a failed restore can reinstate missing keys as well as saved values.
export async function restoreExtensionData(incoming: BackupBundle, mode: RestoreMode) {
  const stored = await LocalStorage.allItems<Record<string, LocalStorage.Value | undefined>>();
  function parseStored<T>({
    key,
    entity,
    parse,
  }: {
    key: string;
    entity: string;
    parse: (text: string, subject: string) => T[];
  }) {
    const value = stored[key];
    if (value === undefined) return [];
    if (typeof value !== "string") throw new Error(`Stored ${entity} data is not text.`);
    return parse(value, `Stored ${entity} data`);
  }

  const current = createBackupBundle({
    locations: parseStored(STORAGE[0]),
    collaborators: parseStored(STORAGE[1]),
    projectRecords: parseStored(STORAGE[2]),
  });
  const { bundle, skippedLocations } = mergeBundles(current, incoming, mode);
  const safetyPath = await writeBackupBundle(getBackupsDirectory(), current, { safety: true });
  const attempted: string[] = [];
  try {
    for (const { key, entity } of STORAGE) {
      attempted.push(key);
      await LocalStorage.setItem(key, JSON.stringify(bundle[entity]));
    }
  } catch (error) {
    const rollback = await Promise.allSettled(
      attempted.map((key) => {
        const value = stored[key];
        return value === undefined ? LocalStorage.removeItem(key) : LocalStorage.setItem(key, value);
      }),
    );
    const rolledBack = rollback.every(({ status }) => status === "fulfilled");
    const status = rolledBack ? "Previous data restored." : "Rollback failed. Restore from the safety backup.";
    throw new Error(`${errorMessage(error)} ${status} Safety backup: ${safetyPath}`, { cause: error });
  }
  return { skippedLocations, safetyPath };
}
