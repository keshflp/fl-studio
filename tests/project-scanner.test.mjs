import assert from "node:assert/strict";
import fs, { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import test from "node:test";
import "./ts-resolve.mjs";

const [
  { parseFlpBuffer, parseFlpFile },
  { DEFAULT_PROJECT_SCAN_DEPTH, scanLocationProjects, scanAllLocationsProjects },
  { scanLocationSummary },
  { normalizePathForCompare },
  { scoreTokenAgainstText, filterAndSortProjects },
] = await Promise.all([
  import("../src/lib/flp-parser.ts"),
  import("../src/lib/project-scanner.ts"),
  import("../src/lib/fs-scan.ts"),
  import("../src/lib/paths.ts"),
  import("../src/lib/project-search.ts"),
]);

function flp(...events) {
  const header = Buffer.alloc(22);
  header.write("FLhd", 0);
  header.writeUInt32LE(6, 4);
  header.writeUInt16LE(12, 10);
  header.writeUInt16LE(96, 12);
  header.write("FLdt", 14);
  header.writeUInt32LE(
    events.reduce((size, event) => size + event.length, 0),
    18,
  );
  return Buffer.concat([header, ...events]);
}

function fixedEvent(id, size, value) {
  const event = Buffer.alloc(1 + size);
  event[0] = id;
  event.writeUIntLE(value, 1, size);
  return event;
}

function variableEvent(id, data) {
  const length = [];
  let remaining = data.length;
  while (remaining >= 0x80) {
    length.push((remaining & 0x7f) | 0x80);
    remaining >>>= 7;
  }
  length.push(remaining);
  return Buffer.concat([Buffer.from([id, ...length]), data]);
}

function textEvent(id, value, encoding = "utf8") {
  return variableEvent(id, Buffer.from(`${value}\0`, encoding));
}

async function temporaryDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), "fl-studio-round-2-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test("parses modern tempo, header fields, and UTF-16LE text even when the version arrives later", () => {
  const comment = "Notes about the mix. ".repeat(15).trimEnd();
  const data = flp(
    fixedEvent(12, 1, 5),
    fixedEvent(66, 2, 120),
    textEvent(194, "夜景", "utf16le"),
    textEvent(195, comment, "utf16le"),
    variableEvent(220, Buffer.alloc(190)),
    fixedEvent(156, 4, 127_346),
    textEvent(199, "11.5.0"),
    fixedEvent(66, 2, 128),
    textEvent(206, "  House  ", "utf16le"),
    textEvent(207, "Björk", "utf16le"),
  );

  assert.deepEqual(parseFlpBuffer(data), {
    channelCount: 12,
    ppq: 96,
    bpm: 127.35,
    flVersion: "11.5.0",
    title: "夜景",
    comment,
    genre: "House",
    artist: "Björk",
  });
});

test("parses the legacy tempo and ASCII or UTF-8 text without treating a single trailing NUL as wide text", () => {
  const data = flp(
    textEvent(199, "10.0.9"),
    fixedEvent(156, 4, 0),
    fixedEvent(66, 2, 138),
    textEvent(194, "abc"),
    textEvent(195, " Café "),
    textEvent(206, "DnB"),
    textEvent(207, "The Band"),
  );
  assert.deepEqual(parseFlpBuffer(data), {
    channelCount: 12,
    ppq: 96,
    bpm: 138,
    flVersion: "10.0.9",
    title: "abc",
    comment: "Café",
    genre: "DnB",
    artist: "The Band",
  });
  assert.equal(parseFlpBuffer(flp(textEvent(194, "Wide", "utf16le"))).title, "Wide");
  assert.equal(parseFlpBuffer(flp(textEvent(199, "24.1.0"), textEvent(194, "abc"))).title, "abc");
});

test("parses FL Studio 2024+ projects containing 3-byte event 172 without losing stream sync", () => {
  const shortDword172 = Buffer.from([172, 0x01, 0x01, 0x00]);
  const data = flp(
    textEvent(199, "26.1.5.5384"),
    fixedEvent(159, 4, 5384),
    fixedEvent(169, 4, 15),
    fixedEvent(28, 1, 1),
    shortDword172,
    textEvent(192, "FL Studio 26.1.5.5384", "utf16le"),
    fixedEvent(156, 4, 136_000),
    textEvent(194, "Redmoon", "utf16le"),
    textEvent(207, "kesh", "utf16le"),
  );
  assert.deepEqual(parseFlpBuffer(data), {
    channelCount: 12,
    ppq: 96,
    flVersion: "26.1.5.5384",
    bpm: 136,
    title: "Redmoon",
    artist: "kesh",
  });
});

