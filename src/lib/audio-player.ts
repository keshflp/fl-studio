import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const UNKNOWN_DURATION_LIMIT = 600;

// WPF delivers media events on its dispatcher, so keep it pumping while we wait.
const WINDOWS_PREVIEW_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore
$player = New-Object System.Windows.Media.MediaPlayer
$frame = New-Object System.Windows.Threading.DispatcherFrame
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(100)
$limit = [double]::Parse($env:FLS_PREVIEW_MAX_SECONDS, [Globalization.CultureInfo]::InvariantCulture)
$clock = [Diagnostics.Stopwatch]::StartNew()
$timer.add_Tick({
  $duration = $player.NaturalDuration
  if ($clock.Elapsed.TotalSeconds -ge $limit -or
      ($duration.HasTimeSpan -and $player.Position -ge $duration.TimeSpan)) {
    $frame.Continue = $false
  }
})
$player.add_MediaEnded({ $frame.Continue = $false })
$player.add_MediaFailed({ $frame.Continue = $false })
try {
  $player.Open([uri]$env:FLS_PREVIEW_PATH)
  $player.Play()
  $timer.Start()
  [System.Windows.Threading.Dispatcher]::PushFrame($frame)
} finally {
  $timer.Stop()
  $player.Close()
}
`;

export type PreviewCommand = { file: string; args: string[]; env?: Record<string, string> };
export type PreviewState = { pid: number; path: string; startedAt: number; expiresAt: number };

export function buildPreviewCommand(
  path: string,
  platform: NodeJS.Platform,
  maxSeconds: number,
): PreviewCommand | undefined {
  if (platform === "darwin") return { file: "afplay", args: [path] };
  if (platform !== "win32") return undefined;
  return {
    file: "powershell.exe",
    args: ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", WINDOWS_PREVIEW_SCRIPT],
    env: { FLS_PREVIEW_PATH: path, FLS_PREVIEW_MAX_SECONDS: String(maxSeconds) },
  };
}

export function buildStopCommand(pid: number, platform: NodeJS.Platform): PreviewCommand | undefined {
  if (platform !== "win32" || !Number.isSafeInteger(pid) || pid <= 0) return undefined;
  return { file: "taskkill.exe", args: ["/PID", String(pid), "/T", "/F"] };
}

export function shouldKill(state: PreviewState | undefined, now: number): state is PreviewState {
  return !!state && Number.isSafeInteger(state.pid) && state.pid > 0 && now < state.expiresAt;
}

export async function startPreview(path: string, durationSeconds?: number): Promise<PreviewState> {
  const maxSeconds =
    durationSeconds !== undefined && Number.isFinite(durationSeconds) && durationSeconds >= 0
      ? durationSeconds + 2
      : UNKNOWN_DURATION_LIMIT;
  const command = buildPreviewCommand(path, process.platform, maxSeconds);
  if (!command) throw new Error("Preview playback is unavailable on this platform.");

  return new Promise((resolve, reject) => {
    const child = spawn(command.file, command.args, {
      env: { ...process.env, ...command.env },
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      const { pid } = child;
      if (pid === undefined) {
        reject(new Error("The preview process did not provide a process ID."));
        return;
      }
      const startedAt = Date.now();
      resolve({ pid, path, startedAt, expiresAt: startedAt + maxSeconds * 1000 });
    });
  });
}

export async function stopPreview(state: PreviewState): Promise<void> {
  if (!shouldKill(state, Date.now())) return;
  const command = buildStopCommand(state.pid, process.platform);
  try {
    if (command) {
      await execFileAsync(command.file, command.args, { windowsHide: true });
    } else if (process.platform === "darwin") {
      process.kill(state.pid);
    }
  } catch (error) {
    // A detached player can finish before its recorded expiry.
    if (typeof error === "object" && error !== null && "code" in error) {
      if (command ? error.code === 128 : error.code === "ESRCH") return;
    }
    throw error;
  }
}
