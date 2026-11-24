import { Action, ActionPanel, Alert, Form, Icon, Toast, confirmAlert, showToast } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { useRef, useState } from "react";
import { getBackupsDirectory } from "./backup.js";
import { foreignLocationCount, type RestoreMode } from "./lib/backup-bundle.js";
import { latestBackupPath, readBackupBundle } from "./lib/backup-io.js";
import { restoreExtensionData } from "./repositories/extension-data.js";
import { errorMessage, revealFileAction } from "./utils.js";

const TITLE = "Restore Extension Data";

export default function Command() {
  const { data, error, isLoading } = usePromise(latestBackupPath, [getBackupsDirectory()], { onError: () => {} });
  if (isLoading) return <Form navigationTitle={TITLE} isLoading />;
  return <RestoreForm defaultPath={data} defaultPathError={error} />;
}

async function previewBackup(path: string) {
  return { path, bundle: await readBackupBundle(path) };
}

function RestoreForm({ defaultPath, defaultPathError }: { defaultPath?: string; defaultPathError?: Error }) {
  const [files, setFiles] = useState(defaultPath ? [defaultPath] : []);
  const [mode, setMode] = useState<RestoreMode>("merge");
  const [isRestoring, setIsRestoring] = useState(false);
  const restoring = useRef(false);
  const [path = ""] = files;
  const { data, error, isLoading, revalidate } = usePromise(previewBackup, [path], {
    execute: path !== "",
    onError: () => {},
  });
  const bundle = path && !isLoading && !error && data?.path === path ? data.bundle : undefined;
  const foreignCount = bundle ? foreignLocationCount(bundle.locations, process.platform) : 0;
  const foreignLocationWarning =
    foreignCount > 0
      ? `\n\n${foreignCount} ${foreignCount === 1 ? "location was" : "locations were"} saved on another OS. After restoring, edit ${foreignCount === 1 ? "its path" : "their paths"} in Manage Locations to reconnect tags and notes.`
      : "";

  async function submit() {
    if (!bundle || restoring.current) return;
    restoring.current = true;
    setIsRestoring(true);
    try {
      const replace = mode === "replace";
      const confirmed = await confirmAlert({
        title: replace ? "Replace saved extension data?" : "Merge backup into saved extension data?",
        message: replace
          ? "This replaces all saved locations, collaborators, and project records. A safety backup is saved first."
          : "Records in the backup take priority when IDs match. A safety backup is saved first.",
        primaryAction: {
          title: replace ? "Replace Data" : "Merge Data",
          style: replace ? Alert.ActionStyle.Destructive : undefined,
        },
      });
      if (!confirmed) return;

      const { skippedLocations, safetyPath } = await restoreExtensionData(bundle, mode);
      await showToast({
        style: Toast.Style.Success,
        title: "Extension data restored",
        message: skippedLocations
          ? `${skippedLocations} ${skippedLocations === 1 ? "location skipped" : "locations skipped"} because the path is already registered.`
          : undefined,
        primaryAction: revealFileAction(safetyPath),
      });
    } catch (failure) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Could not restore extension data",
        message: errorMessage(failure),
      });
    } finally {
      restoring.current = false;
      setIsRestoring(false);
    }
  }

  return (
    <Form
      navigationTitle={TITLE}
      isLoading={isLoading || isRestoring}
      actions={
        path && !isRestoring ? (
          <ActionPanel>
            {bundle && <Action.SubmitForm title="Restore Data" icon={Icon.Download} onSubmit={submit} />}
            <Action title="Refresh Preview" icon={Icon.ArrowClockwise} onAction={revalidate} />
          </ActionPanel>
        ) : undefined
      }
    >
      <Form.FilePicker
        id="backup"
        title="Backup File"
        allowMultipleSelection={false}
        value={files}
        onChange={(selected) => {
          if (!restoring.current) setFiles(selected);
        }}
        error={path && error ? error.message : undefined}
      />
      {!path && defaultPathError && (
        <Form.Description text={`Could not open the latest backup: ${defaultPathError.message}`} />
      )}
      {bundle && (
        <Form.Description
          title="Backup Contents"
          text={`Locations: ${bundle.locations.length}\nCollaborators: ${bundle.collaborators.length}\nProject records: ${bundle.projectRecords.length}${foreignLocationWarning}`}
        />
      )}
      <Form.Dropdown
        id="mode"
        title="Mode"
        value={mode}
        onChange={(value) => {
          if (!restoring.current) setMode(value === "replace" ? "replace" : "merge");
        }}
      >
        <Form.Dropdown.Item value="merge" title="Merge" />
        <Form.Dropdown.Item value="replace" title="Replace" />
      </Form.Dropdown>
    </Form>
  );
}