test("rejects bad chunk headers, physical truncation, and invalid event sizes", () => {
  const data = flp(fixedEvent(156, 4, 140_000));
  const badDataMagic = Buffer.from(data);
  badDataMagic.write("JUNK", 14);
  const highBitSet = Buffer.from(data);
  highBitSet[0] |= 0x80;
  const shortHeader = Buffer.from(data);
  shortHeader.writeUInt32LE(2, 4);
  const oversizedHeader = Buffer.from(data);
  oversizedHeader.writeUInt32LE(0xffffffff, 4);
  const payloadOverrunsChunk = flp(Buffer.from([199, 5, 65]));

  for (const invalid of [
    Buffer.from("unrelated file"),
    data.subarray(0, 14),
    data.subarray(0, -1),
    badDataMagic,
    highBitSet,
    shortHeader,
    oversizedHeader,
    flp(Buffer.from([156, 1, 2])),
    flp(Buffer.from([199, 0x80])),
    flp(Buffer.from([199, 0xff, 0xff, 0xff, 0xff, 0x10])),
    Buffer.concat([payloadOverrunsChunk, Buffer.alloc(5)]),
  ]) {
    assert.equal(parseFlpBuffer(invalid), null);
  }
});

test("reads metadata from a bounded prefix and returns null for missing, corrupt, or actually truncated files", async (t) => {
  const directory = await temporaryDirectory(t);
  const path = join(directory, "project.flp");
  const data = flp(
    fixedEvent(156, 4, 132_750),
    variableEvent(250, Buffer.alloc(512 * 1024)),
    textEvent(194, "After the limit"),
  );
  await writeFile(path, data);

  const prefix = { channelCount: 12, ppq: 96, bpm: 132.75 };
  assert.equal(parseFlpBuffer(data).title, "After the limit");
  assert.deepEqual(await parseFlpFile(path), prefix);
  assert.deepEqual(await parseFlpFile(path, 1024 * 1024), prefix);
  assert.deepEqual(await parseFlpFile(path, 29), prefix, "a read can end during a variable-length size");
  assert.equal(await parseFlpFile(path, 13), null);

  await writeFile(path, data.subarray(0, -1));
  assert.equal(await parseFlpFile(path), null);
  await writeFile(path, "invalid");
  assert.equal(await parseFlpFile(path), null);
  assert.equal(await parseFlpFile(join(directory, "missing.flp")), null);
  assert.equal(await parseFlpFile(directory), null);
});

function location(id, path) {
  return { id, name: `${id} projects`, path };
}

async function createFiles(directory, names) {
  for (const name of names) {
    const path = join(directory, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "");
  }
}

