import { closeMainWindow, getPreferenceValues, open, showInFinder, type Toast } from "@raycast/api";
import { normalize } from "node:path";
import { normalizePathForCompare } from "./lib/paths.js";
import type { Location } from "./models/location.js";

export { listAudioFiles, listFlpFiles, listProjectFolders, scanLocationSummary } from "./lib/fs-scan.js";

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

export function revealFileAction(path: string): Toast.ActionOptions {
  return {
    title: process.platform === "win32" ? "Show in Explorer" : "Show in Finder",
    onAction: async () => {
      await showInFinder(path);
    },
  };
}

export async function openProject(filePath: string): Promise<void> {
  await open(filePath);
  await closeMainWindow();
}

export function getProjectsLocation(): Location {
  return {
    id: "fl-studio-projects",
    name: "FL Studio Projects",
    path: normalize(getPreferenceValues<Preferences>().projectsFolder),
    icon: "fl-studio",
  };
}

export function getProjectLocations(primary: Location, saved: Location[]): Location[] {
  const seen = new Set<string>();
  return [primary, ...saved].filter((location) => {
    const path = normalizePathForCompare(location.path);
    if (seen.has(path)) return false;
    seen.add(path);
    return true;
  });
}
