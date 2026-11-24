import { Action, ActionPanel, Icon, List, showToast, Toast } from "@raycast/api";
import { stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { listFlpFiles } from "../lib/project-scanner.js";
import type { Location } from "../models/location.js";
import type { ProjectRecord } from "../models/project-record.js";
import { errorMessage, openProject } from "../utils.js";

type CollaboratorProjectsProps = {
  collaboratorName: string;
  records: ProjectRecord[];
  locations: Location[];
  locationsError?: Error;
  recordsError?: Error;
};

// Resolve the latest version only when opening a stored project, without scanning other folders.
async function openStoredProject(path: string) {
  try {
    const info = await stat(path);
    if (info.isFile() && extname(path).toLowerCase() === ".flp") {
      await openProject(path);
      return;
    }
    const files = info.isDirectory() ? await listFlpFiles(path) : [];
    const [latest] = files.sort((a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name, "en"));
    if (!latest) throw new Error("No .flp files were found at this path.");
    await openProject(latest.path);
  } catch (error) {
    await showToast({ style: Toast.Style.Failure, title: "Could not open project", message: errorMessage(error) });
  }
}

export function CollaboratorProjects({
  collaboratorName,
  records,
  locations,
  locationsError,
  recordsError,
}: CollaboratorProjectsProps) {
  const locationsById = new Map(locations.map((location) => [location.id, location]));

  return (
    <List navigationTitle={`Projects with ${collaboratorName}`} searchBarPlaceholder="Search projects">
      {records.length === 0 && (
        <List.EmptyView
          icon={recordsError ? Icon.Warning : Icon.NewDocument}
          title={recordsError ? "Could not load project details" : "No assigned projects"}
          description={recordsError?.message}
        />
      )}
      {records.map((record) => {
        const location = locationsById.get(record.locationId);
        const path = location && join(location.path, record.relativePath);
        return (
          <List.Item
            key={record.id}
            id={record.id}
            title={record.name}
            subtitle={location?.name ?? (locationsError ? "Locations unavailable" : "Location removed")}
            icon={path ? { fileIcon: path } : Icon.Warning}
            keywords={record.tags}
            accessories={record.tags.map((tag) => ({ tag }))}
            actions={
              path && (
                <ActionPanel>
                  <Action title="Open Project" icon="fl-studio.png" onAction={() => openStoredProject(path)} />
                  <Action.ShowInFinder
                    path={path}
                    title={process.platform === "win32" ? "Show in Explorer" : "Show in Finder"}
                  />
                  <Action.CopyToClipboard title="Copy Path" content={path} />
                </ActionPanel>
              )
            }
          />
        );
      })}
    </List>
  );
}
