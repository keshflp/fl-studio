import { Action, ActionPanel, Icon, Keyboard, List, openExtensionPreferences, showToast, Toast } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { useEffect, useMemo, useRef, useState } from "react";
import { ProjectDetailsForm } from "./components/project-details-form.js";
import { ProjectPackageActions } from "./components/project-package-actions.js";
import { OpenProjectAction, ProjectVersions } from "./components/project-versions.js";
import { ShareForm } from "./components/share-form.js";
import { useCollaborators } from "./hooks/use-collaborators.js";
import { useLocations } from "./hooks/use-locations.js";
import { useProjectRecords } from "./hooks/use-project-records.js";
import { readFlpMetadata } from "./lib/flp-parser.js";
import { matchProjectRecords, upsertProjectRecord } from "./lib/project-records.js";
import { scanAllLocationsProjects, type DiscoveredProject, type LocationProjectScan } from "./lib/project-scanner.js";
import { filterAndSortProjects, type ProjectSortOrder } from "./lib/project-search.js";
import type { Collaborator } from "./models/collaborator.js";
import { DEFAULT_TAGS, normalizeTags, type ProjectRecord, type ProjectRecordValues } from "./models/project-record.js";
import { errorMessage, getProjectLocations, getProjectsLocation } from "./utils.js";

const SORT_LABELS = { newest: "Newest", oldest: "Oldest", name: "Name A–Z" } satisfies Record<ProjectSortOrder, string>;
const SORT_ORDERS: ProjectSortOrder[] = ["newest", "oldest", "name"];
const ALL_LOCATIONS = "all";
const FAVORITES = "favorites";
const EMPTY_VALUES: ProjectRecordValues = { tags: [], collaboratorIds: [], favorite: false };

type ProjectView = DiscoveredProject & {
  record?: ProjectRecord;
  tags: string[];
  favorite: boolean;
  collaborators: Collaborator[];
  extraTerms: string[];
};

async function showRecordError(title: string, error: unknown) {
  await showToast({ style: Toast.Style.Failure, title, message: errorMessage(error) });
}

function ProjectDetail({ project }: { project: ProjectView }) {
  const { data, isLoading } = usePromise(readFlpMetadata, [project.latestFile.path]);
  const metadata = data?.status === "ok" ? data.metadata : undefined;
  const Label = List.Item.Detail.Metadata.Label;
  const TagList = List.Item.Detail.Metadata.TagList;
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
          {data?.status === "dataless" && <Label title="FL Studio Metadata" text="Not downloaded" />}
          {data?.status === "unavailable" && <Label title="FL Studio Metadata" text="Unavailable" />}
          <Label title="Latest File" text={project.latestFile.name} />
          <Label title="Version Count" text={String(project.files.length)} />
          <Label title="Audio Renders" text={String(project.audioFiles.length)} />
          <Label title="Last Modified" text={new Date(project.modifiedAt).toLocaleString()} />
          <Label title="Full Path" text={project.path} />
          {project.tags.length > 0 && (
            <TagList title="Tags">
              {project.tags.map((tag) => (
                <TagList.Item key={tag} text={tag} />
              ))}
            </TagList>
          )}
          {project.collaborators.length > 0 && (
            <TagList title="Collaborators">
              {project.collaborators.map(({ id, name }) => (
                <TagList.Item key={id} text={name} />
              ))}
            </TagList>
          )}
          {project.record?.note && <Label title="Note" text={project.record.note} />}
        </List.Item.Detail.Metadata>
      }
    />
  );
}

function projectAccessories(project: ProjectView) {
  return [
    ...(project.favorite ? [{ icon: Icon.Star, tooltip: "Favorite" }] : []),
    ...project.tags.slice(0, 2).map((tag) => ({ tag })),
    ...(project.tags.length > 2 ? [{ text: `+${project.tags.length - 2}` }] : []),
    { date: new Date(project.modifiedAt), tooltip: project.latestFile.name },
  ];
}

type UpdateValues = (current: ProjectRecordValues) => ProjectRecordValues;

