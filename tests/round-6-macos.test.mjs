import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setImmediate, setTimeout } from "node:timers/promises";
import "./ts-resolve.mjs";

const [
  { readAudioMetadata },
  { buildPreviewCommand, canPreview, shouldKill, startPreview, stopPreview },
  { readFlpMetadata },
  {
    MACOS_ACCESS_DENIED_MESSAGE,
    accessDeniedMessage,
    getPathHealth,
    isAccessDeniedError,
    isSubpath,
    normalizePathForCompare,
    pathsEqual,
  },
  { matchProjectRecords, projectRecordKey },
  { filterAndSortProjects, scoreTokenAgainstText },
] = await Promise.all([
  import("../src/lib/audio-metadata.ts"),
  import("../src/lib/audio-player.ts"),
  import("../src/lib/flp-parser.ts"),
  import("../src/lib/paths.ts"),
  import("../src/lib/project-records.ts"),
  import("../src/lib/project-search.ts"),
]);

test("normalizes macOS paths with NFC and case folding", () => {
  assert.equal(normalizePathForCompare("/Music//CAFE\u0301/Beats/../", "darwin"), "/music/café");
  assert.equal(normalizePathForCompare("/Music//CAFE\u0301/Beats/../", "linux"), "/Music/CAFE\u0301");
  assert.ok(pathsEqual("/Music/Café", "/music/CAFÉ", "darwin"));
  assert.ok(pathsEqual("/music/café", "/music/cafe\u0301", "darwin"));
  assert.equal(pathsEqual("/music/café", "/music/cafe", "darwin"), false);
  assert.equal(pathsEqual("/music/café", "/music/cafe\u0301", "linux"), false);
});

test("identifies strict macOS descendants across case and normalization differences", () => {
  const parent = "/Music/CAFÉ";
  assert.ok(isSubpath(parent, "/music/cafe\u0301/Beat.flp", "darwin"));
  assert.equal(isSubpath(parent, "/music/cafe\u0301", "darwin"), false);
  assert.equal(isSubpath(parent, "/music/cafe\u0301-old/Beat.flp", "darwin"), false);
  assert.equal(isSubpath(parent, "/music/cafe\u0301/Beat.flp", "linux"), false);
});

test("folds both segments of macOS project record keys", () => {
  const key = projectRecordKey("Bibliothe\u0300que", "2026/CAFE\u0301.flp", "darwin");
  assert.equal(key, "bibliothèque\0" + "2026/café.flp");
  assert.equal(key, projectRecordKey("BIBLIOTHÈQUE", "2026/Café.flp", "darwin"));
  assert.notEqual(key, projectRecordKey("archive", "2026/Café.flp", "darwin"));
});

const record = {
  id: "record",
  locationId: "library",
  relativePath: "2026/Café",
  name: "Café",
  tags: ["draft"],
  pinned: false,
  updatedAt: 1,
};

function scanProjects(...projects) {
  return {
    location: { id: "library", path: "/library", name: "Library" },
    health: { status: "available" },
    projects: projects.map(({ path, name }) => ({ id: path, locationId: "library", path, name })),
  };
}

test("matches macOS project records by path without changing the stored spelling", () => {
  for (const path of ["/library/2026/CAFÉ", "/library/2026/Cafe\u0301"]) {
    const scan = scanProjects({ path, name: "New name" });
    const result = matchProjectRecords([record], [scan], { platform: "darwin" });
    assert.equal(result.byProjectId.get(path), record);
    assert.equal(record.relativePath, "2026/Café");
    assert.deepEqual(result.relinked, []);
  }
});

test("relinks a moved macOS project by its NFC-equivalent name and preserves its disk spelling", () => {
  const name = "CAFE\u0301";
  const path = `/library/moved/${name}`;
  const scan = scanProjects({ path, name });
  const result = matchProjectRecords([record], [scan], { platform: "darwin" });
  const updated = { ...record, name, relativePath: `moved/${name}` };
  assert.deepEqual(result.byProjectId.get(path), updated);
  assert.deepEqual(result.relinked, [updated]);
});

test("keeps project names ambiguous when they differ only by Unicode normalization", () => {
  const scan = scanProjects(
    { path: "/library/new/Café", name: "Café" },
    { path: "/library/other/Cafe\u0301", name: "Cafe\u0301" },
  );
  const result = matchProjectRecords([record], [scan], { platform: "darwin" });
  assert.equal(result.byProjectId.size, 0);
  assert.deepEqual(result.relinked, []);
});

