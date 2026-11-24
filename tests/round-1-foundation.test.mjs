import assert from "node:assert/strict";
import fs, { mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import "./ts-resolve.mjs";

const [
  { normalizePathForCompare, pathsEqual, isSubpath, getPathHealth },
  { PRIMARY_IGNORED_FOLDERS, listFlpFiles, listAudioFiles, listProjectFolders, scanLocationSummary },
  { readCollaboratorBackupFromPath, writeCollaboratorBackupToPath },
  { parseCollaboratorRecords },
] = await Promise.all([
  import("../src/lib/paths.ts"),
  import("../src/lib/fs-scan.ts"),
  import("../src/lib/backup-io.ts"),
  import("../src/repositories/collaborator-records.ts"),
]);

const collaborator = { id: "one", name: "Test Collaborator", email: "test@example.com" };

async function temporaryDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), "fl-studio-round-1-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test("normalizes and compares paths with the selected platform's rules", () => {
  assert.equal(normalizePathForCompare("C:/Projects//Beats/../", "win32"), "c:\\projects");
  assert.equal(normalizePathForCompare("C:////", "win32"), "c:\\");
  assert.equal(normalizePathForCompare("///", "darwin"), "/");
  assert.equal(normalizePathForCompare("/Music/Projects//./", "linux"), "/Music/Projects");
  assert.ok(pathsEqual("C:/Projects", "c:\\PROJECTS\\", "win32"));
  assert.ok(pathsEqual("//server/share", "//SERVER/share/", "win32"));
  assert.ok(pathsEqual("/Music/Projects/", "/Music/Projects", "linux"));
  // Image-Line: "Case-sensitive file systems are not supported!" https://support.image-line.com/action/knowledgebase?ans=82
  assert.equal(pathsEqual("/Music/Projects", "/music/projects", "darwin"), true);
  assert.equal(pathsEqual("/Music/Projects", "/Music\\Projects", "linux"), false);
});

test("identifies strict descendants on Windows and POSIX", () => {
  assert.ok(isSubpath("C:/Projects/", "c:\\PROJECTS\\Song", "win32"));
  assert.ok(isSubpath("//server/share", "//server/share/project", "win32"));
  assert.ok(isSubpath("/", "/music", "linux"));
  assert.ok(isSubpath("/music", "/music/..beat", "darwin"));
  assert.equal(isSubpath("/music", "/music/.", "darwin"), false);
  assert.equal(isSubpath("/music", "/music-old/song", "linux"), false);
  assert.equal(isSubpath("/Music", "/music/song", "darwin"), true);
  assert.equal(isSubpath("/Music", "/music/song", "linux"), false);
  assert.equal(isSubpath("C:/Projects", "D:/Projects/Song", "win32"), false);
  assert.equal(isSubpath("//server/share", "//server/other/song", "win32"), false);
});

test("reports directory health and explains unavailable paths", async (t) => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, "song.flp");
  await writeFile(file, "");

  assert.deepEqual(await getPathHealth(directory), { status: "available" });
  for (const [path, status] of [
    [join(directory, "missing"), "missing"],
    [file, "not-directory"],
    [join(directory, "invalid\0path"), "inaccessible"],
  ]) {
    const health = await getPathHealth(path);
    assert.equal(health.status, status);
    assert.ok(health.message);
  }
});

