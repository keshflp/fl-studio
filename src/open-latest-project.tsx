import { openExtensionPreferences, showHUD, showToast, Toast } from "@raycast/api";
import { parseFlpFile } from "./lib/flp-parser.js";
import { scanAllLocationsProjects } from "./lib/project-scanner.js";
import { filterAndSortProjects } from "./lib/project-search.js";
import { loadLocations } from "./repositories/locations.js";
import { errorMessage, getProjectLocations, getProjectsLocation, openProject } from "./utils.js";

export default async function Command() {
  try {
    const primary = getProjectsLocation();
    const saved = (await loadLocations().catch(() => undefined)) ?? [];
    const scans = await scanAllLocationsProjects(getProjectLocations(primary, saved), primary.id);
    const [latest] = filterAndSortProjects(
      scans.flatMap(({ projects }) => projects),
      "",
      "newest",
    );

    if (!latest) {
      const message = scans.some(({ health }) => health.status === "available")
        ? "No .flp files found in your available project locations."
        : "None of your project locations could be scanned.";
      throw new Error(message);
    }

    const metadata = await parseFlpFile(latest.latestFile.path);
    await openProject(latest.latestFile.path);
    await showHUD(
      metadata?.bpm === undefined ? `Opened ${latest.name}` : `Opened ${latest.name} (${metadata.bpm} BPM)`,
    );
  } catch (error) {
    await showToast({
      style: Toast.Style.Failure,
      title: "Could not open project",
      message: errorMessage(error),
      primaryAction: {
        title: "Open Extension Preferences",
        onAction: openExtensionPreferences,
      },
    });
  }
}
