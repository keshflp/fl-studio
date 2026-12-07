import {
  Action,
  ActionPanel,
  Clipboard,
  Icon,
  Keyboard,
  List,
  openExtensionPreferences,
  showToast,
  Toast,
} from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { useMemo, useState } from "react";
import { AudioDetail } from "./components/audio-detail.js";
import { ManageLocations } from "./components/manage-locations.js";
import { useLocations } from "./hooks/use-locations.js";
import { canPreview } from "./lib/audio-player.js";
import { playAudioPreview, stopAudioPreview } from "./lib/audio-preview-state.js";
import { AUDIO_SCAN_CAP, scanAllLocationsAudio } from "./lib/audio-scanner.js";
import { filterAndSortProjects, type ProjectSortOrder } from "./lib/project-search.js";
import { listFlpFiles } from "./lib/project-scanner.js";
import {
  errorMessage,
  getProjectLocations,
  openProject,
  PRIMARY_LOCATION_ID,
  resolvePrimaryLocation,
} from "./utils.js";

const ALL_LOCATIONS = "all";
const SORT_LABELS = { newest: "Newest", oldest: "Oldest", name: "Name A–Z" } satisfies Record<ProjectSortOrder, string>;
const SORT_ORDERS: ProjectSortOrder[] = ["newest", "oldest", "name"];
const IS_WINDOWS = process.platform === "win32";
const SHORTCUT_MODIFIER = IS_WINDOWS ? "ctrl" : "cmd";
const CAN_STOP_PREVIEW = IS_WINDOWS || process.platform === "darwin";

async function runFileAction(action: () => Promise<void>, failure: string, success?: string) {
  try {
    await action();
    if (success) await showToast({ style: Toast.Style.Success, title: success });
  } catch (error) {
    await showToast({ style: Toast.Style.Failure, title: failure, message: errorMessage(error) });
  }
}

// Look up versions at action time so the newest saved FLP can open after a rescan or a new save.
async function openNewestProject(directory: string) {
  const versions = await listFlpFiles(directory);
  const [latest] = versions.sort((a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name, "en"));
  if (!latest) throw new Error("There are no FLP files in this folder.");
  await openProject(latest.path);
}