test("counts loose projects, immediate project folders, and direct audio", async (t) => {
  const directory = await temporaryDirectory(t);
  for (const name of ["Song", "bACKUP", "Templates", "Project bones", "Nested/Deeper", "named.wav"]) {
    await mkdir(join(directory, name), { recursive: true });
  }
  for (const name of [
    "loose.FLP",
    "mix.WAV",
    "loop.opus",
    "note.txt",
    "Song/older.flp",
    "Song/newer.FLP",
    "Song/clip.mp3",
    "bACKUP/backup.flp",
    "Templates/template.flp",
    "Project bones/bone.flp",
    "Nested/Deeper/deep.flp",
  ]) {
    await writeFile(join(directory, name), "");
  }
  const newest = join(directory, "Song/newer.FLP");
  await utimes(join(directory, "Song/older.flp"), 1_700_000_000, 1_700_000_000);
  await utimes(newest, 1_700_000_001, 1_700_000_001);

  const [loose] = await listFlpFiles(directory);
  assert.equal(loose.name, "loose.FLP");
  assert.equal(loose.path, join(directory, "loose.FLP"));
  assert.ok(Number.isFinite(loose.modifiedAt));
  assert.deepEqual((await listAudioFiles(directory)).map(({ name }) => name).sort(), ["loop.opus", "mix.WAV"]);
  const folders = await listProjectFolders(directory, PRIMARY_IGNORED_FOLDERS);
  assert.deepEqual(
    folders.map(({ name }) => name),
    ["Song"],
  );
  assert.equal(folders[0].files.length, 2);
  assert.equal(folders[0].latestFile.path, newest);
  assert.deepEqual(await scanLocationSummary(directory, PRIMARY_IGNORED_FOLDERS), {
    health: { status: "available" },
    projectCount: 2,
    audioCount: 2,
  });
  assert.equal((await scanLocationSummary(directory)).projectCount, 5);
  assert.deepEqual(await scanLocationSummary(join(directory, "absent")), {
    health: { status: "missing", message: "The folder could not be found." },
    projectCount: null,
    audioCount: null,
  });
  assert.deepEqual(await scanLocationSummary(join(directory, "named.wav")), {
    health: { status: "available" },
    projectCount: 0,
    audioCount: 0,
  });
});

