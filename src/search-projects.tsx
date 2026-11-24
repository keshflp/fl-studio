import { Action, ActionPanel, Icon, Keyboard, List, openExtensionPreferences } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { useMemo, useState } from "react";
import { OpenProjectAction, ProjectVersions } from "./components/project-versions.js";
import { useLocations } from "./hooks/use-locations.js";
import { parseFlpFile } from "./lib/flp-parser.js";
import { scanAllLocationsProjects, type DiscoveredProject } from "./lib/project-scanner.js";
import { filterAndSortProjects, type ProjectSortOrder } from "./lib/project-search.js";
import { getProjectLocations, getProjectsLocation } from "./utils.js";

const SORT_LABELS = { newest: "Newest", oldest: "Oldest", name: "Name A–Z" } satisfies Record<ProjectSortOrder, string>;
const SORT_ORDERS: ProjectSortOrder[] = ["newest", "oldest", "name"];
const ALL_LOCATIONS = "all";

function ProjectDetail({ project }: { project: DiscoveredProject }) {
  const { data: metadata, isLoading } = usePromise(parseFlpFile, [project.latestFile.path]);
  const Label = List.Item.Detail.Metadata.Label;
  const fields = [
    ["BPM", metadata?.bpm?.toString()],
    ["FL Studio Version", metadata?.flVersion],
    ["Title", metadata?.title],
    ["Artist", metadata?.artist],
    ["Genre", metadata?.genre],
    ["Comments", metadata?.comment],
  ] as const;

  return (
    <List.Item.Detail
      isLoading={isLoading}
      metadata={
        <List.Item.Detail.Metadata>
          {fields.map(([title, text]) => text && <Label key={title} title={title} text={text} />)}
          {metadata === null && <Label title="FL Studio Metadata" text="Unavailable" />}
          <Label title="Latest File" text={project.latestFile.name} />
          <Label title="Version Count" text={String(project.files.length)} />
          <Label title="Audio Renders" text={String(project.audioFiles.length)} />
          <Label title="Last Modified" text={new Date(project.modifiedAt).toLocaleString()} />
          <Label title="Full Path" text={project.path} />
        </List.Item.Detail.Metadata>
      }
    />
  );
}