const composed = "café";
const decomposed = "cafe\u0301";
const spellings = [
  [composed, decomposed],
  [decomposed, composed],
];

test("gives NFC-equivalent search terms the exact-match score in both directions", () => {
  for (const [query, field] of spellings) {
    assert.equal(scoreTokenAgainstText(query, field.toUpperCase()), 1000);
  }
});

for (const [field, values] of Object.entries({
  name: (name) => ({ name }),
  files: (name) => ({ files: [{ name }] }),
  locationName: (locationName) => ({ locationName }),
  extraTerms: (term) => ({ extraTerms: [term] }),
})) {
  test(`ranks NFC-equivalent ${field} matches equally in both directions`, () => {
    for (const [query, opposite] of spellings) {
      const base = { name: "Demo", locationName: "Library", files: [] };
      const older = { ...base, ...values(query), modifiedAt: 1 };
      const newer = { ...base, ...values(opposite.toUpperCase()), modifiedAt: 2 };
      assert.deepEqual(
        filterAndSortProjects([older, newer], `  ${query.toUpperCase()}  `, { field: "date", direction: "desc" }),
        [newer, older],
      );
    }
  });
}

test("matches NFC-equivalent #tags in both directions and ranks exact tags above prefixes", () => {
  for (const [query, tag] of spellings) {
    const base = { name: "Demo", locationName: "Library", files: [] };
    const exact = { ...base, tags: [tag.toUpperCase()], modifiedAt: 1 };
    const prefix = { ...base, tags: [`${tag} ideas`], modifiedAt: 2 };
    assert.deepEqual(
      filterAndSortProjects([prefix, exact], `#${query}`, { field: "date", direction: "desc" }),
      [exact, prefix],
    );
  }
});

const macMessage =
  "macOS blocked access to this folder. Allow Raycast under System Settings > Privacy & Security > Files and Folders, then refresh.";
const genericMessage = "Could not read this folder. Check access and drive availability.";

test("recognizes filesystem access errors by code", () => {
  assert.equal(isAccessDeniedError(Object.assign(new Error("denied"), { code: "EPERM" })), true);
  assert.equal(isAccessDeniedError({ code: "EACCES" }), true);
  for (const error of [null, undefined, "EPERM", new Error("EACCES"), { code: "ENOENT" }, { code: "EIO" }]) {
    assert.equal(isAccessDeniedError(error), false);
  }
});

test("provides macOS guidance and keeps the generic message on other platforms", () => {
  assert.equal(MACOS_ACCESS_DENIED_MESSAGE, macMessage);
  assert.equal(accessDeniedMessage("darwin"), macMessage);
  assert.equal(accessDeniedMessage("win32"), genericMessage);
  assert.equal(accessDeniedMessage("linux"), genericMessage);
});

for (const [method, code] of [
  ["stat", "EPERM"],
  ["access", "EACCES"],
  ["access", "EIO"],
]) {
  test(`reports ${code} from ${method} with the selected platform's folder guidance`, async (t) => {
    const mock = t.mock.method(fs, method, async () => {
      throw Object.assign(new Error("Filesystem error"), { code });
    });
    syncBuiltinESMExports();
    try {
      assert.deepEqual(await getPathHealth(".", "darwin"), {
        status: "inaccessible",
        message: code === "EIO" ? genericMessage : macMessage,
      });
      assert.deepEqual(await getPathHealth(".", "win32"), { status: "inaccessible", message: genericMessage });
    } finally {
      mock.mock.restore();
      syncBuiltinESMExports();
    }
  });
}

