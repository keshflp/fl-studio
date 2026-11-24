import { closeMainWindow, getPreferenceValues, open } from "@raycast/api";
import { normalize } from "node:path";
import type { Location } from "./models/location.js";

export { listAudioFiles, listFlpFiles, listProjectFolders, scanLocationSummary } from "./lib/fs-scan.js";

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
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