test("discovers loose and nested projects to the depth limit, grouping custom subfolder FLPs under one project", async (t) => {
  const root = await temporaryDirectory(t);
  await createFiles(root, [
    "Loose.FLP",
    "top-level.mp3",
    "Album/project.flp",
    "Album/edit.FLP",
    "Album/render.WAV",
    "Album/render.flac",
    "Album/notes.txt",
    "Album/Stems/nested.wav",
    "Album/Stems/duplicate.flp",
    "Album/Backup/autosave.flp",
    "Album/Samples/ignored.flp",
    "Archive/2025/Deep/deep.flp",
    "Archive/2026/Too/Deep/deeper.flp",
  ]);
  await utimes(join(root, "Album/project.flp"), 1_700_000_000, 1_700_000_000);
  await utimes(join(root, "Album/Stems/duplicate.flp"), 1_700_000_005, 1_700_000_005);
  await utimes(join(root, "Album/edit.FLP"), 1_700_000_010, 1_700_000_010);

  const primary = location("primary", root);
  const scan = await scanLocationProjects(primary, { isPrimary: true });
  assert.deepEqual(scan.health, { status: "available" });
  assert.deepEqual(scan.projects.map(({ name }) => name).sort(), ["Album", "Deep", "Loose"]);
  const album = scan.projects.find(({ name }) => name === "Album");
  assert.equal(album.id, normalizePathForCompare(join(root, "Album")));
  assert.equal(album.kind, "folder");
  assert.equal(album.locationId, primary.id);
  assert.equal(album.locationName, primary.name);
  assert.deepEqual(
    album.files.map(({ name, relativeDir }) => [name, relativeDir]),
    [
      ["edit.FLP", undefined],
      ["duplicate.flp", "Stems"],
      ["project.flp", undefined],
    ],
  );
  assert.equal(album.latestFile.path, join(root, "Album", "edit.FLP"));
  assert.equal(album.modifiedAt, 1_700_000_010_000);
  assert.deepEqual(album.audioFiles.map(({ name }) => name).sort(), ["render.WAV", "render.flac"]);

  const loose = scan.projects.find(({ name }) => name === "Loose");
  assert.equal(loose.kind, "file");
  assert.equal(loose.path, join(root, "Loose.FLP"));
  assert.deepEqual(loose.files, [loose.latestFile]);
  assert.deepEqual(loose.audioFiles, []);

  const shallow = await scanLocationProjects(primary, { maxDepth: 0 });
  assert.deepEqual(
    shallow.projects.map(({ name }) => name),
    ["Loose"],
  );
  const summary = await scanLocationSummary(root, { isPrimary: true, maxDepth: DEFAULT_PROJECT_SCAN_DEPTH });
  assert.deepEqual(summary, { health: scan.health, projectCount: 3, audioCount: 4 });
});

test("skips global ignores everywhere and FL Studio folders only under the primary location", async (t) => {
  const root = await temporaryDirectory(t);
  const ignored = ["BACKUP", "Templates", "Project bones", "Sliced audio", "Recorded"];
  await createFiles(root, [
    ...ignored.map((name) => `${name}/project.flp`),
    "Sub/.git/project.flp",
    "Sub/Node_Modules/project.flp",
    "Sub/Keep/project.flp",
  ]);

  const target = location("root", root);
  const primary = await scanLocationProjects(target, { isPrimary: true });
  assert.deepEqual(
    primary.projects.map(({ name }) => name),
    ["Keep"],
  );
  const saved = await scanLocationProjects(target);
  assert.deepEqual(saved.projects.map(({ name }) => name).sort(), [...ignored, "Keep"].sort());
});

test("deduplicates overlapping locations in primary-first order, including a project folder registered as a root", async (t) => {
  const root = await temporaryDirectory(t);
  await createFiles(root, [
    "Loose.flp",
    "Collection/Album/a.flp",
    "Collection/Album/b.flp",
    "Collection/2025/January/Below primary depth/c.flp",
    "Backup/ignored.flp",
  ]);
  const primary = location("primary", root);
  const collection = location("collection", join(root, "Collection"));
  const album = location("album", join(root, "Collection", "Album"));
  const copy = location("same-root", root + sep);
  const missing = location("missing", join(root, "missing"));
  const file = location("file", join(root, "Loose.flp"));

  const scans = await scanAllLocationsProjects([collection, album, copy, missing, file, primary], primary.id);
  assert.deepEqual(
    scans.map((scan) => scan.location.id),
    ["primary", "collection", "album", "same-root", "missing", "file"],
  );
  assert.deepEqual(
    scans.map((scan) => scan.health.status),
    ["available", "available", "available", "available", "missing", "not-directory"],
  );
  assert.deepEqual(
    scans.map((scan) => scan.projects.map(({ name }) => name)),
    [["Loose", "Album"], ["Below primary depth"], [], [], [], []],
  );
});

