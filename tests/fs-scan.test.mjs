import assert from "node:assert/strict";
import fs, { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import "./ts-resolve.mjs";

const [
  { normalizePathForCompare, pathsEqual, isSubpath, getPathHealth },
  { PRIMARY_IGNORED_FOLDERS, listFlpFiles, listAudioFiles, listProjectFolders, scanLocationSummary },
  { parseLocationRecords },
] = await Promise.all([
  import("../src/lib/paths.ts"),
  import("../src/lib/fs-scan.ts"),
  import("../src/repositories/location-records.ts"),
]);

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
  assert.deepEqual(await scanLocationSummary(directory, { isPrimary: true }), {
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

test("parses saved location records and rejects invalid shapes and duplicate IDs", () => {
  const valid = [
    { id: "gdrive", name: "Google Drive", path: "/Users/demo/Drive" },
    { id: "icloud", name: "iCloud", path: "/Users/demo/iCloud" },
  ];
  assert.deepEqual(parseLocationRecords(JSON.stringify(valid), "Saved locations"), valid);
  assert.deepEqual(parseLocationRecords("[]", "Saved locations"), []);
  assert.throws(() => parseLocationRecords("{", "Saved locations"), /not valid JSON.*left unchanged/);
  for (const bad of [
    valid[0],
    [{ id: "", name: "Drive", path: "/a" }],
    [{ id: "1", name: "   ", path: "/a" }],
    [{ id: "1", name: "Drive", path: "  " }],
    [{ id: "1", name: "Drive", path: 42 }],
  ]) {
    assert.throws(() => parseLocationRecords(JSON.stringify(bad), "Saved locations"), /unexpected shape.*left unchanged/);
  }
  assert.throws(
    () => parseLocationRecords(JSON.stringify([valid[0], { ...valid[1], id: valid[0].id }]), "Saved locations"),
    /duplicate identities.*left unchanged/,
  );
});