function ProjectOrganizationActions({
  project,
  knownTags,
  collaborators,
  onUpdate,
}: {
  project: ProjectView;
  knownTags: string[];
  collaborators: Collaborator[];
  onUpdate: (update: UpdateValues) => Promise<void>;
}) {
  const addableTags = knownTags.filter((tag) => !project.tags.includes(tag));
  const quickUpdate = async (update: UpdateValues) => {
    try {
      await onUpdate(update);
    } catch (error) {
      await showRecordError("Could not save project details", error);
    }
  };

  return (
    <>
      <Action.Push
        title="Edit Project Details"
        icon={Icon.Pencil}
        shortcut={Keyboard.Shortcut.Common.Edit}
        target={
          <ProjectDetailsForm
            projectName={project.name}
            record={project.record}
            knownTags={knownTags}
            collaborators={collaborators}
            onSave={(values) =>
              onUpdate((current) => ({
                ...values,
                // Collaborators hidden from the picker keep their stored assignments.
                collaboratorIds: [
                  ...values.collaboratorIds,
                  ...current.collaboratorIds.filter((id) => !collaborators.some((item) => item.id === id)),
                ],
              }))
            }
          />
        }
      />
      <Action
        title="Toggle Favorite"
        icon={Icon.Star}
        shortcut={Keyboard.Shortcut.Common.Pin}
        onAction={() => quickUpdate((current) => ({ ...current, favorite: !current.favorite }))}
      />
      {addableTags.length > 0 && (
        <ActionPanel.Submenu title="Add Tag">
          {addableTags.map((tag) => (
            <Action
              key={tag}
              title={tag}
              onAction={() => quickUpdate((current) => ({ ...current, tags: [...current.tags, tag] }))}
            />
          ))}
        </ActionPanel.Submenu>
      )}
      {project.tags.length > 0 && (
        <ActionPanel.Submenu title="Remove Tag">
          {project.tags.map((tag) => (
            <Action
              key={tag}
              title={tag}
              onAction={() =>
                quickUpdate((current) => ({ ...current, tags: current.tags.filter((item) => item !== tag) }))
              }
            />
          ))}
        </ActionPanel.Submenu>
      )}
    </>
  );
}