test("a child directory read failure leaves other projects visible", async (t) => {
  const directory = await temporaryDirectory(t);
  const blocked = join(directory, "Blocked");
  const readable = join(directory, "Readable");
  for (const child of [blocked, readable]) {
    await mkdir(child);
    await writeFile(join(child, "project.flp"), "");
  }

  // Inject the permission error at readdir so the case works on Windows and when running as root.
  const originalReaddir = fs.readdir;
  const mock = t.mock.method(fs, "readdir", (path, options) => {
    if (path === blocked) return Promise.reject(Object.assign(new Error("Permission denied"), { code: "EACCES" }));
    return originalReaddir(path, options);
  });
  syncBuiltinESMExports();
  try {
    assert.deepEqual(
      (await listProjectFolders(directory)).map(({ name }) => name),
      ["Readable"],
    );
    assert.deepEqual(await scanLocationSummary(directory), {
      health: { status: "available" },
      projectCount: 1,
      audioCount: 0,
    });
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});

test("writes, replaces, and reads collaborator backups at the supplied path", async (t) => {
  const file = join(await temporaryDirectory(t), "backups", "collaborators-backup.json");

  assert.equal(await readCollaboratorBackupFromPath(file), null);
  await writeCollaboratorBackupToPath(file, [collaborator]);
  assert.deepEqual(await readCollaboratorBackupFromPath(file), [collaborator]);
  await writeCollaboratorBackupToPath(file, []);
  assert.deepEqual(await readCollaboratorBackupFromPath(file), []);
  assert.deepEqual(await readdir(dirname(file)), ["collaborators-backup.json"]);

  await writeFile(file, "{broken");
  await assert.rejects(readCollaboratorBackupFromPath(file), /Collab.*backup.*not valid JSON/);
  assert.equal(await readFile(file, "utf8"), "{broken");
});

test("a failed backup write gives a file-specific error and cleans up its temporary file", async (t) => {
  const directory = await temporaryDirectory(t);
  const target = join(directory, "collaborators-backup.json");
  await mkdir(target);

  await assert.rejects(writeCollaboratorBackupToPath(target, [collaborator]), {
    message: `Could not write collaborator backup at ${target}. Check access and try again.`,
  });
  assert.deepEqual(await readdir(directory), ["collaborators-backup.json"]);
});

test("collaborator parsing validates persisted records and unique ids", () => {
  assert.deepEqual(parseCollaboratorRecords("[]", "Test data"), []);
  assert.deepEqual(parseCollaboratorRecords(JSON.stringify([collaborator]), "Test data"), [collaborator]);
  assert.throws(() => parseCollaboratorRecords("{", "Test data"), /Test data is not valid JSON/);
  assert.throws(() => parseCollaboratorRecords("{}", "Test data"), /Test data has an unexpected shape/);
  for (const invalid of [{ id: "" }, { name: " " }, { email: 42 }]) {
    const text = JSON.stringify([{ ...collaborator, ...invalid }]);
    assert.throws(() => parseCollaboratorRecords(text, "Test data"), /Test data has an unexpected shape/);
  }
  const duplicates = JSON.stringify([collaborator, { ...collaborator, email: "other@example.com" }]);
  assert.throws(() => parseCollaboratorRecords(duplicates, "Test data"), /Test data contains duplicate identities/);
});

test("location icons use the native folder when available and keep explicit choices offline", async () => {
  // Node tests run outside Raycast. Supply the Icon enum values from the installed SDK declarations.
  const declarations = await readFile(
    new URL("../node_modules/@raycast/api/types/index.d.ts", import.meta.url),
    "utf8",
  );
  const iconEnum = declarations.match(/export declare enum Icon \{([\s\S]+?)\r?\n\}/);
  assert.ok(iconEnum, "The installed SDK declares Icon");
  const icons = Object.fromEntries(
    Array.from(iconEnum[1].matchAll(/^\s*(\w+) = "([^"]+)"/gm), ([, name, value]) => [name, value]),
  );
  const iconHelper = new URL("../src/lib/location-icons.ts", import.meta.url);
  const iconModule = `data:text/javascript,${encodeURIComponent(`export const Icon = ${JSON.stringify(icons)}`)}`;
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "@raycast/api" && context.parentURL === iconHelper.href) {
        return { url: iconModule, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { LOCATION_ICON_OPTIONS, getLocationIconLabel, resolveLocationIcon } = await import(iconHelper.href);
    const path = "/Projects";
    const expected = [
      ["folder", "Folder", icons.Folder],
      ["fl-studio", "FL Studio", "fl-studio.png"],
      ["google-drive", "Google Drive", icons.Cloud],
      ["onedrive", "OneDrive", icons.Cloud],
      ["icloud", "iCloud", icons.Cloud],
      ["dropbox", "Dropbox", icons.Box],
      ["hard-drive", "Hard Drive", icons.HardDrive],
      ["desktop", "Desktop", icons.Desktop],
      ["computer", "Computer", icons.ComputerChip],
      ["phone", "Phone", icons.Mobile],
      ["devices", "Devices", icons.Monitor],
      ["network", "Network", icons.Network],
      ["cloud", "Cloud", icons.Cloud],
      ["archive", "Archive", icons.Tray],
      ["trash", "Trash", icons.Trash],
    ];
    assert.deepEqual(
      LOCATION_ICON_OPTIONS.map(({ value, title, icon }) => [value, title, icon]),
      expected,
    );
    for (const [icon, title, image] of expected) {
      assert.equal(typeof image, "string");
      assert.equal(getLocationIconLabel(icon), title);
      assert.deepEqual(resolveLocationIcon({ path, icon }), icon === "folder" ? { fileIcon: path } : image);
      assert.equal(resolveLocationIcon({ path, icon }, false), image);
    }
    for (const icon of [undefined, "unknown"]) {
      assert.equal(getLocationIconLabel(icon), "Folder");
      assert.deepEqual(resolveLocationIcon({ path, icon }), { fileIcon: path });
      assert.equal(resolveLocationIcon({ path, icon }, false), icons.Folder);
    }
  } finally {
    hook.deregister();
  }
});
