import {
  Action,
  ActionPanel,
  Alert,
  confirmAlert,
  Detail,
  Icon,
  Keyboard,
  List,
  openExtensionPreferences,
  showToast,
  Toast,
} from "@raycast/api";
import { LocationForm } from "./components/location-form.js";
import { useLocations } from "./hooks/use-locations.js";
import { errorMessage, getProjectsLocation } from "./utils.js";

export default function Command() {
  const { locations, isReady, loadError, addLocation, updateLocation, removeLocation } = useLocations();
  const projectsLocation = getProjectsLocation();
  const allLocations = [projectsLocation, ...locations];

  if (loadError) {
    return <Detail markdown={`# Could not load locations \n\n${loadError.message}`} />;
  }

  if (!isReady) {
    return <List isLoading />;
  }

  return (
    <List isShowingDetail>
      <List.Item
        key={projectsLocation.id}
        id={projectsLocation.id}
        icon="fl-studio.png"
        title={projectsLocation.name}
        keywords={[projectsLocation.path]}
        actions={
          <ActionPanel>
            <Action title="Open Extension Preferences" icon={Icon.Gear} onAction={openExtensionPreferences} />
            <Action.Push
              title="Add Location"
              icon={Icon.Plus}
              target={<LocationForm locations={allLocations} onSave={addLocation} />}
              shortcut={Keyboard.Shortcut.Common.New}
            />
          </ActionPanel>
        }
        detail={
          <List.Item.Detail
            metadata={
              <List.Item.Detail.Metadata>
                <List.Item.Detail.Metadata.Label title="Path" text={projectsLocation.path} />
                <List.Item.Detail.Metadata.Separator />
                <List.Item.Detail.Metadata.Label title="Number of projects" text="Not scanned" />
                <List.Item.Detail.Metadata.Label title="Number of audio files" text="Not scanned" />
              </List.Item.Detail.Metadata>
            }
          />
        }
      />
      {locations.map((location) => (
        <List.Item
          key={location.id}
          id={location.id}
          icon={{ fileIcon: location.path }}
          title={location.name}
          keywords={[location.path]}
          actions={
            <ActionPanel>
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
              <Action.Push
                title="Add Location"
                icon={Icon.Plus}
                shortcut={Keyboard.Shortcut.Common.New}
                target={<LocationForm locations={allLocations} onSave={addLocation} />}
              />
              <Action
                title="Remove Location"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                shortcut={Keyboard.Shortcut.Common.Remove}
                onAction={async () => {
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
                    await showToast({
                      style: Toast.Style.Success,
                      title: "Location removed",
                    });
                  } catch (error) {
                    await showToast({
                      style: Toast.Style.Failure,
                      title: "Could not remove location",
                      message: errorMessage(error),
                    });
                  }
                }}
              />
            </ActionPanel>
          }
          detail={
            <List.Item.Detail
              metadata={
                <List.Item.Detail.Metadata>
                  <List.Item.Detail.Metadata.Label title="Path" text={location.path} />
                  <List.Item.Detail.Metadata.Separator />
                  <List.Item.Detail.Metadata.Label title="Number of projects" text="Not scanned" />
                  <List.Item.Detail.Metadata.Label title="Number of audio files" text="Not scanned" />
                </List.Item.Detail.Metadata>
              }
            />
          }
        />
      ))}
    </List>
  );
}
