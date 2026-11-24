import { ActionPanel, Action, List, Detail } from "@raycast/api";
import { useLocations } from "./hooks/use-locations.js";
import { getProjectsLocation, listAudioFiles } from "./utils.js";
import { relative } from "node:path";
import { Location } from "./models/location.js";
import { usePromise } from "@raycast/utils";

export default function Command() {
  const { locations, isReady, loadError } = useLocations()

  if (loadError) {
    return <Detail markdown={`# Could not load locations\n\n${loadError.message}`} />
  }

  if (!isReady) {
    return <List isLoading />
  }

  const projectsLocation = getProjectsLocation()
  const audioLocations = [
    projectsLocation,
    ...locations.filter(
      (location) => relative(projectsLocation.path, location.path) !== ""
    )
  ]

  return (
    <List searchBarPlaceholder="Search audio files">
      {audioLocations.map((location) => (
        <LocationAudio key={location.id} location={location} />
      ))}
    </List>
  );
}

function LocationAudio({ location }: { location: Location }) {
  const { data: files = [], isLoading, error } = usePromise(
    listAudioFiles,
    [location.path]
  )

  const sortedFiles = files.toSorted(
    (a, b) => a.name.localeCompare(b.name)
  )

  return (
    <List.Section
      title={location.name}
      subtitle={!isLoading && !error ? `${files.length}` : undefined}>
      {isLoading && <List.Item title="Scanning..." />}

      {!isLoading && error && (
        <List.Item
          title="Could not scan location"
          subtitle={error.message}
        />
      )}

      {!isLoading && !error && files.length === 0 && (
        <List.Item title="No audio files directly in this folder" />
      )}

      {!isLoading && !error && sortedFiles.map((file) => (
        <List.Item
          key={file.path}
          id={`${location.id}:${file.path}`}
          title={file.name}
          icon={{ fileIcon: file.path }}
          actions={
            <ActionPanel>
              <Action.Open title="Open Audio File" target={file.path} />
              <Action.CopyToClipboard title="Copy File Path" content={file.path} />
            </ActionPanel>
          }
        />
      ))}
    </List.Section>
  )
}