export default function Command() {
  const { locations, isReady, loadError, isLoading: isLoadingLocations, reload } = useLocations();
  const {
    collaborators,
    isLoading: isLoadingCollaborators,
    loadError: collaboratorsError,
    reload: reloadCollaborators,
  } = useCollaborators();
  const {
    records,
    isReady: recordsReady,
    isLoading: isLoadingRecords,
    loadError: recordsError,
    reload: reloadRecords,
    saveRecords,
  } = useProjectRecords();
  const [searchText, setSearchText] = useState("");
  const [filter, setFilter] = useState(ALL_LOCATIONS);
  const [sortOrder, setSortOrder] = useState<ProjectSortOrder>("newest");
  const [isShowingDetail, setIsShowingDetail] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const checkedScan = useRef<LocationProjectScan[] | undefined>(undefined);

  const primary = useMemo(getProjectsLocation, []);
  const searchLocations = useMemo(() => getProjectLocations(primary, locations), [primary, locations]);
  const {
    data,
    isLoading: isScanning,
    error,
    revalidate,
  } = usePromise(scanAllLocationsProjects, [searchLocations, primary.id], { execute: isReady });

  const recordMatch = useMemo(() => matchProjectRecords(records, data ?? []), [records, data]);
  useEffect(() => {
    if (recordsError) void showRecordError("Could not load project details", recordsError);
  }, [recordsError]);
  useEffect(() => {
    if (collaboratorsError) void showRecordError("Could not load collaborators", collaboratorsError);
  }, [collaboratorsError]);

  useEffect(() => {
    if (!isReady || !recordsReady || !data || isScanning || error || checkedScan.current === data) return;
    checkedScan.current = data;
    if (recordMatch.relinked.length === 0) return;

    void saveRecords((current) => {
      const { relinked } = current === records ? recordMatch : matchProjectRecords(current, data);
      if (relinked.length === 0) return current;
      const updates = new Map(relinked.map((record) => [record.id, record]));
      return current.map((record) => updates.get(record.id) ?? record);
    }).catch((error: unknown) => showRecordError("Could not relink project details", error));
  }, [data, error, isReady, isScanning, recordMatch, records, recordsReady, saveRecords]);

  const organizationFilters = useMemo(() => {
    const assignedIds = new Set(records.flatMap(({ collaboratorIds }) => collaboratorIds));
    return {
      tags: normalizeTags(records.flatMap(({ tags }) => tags)),
      collaborators: collaborators.filter(({ id }) => assignedIds.has(id)),
    };
  }, [collaborators, records]);
  const knownTags = useMemo(() => normalizeTags([...DEFAULT_TAGS, ...organizationFilters.tags]), [organizationFilters]);
  const activeFilter =
    filter === FAVORITES ||
    searchLocations.some(({ id }) => `location:${id}` === filter) ||
    organizationFilters.tags.some((tag) => `tag:${tag}` === filter) ||
    organizationFilters.collaborators.some(({ id }) => `collaborator:${id}` === filter)
      ? filter
      : ALL_LOCATIONS;
  const locationFilter = activeFilter.startsWith("location:");
  const organizationFilter = !locationFilter && activeFilter !== ALL_LOCATIONS;

  const projectViews = useMemo(() => {
    const collaboratorsById = new Map(collaborators.map((collaborator) => [collaborator.id, collaborator]));
    return (data ?? []).map((scan) => ({
      ...scan,
      projects: scan.projects.map((project): ProjectView => {
        const record = recordMatch.byProjectId.get(project.id);
        const tags = record?.tags ?? [];
        const assigned = (record?.collaboratorIds ?? [])
          .map((id) => collaboratorsById.get(id))
          .filter((collaborator) => collaborator !== undefined);
        return {
          ...project,
          record,
          tags,
          favorite: record?.favorite ?? false,
          collaborators: assigned,
          extraTerms: [...tags, ...assigned.map(({ name }) => name), ...(record?.note ? [record.note] : [])],
        };
      }),
    }));
  }, [collaborators, data, recordMatch]);

  const sections = useMemo(
    () =>
      projectViews
        .filter(({ location }) => !locationFilter || activeFilter === `location:${location.id}`)
        .map((scan) => {
          const projects = scan.projects.filter((project) => {
            if (activeFilter === FAVORITES) return project.favorite;
            if (activeFilter.startsWith("tag:")) return project.tags.includes(activeFilter.slice("tag:".length));
            if (activeFilter.startsWith("collaborator:")) {
              return project.collaborators.some(({ id }) => `collaborator:${id}` === activeFilter);
            }
            return true;
          });
          return { ...scan, visibleProjects: filterAndSortProjects(projects, searchText, sortOrder) };
        }),
    [projectViews, locationFilter, activeFilter, searchText, sortOrder],
  );
  const visibleProjects = sections.flatMap((section) => section.visibleProjects);
  const unavailable = sections.flatMap(({ location, health }) =>
    health.status === "available"
      ? []
      : [{ id: `unavailable:${location.id}`, name: location.name, reason: health.message }],
  );
  const selectedUnavailable = organizationFilter ? undefined : unavailable.find(({ id }) => id === selectedItemId);
  const selectedProject = selectedUnavailable
    ? undefined
    : (visibleProjects.find(({ id }) => id === selectedItemId) ?? visibleProjects[0]);

  const isLoading = isLoadingLocations || isScanning || isLoadingRecords || isLoadingCollaborators;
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
  } else if (organizationFilter) {
    emptyTitle = "No matching projects";
    emptyDescription = "Try a different search or filter.";
  } else if (sections.some(({ projects }) => projects.length > 0)) {
    emptyTitle = "No matching projects";
    emptyDescription = "Try a different search.";
  } else if (locationFilter && data?.some(({ projects }) => projects.length > 0)) {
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
      onAction={async () => {
        await Promise.all([
          loadError ? reload() : revalidate(),
          recordsError ? reloadRecords() : undefined,
          collaboratorsError ? reloadCollaborators() : undefined,
        ]);
      }}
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
        <List.Dropdown tooltip="Filter Projects" value={activeFilter} onChange={setFilter}>
          <List.Dropdown.Section title="Locations">
            <List.Dropdown.Item title="All Locations" value={ALL_LOCATIONS} />
            {searchLocations.map((location) => (
              <List.Dropdown.Item key={location.id} title={location.name} value={`location:${location.id}`} />
            ))}
          </List.Dropdown.Section>
          <List.Dropdown.Section title="Favorites">
            <List.Dropdown.Item title="Favorites" value={FAVORITES} icon={Icon.Star} />
          </List.Dropdown.Section>
          {organizationFilters.tags.length > 0 && (
            <List.Dropdown.Section title="Tags">
              {organizationFilters.tags.map((tag) => (
                <List.Dropdown.Item key={tag} title={tag} value={`tag:${tag}`} />
              ))}
            </List.Dropdown.Section>
          )}
          {organizationFilters.collaborators.length > 0 && (
            <List.Dropdown.Section title="Collaborators">
              {organizationFilters.collaborators.map(({ id, name }) => (
                <List.Dropdown.Item key={id} title={name} value={`collaborator:${id}`} />
              ))}
            </List.Dropdown.Section>
          )}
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
        sections
          .filter((section) => !organizationFilter || section.visibleProjects.length > 0)
          .map(({ location, health, visibleProjects: projects }) => (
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
                  accessories={isShowingDetail ? [] : projectAccessories(project)}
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
                      {recordsReady && !isLoadingCollaborators && (
                        <ProjectOrganizationActions
                          project={project}
                          knownTags={knownTags}
                          collaborators={collaborators}
                          onUpdate={(update) =>
                            saveRecords((current) => {
                              const match =
                                current === records ? recordMatch : matchProjectRecords(current, data ?? []);
                              const existing = match.byProjectId.get(project.id);
                              return upsertProjectRecord(
                                current,
                                project,
                                location.path,
                                update(existing ?? EMPTY_VALUES),
                                existing,
                              );
                            })
                          }
                        />
                      )}
                      {recordsError && (
                        <Action
                          title="Project Details Unavailable"
                          icon={Icon.Warning}
                          onAction={() => showRecordError("Project details are unavailable for editing", recordsError)}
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
                      <ProjectPackageActions project={project} />
                      <Action.Push
                        title="Share with Collaborators…"
                        icon={Icon.Envelope}
                        target={
                          <ShareForm
                            target={{ kind: "project", project, assignedIds: project.record?.collaboratorIds }}
                          />
                        }
                      />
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