test("builds the absolute afplay command with the audio path as its only argument", () => {
  const path = "/Volumes/Projects/Café #1.wav";
  assert.deepEqual(buildPreviewCommand(path, "darwin", 10), { file: "/usr/bin/afplay", args: [path] });
  const winScript = buildPreviewCommand(path, "win32", 10).args.at(-1);
  assert.match(winScript, /add_MediaFailed\(\{ \$script:failed = \$true/u);
  assert.match(winScript, /if \(\$failed\) \{ exit 1 \}/u);
});

test("offers preview for the supported formats on each platform", () => {
  for (const [extensions, macOS, windows] of [
    [["wav", "aif", "aiff", "aifc", "mp3", "m4a", "aac", "flac"], true, true],
    [["ogg", "oga", "opus", "wma"], false, true],
    [["flp", "txt", ""], false, false],
  ]) {
    for (const extension of extensions) {
      for (const spelling of [extension.toUpperCase(), `.${extension}`]) {
        assert.equal(canPreview(spelling, "darwin"), macOS, `darwin ${spelling}`);
        assert.equal(canPreview(spelling, "win32"), windows, `win32 ${spelling}`);
        assert.equal(canPreview(spelling, "linux"), false, `linux ${spelling}`);
      }
    }
  }
});

function fakePreviewProcess(t) {
  const spawnGuard = t.mock.method(childProcess, "spawn", () => assert.fail("Preview must use the injected spawn"));
  syncBuiltinESMExports();
  t.after(() => {
    spawnGuard.mock.restore();
    syncBuiltinESMExports();
  });

  const child = Object.assign(new EventEmitter(), { pid: 123, unref: t.mock.fn() });
  return { child, spawnFn: t.mock.fn(() => child) };
}

for (const [platform, code, signal] of [
  ["darwin", 1, null],
  ["win32", null, "SIGTERM"],
]) {
  test(`rejects an early ${platform} preview exit with ${signal ?? `code ${code}`}`, async (t) => {
    const { child, spawnFn } = fakePreviewProcess(t);
    const preview = startPreview("track.wav", undefined, { platform, spawnFn });
    const rejection = assert.rejects(preview, { message: "This file could not be played." });
    child.emit("spawn");
    child.emit("exit", code, signal);
    await rejection;
  });
}

test("resolves a short preview immediately when its process exits cleanly", async (t) => {
  const { child, spawnFn } = fakePreviewProcess(t);
  const path = "/Tracks/short.wav";
  const preview = startPreview(path, 0.1, { platform: "darwin", spawnFn, earlyExitMs: 10_000 });
  const result = Promise.race([preview, setImmediate("still waiting")]);
  child.emit("spawn");
  child.emit("exit", 0, null);

  const state = await result;
  assert.equal(state.pid, child.pid);
  assert.equal(state.path, path);
  assert.equal(shouldKill(state, Date.now()), false);
});

test("detaches a preview still playing after the early-exit window", async (t) => {
  const { child, spawnFn } = fakePreviewProcess(t);
  const path = "/Tracks/long.wav";
  const preview = startPreview(path, 30, { platform: "darwin", spawnFn, earlyExitMs: 15 });
  child.emit("spawn");
  const unrefsAtSpawn = child.unref.mock.callCount();
  const exitListenersAtSpawn = child.listenerCount("exit");

  // Keep the test alive while the production timer is unref'ed.
  const [state] = await Promise.all([preview, setTimeout(30)]);
  assert.equal(unrefsAtSpawn, 0);
  assert.equal(exitListenersAtSpawn, 1);
  assert.deepEqual(spawnFn.mock.calls[0].arguments.slice(0, 2), ["/usr/bin/afplay", [path]]);
  assert.equal(state.pid, child.pid);
  assert.equal(state.path, path);
  assert.equal(state.expiresAt - state.startedAt, 32_000);
  assert.equal(child.unref.mock.callCount(), 1);
  assert.equal(child.listenerCount("exit"), 0);
});

test("stops an active macOS preview with SIGTERM and tolerates a vanished process", async (t) => {
  const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform");
  Object.defineProperty(process, "platform", { value: "linux" });
  t.after(() => Object.defineProperty(process, "platform", originalPlatform));

  const startedAt = Date.now();
  const state = { pid: 123, path: "/Tracks/long.wav", startedAt, expiresAt: startedAt + 10_000 };
  const killFn = t.mock.fn(() => true);
  const options = { platform: "darwin", killFn };
  await stopPreview(state, options);
  await stopPreview({ ...state, expiresAt: startedAt }, options);
  await stopPreview({ ...state, pid: -1 }, options);
  assert.deepEqual(killFn.mock.calls.map(({ arguments: args }) => args), [[state.pid, "SIGTERM"]]);

  await stopPreview(state, {
    platform: "darwin",
    killFn: () => {
      throw Object.assign(new Error("No such process"), { code: "ESRCH" });
    },
  });
});

async function temporaryDirectory(t) {
  const directory = await fs.mkdtemp(join(tmpdir(), "fl-studio-round-6-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

function mockFilesystemMethod(t, method, implementation) {
  const mock = t.mock.method(fs, method, implementation);
  syncBuiltinESMExports();
  t.after(() => {
    mock.mock.restore();
    syncBuiltinESMExports();
  });
  return mock;
}

test("recognizes only non-empty macOS files with exactly zero allocated blocks as dataless", async () => {
  const { isDataless } = await import("../src/lib/dataless.ts");
  assert.equal(isDataless({ size: 100, blocks: 0 }, "darwin"), true);
  assert.equal(isDataless({ size: 0, blocks: 0 }, "darwin"), false);
  for (const blocks of [1, undefined, null]) {
    assert.equal(isDataless({ size: 100, blocks }, "darwin"), false);
  }
  for (const platform of ["win32", "linux"]) {
    assert.equal(isDataless({ size: 100, blocks: 0 }, platform), false);
  }
});

const flpHeader = Buffer.alloc(22);
flpHeader.write("FLhd", 0);
flpHeader.writeUInt32LE(6, 4);
flpHeader.writeUInt16LE(2, 10);
flpHeader.writeUInt16LE(96, 12);
flpHeader.write("FLdt", 14);

const mp3Frame = Buffer.alloc(417);
Buffer.from([0xff, 0xfb, 0x90, 0x00]).copy(mp3Frame);

for (const [name, readMetadata, bytes, metadata] of [
  ["beat.flp", readFlpMetadata, flpHeader, { channelCount: 2, ppq: 96 }],
  [
    "render.mp3",
    readAudioMetadata,
    mp3Frame,
    { format: "mp3", sampleRate: 44_100, channels: 2, bitrateKbps: 128, durationSeconds: 417 / 16_000 },
  ],
]) {
  test(`checks ${name} for dataless storage before opening it on macOS`, async (t) => {
    const statMock = mockFilesystemMethod(t, "stat", async () => ({
      size: bytes.length,
      blocks: 0,
      isFile: () => true,
    }));
    const openMock = mockFilesystemMethod(t, "open", async () => assert.fail("Opened a dataless file"));

    assert.deepEqual(await readMetadata(name, { platform: "darwin" }), { status: "dataless" });
    assert.deepEqual(statMock.mock.calls.map(({ arguments: args }) => args), [[name]]);
    assert.equal(openMock.mock.callCount(), 0);
  });

  test(`reports missing, non-file, and invalid ${name} as unavailable`, async (t) => {
    const directory = await temporaryDirectory(t);
    const path = join(directory, name);
    const { open } = fs;
    const openMock = mockFilesystemMethod(t, "open", open);

    assert.deepEqual(await readMetadata(path, { platform: "darwin" }), { status: "unavailable" });
    await fs.mkdir(path);
    assert.deepEqual(await readMetadata(path, { platform: "darwin" }), { status: "unavailable" });
    assert.equal(openMock.mock.callCount(), 0);

    await fs.rmdir(path);
    await fs.writeFile(path, "invalid");
    assert.deepEqual(await readMetadata(path, { platform: "win32" }), { status: "unavailable" });
  });

  test(`reads local ${name} on macOS and ignores zero blocks on Windows`, async (t) => {
    const directory = await temporaryDirectory(t);
    const path = join(directory, name);
    await fs.writeFile(path, bytes);

    const calls = [];
    const { open, stat } = fs;
    let blocks = 1;
    mockFilesystemMethod(t, "stat", async (...args) => {
      calls.push(["stat", ...args]);
      return Object.assign(await stat(...args), { blocks });
    });
    mockFilesystemMethod(t, "open", (...args) => {
      calls.push(["open", ...args]);
      return open(...args);
    });

    assert.deepEqual(await readMetadata(path, { platform: "darwin" }), { status: "ok", metadata });
    blocks = 0;
    assert.deepEqual(await readMetadata(path, { platform: "win32" }), { status: "ok", metadata });
    assert.deepEqual(calls, [
      ["stat", path],
      ["open", path, "r"],
      ["stat", path],
      ["open", path, "r"],
    ]);
  });
}
