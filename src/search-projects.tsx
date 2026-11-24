import { Detail, List, Icon, ActionPanel, Action, showToast, Toast } from "@raycast/api";
import { useLocations } from "./hooks/use-locations.js";
import { usePromise } from "@raycast/utils";
import { errorMessage, getProjectsLocation, listFlpFiles, listProjectFolders, openProject } from "./utils.js";
import { Location } from "./models/location.js";
import { relative } from "node:path";
import { useState } from "react";

type SortOrder = "newest" | "oldest";

export default function Command() {
  const { locations, isReady, loadError } = useLocations();
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");

  const projectsLocation = getProjectsLocation();
  const searchLocations = [
    projectsLocation,
    ...locations.filter((location) => relative(projectsLocation.path, location.path) !== ""),
  ];

  if (loadError) {
    return <Detail markdown={`# Could not load projects \n\n${loadError.message}`} />;
  }

  if (!isReady) {
    return <List isLoading />;
  }

  return (
    <List
      key={sortOrder}
      searchBarAccessory={
        <List.Dropdown
          tooltip="Sort Projects"
          value={sortOrder}
          onChange={(value) => {
            if (value === "newest" || value === "oldest") {
              setSortOrder(value);
            }
          }}
        >
          <List.Dropdown.Item title="Newest" value="newest" />
          <List.Dropdown.Item title="Oldest" value="oldest" />
        </List.Dropdown>
      }
    >
      {/* maybe i need to write a different title/description based on whether the user deleted all locations including default or genuinely has no projects to be scanned. */}
      <List.EmptyView icon={Icon.NewDocument} title="No projects yet" description="Start a project." />
      {searchLocations.map((location) => (
        <LocationProjects
          key={location.id}
          location={location}
          defaultProjectsPath={projectsLocation.path}
          sortOrder={sortOrder}
        />
      ))}
    </List>
  );
}

function LocationProjects({
  location,
  defaultProjectsPath,
  sortOrder,
}: {
  location: Location;
  defaultProjectsPath?: string;
  sortOrder: SortOrder;
}) {
  const ignoreFolders =
    defaultProjectsPath && relative(defaultProjectsPath, location.path) === ""
      ? ["Backup", "Templates", "Project bones"]
      : [];

  const {
    data: projects = [],
    isLoading,
    error,
  } = usePromise(
    async (directory: string, ignoredFolders: string[]) => {
      const [rootFiles, folders] = await Promise.all([
        listFlpFiles(directory),
        listProjectFolders(directory, ignoredFolders),
      ]);

      return [
        ...rootFiles.map((file) => ({
          name: file.name,
          path: file.path,
          latestFile: file,
        })),
        ...folders,
      ];
    },
    [location.path, ignoreFolders],
  );

  const sortedProjects = projects.toSorted((a, b) => {
    const dateOrder =
      sortOrder === "oldest"
        ? a.latestFile.modifiedAt - b.latestFile.modifiedAt
        : b.latestFile.modifiedAt - a.latestFile.modifiedAt;

    return dateOrder || a.name.localeCompare(b.name);
  });

  return (
    // each location should have a subtitle containing the number of total projects, not the location path, because Manage Locations is responsible for that
    <List.Section title={location.name} subtitle={location.path}>
      {isLoading && <List.Item title="Scanning..." />}

      {!isLoading && error && <List.Item title="Could not scan location" subtitle={error.message} />}

      {!isLoading && !error && projects.length === 0 && <List.Item title="No projects found" />}

      {!isLoading &&
        !error &&
        sortedProjects.map((project) => (
          <List.Item
            key={project.path}
            title={project.name}
            icon={{ fileIcon: project.path }}
            accessories={[
              {
                date: new Date(project.latestFile.modifiedAt),
                tooltip: project.latestFile.name,
              },
            ]}
            actions={
              <ActionPanel>
                <Action
                  title="Open Project"
                  icon="fl-studio.png"
                  onAction={async () => {
                    try {
                      await openProject(project.latestFile.path);
                    } catch (error) {
                      await showToast({
                        style: Toast.Style.Failure,
                        title: "Could not open project",
                        message: errorMessage(error),
                      });
                    }
                  }}
                />
              </ActionPanel>
            }
          />
        ))}
    </List.Section>
  );
}
