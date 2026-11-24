import { LocalStorage } from "@raycast/api";
import type { Collaborator } from "../models/collaborator.js";
import { parseCollaboratorRecords } from "./collaborator-records.js";
import { getBackupsDirectory } from "../backup.js";
import { readCollaboratorBackup } from "../lib/backup-io.js";

export const COLLABORATORS_STORAGE_KEY = "collaborators:v1";

export async function loadCollaborators(): Promise<Collaborator[]> {
  const stored = await LocalStorage.getItem<string>(COLLABORATORS_STORAGE_KEY);
  if (stored === undefined) {
    const restored = await readCollaboratorBackup(getBackupsDirectory());
    if (restored === null) return [];
    await saveCollaborators(restored);
    return restored;
  }
  if (typeof stored !== "string") {
    throw new Error("Stored collaborator data is not text. It was left unchanged.");
  }

  return parseCollaboratorRecords(stored, "Stored collaborator data");
}

export async function saveCollaborators(collaborators: Collaborator[]): Promise<void> {
  await LocalStorage.setItem(COLLABORATORS_STORAGE_KEY, JSON.stringify(collaborators));
}
