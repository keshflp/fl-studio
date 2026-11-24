import { Action, ActionPanel, Clipboard, Icon, showToast, Toast } from "@raycast/api";
import { basename } from "node:path";
import { accessDeniedMessage, isAccessDeniedError } from "../lib/paths.js";
import { PACKAGE_OPTIONS, packageProject, type PackageMode } from "../lib/project-package.js";
import type { DiscoveredProject } from "../lib/project-scanner.js";
import { errorMessage, revealFileAction } from "../utils.js";

async function packageWithFeedback(project: DiscoveredProject, mode: PackageMode) {
  const toast = await showToast({ style: Toast.Style.Animated, title: "Packaging project", message: project.name });
  try {
    const { path } = await packageProject(project, mode);
    toast.style = Toast.Style.Success;
    toast.title = "Project packaged";
    toast.message = basename(path);
    toast.primaryAction = revealFileAction(path);
    toast.secondaryAction = {
      title: "Copy File",
      onAction: async () => {
        try {
          await Clipboard.copy({ file: path });
          await showToast({ style: Toast.Style.Success, title: "Copied file" });
        } catch (error) {
          await showToast({
            style: Toast.Style.Failure,
            title: "Could not copy file",
            message: errorMessage(error),
            primaryAction: revealFileAction(path),
          });
        }
      },
    };
  } catch (error) {
    toast.style = Toast.Style.Failure;
    toast.title = "Could not package project";
    toast.message =
      process.platform === "darwin" && isAccessDeniedError(error)
        ? accessDeniedMessage(process.platform)
        : errorMessage(error);
  }
}

export function ProjectPackageActions({ project }: { project: DiscoveredProject }) {
  return (
    <ActionPanel.Submenu title="Package Project" icon={Icon.Box}>
      {PACKAGE_OPTIONS.map(({ value, title }) => (
        <Action key={value} title={title} onAction={() => packageWithFeedback(project, value)} />
      ))}
    </ActionPanel.Submenu>
  );
}
