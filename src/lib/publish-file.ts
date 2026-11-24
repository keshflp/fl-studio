import { constants } from "node:fs";
import { copyFile, link } from "node:fs/promises";

// Publish a finished temporary file without ever replacing an existing destination.
// A hard link is atomic. Volumes without hard links (exFAT, some network shares) fall back
// to an exclusive copy, which still fails with EEXIST instead of overwriting.
export async function publishExclusive(temporaryPath: string, destination: string): Promise<void> {
  try {
    await link(temporaryPath, destination);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "EEXIST") throw error;
    await copyFile(temporaryPath, destination, constants.COPYFILE_EXCL);
  }
}
