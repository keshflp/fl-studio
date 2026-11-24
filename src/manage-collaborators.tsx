import { Action, ActionPanel, Alert, confirmAlert, Detail, Icon, Keyboard, List, showToast, Toast } from "@raycast/api";
import { CollaboratorForm } from "./components/collaborator-form.js";
import { CollaboratorProjects } from "./components/collaborator-projects.js";
import { Collaborator, CollaboratorFormValues } from "./models/collaborator.js";
import { useCollaborators } from "./hooks/use-collaborators.js";
import { useLocations } from "./hooks/use-locations.js";
import { useProjectRecords } from "./hooks/use-project-records.js";
import { getProjectsLocation } from "./utils.js";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

type AddCollaboratorActionProps = {
  collaborators: Collaborator[];
  onAdd: (values: CollaboratorFormValues) => Promise<void>;
};

function AddCollaboratorAction({ collaborators, onAdd }: AddCollaboratorActionProps) {
  return (
    <Action.Push
      title="Add Collaborator"
      icon={Icon.AddPerson}
      shortcut={Keyboard.Shortcut.Common.New}
      target={<CollaboratorForm collaborators={collaborators} onSave={onAdd} />}
    />
  );
}

export default function Command() {
  const {
    collaborators,
    isLoading,
    isReady,
    loadError,
    reload,
    addCollaborator,
    updateCollaborator,
    removeCollaborator,
  } = useCollaborators();
  const { locations, isLoading: isLoadingLocations, loadError: locationsError } = useLocations();
  const { records, isLoading: isLoadingRecords, loadError: recordsError } = useProjectRecords();
  const projectLocations = [getProjectsLocation(), ...locations];

  if (loadError) {
    return (
      <Detail
        navigationTitle="Manage Collaborators"
        markdown={`# Collaborators could not be loaded\n\n${loadError.message}\n\nNothing was overwritten.`}
        actions={
          <ActionPanel>
            <Action title="Try Again" icon={Icon.ArrowClockwise} onAction={reload} />
          </ActionPanel>
        }
      />
    );
  }

  return (
    <List
      isLoading={isLoading || isLoadingLocations || isLoadingRecords}
      searchBarPlaceholder="Search collaborators"
      actions={
        isReady ? (
          <ActionPanel>
            <AddCollaboratorAction collaborators={collaborators} onAdd={addCollaborator} />
          </ActionPanel>
        ) : undefined
      }
    >
      {!isLoading && collaborators.length === 0 ? (
        <List.EmptyView
          icon={Icon.Person}
          title="No collaborators yet"
          description="Add someone you work with on FL Studio projects."
          actions={
            <ActionPanel>
              <AddCollaboratorAction collaborators={collaborators} onAdd={addCollaborator} />
            </ActionPanel>
          }
        />
      ) : null}

      {collaborators.map((collaborator) => {
        const projects = records.filter(({ collaboratorIds }) => collaboratorIds.includes(collaborator.id));
        return (
          <List.Item
            key={collaborator.id}
            id={collaborator.id}
            icon={Icon.Person}
            title={collaborator.name}
            subtitle={collaborator.email}
            keywords={[collaborator.email]}
            accessories={
              projects.length > 0
                ? [{ text: `${projects.length} ${projects.length === 1 ? "project" : "projects"}` }]
                : []
            }
            actions={
              <ActionPanel>
                <Action.CopyToClipboard
                  title="Copy Collaborator"
                  content={collaborator.email}
                  shortcut={Keyboard.Shortcut.Common.Copy}
                />
                {!isLoadingLocations && !isLoadingRecords && (
                  <Action.Push
                    title="Show Projects"
                    icon={Icon.List}
                    target={
                      <CollaboratorProjects
                        collaboratorName={collaborator.name}
                        records={projects}
                        locations={projectLocations}
                        locationsError={locationsError}
                        recordsError={recordsError}
                      />
                    }
                  />
                )}
                <Action.Push
                  title="Edit Collaborator"
                  icon={Icon.Pencil}
                  shortcut={Keyboard.Shortcut.Common.Edit}
                  target={
                    <CollaboratorForm
                      collaborator={collaborator}
                      collaborators={collaborators}
                      onSave={(values) => updateCollaborator(collaborator.id, values)}
                    />
                  }
                />
                <AddCollaboratorAction collaborators={collaborators} onAdd={addCollaborator} />
                <Action
                  title="Delete Collaborator"
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  shortcut={Keyboard.Shortcut.Common.Remove}
                  onAction={async () => {
                    const confirmed = await confirmAlert({
                      title: `Delete ${collaborator.name}?`,
                      message: "This removes the collaborator from the extension.",
                      primaryAction: {
                        title: "Delete Collaborator",
                        style: Alert.ActionStyle.Destructive,
                      },
                    });
                    if (!confirmed) return;

                    try {
                      await removeCollaborator(collaborator.id);
                      await showToast({ style: Toast.Style.Success, title: "Collaborator deleted" });
                    } catch (error) {
                      await showToast({
                        style: Toast.Style.Failure,
                        title: "Could not delete collaborator",
                        message: errorMessage(error),
                      });
                    }
                  }}
                />
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}