export default function Command() {
  const { locations, isReady, loadError, isLoading: isLoadingLocations, reload } = useLocations();
  const {
    data: primaryResolution,
    isLoading: isResolvingPrimary,
    revalidate: revalidatePrimary,
  } = usePromise(resolvePrimaryLocation);
  const [searchText, setSearchText] = useState("");
  const [filter, setFilter] = useState(ALL_LOCATIONS);
  const [sortOrder, setSortOrder] = useState<ProjectSortOrder>("newest");
  const [isShowingDetail, setIsShowingDetail] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  const primaryLocation = primaryResolution?.location;
  const audioLocations = useMemo(() => getProjectLocations(primaryLocation, locations), [primaryLocation, locations]);
  const canScan = isReady && !isResolvingPrimary && audioLocations.length > 0;
  const {
    data,
    isLoading: isScanning,
    error,
    revalidate,
  } = usePromise(scanAllLocationsAudio, [audioLocations, PRIMARY_LOCATION_ID], { execute: canScan });

  const formats = useMemo(
    () => [...new Set(data?.flatMap(({ files }) => files.map(({ extension }) => extension)))].sort(),
    [data],
  );
  const activeFilter =
    audioLocations.some(({ id }) => filter === `location:${id}`) ||
    formats.some((format) => filter === `format:${format}`)
      ? filter
      : ALL_LOCATIONS;
  const sections = useMemo(
    () =>
      (data ?? [])
        .filter(({ location }) => !activeFilter.startsWith("location:") || activeFilter === `location:${location.id}`)
        .map((scan) => {
          const files = scan.files
            .filter(({ extension }) => !activeFilter.startsWith("format:") || activeFilter === `format:${extension}`)
            .map((file) => ({
              ...file,
              files: [],
              extraTerms: file.projectName ? [file.projectName, file.extension.slice(1)] : [file.extension.slice(1)],
            }));
          return { ...scan, visibleFiles: filterAndSortProjects(files, searchText, sortOrder) };
        }),
    [data, activeFilter, searchText, sortOrder],
  );
  const visibleFiles = sections.flatMap((section) => section.visibleFiles);
  const unavailable = sections.flatMap(({ location, health }) =>
    health.status === "available"
      ? []
      : [{ id: `unavailable:${location.id}`, name: location.name, reason: health.message }],
  );
  const selectedWarning = unavailable.find(({ id }) => id === selectedItemId);
  const selectedFile = selectedWarning
    ? undefined
    : (visibleFiles.find(({ id }) => id === selectedItemId) ?? visibleFiles[0]);

  const isLoading = isLoadingLocations || isResolvingPrimary || isScanning;
  const scanError = loadError ?? error;
  const unavailableDescription = unavailable.map(({ name, reason }) => `${name}: ${reason}`).join("\n");
  const truncatedDescription = sections
    .filter(({ truncated }) => truncated)
    .map(({ location }) => `${location.name}: ${AUDIO_SCAN_CAP}+ files. The scan reached its limit.`)
    .join("\n");
  let emptyTitle = "No audio files found";
  let emptyDescription = "No supported audio files were found in the available folders.";
  if (scanError) {
    emptyTitle = loadError ? "Could not load locations" : "Could not scan audio files";
    emptyDescription = scanError.message;
  } else if (audioLocations.length === 0) {
    emptyTitle = "FL Studio Projects folder not found";
    emptyDescription =
      primaryResolution?.missingMessage ??
      "Set your FL Studio Projects folder in Extension Preferences or add a location.";
  } else if (sections.length > 0 && sections.length === unavailable.length) {
    emptyTitle = "No locations available";
    emptyDescription = unavailableDescription;
  } else {
    if (data?.some(({ files }) => files.length > 0)) {
      emptyTitle = "No matching audio files";
      emptyDescription = "Try a different search or filter.";
    }
    emptyDescription = [emptyDescription, unavailableDescription, truncatedDescription].filter(Boolean).join("\n");
  }

  const handleRefreshAll = async () => {
    await Promise.all([reload(), revalidatePrimary(), canScan ? revalidate() : undefined]);
  };

  const refresh = (
    <Action
      title="Refresh Audio"
      icon={Icon.ArrowClockwise}
      shortcut={Keyboard.Shortcut.Common.Refresh}
      onAction={handleRefreshAll}
    />
  );
  const manageLocations = (
    <Action.Push
      title="Manage Locations"
      icon={Icon.Folder}
      target={<ManageLocations onLocationsChanged={handleRefreshAll} />}
    />
  );
  const preferences = (
    <Action title="Open Extension Preferences" icon={Icon.Gear} onAction={openExtensionPreferences} />
  );

  return (
    <List
      isLoading={isLoading}
      searchBarPlaceholder="Search audio files"
      searchText={searchText}
      filtering={false}
      onSearchTextChange={setSearchText}
      isShowingDetail={isShowingDetail}
      selectedItemId={selectedWarning?.id ?? selectedFile?.id}
      onSelectionChange={setSelectedItemId}
      searchBarAccessory={
        <List.Dropdown tooltip="Filter Audio Files" value={activeFilter} onChange={setFilter}>
          <List.Dropdown.Section title="Locations">
            <List.Dropdown.Item title="All Locations" value={ALL_LOCATIONS} />
            {audioLocations.map(({ id, name }) => (
              <List.Dropdown.Item key={id} title={name} value={`location:${id}`} />
            ))}
          </List.Dropdown.Section>
          {formats.length > 0 && (
            <List.Dropdown.Section title="Formats">
              {formats.map((extension) => (
                <List.Dropdown.Item
                  key={extension}
                  title={extension.slice(1).toUpperCase()}
                  value={`format:${extension}`}
                />
              ))}
            </List.Dropdown.Section>
          )}
        </List.Dropdown>
      }
    >
      {!isLoading && (scanError || visibleFiles.length === 0) && (
        <List.EmptyView
          icon={scanError || unavailable.length > 0 || audioLocations.length === 0 ? Icon.Warning : Icon.Music}
          title={emptyTitle}
          description={emptyDescription}
          actions={
            <ActionPanel>
              {audioLocations.length === 0 ? preferences : refresh}
              {manageLocations}
              {audioLocations.length === 0 ? refresh : preferences}
            </ActionPanel>
          }
        />
      )}
      {!scanError &&
        visibleFiles.length > 0 &&
        sections.map(({ location, health, visibleFiles: files, truncated }) => {
          const visibleCount = `${files.length} ${files.length === 1 ? "file" : "files"}`;
          const capLabel = `${AUDIO_SCAN_CAP}+ files`;
          const subtitle = truncated
            ? files.length === AUDIO_SCAN_CAP
              ? capLabel
              : `${visibleCount} shown · ${capLabel}`
            : visibleCount;
          return (
            <List.Section key={location.id} title={location.name} subtitle={subtitle}>
              {health.status !== "available" && (
                <List.Item
                  id={`unavailable:${location.id}`}
                  title="Location unavailable"
                  subtitle={health.message}
                  icon={Icon.Warning}
                  actions={
                    <ActionPanel>
                      {refresh}
                      {manageLocations}
                      {preferences}
                    </ActionPanel>
                  }
                />
              )}
              {files.map((file) => {
                const { projectFolder } = file;
                return (
                  <List.Item
                    key={file.id}
                    id={file.id}
                    title={file.name}
                    subtitle={file.projectName}
                    icon={{ fileIcon: file.path }}
                    accessories={isShowingDetail ? [] : [{ date: new Date(file.modifiedAt) }]}
                    detail={
                      isShowingDetail && file.id === selectedFile?.id ? (
                        <AudioDetail key={JSON.stringify([file.path, file.modifiedAt, file.size])} file={file} />
                      ) : undefined
                    }
                    actions={
                      <ActionPanel>
                        <ActionPanel.Section>
                          {canPreview(file.extension, process.platform) && (
                            <Action
                              title="Play Preview"
                              icon={Icon.Play}
                              onAction={() =>
                                runFileAction(
                                  () => playAudioPreview(file.path),
                                  "Could not play preview",
                                  `Playing ${file.name}`,
                                )
                              }
                            />
                          )}
                          <Action.Open title="Open in Default App" target={file.path} />
                          {CAN_STOP_PREVIEW && (
                            <Action
                              title="Stop Preview"
                              icon={Icon.Stop}
                              shortcut={{ modifiers: [SHORTCUT_MODIFIER], key: "." }}
                              onAction={() =>
                                runFileAction(stopAudioPreview, "Could not stop preview", "Stopped preview")
                              }
                            />
                          )}
                          <Action
                            title={isShowingDetail ? "Hide Details" : "Show Details"}
                            icon={Icon.Sidebar}
                            shortcut={{ modifiers: [SHORTCUT_MODIFIER], key: "d" }}
                            onAction={() => setIsShowingDetail((showing) => !showing)}
                          />
                        </ActionPanel.Section>
                        <ActionPanel.Section title="File">
                          <Action.ShowInFinder
                            path={file.path}
                            title={IS_WINDOWS ? "Show in Explorer" : "Show in Finder"}
                          />
                          <Action
                            title="Copy File"
                            icon={Icon.Clipboard}
                            onAction={() =>
                              runFileAction(
                                () => Clipboard.copy({ file: file.path }),
                                "Could not copy file",
                                "Copied file",
                              )
                            }
                          />
                          <Action.CopyToClipboard title="Copy Path" content={file.path} />
                          {projectFolder && (
                            <Action
                              title="Open Project"
                              icon="fl-studio.png"
                              onAction={() =>
                                runFileAction(() => openNewestProject(projectFolder), "Could not open project")
                              }
                            />
                          )}
                        </ActionPanel.Section>
                        <ActionPanel.Section title="View & Locations">
                          <ActionPanel.Submenu title="Sort by" icon={Icon.ArrowUp}>
                            {SORT_ORDERS.map((order) => (
                              <Action
                                key={order}
                                title={SORT_LABELS[order]}
                                icon={order === sortOrder ? Icon.Check : undefined}
                                onAction={() => setSortOrder(order)}
                              />
                            ))}
                          </ActionPanel.Submenu>
                          {manageLocations}
                          {refresh}
                          {preferences}
                        </ActionPanel.Section>
                      </ActionPanel>
                    }
                  />
                );
              })}
            </List.Section>
          );
        })}
    </List>
  );
}
