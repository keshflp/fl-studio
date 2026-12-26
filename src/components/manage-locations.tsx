import {
  Action,
  ActionPanel,
  Alert,
  Color,
  confirmAlert,
  Detail,
  Icon,
  Keyboard,
  List,
  openExtensionPreferences,
  showToast,
  Toast,
  trash,
} from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";
import { useState } from "react";
import { LocationForm } from "./location-form.js";
import { useLocations } from "../hooks/use-locations.js";
import type { PrimaryProjectsSource } from "../lib/fl-studio-paths.js";
import { scanLocationSummary } from "../lib/fs-scan.js";
import { getPathHealth, pathsEqual, type PathHealth } from "../lib/paths.js";
import { moveLocationProjects } from "../lib/project-mover.js";
import { moveProjectRecords, removeProjectRecordsForLocation } from "../lib/project-records.js";
import { DEFAULT_PROJECT_SCAN_DEPTH } from "../lib/project-scanner.js";
import type { Location } from "../models/location.js";
import { loadProjectRecords, saveProjectRecords } from "../repositories/project-records.js";
import { displayPath, locationIcon, PRIMARY_LOCATION_ID, resolvePrimaryLocation, shouldScanRenders } from "../utils.js";

const STATUS_LABELS = {
  available: "Available",
  missing: "Missing",
  "not-directory": "Not a folder",
  inaccessible: "Inaccessible",
} satisfies Record<PathHealth["status"], string>;

const SOURCE_LABELS = {
  preference: "Extension Preferences",
  "fl-studio-config": "Auto-detected from FL Studio",
  "default-path": "Default FL Studio folder",
} satisfies Record<PrimaryProjectsSource, string>;

const IS_WINDOWS = process.platform === "win32";

// Tag each scan with its selection and invalidation inputs so stale results never feed the UI or move count.
function scanLocationSummaryForItem(
  locationId: string,
  directory: string,
  isPrimary: boolean,
  scanRenders: boolean,
  refreshNonce: number,
) {
  return scanLocationSummary(directory, { isPrimary, maxDepth: DEFAULT_PROJECT_SCAN_DEPTH, scanRenders }).then(
    (summary) => ({ locationId, directory, isPrimary, scanRenders, refreshNonce, summary }),
  );
}

type ManageLocationsProps = {
  onLocationsChanged?: () => Promise<void> | void;
};

type LocationListItemProps = {
  location: Location;
  allLocations: Location[];
  isPrimary: boolean;
  isSelected: boolean;
  primarySource?: PrimaryProjectsSource;
  summary?: Awaited<ReturnType<typeof scanLocationSummary>>;
  isLoading: boolean;
  error?: Error;
  onRefresh: () => void;
  addLocation: ReturnType<typeof useLocations>["addLocation"];
  updateLocation: ReturnType<typeof useLocations>["updateLocation"];
  removeLocation: (id: string) => Promise<boolean>;
  onMoveProjects: (source: Location, destination: Location, projectCount: number) => Promise<void>;
};

