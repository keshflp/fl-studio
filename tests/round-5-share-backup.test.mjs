import "./ts-resolve.mjs";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import fs, { mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";
import { inflateRawSync } from "node:zlib";

const [
  { createBackupBundle, mergeBundles, parseBackupBundle, pruneList, timestampedName },
  { latestBackupPath, readBackupBundle, readCollaboratorBackup, writeBackupBundle },
  { collectPackageEntries, packageProject, uniqueDestination },
  { scanLocationProjects },
  { buildShareUrl },
  { crc32, createZip, dosDateTime },
] = await Promise.all([
  import("../src/lib/backup-bundle.ts"),
  import("../src/lib/backup-io.ts"),
  import("../src/lib/project-package.ts"),
  import("../src/lib/project-scanner.ts"),
  import("../src/lib/share-links.ts"),
  import("../src/lib/zip.ts"),
]);

async function temporaryDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), "fl-studio-round-5-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

// Read offsets from the central directory, then inspect local headers and data descriptors.
function readZip(buffer) {
  const end = buffer.length - 22;
  assert.equal(buffer.readUInt32LE(end), 0x06054b50);
  const count = buffer.readUInt16LE(end + 10);
  const directoryStart = buffer.readUInt32LE(end + 16);
  assert.equal(buffer.readUInt16LE(end + 8), count);
  assert.equal(buffer.readUInt32LE(end + 12), end - directoryStart);

  const files = new Map();
  let cursor = directoryStart;
  for (let index = 0; index < count; index++) {
    assert.equal(buffer.readUInt32LE(cursor), 0x02014b50);
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const time = buffer.readUInt16LE(cursor + 12);
    const date = buffer.readUInt16LE(cursor + 14);
    const crc = buffer.readUInt32LE(cursor + 16);
    const compressed = buffer.readUInt32LE(cursor + 20);
    const size = buffer.readUInt32LE(cursor + 24);
    const nameBytes = buffer.readUInt16LE(cursor + 28);
    const local = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString("utf8", cursor + 46, cursor + 46 + nameBytes);
    cursor += 46 + nameBytes;

    assert.equal(buffer.readUInt32LE(local), 0x04034b50);
    assert.equal(buffer.readUInt16LE(local + 6), flags);
    assert.equal(buffer.readUInt16LE(local + 8), method);
    assert.equal(buffer.readUInt16LE(local + 10), time);
    assert.equal(buffer.readUInt16LE(local + 12), date);
    assert.equal(buffer.readUInt16LE(local + 26), nameBytes);
    const start = local + 30 + nameBytes;
    assert.equal(buffer.toString("utf8", local + 30, start), name);
    const payload = buffer.subarray(start, start + compressed);
    const data = method === 0 ? payload : inflateRawSync(payload);
    const check = method === 0 ? local + 14 : start + compressed + 4;
    if (method === 8) {
      assert.equal(buffer.readUInt32LE(check - 4), 0x08074b50);
      assert.equal(buffer.readUInt32LE(local + 14), 0);
      assert.equal(buffer.readUInt32LE(local + 18), 0);
      assert.equal(buffer.readUInt32LE(local + 22), 0);
    }
    assert.equal(buffer.readUInt32LE(check), crc);
    assert.equal(buffer.readUInt32LE(check + 4), compressed);
    assert.equal(buffer.readUInt32LE(check + 8), size);
    assert.equal(data.length, size);
    assert.equal(crc32(data), crc);
    files.set(name, { method, flags, data, time, date });
  }
  assert.equal(cursor, end);
  return files;
}

test("CRC-32 matches reference vectors and can be continued across chunks", () => {
  assert.equal(crc32(Buffer.alloc(0)), 0);
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  assert.equal(crc32(Buffer.from("56789"), crc32(Buffer.from("1234"))), 0xcbf43926);
  assert.equal(crc32(Buffer.from("hello world")), 0x0d4a1185);
});

test("ZIP headers preserve UTF-8 names and file times and round-trip stored and deflated bytes", async (t) => {
  const directory = await temporaryDirectory(t);
  const project = Buffer.from("FLhd".repeat(140_000));
  const render = Buffer.from("synthetic compressed audio".repeat(4000));
  const flp = join(directory, "test.flp");
  const mp3 = join(directory, "test.MP3");
  await Promise.all([writeFile(flp, project), writeFile(mp3, render)]);
  const mtime = new Date(2026, 10, 24, 13, 7, 51);
  await utimes(flp, mtime, mtime);
  const destination = join(directory, "test.zip");
  const result = await createZip(destination, [
    { sourcePath: flp, name: "séance\\版.flp" },
    { sourcePath: mp3, name: "render.MP3" },
  ]);
  const archive = await readFile(destination);
  assert.deepEqual(result, { path: destination, entryCount: 2, bytes: archive.length });
  const files = readZip(archive);
  const version = files.get("séance/版.flp");
  assert.deepEqual(version, { method: 8, flags: 0x0808, data: project, ...dosDateTime(mtime) });
  assert.deepEqual(dosDateTime(mtime), { time: (13 << 11) | (7 << 5) | 25, date: (46 << 9) | (11 << 5) | 24 });
  assert.equal(files.get("render.MP3").method, 0);
  assert.equal(files.get("render.MP3").flags, 0x0800);
  assert.deepEqual(files.get("render.MP3").data, render);
  assert.equal((await readdir(directory)).some((name) => name.endsWith(".tmp")), false);
});