test("reports a failed root read and keeps scanning past a failed child read", async (t) => {
  const root = await temporaryDirectory(t);
  await createFiles(root, ["Available/Blocked/project.flp", "Available/Readable/project.flp", "Unavailable/a.flp"]);
  const blockedPaths = [join(root, "Available", "Blocked"), join(root, "Unavailable")];
  const readdir = fs.readdir;
  const mock = t.mock.method(fs, "readdir", (path, options) => {
    if (blockedPaths.includes(path)) {
      return Promise.reject(Object.assign(new Error("Permission denied"), { code: "EACCES" }));
    }
    return readdir(path, options);
  });
  syncBuiltinESMExports();
  try {
    const good = location("available", join(root, "Available"));
    const bad = location("unavailable", join(root, "Unavailable"));
    const [available, unavailable] = await scanAllLocationsProjects([good, bad], good.id);
    assert.deepEqual(available.health, { status: "available" });
    assert.deepEqual(
      available.projects.map(({ name }) => name),
      ["Readable"],
    );
    assert.equal(unavailable.health.status, "inaccessible");
    assert.deepEqual(unavailable.projects, []);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});

test("keeps other root projects visible when a listed file is deleted during scanning", async (t) => {
  const root = await temporaryDirectory(t);
  const gone = join(root, "Gone.flp");
  await createFiles(root, ["Gone.flp", "Kept.flp"]);
  const stat = fs.stat;
  const mock = t.mock.method(fs, "stat", async (path, options) => {
    if (path === gone) await rm(gone);
    return stat(path, options);
  });
  syncBuiltinESMExports();
  try {
    const scan = await scanLocationProjects(location("root", root));
    assert.deepEqual(scan.health, { status: "available" });
    assert.deepEqual(
      scan.projects.map(({ name }) => name),
      ["Kept"],
    );
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});

function project(name, modifiedAt = 0, fields = {}) {
  return { name, modifiedAt, locationName: "Projects", files: [], ...fields };
}

test("search tiers rank exact, word prefix, substring, subsequence, and one-edit typo in order", () => {
  const names = ["RaRi", "shit rari", "john ferrari", "r_a_r_i", "rair", "zztop"];
  assert.deepEqual(
    names.map((name) => scoreTokenAgainstText("RARI", name)),
    [1000, 800, 600, 300, 150, 0],
  );
  assert.equal(scoreTokenAgainstText("rari", "rare"), 150);
  assert.equal(scoreTokenAgainstText("ferrrari", "ferrari"), 150);
  assert.equal(scoreTokenAgainstText("ferarri", "xxferrariyy"), 150);
  assert.equal(scoreTokenAgainstText("ric", "rix"), 0);
  assert.equal(scoreTokenAgainstText("ferrxrx", "ferrari"), 0);

  const input = names.toReversed().map((name, index) => project(name, 100 - index));
  const results = filterAndSortProjects(input, "rari", { field: "date", direction: "desc" });
  assert.deepEqual(
    results.map(({ name }) => name),
    names.slice(0, -1),
  );
  assert.ok(results.some(({ name }) => name === "john ferrari"));
  assert.ok(results.some(({ name }) => name === "shit rari"));
});

test("each search token can match a different field and all tokens must match", () => {
  const target = project("John Ferrari", 20, {
    files: [{ name: "vocal-take.flp" }],
    locationName: "Archive",
    extraTerms: ["summer"],
  });
  const another = project("Shit Rari", 10, {
    files: [{ name: "vocal-take.flp" }],
    locationName: "Archive",
    extraTerms: ["winter"],
  });
  assert.deepEqual(
    filterAndSortProjects([another, target], " ARCHIVE   RARI vocal SUMMER ", { field: "date", direction: "asc" }),
    [target],
  );
  assert.deepEqual(filterAndSortProjects([another, target], "rari zzzz", { field: "date", direction: "desc" }), []);
});

test("empty searches and score ties use the requested sort field and direction without changing the input", () => {
  const newest = project("Bass Zebra", 30);
  const oldest = project("Bass Orion", 10);
  const alpha = project("Bass Alpha", 20);
  const input = [newest, oldest, alpha];
  for (const query of ["", "  ", "bass"]) {
    assert.deepEqual(filterAndSortProjects(input, query, { field: "date", direction: "desc" }), [newest, alpha, oldest]);
    assert.deepEqual(filterAndSortProjects(input, query, { field: "date", direction: "asc" }), [oldest, alpha, newest]);
    assert.deepEqual(filterAndSortProjects(input, query, { field: "name", direction: "asc" }), [alpha, oldest, newest]);
    assert.deepEqual(filterAndSortProjects(input, query, { field: "name", direction: "desc" }), [newest, oldest, alpha]);
  }
  assert.deepEqual(input, [newest, oldest, alpha]);
});