export function ManageLocations({ onLocationsChanged }: ManageLocationsProps) {
  const { locations, isReady, loadError, reload, addLocation, updateLocation, removeLocation } = useLocations();
  const {
    data: primaryResolution,
    isLoading: isResolvingPrimary,
    revalidate: revalidatePrimary,
  } = usePromise(resolvePrimaryLocation);
  const [refreshNonce, setRefreshNonce] = useState(0);
  // Raycast sends null when filtering hides every row. Only the initial selection is undefined.
  const [selectedItemId, setSelectedItemId] = useState<string | null>();
  const primaryLocation = primaryResolution?.location;
  const allLocations = primaryLocation ? [primaryLocation, ...locations] : locations;
  const firstItemId = primaryLocation ? primaryLocation.id : "missing-primary";
  const selectedLocation =
    selectedItemId === null ? undefined : (allLocations.find(({ id }) => id === selectedItemId) ?? primaryLocation);
  const activeSelectedItemId = selectedItemId === null ? undefined : (selectedLocation?.id ?? firstItemId);
  const selectedIsPrimary = selectedLocation !== undefined && selectedLocation === primaryLocation;
  const scanRenders = shouldScanRenders();
  const {
    data: selectedScan,
    isLoading: isScanningSelected,
    error: selectedScanError,
    revalidate: revalidateSelected,
  } = usePromise(
    scanLocationSummaryForItem,
    [activeSelectedItemId ?? "", selectedLocation?.path ?? "", selectedIsPrimary, scanRenders, refreshNonce],
    { execute: isReady && !isResolvingPrimary && selectedLocation !== undefined },
  );
  const selectedSummary =
    selectedLocation &&
    !isScanningSelected &&
    !selectedScanError &&
    selectedScan &&
    selectedScan.locationId === selectedLocation.id &&
    selectedScan.directory === selectedLocation.path &&
    selectedScan.isPrimary === selectedIsPrimary &&
    selectedScan.scanRenders === scanRenders &&
    selectedScan.refreshNonce === refreshNonce
      ? selectedScan.summary
      : undefined;
  const isSelectedScanPending =
    selectedLocation !== undefined &&
    (isScanningSelected || (selectedScanError === undefined && selectedSummary === undefined));

  const handleAddLocation: typeof addLocation = async (values) => {
    await addLocation(values);
    await onLocationsChanged?.();
  };

  const handleUpdateLocation: typeof updateLocation = async (id, values) => {
    await updateLocation(id, values);
    await onLocationsChanged?.();
  };

  const handleRemoveLocation = async (id: string): Promise<boolean> => {
    await removeLocation(id);
    let cleanedRecords = true;
    try {
      const records = await loadProjectRecords();
      const pruned = removeProjectRecordsForLocation(records, id);
      if (pruned.length !== records.length) {
        await saveProjectRecords(pruned);
      }
    } catch (error) {
      cleanedRecords = false;
      await showFailureToast(error, { title: "Removed location, but could not clear its saved details" });
    }
    await onLocationsChanged?.();
    return cleanedRecords;
  };

  async function handleMoveProjects(source: Location, destination: Location, projectCount: number) {
    const confirmed = await confirmAlert({
      title: `Move ${projectCount} ${projectCount === 1 ? "Project" : "Projects"}?`,
      message: `Move discovered projects from ${source.name} to ${destination.name}? Files will move on disk, and saved pins, favorites, and tags will stay attached.`,
      primaryAction: { title: "Move Projects" },
    });
    if (!confirmed) return;

    const toast = await showToast({ style: Toast.Style.Animated, title: `Moving projects to ${destination.name}...` });
    let outcome;
    try {
      outcome = await moveLocationProjects(source, destination, {
        primaryLocationId: PRIMARY_LOCATION_ID,
        maxDepth: DEFAULT_PROJECT_SCAN_DEPTH,
        deps: { trash },
      });
    } catch (error) {
      await showFailureToast(error, { title: "Could not move projects" });
      return;
    }

    let recordUpdateFailed = false;
    if (outcome.moved.length > 0) {
      try {
        const records = await loadProjectRecords();
        const updated = moveProjectRecords(
          records,
          outcome.moved.map(({ result }) => result.recordMove),
        );
        await saveProjectRecords(updated);
      } catch (error) {
        recordUpdateFailed = true;
        await showFailureToast(error, { title: "Moved projects, but could not update saved details" });
      }
      setRefreshNonce((count) => count + 1);
      await onLocationsChanged?.();
    }

    if (outcome.failed.length > 0) {
      const firstError = outcome.failed[0]?.error;
      await showFailureToast(firstError, {
        title:
          outcome.moved.length > 0
            ? `Moved ${outcome.moved.length} of ${outcome.moved.length + outcome.failed.length} projects`
            : "Could not move projects",
      });
      return;
    }

    if (!recordUpdateFailed) {
      toast.style = Toast.Style.Success;
      toast.title =
        outcome.moved.length === 0
          ? "No projects to move"
          : `Moved ${outcome.moved.length} ${outcome.moved.length === 1 ? "project" : "projects"} to ${destination.name}`;
    }
  }

  if (loadError) {
    return (
      <Detail
        navigationTitle="Manage Locations"
        markdown={`# Could not load locations\n\n${loadError.message}`}
        actions={
          <ActionPanel>
            <Action title="Try Again" icon={Icon.ArrowClockwise} onAction={reload} />
          </ActionPanel>
        }
      />
    );
  }

  if (!isReady || isResolvingPrimary) {
    return <List navigationTitle="Manage Locations" searchBarPlaceholder="Search locations" isLoading />;
  }

  return (
    <List
      navigationTitle="Manage Locations"
      searchBarPlaceholder="Search locations"
      isShowingDetail
      selectedItemId={activeSelectedItemId}
      onSelectionChange={setSelectedItemId}
    >
      {!primaryLocation && (
        <List.Item
          id="missing-primary"
          icon={{ source: Icon.Warning, tintColor: Color.Yellow }}
          title="FL Studio Projects"
          subtitle="Not found automatically"
          actions={
            <ActionPanel>
              <Action title="Open Extension Preferences" icon={Icon.Gear} onAction={openExtensionPreferences} />
              <Action.Push
                title="Add Location"
                icon={Icon.Plus}
                shortcut={Keyboard.Shortcut.Common.New}
                target={<LocationForm locations={allLocations} onSave={handleAddLocation} />}
              />
              <Action title="Retry Auto-Detection" icon={Icon.ArrowClockwise} onAction={revalidatePrimary} />
            </ActionPanel>
          }
          detail={
            <List.Item.Detail
              metadata={
                <List.Item.Detail.Metadata>
                  <List.Item.Detail.Metadata.Label title="Status" text="Not found" />
                  <List.Item.Detail.Metadata.Label
                    title="Next Step"
                    text={
                      primaryResolution?.missingMessage ??
                      "Set your FL Studio Projects folder in Extension Preferences."
                    }
                  />
                </List.Item.Detail.Metadata>
              }
            />
          }
        />
      )}
      {allLocations.map((location) => {
        const isPrimary = location === primaryLocation;
        const isSelected = location.id === activeSelectedItemId;
        return (
          <LocationListItem
            key={`${location.id}:${location.path}`}
            location={location}
            allLocations={allLocations}
            isPrimary={isPrimary}
            isSelected={isSelected}
            primarySource={isPrimary ? primaryResolution?.source : undefined}
            summary={isSelected ? selectedSummary : undefined}
            isLoading={isSelected && isSelectedScanPending}
            error={isSelected ? selectedScanError : undefined}
            onRefresh={revalidateSelected}
            addLocation={handleAddLocation}
            updateLocation={handleUpdateLocation}
            removeLocation={handleRemoveLocation}
            onMoveProjects={handleMoveProjects}
          />
        );
      })}
    </List>
  );
}