test("ZIP publication cleans up after a collision and preserves the previous file", async (t) => {
  const directory = await temporaryDirectory(t);
  const sourcePath = join(directory, "source.flp");
  const destination = join(directory, "existing.zip");
  await writeFile(sourcePath, "new data");
  await writeFile(destination, "original data");
  await assert.rejects(createZip(destination, [{ sourcePath, name: "source.flp" }]), { code: "EEXIST" });
  assert.deepEqual((await readdir(directory)).sort(), ["existing.zip", "source.flp"]);
  assert.equal(await readFile(destination, "utf8"), "original data");
});

test("ZIP removes its temporary output if a source disappears after preflight", async (t) => {
  const directory = await temporaryDirectory(t);
  const sourcePath = join(directory, "source.flp");
  const destination = join(directory, "output.zip");
  await writeFile(sourcePath, "file");
  const lstat = fs.lstat;
  const mock = t.mock.method(fs, "lstat", async (path) => {
    const info = await lstat(path);
    await rm(path);
    return info;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(createZip(destination, [{ sourcePath, name: "source.flp" }]), { code: "ENOENT" });
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(await readdir(directory), []);
});

test("ZIP rejects unsafe names and ZIP64 limits before opening a temporary output", async (t) => {
  const directory = await temporaryDirectory(t);
  const sourcePath = join(directory, "source.flp");
  const destination = join(directory, "output.zip");
  await writeFile(sourcePath, "file");
  for (const name of ["../source.flp", "/source.flp", "C:\\source.flp", "folder\\..\\source.flp"]) {
    await assert.rejects(createZip(destination, [{ sourcePath, name }]), /Invalid ZIP entry name/);
  }
  await assert.rejects(createZip(destination, Array(65_535).fill({ sourcePath, name: "file.flp" })), /65,535/);

  let statCalls = 0;
  const mockedStat = t.mock.method(fs, "lstat", async () => ({
    size: ++statCalls === 1 ? 2 ** 32 : 2 ** 31,
    isFile: () => true,
    mtime: new Date(),
  }));
  const originalOpen = fs.open;
  let temporaryOpens = 0;
  const mockedOpen = t.mock.method(fs, "open", (...args) => {
    temporaryOpens++;
    return originalOpen(...args);
  });
  syncBuiltinESMExports();
  try {
    const first = { sourcePath, name: "first.flp" };
    const second = { sourcePath, name: "second.flp" };
    await assert.rejects(createZip(destination, [first]), /smaller than 4 GiB/);
    await assert.rejects(createZip(destination, [first, second]), /smaller than 4 GiB/);
    assert.equal(statCalls, 3);
    assert.equal(temporaryOpens, 0);
  } finally {
    mockedStat.mock.restore();
    mockedOpen.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(await readdir(directory), ["source.flp"]);
});

test("packaging collects only the latest FLP and direct renders, or the full folder with ignored trees removed", async (t) => {
  const root = await temporaryDirectory(t);
  const names = [
    "Loose.flp", "ignore-loose.wav", "Session/old.flp", "Session/current.flp", "Session/render.WAV",
    "Session/stems/kick.wav", "Session/notes.txt", "Session/stems/bACKUP/auto.flp", "Session/.git/config",
    "Session/node_modules/package/index.js",
  ];
  for (const name of names) {
    const path = join(root, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, name);
  }
  await utimes(join(root, "Session", "old.flp"), new Date(0), new Date(0));
  const { projects } = await scanLocationProjects({ id: "root", name: "Projects", path: root });
  const folder = projects.find(({ kind }) => kind === "folder");
  const loose = projects.find(({ kind }) => kind === "file");
  // Add a newer version after the search result was discovered.
  const newPath = join(root, "Session", "new.flp");
  await writeFile(newPath, "newest");
  const newer = new Date(Date.now() + 5000);
  await utimes(newPath, newer, newer);
  assert.deepEqual((await collectPackageEntries(folder, "latest")).map(({ name }) => name), ["new.flp", "render.WAV"]);
  assert.deepEqual(
    (await collectPackageEntries(folder, "full")).map(({ name }) => name).sort(),
    ["current.flp", "new.flp", "notes.txt", "old.flp", "render.WAV", "stems/kick.wav"],
  );
  for (const mode of ["latest", "full"]) {
    assert.deepEqual(await collectPackageEntries(loose, mode), [{ sourcePath: join(root, "Loose.flp"), name: "Loose.flp" }]);
  }
});

test("packaging creates Downloads and concurrent name collisions keep all archives", async (t) => {
  const root = await temporaryDirectory(t);
  const downloads = join(root, "Downloads");
  const source = join(root, "Test.flp");
  await writeFile(source, "data");
  const { projects: [project] } = await scanLocationProjects({ id: "root", name: "Projects", path: root });
  assert.equal(await uniqueDestination(downloads, project.name), join(downloads, "Test.zip"));
  await packageProject(project, "latest", downloads);
  await writeFile(join(downloads, "Test.zip"), "do not replace");
  assert.equal(await uniqueDestination(downloads, project.name), join(downloads, "Test (2).zip"));
  const results = await Promise.all([packageProject(project, "full", downloads), packageProject(project, "latest", downloads)]);
  assert.deepEqual(results.map(({ path }) => basename(path)).sort(), ["Test (2).zip", "Test (3).zip"]);
  assert.equal(await readFile(join(downloads, "Test.zip"), "utf8"), "do not replace");
  for (const { path } of results) assert.equal(readZip(await readFile(path)).get("Test.flp").data.toString(), "data");
});

const share = {
  emails: ["rishi+mix@example.com", "zoë&ré#1@example.org"],
  subject: "Séance & mix #1 + stems",
  body: "Hi & merci + #1\n\nAttachment copied to clipboard: séance 版.zip",
};

test("Gmail compose encodes recipients, subject, and multiline body", () => {
  const url = buildShareUrl({ via: "gmail", ...share });
  assert.match(url, /%2Bmix%40example\.com%2Czo%C3%AB%26r%C3%A9%231%40example\.org/u);
  assert.match(url, /su=S%C3%A9ance%20%26%20mix%20%231%20%2B%20stems/u);
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, "https://mail.google.com/mail/");
  assert.deepEqual(Object.fromEntries(parsed.searchParams), {
    view: "cm", fs: "1", to: share.emails.join(","), su: share.subject, body: share.body,
  });
  assert.throws(() => buildShareUrl({ ...share, via: "gmail", emails: [] }), /recipient/);
});

test("mailto preserves address delimiters and uses percent encoding with CRLF body lines", () => {
  const url = buildShareUrl({ via: "mail", ...share });
  assert.match(url, /^mailto:rishi%2Bmix@example\.com,zo%C3%AB%26r%C3%A9%231@example\.org\?subject=/u);
  assert.ok(url.includes("%0D%0A%0D%0A"));
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get("subject"), share.subject);
  assert.equal(parsed.searchParams.get("body"), share.body.replaceAll("\n", "\r\n"));
  assert.throws(() => buildShareUrl({ ...share, via: "mail", emails: [] }), /recipient/);
});

test("Discord opens with or without recipients", () => {
  assert.equal(buildShareUrl({ via: "discord", ...share }), "discord://");
  assert.equal(buildShareUrl({ ...share, via: "discord", emails: [] }), "discord://");
});

const time = new Date("2026-11-24T15:02:06.000Z");
const firstLocation = { id: "primary-saved", name: "Sample", path: "C:\\Projects\\Sample" };
const secondLocation = { id: "live-saved", name: "Live", path: "D:\\Projects" };
const collaborator = { id: "c1", name: "Ava", email: "ava@example.com" };
const projectRecord = {
  id: "019aabe0-9f9f-7e3c-b7bc-9d1f4ecf186d", locationId: firstLocation.id, relativePath: "Sample.flp",
  name: "Sample", favorite: true, tags: ["starter"], collaboratorIds: [collaborator.id], updatedAt: 42,
};
const original = createBackupBundle({ locations: [firstLocation], collaborators: [collaborator], projectRecords: [projectRecord] }, time);

test("backup validation checks the format, version, ISO date and existing entity contracts", () => {
  assert.deepEqual(parseBackupBundle("\uFEFF" + JSON.stringify(original)), original);
  assert.throws(() => parseBackupBundle("{"), /not valid JSON/);
  const invalidCases = [
    [{ format: "other" }, /not an FL Studio extension backup/],
    [{ version: 2 }, /unsupported format version/],
    [{ exportedAt: "11/24/2026" }, /ISO timestamp/],
    [{ exportedAt: "2026-02-30T15:02:06Z" }, /ISO timestamp/],
    [{ locations: [{}] }, /Locations.*unexpected shape/],
    [{ locations: [firstLocation, firstLocation] }, /Locations.*duplicate identities/],
    [{ collaborators: [{ ...collaborator, email: 1 }] }, /Collaborators.*unexpected shape/],
    [{ collaborators: [collaborator, collaborator] }, /Collaborators.*duplicate identities/],
    [{ projectRecords: [{ ...projectRecord, relativePath: "../unsafe.flp" }] }, /Project records.*unexpected shape/],
    [{ projectRecords: [projectRecord, { ...projectRecord, id: projectRecord.id.toUpperCase() }] }, /Project records.*duplicate/],
  ];
  for (const [patch, error] of invalidCases) assert.throws(() => parseBackupBundle(JSON.stringify({ ...original, ...patch })), error);
});

test("merge replaces matching IDs and skips canonical location collisions while replace uses the incoming bundle", () => {
  const updatedLocation = { ...firstLocation, name: "Renamed" };
  const duplicateLocation = { id: "duplicate", name: "Alias", path: "c:/PROJECTS/sample/." };
  const movedToTakenPath = { ...secondLocation, path: "C:\\Projects\\Sample" };
  const updatedRecord = { ...projectRecord, id: projectRecord.id.toUpperCase(), favorite: false };
  const incoming = createBackupBundle({
    locations: [updatedLocation, duplicateLocation, movedToTakenPath],
    collaborators: [{ ...collaborator, email: "new@example.com" }],
    projectRecords: [updatedRecord],
  }, time);
  const current = {
    ...original,
    locations: [...original.locations, secondLocation],
    collaborators: [...original.collaborators, { id: "c2", name: "Ben", email: "ben@example.com" }],
  };
  const merged = mergeBundles(current, incoming, "merge", "win32");
  assert.equal(merged.skippedLocations, 2);
  assert.deepEqual(merged.bundle.locations, [updatedLocation, secondLocation]);
  assert.deepEqual(merged.bundle.collaborators, [incoming.collaborators[0], current.collaborators[1]]);
  assert.deepEqual(merged.bundle.projectRecords, [updatedRecord]);
  assert.deepEqual(mergeBundles(current, incoming, "replace", "win32"), { bundle: incoming, skippedLocations: 0 });
  assert.equal(current.locations[0].name, "Sample");
});

test("backup files keep ten timestamped copies and preserve the latest export during a safety backup", async (t) => {
  const directory = join(await temporaryDirectory(t), "backups");
  assert.equal(timestampedName(time), "fl-studio-backup-20261124-150206.json");
  assert.equal(await latestBackupPath(directory), undefined);
  const latest = await writeBackupBundle(directory, original);
  const sameSecond = { ...original, collaborators: [] };
  await writeBackupBundle(directory, sameSecond);
  assert.deepEqual(await readBackupBundle(join(directory, timestampedName(time))), original);
  assert.equal(await latestBackupPath(directory), latest);
  await writeFile(join(directory, "manual-copy.json"), "keep this");
  for (let index = 2; index < 12; index++) {
    await writeBackupBundle(directory, { ...sameSecond, exportedAt: new Date(+time + index * 1000).toISOString() });
  }
  const files = await readdir(directory);
  assert.deepEqual(pruneList(files, 0), Array.from({ length: 10 }, (_, index) => timestampedName(new Date(+time + (11 - index) * 1000))));
  assert.equal(await readFile(join(directory, "manual-copy.json"), "utf8"), "keep this");
  assert.equal(files.some((name) => name.endsWith(".tmp")), false);

  const latestBytes = await readFile(latest);
  const safety = await writeBackupBundle(directory, original, { safety: true });
  assert.deepEqual(await readBackupBundle(safety), original);
  assert.deepEqual(await readFile(latest), latestBytes);
  assert.equal(pruneList(await readdir(directory), 0).length, 10);
});

test("collaborator recovery prefers combined data and falls back to the legacy file", async (t) => {
  const directory = await temporaryDirectory(t);
  const legacyPath = join(directory, "collaborators-backup.json");
  const combinedPath = join(directory, "fl-studio-backup.json");
  assert.equal(await readCollaboratorBackup(directory), null);
  await writeFile(legacyPath, JSON.stringify([collaborator]));
  assert.deepEqual(await readCollaboratorBackup(directory), [collaborator]);
  await writeBackupBundle(directory, { ...original, collaborators: [] });
  assert.deepEqual(await readCollaboratorBackup(directory), []);
  await writeFile(combinedPath, "{broken");
  assert.deepEqual(await readCollaboratorBackup(directory), [collaborator]);
  await rm(legacyPath);
  await assert.rejects(readCollaboratorBackup(directory), /not valid JSON/);
  assert.equal(await readFile(combinedPath, "utf8"), "{broken");
});
