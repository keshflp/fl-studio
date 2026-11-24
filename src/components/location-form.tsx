import { Action, ActionPanel, Form, showToast, Toast, useNavigation } from "@raycast/api";
import { useForm } from "@raycast/utils";
import { useRef, useState } from "react";
import { LOCATION_ICON_OPTIONS } from "../lib/location-icons.js";
import { pathsEqual } from "../lib/paths.js";
import type { Location, LocationFormValues } from "../models/location.js";
import { errorMessage } from "../utils.js";

type LocationFormProps = {
  location?: Location;
  locations: Location[];
  onSave: (values: LocationFormValues) => Promise<void>;
};

type LocationPickerValues = {
  name: string;
  folders: string[];
  icon: string;
};

export function LocationForm({ location, locations, onSave }: LocationFormProps) {
  const { pop } = useNavigation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submissionInProgress = useRef(false);
  const isEditing = location !== undefined;

  const { handleSubmit, itemProps } = useForm<LocationPickerValues>({
    initialValues: {
      name: location?.name ?? "",
      folders: location ? [location.path] : [],
      icon: LOCATION_ICON_OPTIONS.find(({ value }) => value === location?.icon)?.value ?? "folder",
    },
    validation: {
      name: (value) => (value?.trim() ? undefined : "Name is required"),
      folders: (value) => {
        const selectedPath = value?.[0];
        if (!selectedPath) return "Choose a folder";

        const duplicate = locations.some((item) => item.id !== location?.id && pathsEqual(item.path, selectedPath));

        return duplicate ? "This folder is already registered" : undefined;
      },
    },
    onSubmit: async (values) => {
      if (submissionInProgress.current) return false;
      submissionInProgress.current = true;
      setIsSubmitting(true);

      try {
        await onSave({
          name: values.name.trim(),
          path: values.folders[0],
          icon: values.icon === "folder" ? undefined : values.icon || undefined,
        });
        await showToast({
          style: Toast.Style.Success,
          title: isEditing ? "Updated location" : "Added location",
        });
        pop();
      } catch (error) {
        await showToast({
          style: Toast.Style.Failure,
          title: isEditing ? "Failed to update location" : "Failed to add location",
          message: errorMessage(error),
        });
        return false;
      } finally {
        submissionInProgress.current = false;
        setIsSubmitting(false);
      }
    },
  });

  return (
    <Form
      isLoading={isSubmitting}
      navigationTitle={isEditing ? "Edit Location" : "Add Location"}
      actions={
        <ActionPanel>
          <Action.SubmitForm title={isEditing ? "Save Changes" : "Add Location"} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.TextField title="Name" autoFocus {...itemProps.name} />
      <Form.FilePicker
        title="Path"
        canChooseDirectories
        canChooseFiles={false}
        allowMultipleSelection={false}
        {...itemProps.folders}
      />
      <Form.Dropdown title="Icon" {...itemProps.icon}>
        {LOCATION_ICON_OPTIONS.map((option) => (
          <Form.Dropdown.Item key={option.value} {...option} />
        ))}
      </Form.Dropdown>
    </Form>
  );
}