function LocationListItem({
  location,
  allLocations,
  isPrimary,
  isSelected,
  primarySource,
  summary,
  isLoading,
  error,
  onRefresh,
  addLocation,
  updateLocation,
  removeLocation,
  onMoveProjects,
}: LocationListItemProps) {
  // Unselected rows keep their warning accessory from a cheap stat/access check instead of a full scan.
  const { data: pathHealth } = usePromise(getPathHealth, [location.path], { execute: !isSelected });
  const moveTargets = allLocations.filter(
    (candidate) => candidate.id !== location.id && !pathsEqual(candidate.path, location.path),
  );
  const movableProjectCount = summary?.projectCount ?? 0;
  const health = isSelected ? summary?.health : pathHealth;
  const unavailableReason = isSelected
    ? isLoading || health?.status === "available"
      ? undefined
      : (health?.message ?? error?.message ?? "Could not scan this folder.")
    : pathHealth && pathHealth.status !== "available"
      ? pathHealth.message
      : undefined;
  const status = isLoading ? "Scanning..." : health ? STATUS_LABELS[health.status] : "Inaccessible";
  const projectCount = isLoading ? "Scanning..." : (summary?.projectCount?.toString() ?? "Unavailable");
  const audioCount = isLoading
    ? "Scanning..."
    : summary?.audioTruncated
      ? `${summary.audioCount}+`
      : (summary?.audioCount?.toString() ?? "Unavailable");

  async function confirmRemoval() {
    const confirmed = await confirmAlert({
      title: `Remove ${location.name}`,
      message:
        "This removes the saved location and its saved pins, favorites, and tags. Its folder and files stay on disk.",
      primaryAction: {
        title: "Remove Location",
        style: Alert.ActionStyle.Destructive,
      },
    });
    if (!confirmed) return;

    try {
      const cleanedRecords = await removeLocation(location.id);
      if (cleanedRecords) {
        await showToast({ style: Toast.Style.Success, title: "Location removed" });
      }
    } catch (error) {
      await showFailureToast(error, { title: "Could not remove location" });
    }
  }

  return (
    <List.Item
      id={location.id}
      icon={locationIcon(location.id)}
      title={location.name}
      keywords={[location.path]}
      accessories={
        unavailableReason
          ? [{ icon: { source: Icon.Warning, tintColor: Color.Yellow }, tooltip: unavailableReason }]
          : []
      }
      actions={
        <ActionPanel>
          <ActionPanel.Section>
            {isPrimary ? (
              <Action title="Open Extension Preferences" icon={Icon.Gear} onAction={openExtensionPreferences} />
            ) : (
              <Action.Push
                title="Edit Location"
                icon={Icon.Pencil}
                shortcut={Keyboard.Shortcut.Common.Edit}
                target={
                  <LocationForm
                    location={location}
                    locations={allLocations}
                    onSave={(values) => updateLocation(location.id, values)}
                  />
                }
              />
            )}
            <Action.Push
              title="Add Location"
              icon={Icon.Plus}
              shortcut={Keyboard.Shortcut.Common.New}
              target={<LocationForm locations={allLocations} onSave={addLocation} />}
            />
          </ActionPanel.Section>
          <ActionPanel.Section title="File">
            <Action.Open
              title={IS_WINDOWS ? "Open in Explorer" : "Open in Finder"}
              target={location.path}
              shortcut={Keyboard.Shortcut.Common.Open}
            />
            <Action.ShowInFinder path={location.path} title={IS_WINDOWS ? "Show in Explorer" : "Show in Finder"} />
            <Action.CopyToClipboard
              title="Copy Path"
              content={location.path}
              shortcut={Keyboard.Shortcut.Common.CopyPath}
            />
            {summary?.health.status === "available" && movableProjectCount > 0 && moveTargets.length > 0 && (
              <ActionPanel.Submenu title="Move Projects to Location" icon={Icon.ArrowRight}>
                {moveTargets.map((target) => (
                  <Action
                    key={target.id}
                    title={target.name}
                    icon={locationIcon(target.id) ?? Icon.Folder}
                    onAction={() => onMoveProjects(location, target, movableProjectCount)}
                  />
                ))}
              </ActionPanel.Submenu>
            )}
          </ActionPanel.Section>
          <ActionPanel.Section>
            <Action
              title="Refresh Counts"
              icon={Icon.ArrowClockwise}
              shortcut={Keyboard.Shortcut.Common.Refresh}
              onAction={onRefresh}
            />
            {!isPrimary && (
              <Action
                title="Remove Location"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                shortcut={Keyboard.Shortcut.Common.Remove}
                onAction={confirmRemoval}
              />
            )}
          </ActionPanel.Section>
        </ActionPanel>
      }
      detail={
        <List.Item.Detail
          metadata={
            <List.Item.Detail.Metadata>
              <List.Item.Detail.Metadata.Label title="Status" text={status} />
              {primarySource && <List.Item.Detail.Metadata.Label title="Source" text={SOURCE_LABELS[primarySource]} />}
              {unavailableReason && <List.Item.Detail.Metadata.Label title="Reason" text={unavailableReason} />}
              <List.Item.Detail.Metadata.Label title="Path" text={displayPath(location.path)} />
              <List.Item.Detail.Metadata.Separator />
              <List.Item.Detail.Metadata.Label title="Projects" text={projectCount} />
              <List.Item.Detail.Metadata.Label title="Audio Files" text={audioCount} />
            </List.Item.Detail.Metadata>
          }
        />
      }
    />
  );
}
