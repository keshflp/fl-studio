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
} from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { LocationForm } from "./components/location-form.js";
import { useLocations } from "./hooks/use-locations.js";
import { isForeignPath } from "./lib/backup-bundle.js";
import { PRIMARY_IGNORED_FOLDERS, scanLocationSummary } from "./lib/fs-scan.js";
import { getLocationIconLabel, resolveLocationIcon } from "./lib/location-icons.js";
import type { PathHealth } from "./lib/paths.js";
import { DEFAULT_PROJECT_SCAN_DEPTH } from "./lib/project-scanner.js";
import type { Location } from "./models/location.js";
import { errorMessage, getProjectsLocation } from "./utils.js";

const STATUS_LABELS = {
  available: "Available",
  missing: "Missing",
  "not-directory": "Not a folder",
  inaccessible: "Inaccessible",
} satisfies Record<PathHealth["status"], string>;

type LocationListItemProps = Pick<
  ReturnType<typeof useLocations>,
  "addLocation" | "updateLocation" | "removeLocation"
> & {
  location: Location;
  allLocations: Location[];
  isPrimary: boolean;
};

export default function Command() {
  const { locations, isReady, loadError, reload, addLocation, updateLocation, removeLocation } = useLocations();

  if (loadError) {
    return (
      <Detail
        markdown={`# Could not load locations\n\n${loadError.message}`}
        actions={
          <ActionPanel>
            <Action title="Try Again" icon={Icon.ArrowClockwise} onAction={reload} />
          </ActionPanel>
        }
      />
    );
  }

  if (!isReady) {
    return <List isLoading />;
  }

  const projectsLocation = getProjectsLocation();
  const allLocations = [projectsLocation, ...locations];

  return (
    <List isShowingDetail>
      {allLocations.map((location) => (
        <LocationListItem
          key={`${location.id}:${location.path}`}
          location={location}
          allLocations={allLocations}
          isPrimary={location === projectsLocation}
          addLocation={addLocation}
          updateLocation={updateLocation}
          removeLocation={removeLocation}
        />
      ))}
    </List>
  );
}

function LocationListItem({
  location,
  allLocations,
  isPrimary,
  addLocation,
  updateLocation,
  removeLocation,
}: LocationListItemProps) {
  const isForeign = !isPrimary && isForeignPath(location.path, process.platform);
  const { data, isLoading, error, revalidate } = usePromise(
    scanLocationSummary,
    [location.path, isPrimary ? PRIMARY_IGNORED_FOLDERS : undefined, DEFAULT_PROJECT_SCAN_DEPTH],
    { execute: !isForeign },
  );
  const summary = isForeign || isLoading || error ? undefined : data;
  const health = summary?.health;
  const unavailableReason = isForeign
    ? "Saved on another computer. Edit the path to reconnect."
    : isLoading || health?.status === "available"
      ? undefined
      : (health?.message ?? error?.message ?? "Could not scan this folder.");
  const status = isForeign
    ? "Unavailable"
    : isLoading
      ? "Scanning..."
      : health
        ? STATUS_LABELS[health.status]
        : "Inaccessible";
  const projectCount = isLoading ? "Scanning..." : (summary?.projectCount?.toString() ?? "Unavailable");
  const audioCount = isLoading
    ? "Scanning..."
    : summary?.audioTruncated
      ? `${summary.audioCount}+`
      : (summary?.audioCount?.toString() ?? "Unavailable");

  async function confirmRemoval() {
    const confirmed = await confirmAlert({
      title: `Remove ${location.name}`,
      message: "This removes the saved location. Its folder and files stay on disk.",
      primaryAction: {
        title: "Remove Location",
        style: Alert.ActionStyle.Destructive,
      },
    });
    if (!confirmed) return;

    try {
      await removeLocation(location.id);
      await showToast({ style: Toast.Style.Success, title: "Location removed" });
    } catch (error) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Could not remove location",
        message: errorMessage(error),
      });
    }
  }

  return (
    <List.Item
      id={location.id}
      icon={resolveLocationIcon(location, health?.status === "available")}
      title={location.name}
      keywords={[location.path]}
      accessories={
        unavailableReason
          ? [{ icon: { source: Icon.Warning, tintColor: Color.Yellow }, tooltip: unavailableReason }]
          : []
      }
      actions={
        <ActionPanel>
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
          <Action.ShowInFinder
            path={location.path}
            title={process.platform === "win32" ? "Show in Explorer" : "Show in Finder"}
          />
          <Action.Open title="Open Folder" target={location.path} />
          <Action.CopyToClipboard title="Copy Path" content={location.path} />
          {!isForeign && <Action title="Refresh Counts" icon={Icon.ArrowClockwise} onAction={revalidate} />}
          <Action.Push
            title="Add Location"
            icon={Icon.Plus}
            shortcut={Keyboard.Shortcut.Common.New}
            target={<LocationForm locations={allLocations} onSave={addLocation} />}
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
        </ActionPanel>
      }
      detail={
        <List.Item.Detail
          metadata={
            <List.Item.Detail.Metadata>
              <List.Item.Detail.Metadata.Label title="Status" text={status} />
              {unavailableReason && <List.Item.Detail.Metadata.Label title="Reason" text={unavailableReason} />}
              <List.Item.Detail.Metadata.Label title="Path" text={location.path} />
              <List.Item.Detail.Metadata.Label title="Icon" text={getLocationIconLabel(location.icon)} />
              <List.Item.Detail.Metadata.Separator />
              <List.Item.Detail.Metadata.Label title="Number of projects" text={projectCount} />
              <List.Item.Detail.Metadata.Label title="Number of audio files" text={audioCount} />
            </List.Item.Detail.Metadata>
          }
        />
      }
    />
  );
}