export default function Command() {
  const { locations, isReady, loadError, isLoading: isLoadingLocations, reload } = useLocations();
  const [searchText, setSearchText] = useState("");
  const [locationFilter, setLocationFilter] = useState(ALL_LOCATIONS);
  const [sortOrder, setSortOrder] = useState<ProjectSortOrder>("newest");
  const [isShowingDetail, setIsShowingDetail] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  const primary = useMemo(getProjectsLocation, []);
  const searchLocations = useMemo(() => getProjectLocations(primary, locations), [primary, locations]);
  const {
    data,
    isLoading: isScanning,
    error,
    revalidate,
  } = usePromise(scanAllLocationsProjects, [searchLocations, primary.id], { execute: isReady });

  const activeFilter = searchLocations.some(({ id }) => `location:${id}` === locationFilter)
    ? locationFilter
    : ALL_LOCATIONS;
  const sections = useMemo(
    () =>
      (data ?? [])
        .filter(({ location }) => activeFilter === ALL_LOCATIONS || activeFilter === `location:${location.id}`)
        .map((scan) => ({ ...scan, visibleProjects: filterAndSortProjects(scan.projects, searchText, sortOrder) })),
    [data, activeFilter, searchText, sortOrder],
  );
  const visibleProjects = sections.flatMap((section) => section.visibleProjects);
  const unavailable = sections.flatMap(({ location, health }) =>
    health.status === "available"
      ? []
      : [{ id: `unavailable:${location.id}`, name: location.name, reason: health.message }],
  );
  const selectedUnavailable = unavailable.find(({ id }) => id === selectedItemId);
  const selectedProject = selectedUnavailable
    ? undefined
    : (visibleProjects.find(({ id }) => id === selectedItemId) ?? visibleProjects[0]);

  const isLoading = isLoadingLocations || isScanning;
  const scanError = loadError ?? error;
  const unavailableDescription = unavailable.map(({ name, reason }) => `${name}: ${reason}`).join("\n");
  let emptyTitle = "No projects found";
  let emptyDescription = "No .flp files were found in the available folders.";
  if (scanError) {
    emptyTitle = loadError ? "Could not load locations" : "Could not scan projects";
    emptyDescription = scanError.message;
  } else if (sections.length > 0 && sections.length === unavailable.length) {
    emptyTitle = "No locations available";
    emptyDescription = unavailableDescription;
  } else if (sections.some(({ projects }) => projects.length > 0)) {
    emptyTitle = "No matching projects";
    emptyDescription = "Try a different search.";
  } else if (activeFilter !== ALL_LOCATIONS && data?.some(({ projects }) => projects.length > 0)) {
    emptyTitle = "No projects shown for this location";
    emptyDescription = "Choose All Locations to see other projects.";
  }
  if (!scanError && unavailable.length > 0 && unavailable.length < sections.length) {
    emptyDescription += `\n${unavailableDescription}`;
  }

  const refresh = (
    <Action
      title="Refresh Projects"
      icon={Icon.ArrowClockwise}
      shortcut={Keyboard.Shortcut.Common.Refresh}
      onAction={loadError ? reload : revalidate}
    />
  );
  const preferences = (
    <Action title="Open Extension Preferences" icon={Icon.Gear} onAction={openExtensionPreferences} />
  );

  return (
    <List
      isLoading={isLoading}
      searchBarPlaceholder="Search projects"
      searchText={searchText}
      filtering={false}
      onSearchTextChange={setSearchText}
      isShowingDetail={isShowingDetail}
      selectedItemId={selectedUnavailable?.id ?? selectedProject?.id}
      onSelectionChange={setSelectedItemId}
      searchBarAccessory={
        <List.Dropdown tooltip="Filter by Location" value={activeFilter} onChange={setLocationFilter}>
          <List.Dropdown.Item title="All Locations" value={ALL_LOCATIONS} />
          {searchLocations.map((location) => (
            <List.Dropdown.Item key={location.id} title={location.name} value={`location:${location.id}`} />
          ))}
        </List.Dropdown>
      }
    >
      {!isLoading && (scanError || visibleProjects.length === 0) && (
        <List.EmptyView
          icon={scanError || unavailable.length > 0 ? Icon.Warning : Icon.NewDocument}
          title={emptyTitle}
          description={emptyDescription}
          actions={
            <ActionPanel>
              {refresh}
              {preferences}
            </ActionPanel>
          }
        />
      )}
      {!scanError &&
        visibleProjects.length > 0 &&
        sections.map(({ location, health, visibleProjects: projects }) => (
          <List.Section
            key={location.id}
            title={location.name}
            subtitle={`${projects.length} ${projects.length === 1 ? "project" : "projects"}`}
          >
            {health.status !== "available" && (
              <List.Item
                id={`unavailable:${location.id}`}
                title="Location unavailable"
                subtitle={health.message}
                icon={Icon.Warning}
                actions={
                  <ActionPanel>
                    {refresh}
                    {preferences}
                  </ActionPanel>
                }
              />
            )}
            {projects.map((project) => (
              <List.Item
                key={project.id}
                id={project.id}
                title={project.name}
                icon={{ fileIcon: project.path }}
                accessories={
                  isShowingDetail ? [] : [{ date: new Date(project.modifiedAt), tooltip: project.latestFile.name }]
                }
                detail={
                  isShowingDetail && project.id === selectedProject?.id ? (
                    <ProjectDetail
                      key={JSON.stringify([project.latestFile.path, project.modifiedAt])}
                      project={project}
                    />
                  ) : undefined
                }
                actions={
                  <ActionPanel>
                    <OpenProjectAction title="Open Project" path={project.latestFile.path} />
                    {project.files.length > 1 && (
                      <Action.Push
                        title="Choose Version"
                        icon={Icon.Clock}
                        target={<ProjectVersions project={project} />}
                      />
                    )}
                    <Action
                      title={isShowingDetail ? "Hide Details" : "Show Details"}
                      icon={Icon.Sidebar}
                      shortcut={{ modifiers: [process.platform === "win32" ? "ctrl" : "cmd"], key: "d" }}
                      onAction={() => setIsShowingDetail((showing) => !showing)}
                    />
                    <Action.ShowInFinder
                      path={project.path}
                      title={process.platform === "win32" ? "Show in Explorer" : "Show in Finder"}
                    />
                    {project.kind === "folder" && <Action.Open title="Open Project Folder" target={project.path} />}
                    <Action.CopyToClipboard title="Copy Path" content={project.path} />
                    <ActionPanel.Submenu title="Sort by">
                      {SORT_ORDERS.map((order) => (
                        <Action
                          key={order}
                          title={SORT_LABELS[order]}
                          icon={order === sortOrder ? Icon.Check : undefined}
                          onAction={() => setSortOrder(order)}
                        />
                      ))}
                    </ActionPanel.Submenu>
                    {refresh}
                  </ActionPanel>
                }
              />
            ))}
          </List.Section>
        ))}
    </List>
  );
}
