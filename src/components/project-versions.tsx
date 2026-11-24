import { Action, ActionPanel, List, showToast, Toast } from "@raycast/api";
import type { DiscoveredProject } from "../lib/project-scanner.js";
import { errorMessage, openProject } from "../utils.js";

export function OpenProjectAction({ title, path }: { title: string; path: string }) {
  return (
    <Action
      title={title}
      icon="fl-studio.png"
      onAction={async () => {
        try {
          await openProject(path);
        } catch (error) {
          await showToast({
            style: Toast.Style.Failure,
            title: "Could not open project",
            message: errorMessage(error),
          });
        }
      }}
    />
  );
}

export function ProjectVersions({ project }: { project: DiscoveredProject }) {
  return (
    <List navigationTitle={`${project.name} Versions`} searchBarPlaceholder="Search versions">
      {project.files.map((file) => (
        <List.Item
          key={file.path}
          id={file.path}
          title={file.name}
          icon={{ fileIcon: file.path }}
          accessories={[
            ...(file.path === project.latestFile.path ? [{ tag: "Latest" }] : []),
            { date: new Date(file.modifiedAt) },
          ]}
          actions={
            <ActionPanel>
              <OpenProjectAction title="Open Version" path={file.path} />
              <Action.ShowInFinder
                path={file.path}
                title={process.platform === "win32" ? "Show in Explorer" : "Show in Finder"}
              />
              <Action.CopyToClipboard title="Copy Path" content={file.path} />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
