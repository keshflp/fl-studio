import { closeMainWindow, getPreferenceValues, open, showInFinder, type Toast } from "@raycast/api";
import {
  resolvePrimaryProjectsFolder,
  type PrimaryProjectsSource,
  type ResolvedPrimaryProjectsFolder,
} from "./lib/fl-studio-paths.js";
import { normalizePathForCompare } from "./lib/paths.js";
import type { Location } from "./models/location.js";

export { listAudioFiles, listFlpFiles, listProjectFolders, scanLocationSummary } from "./lib/fs-scan.js";

export const PRIMARY_LOCATION_ID = "fl-studio-projects";

export type PrimaryLocationResolution = {
  location?: Location;
  source?: PrimaryProjectsSource;
  missingMessage?: string;
  resolved: ResolvedPrimaryProjectsFolder;
};

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

export function locationIcon(locationId: string): string | undefined {
  return locationId === PRIMARY_LOCATION_ID ? "fl-studio.png" : undefined;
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

export async function resolvePrimaryLocation(): Promise<PrimaryLocationResolution> {
  const { projectsFolder } = getPreferenceValues<Preferences>();
  const resolved = await resolvePrimaryProjectsFolder({ preferencePath: projectsFolder });
  if (resolved.status === "missing") {
    return { missingMessage: resolved.message, resolved };
  }

  return {
    location: {
      id: PRIMARY_LOCATION_ID,
      name: "FL Studio Projects",
      path: resolved.path,
    },
    source: resolved.source,
    resolved,
  };
}

export function getProjectLocations(primary: Location | undefined, saved: Location[]): Location[] {
  const seen = new Set<string>();
  const all = primary ? [primary, ...saved] : saved;
  return all.filter((location) => {
    const path = normalizePathForCompare(location.path);
    if (seen.has(path)) return false;
    seen.add(path);
    return true;
  });
}
