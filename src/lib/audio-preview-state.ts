import { LocalStorage } from "@raycast/api";
import { stat } from "node:fs/promises";
import { parseAudioFile } from "./audio-metadata.js";
import { shouldKill, startPreview, stopPreview, type PreviewState } from "./audio-player.js";

const PREVIEW_KEY = "audio-preview:v1";
let pending: Promise<void> = Promise.resolve();

function isPreviewState(value: unknown): value is PreviewState {
  return (
    typeof value === "object" &&
    value !== null &&
    "pid" in value &&
    typeof value.pid === "number" &&
    Number.isSafeInteger(value.pid) &&
    value.pid > 0 &&
    "path" in value &&
    typeof value.path === "string" &&
    value.path.length > 0 &&
    "startedAt" in value &&
    typeof value.startedAt === "number" &&
    Number.isFinite(value.startedAt) &&
    "expiresAt" in value &&
    typeof value.expiresAt === "number" &&
    Number.isFinite(value.expiresAt) &&
    value.expiresAt > value.startedAt
  );
}

async function clearPreview(): Promise<void> {
  const stored = await LocalStorage.getItem(PREVIEW_KEY);
  if (stored === undefined) return;
  let state: unknown;
  if (typeof stored === "string") {
    try {
      state = JSON.parse(stored);
    } catch {
      // A corrupt stored value supplies no process to stop.
    }
  }
  // Keep the process ID available for a retry if stopping fails.
  if (isPreviewState(state)) await stopPreview(state);
  await LocalStorage.removeItem(PREVIEW_KEY);
}

// Wait for earlier actions so repeated Play/Stop presses cannot lose track of a process.
function schedulePreviewAction(action: () => Promise<void>): Promise<void> {
  const next = pending.then(action);
  pending = next.catch(() => {});
  return next;
}

export function playAudioPreview(path: string): Promise<void> {
  return schedulePreviewAction(async () => {
    if (!(await stat(path)).isFile()) throw new Error("The audio file is unavailable.");
    await clearPreview();
    const metadata = await parseAudioFile(path);
    const state = await startPreview(path, metadata?.durationSeconds);
    if (!shouldKill(state, Date.now())) return;
    try {
      await LocalStorage.setItem(PREVIEW_KEY, JSON.stringify(state));
    } catch (error) {
      await stopPreview(state);
      throw error;
    }
  });
}

export function stopAudioPreview(): Promise<void> {
  return schedulePreviewAction(clearPreview);
}
