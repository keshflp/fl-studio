import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Collaborator } from "./models/collaborator.js";
import { parseCollaboratorRecords } from "./repositories/collaborator-records.js";

export const COLLABORATORS_BACKUP_PATH =
  "C:/Users/keshflp/Developer/raycast/extensions/fl-studio/local-data/collaborators-backup.json";

function isMissingFileError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

export async function readCollaboratorBackup(): Promise<Collaborator[] | null> {
  let text: string;
  try {
    text = await readFile(COLLABORATORS_BACKUP_PATH, "utf8");
  } catch (error: unknown) {
    if (isMissingFileError(error)) return null;
    throw new Error(`Could not read collaborator backup at ${COLLABORATORS_BACKUP_PATH}. Check access and try again.`, {
      cause: error,
    });
  }

  return parseCollaboratorRecords(text, `Collaborator backup at ${COLLABORATORS_BACKUP_PATH}`);
}

export async function writeCollaboratorBackup(collaborators: Collaborator[]): Promise<void> {
  await mkdir(dirname(COLLABORATORS_BACKUP_PATH), { recursive: true });
  await writeFile(COLLABORATORS_BACKUP_PATH, `${JSON.stringify(collaborators, null, 2)}\n`, "utf8");
}
