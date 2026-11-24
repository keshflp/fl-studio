import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Collaborator } from "../models/collaborator.js";
import { parseCollaboratorRecords } from "../repositories/collaborator-records.js";

export async function readCollaboratorBackupFromPath(filePath: string): Promise<Collaborator[] | null> {
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return null;
    throw new Error(`Could not read collaborator backup at ${filePath}. Check access and try again.`, { cause: error });
  }

  return parseCollaboratorRecords(text, `Collaborator backup at ${filePath}`);
}

export async function writeCollaboratorBackupToPath(filePath: string, collaborators: readonly Collaborator[]) {
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  try {
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(temporaryPath, `${JSON.stringify(collaborators, null, 2)}\n`, "utf8");
    // Replacing the file after the write keeps the previous backup intact if writing fails.
    await rename(temporaryPath, filePath);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw new Error(`Could not write collaborator backup at ${filePath}. Check access and try again.`, {
      cause: error,
    });
  }
}
