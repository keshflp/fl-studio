import {
  Action,
  ActionPanel,
  Clipboard,
  Form,
  Icon,
  LaunchType,
  launchCommand,
  open,
  showHUD,
  showToast,
  Toast,
} from "@raycast/api";
import { stat } from "node:fs/promises";
import { basename } from "node:path";
import { useRef, useState } from "react";
import { useCollaborators } from "../hooks/use-collaborators.js";
import { accessDeniedMessage, isAccessDeniedError } from "../lib/paths.js";
import { PACKAGE_OPTIONS, packageProject, type PackageMode } from "../lib/project-package.js";
import type { DiscoveredProject } from "../lib/project-scanner.js";
import { buildShareUrl, type ShareVia } from "../lib/share-links.js";
import type { Collaborator } from "../models/collaborator.js";
import { errorMessage, revealFileAction } from "../utils.js";

type ShareTarget =
  | { kind: "project"; project: DiscoveredProject; assignedIds?: string[] }
  | { kind: "audio"; file: { name: string; path: string } };

const SEND_OPTIONS = [
  { value: "gmail", title: "Gmail" },
  { value: "mail", title: "Default Mail App" },
  { value: "discord", title: "Discord" },
] as const satisfies ReadonlyArray<{ value: ShareVia; title: string }>;

async function openShareDestination(url: string, via: ShareVia) {
  try {
    await open(url);
  } catch (error) {
    if (via !== "discord") throw error;
    await open("https://discord.com/app");
  }
}

export function ShareForm({ target }: { target: ShareTarget }) {
  const { collaborators, isLoading, loadError } = useCollaborators();
  if (isLoading) return <Form isLoading navigationTitle="Share with Collaborators" />;
  return <ShareFields target={target} collaborators={collaborators} loadError={loadError} />;
}

function ShareFields({
  target,
  collaborators,
  loadError,
}: {
  target: ShareTarget;
  collaborators: Collaborator[];
  loadError?: Error;
}) {
  const [recipientIds, setRecipientIds] = useState(() =>
    target.kind === "project"
      ? collaborators.filter(({ id }) => target.assignedIds?.includes(id)).map(({ id }) => id)
      : [],
  );
  const [mode, setMode] = useState<PackageMode>("latest");
  const [via, setVia] = useState<ShareVia>("gmail");
  const [message, setMessage] = useState("");
  const [recipientError, setRecipientError] = useState<string>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const name = target.kind === "project" ? target.project.name : target.file.name;

  async function submit() {
    if (submitting.current) return;
    const emails = collaborators.filter(({ id }) => recipientIds.includes(id)).map(({ email }) => email.trim());
    if (via !== "discord" && emails.length === 0) {
      setRecipientError("Choose at least one recipient.");
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);
    let toast: Toast | undefined;
    let path: string | undefined;
    try {
      if (target.kind === "project") {
        toast = await showToast({ style: Toast.Style.Animated, title: "Packaging project", message: name });
        path = (await packageProject(target.project, mode)).path;
      } else {
        if (!(await stat(target.file.path)).isFile()) throw new Error("The audio file is unavailable.");
        path = target.file.path;
      }

      const note = `Attachment copied to clipboard: ${basename(path)}`;
      const url = buildShareUrl({ via, emails, subject: name, body: message ? `${message}\n\n${note}` : note });
      await Clipboard.copy({ file: path });
      await openShareDestination(url, via);
      await toast?.hide();
      await showHUD("File copied. Paste it into the message.");
    } catch (error) {
      await toast?.hide();
      const packagingDenied =
        toast && path === undefined && process.platform === "darwin" && isAccessDeniedError(error);
      await showToast({
        style: Toast.Style.Failure,
        title: "Could not share file",
        message: packagingDenied ? accessDeniedMessage(process.platform) : errorMessage(error),
        primaryAction: path ? revealFileAction(path) : undefined,
      });
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <Form
      isLoading={isSubmitting}
      navigationTitle="Share with Collaborators"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Copy File and Open Compose" icon={Icon.Envelope} onSubmit={submit} />
          {collaborators.length === 0 && (
            <Action
              title="Manage Collaborators"
              icon={Icon.Person}
              onAction={() => launchCommand({ name: "manage-collaborators", type: LaunchType.UserInitiated })}
            />
          )}
        </ActionPanel>
      }
    >
      {collaborators.length === 0 && (
        <Form.Description
          text={loadError?.message ?? "Add collaborators in Manage Collaborators to select email recipients."}
        />
      )}
      <Form.TagPicker
        id="recipients"
        title="Recipients"
        value={recipientIds}
        error={recipientError}
        onChange={(ids) => {
          setRecipientIds(ids);
          setRecipientError(undefined);
        }}
      >
        {collaborators.map(({ id, name, email }) => (
          <Form.TagPicker.Item key={id} value={id} title={`${name} (${email})`} />
        ))}
      </Form.TagPicker>
      {target.kind === "project" && (
        <Form.Dropdown
          id="package"
          title="Package"
          value={mode}
          onChange={(value) => setMode(PACKAGE_OPTIONS.find((option) => option.value === value)?.value ?? "latest")}
        >
          {PACKAGE_OPTIONS.map((option) => (
            <Form.Dropdown.Item key={option.value} {...option} />
          ))}
        </Form.Dropdown>
      )}
      <Form.Dropdown
        id="via"
        title="Send Via"
        value={via}
        onChange={(value) => {
          setVia(SEND_OPTIONS.find((option) => option.value === value)?.value ?? "gmail");
          setRecipientError(undefined);
        }}
      >
        {SEND_OPTIONS.map((option) => (
          <Form.Dropdown.Item key={option.value} {...option} />
        ))}
      </Form.Dropdown>
      <Form.TextArea id="message" title="Message" value={message} onChange={setMessage} />
      {via === "discord" && <Form.Description text="Choose a conversation in Discord and add your message there." />}
    </Form>
  );
}
