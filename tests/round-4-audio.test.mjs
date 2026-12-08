import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, sep } from "node:path";
import test from "node:test";
import "./ts-resolve.mjs";

const [
  { formatFromExtension, parseAudioFile, parseAudioHeader },
  { buildPreviewCommand, buildStopCommand, shouldKill, startPreview, stopPreview },
  { AUDIO_SCAN_CAP, AUDIO_SCAN_DEPTH, scanAllLocationsAudio, scanLocationAudio },
  { scanLocationSummary },
  { normalizePathForCompare },
] = await Promise.all([
  import("../src/lib/audio-metadata.ts"),
  import("../src/lib/audio-player.ts"),
  import("../src/lib/audio-scanner.ts"),
  import("../src/lib/fs-scan.ts"),
  import("../src/lib/paths.ts"),
]);

async function temporaryDirectory(t) {
  const directory = await fs.mkdtemp(join(tmpdir(), "fl-studio-audio-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

function chunk(name, payload, bigEndian = false, size = payload.length) {
  const header = Buffer.alloc(8);
  header.write(name, "ascii");
  if (bigEndian) header.writeUInt32BE(size, 4);
  else header.writeUInt32LE(size, 4);
  return Buffer.concat([header, payload, Buffer.alloc(payload.length % 2)]);
}

function container(name, type, chunks, bigEndian = false) {
  const body = Buffer.concat([Buffer.from(type), ...chunks]);
  const header = Buffer.alloc(8);
  header.write(name, "ascii");
  if (bigEndian) header.writeUInt32BE(body.length, 4);
  else header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

function wavFormat(bits, bigEndian = false) {
  const fmt = Buffer.alloc(16);
  const write16 = bigEndian ? fmt.writeUInt16BE.bind(fmt) : fmt.writeUInt16LE.bind(fmt);
  const write32 = bigEndian ? fmt.writeUInt32BE.bind(fmt) : fmt.writeUInt32LE.bind(fmt);
  write16(1, 0);
  write16(2, 2);
  write32(44_100, 4);
  write32((44_100 * bits) / 4, 8);
  write16(bits / 4, 12);
  write16(bits, 14);
  return chunk("fmt ", fmt, bigEndian);
}

test("reads RIFF and RIFX PCM metadata from headers and checks the declared file bounds", () => {
  const littleEndian = container("RIFF", "WAVE", [wavFormat(16), chunk("data", Buffer.alloc(176_400))]);
  assert.deepEqual(parseAudioHeader(littleEndian.subarray(0, 44), littleEndian.length, "wav"), {
    format: "wav",
    sampleRate: 44_100,
    bitDepth: 16,
    channels: 2,
    durationSeconds: 1,
  });

  const bigEndian = container("RIFX", "WAVE", [chunk("data", Buffer.alloc(132_300), true), wavFormat(24, true)], true);
  assert.deepEqual(parseAudioHeader(bigEndian, bigEndian.length, "wav"), {
    format: "wav",
    sampleRate: 44_100,
    bitDepth: 24,
    channels: 2,
    durationSeconds: 0.5,
  });
  assert.equal(parseAudioHeader(littleEndian.subarray(0, 43), littleEndian.length, "wav"), null);
  assert.equal(parseAudioHeader(bigEndian, bigEndian.length - 1, "wav"), null);
});

test("seeks past a large odd-sized LIST chunk and reads RF64's data size from ds64", async (t) => {
  const directory = await temporaryDirectory(t);
  const path = join(directory, "audio.WAV");
  const ds64 = Buffer.alloc(28);
  ds64.writeBigUInt64LE(264_600n, 8);
  const file = container("RF64", "WAVE", [
    chunk("ds64", ds64),
    wavFormat(24),
    chunk("LIST", Buffer.alloc(320 * 1024 + 1)),
    chunk("data", Buffer.alloc(264_600), false, 0xffffffff),
  ]);
  file.writeUInt32LE(0xffffffff, 4);
  file.writeBigUInt64LE(BigInt(file.length - 8), 20);
  await fs.writeFile(path, file);
  assert.deepEqual(await parseAudioFile(path), {
    format: "wav",
    sampleRate: 44_100,
    bitDepth: 24,
    channels: 2,
    durationSeconds: 1,
  });
  await fs.truncate(path, file.length - 1);
  assert.equal(await parseAudioFile(path), null);
});

test("limits metadata reads even when every byte is a small chunk header", () => {
  const chunks = Array(32_768).fill(chunk("JUNK", Buffer.alloc(0)));
  const wav = container("RIFF", "WAVE", [...chunks, wavFormat(16), chunk("data", Buffer.alloc(4))]);
  assert.equal(parseAudioHeader(wav, wav.length, "wav"), null);
});

test("reads the AIFF and AIFC common chunk, including the 80-bit sample rate", () => {
  const comm = Buffer.alloc(24);
  comm.writeUInt16BE(1, 0);
  comm.writeUInt32BE(22_050, 2);
  comm.writeUInt16BE(24, 6);
  Buffer.from("400eac44000000000000", "hex").copy(comm, 8);
  comm.write("NONE", 18, "ascii");
  for (const type of ["AIFF", "AIFC"]) {
    const bytes = container(
      "FORM",
      type,
      [chunk("NAME", Buffer.from("x"), true), chunk("COMM", type === "AIFF" ? comm.subarray(0, 18) : comm, true)],
      true,
    );
    assert.deepEqual(parseAudioHeader(bytes, bytes.length, "aiff"), {
      format: "aiff",
      sampleRate: 44_100,
      channels: 1,
      bitDepth: 24,
      durationSeconds: 0.5,
    });
    assert.equal(parseAudioHeader(bytes.subarray(0, 47), 47, "aiff"), null);
  }
});

test("decodes FLAC STREAMINFO including the high bits of the sample count", () => {
  const flac = Buffer.alloc(42);
  flac.write("fLaC");
  flac[4] = 0x80;
  flac.writeUIntBE(34, 5, 3);
  const samples = 5_000_000_000n;
  flac.writeBigUInt64BE((48_000n << 44n) | (5n << 41n) | (23n << 36n) | samples, 18);
  assert.deepEqual(parseAudioHeader(flac, flac.length, "flac"), {
    format: "flac",
    sampleRate: 48_000,
    channels: 6,
    bitDepth: 24,
    durationSeconds: Number(samples) / 48_000,
  });
  assert.equal(parseAudioHeader(flac.subarray(0, -1), flac.length, "flac"), null);
});

function mp3Frame(xingFrames, tag = "Xing") {
  const frame = Buffer.alloc(417);
  Buffer.from("fffb9000", "hex").copy(frame);
  if (xingFrames) {
    frame.write(tag, 36, "ascii");
    frame.writeUInt32BE(1, 40);
    frame.writeUInt32BE(xingFrames, 44);
  }
  return frame;
}

function id3Tag(size) {
  const tag = Buffer.alloc(10 + size + 10);
  tag.write("ID3");
  tag[3] = 4;
  tag[5] = 0x10;
  for (let index = 9; index >= 6; index--) {
    tag[index] = size & 0x7f;
    size >>>= 7;
  }
  tag.write("3DI", tag.length - 10);
  return tag;
}

test("estimates MP3 CBR duration and uses Xing and Info frame counts when present", () => {
  const frame = mp3Frame();
  const fields = { format: "mp3", sampleRate: 44_100, channels: 2, bitrateKbps: 128 };
  assert.deepEqual(parseAudioHeader(frame.subarray(0, 4), 16_000, "mp3"), { ...fields, durationSeconds: 1 });
  for (const tag of ["Xing", "Info"]) {
    const bytes = mp3Frame(200, tag);
    assert.deepEqual(parseAudioHeader(bytes, bytes.length, "mp3"), {
      ...fields,
      durationSeconds: (200 * 1152) / 44_100,
    });
  }
  const mono = Buffer.alloc(208);
  Buffer.from("fff380c0", "hex").copy(mono);
  mono.write("Xing", 13);
  mono.writeUInt32BE(1, 17);
  mono.writeUInt32BE(100, 21);
  assert.deepEqual(parseAudioHeader(mono, mono.length, "mp3"), {
    format: "mp3",
    sampleRate: 22_050,
    channels: 1,
    bitrateKbps: 64,
    durationSeconds: (100 * 576) / 22_050,
  });
  assert.equal(parseAudioHeader(frame, frame.length - 1, "mp3"), null);
});

test("skips a large ID3v2 tag and its footer even when the tag contains a fake frame", async (t) => {
  const path = join(await temporaryDirectory(t), "track.mp3");
  const tag = id3Tag(300_000);
  mp3Frame(1).copy(tag, 10);
  const frame = mp3Frame(400);
  // A fake sync in the footer would be taken as the first frame if the footer were not skipped.
  Buffer.from("fffb9000", "hex").copy(tag, tag.length - 4);
  const file = Buffer.concat([tag, frame]);
  await fs.writeFile(path, file);
  const expected = {
    format: "mp3",
    sampleRate: 44_100,
    channels: 2,
    bitrateKbps: 128,
    durationSeconds: (400 * 1152) / 44_100,
  };
  assert.deepEqual(parseAudioHeader(file, file.length, "mp3"), expected);
  assert.deepEqual(await parseAudioFile(path), expected);
  file[6] = 0x80;
  assert.equal(parseAudioHeader(file, file.length, "mp3"), null);
});

test("returns null for corrupt or missing files and keeps the format for unsupported metadata", async (t) => {
  const directory = await temporaryDirectory(t);
  for (const format of ["wav", "aiff", "flac", "mp3"]) {
    const bytes = Buffer.from("invalid audio");
    assert.equal(parseAudioHeader(bytes, bytes.length, format), null);
  }
  assert.equal(await parseAudioFile(join(directory, "missing.wav")), null);
  await fs.mkdir(join(directory, "directory.wav"));
  assert.equal(await parseAudioFile(join(directory, "directory.wav")), null);
  for (const extension of [".OGG", ".OGA", ".opus", ".m4a", ".aac", ".wma"]) {
    const format = extension.toLowerCase() === ".oga" ? "ogg" : extension.slice(1).toLowerCase();
    const path = join(directory, `unsupported${extension}`);
    await fs.writeFile(path, "");
    assert.deepEqual(await parseAudioFile(path), { format });
    assert.deepEqual(parseAudioHeader(Buffer.alloc(0), 0, format), { format });
  }
  assert.equal(formatFromExtension(".AIFC"), "aiff");
  assert.equal(formatFromExtension("txt"), undefined);
});

function location(id, path) {
  return { id, name: `${id} audio`, path };
}

async function createFiles(root, names) {
  for (const name of names) {
    const path = join(root, name);
    await fs.mkdir(dirname(path), { recursive: true });
    await fs.writeFile(path, "audio");
  }
}

test("scans root through depth six, applies the right ignores, and finds the closest FLP folder", async (t) => {
  const root = await temporaryDirectory(t);
  await createFiles(root, [
    "loose.flp",
    "on-root.WAV",
    "Backup/backup.aac",
    "Templates/template.ogg",
    "Project bones/bones.mp3",
    "Recorded/recorded.wav",
    "Sliced audio/slice.aiff",
    "Nest/Project.FLP",
    "Nest/Stems/vocals.mp3",
    "Nest/Version/edit.flp",
    "Nest/Version/Exports/version.mp3",
    "Nest/.git/hidden.wav",
    "Nest/Node_Modules/hidden.wav",
    "a/b/c/d/e/f/at-depth.wma",
    "a/b/c/d/e/f/g/below-depth.wav",
    "ignored.txt",
  ]);
  const target = location("primary", root);
  const primary = await scanLocationAudio(target, { isPrimary: true });
  assert.equal(AUDIO_SCAN_DEPTH, 6);
  assert.deepEqual(primary.health, { status: "available" });
  assert.equal(primary.truncated, false);
  const expectedNames = ["at-depth.wma", "on-root.WAV", "version.mp3", "vocals.mp3"];
  assert.deepEqual(primary.files.map(({ name }) => name).sort(), expectedNames);
  const byName = new Map(primary.files.map((file) => [file.name, file]));
  const rootAudio = byName.get("on-root.WAV");
  assert.equal(rootAudio.id, normalizePathForCompare(join(await fs.realpath(root), "on-root.WAV")));
  assert.equal(rootAudio.extension, ".wav");
  assert.equal(rootAudio.locationId, target.id);
  assert.equal(rootAudio.locationName, target.name);
  assert.equal(rootAudio.size, 5);
  assert.ok(rootAudio.modifiedAt > 0);
  assert.equal(rootAudio.projectName, basename(root));
  assert.equal(byName.get("vocals.mp3").projectFolder, join(root, "Nest"));
  assert.equal(byName.get("version.mp3").projectName, "Version");

  const saved = await scanLocationAudio(target);
  assert.deepEqual(saved.files.map(({ name }) => name).sort(), expectedNames);
  const shallow = await scanLocationAudio(target, { maxDepth: 0 });
  assert.deepEqual(
    shallow.files.map(({ name }) => name),
    ["on-root.WAV"],
  );
  const summary = await scanLocationSummary(root, { isPrimary: true, maxDepth: 1 });
  assert.equal(summary.audioCount, primary.files.length);
});

const mixedCaseSystemFolders = ["aUDio", "RENDERS", "sAMPLes", "rECORDED", "sliced AUDIO", "BACKUP", "tEMPLATES", "PROJECT Bones"];

test("skips FL Studio system folders throughout a primary location without a root FLP", async (t) => {
  const root = await temporaryDirectory(t);
  await createFiles(root, [
    ...mixedCaseSystemFolders.map((name) => `Collection/${name}/internal.wav`),
    "Collection/Session/Beat.flp",
    "Collection/Session/MyTrack.mp3",
    "Collection/Session/MyTrack.wav",
  ]);

  const target = location("primary", root);
  const [scan] = await scanAllLocationsAudio([target], target.id);
  assert.deepEqual(scan.files.map(({ name }) => name).sort(), ["MyTrack.mp3", "MyTrack.wav"]);
  const summary = await scanLocationSummary(root, { isPrimary: true, maxDepth: 3 });
  assert.equal(summary.audioCount, scan.files.length);
});

test("skips system folders under a discovered secondary project and keeps standalone audio", async (t) => {
  const root = await temporaryDirectory(t);
  const project = join(root, "Session");
  await createFiles(root, [
    ...mixedCaseSystemFolders.map((name) => `Session/${name}/internal.wav`),
    "Session/Exports/Audio/internal.wav",
    "Session/Beat.FLP",
    "Session/MyTrack.mp3",
    "Session/MyTrack.wav",
    "Renders/Standalone.wav",
  ]);

  const standalone = join(root, "Renders");
  const standaloneScan = await scanLocationAudio(location("standalone", standalone));
  assert.deepEqual(standaloneScan.files.map(({ name }) => name), ["Standalone.wav"]);
  assert.equal(standaloneScan.files[0].projectFolder, undefined);

  const [scan] = await scanAllLocationsAudio([location("saved", root)], "primary");
  assert.deepEqual(
    scan.files.map(({ name, projectFolder }) => [name, projectFolder]).sort(),
    [["MyTrack.mp3", project], ["MyTrack.wav", project], ["Standalone.wav", undefined]],
  );
  const summary = await scanLocationSummary(root, { maxDepth: 3 });
  assert.equal(summary.audioCount, scan.files.length);
});

test("deduplicates primary and overlapping roots while reporting unavailable locations", async (t) => {
  const root = await temporaryDirectory(t);
  await createFiles(root, ["a/inside.wav", "a/b/c/d/e/f/g/outside.wav"]);
  const primary = location("primary", root);
  const saved = location("saved", join(root, "a"));
  const missing = location("missing", join(root, "missing"));
  const file = location("file", join(root, "a", "inside.wav"));
  const copy = location("copy", root + sep);
  const scans = await scanAllLocationsAudio([saved, missing, file, copy, primary], primary.id);
  assert.deepEqual(
    scans.map((scan) => scan.location.id),
    ["primary", "saved", "missing", "file"],
  );
  assert.deepEqual(
    scans.map((scan) => scan.health.status),
    ["available", "available", "missing", "not-directory"],
  );
  assert.deepEqual(
    scans.map((scan) => scan.files.map(({ name }) => name)),
    [["inside.wav"], ["outside.wav"], [], []],
  );
  assert.equal(scans[0].files[0].projectFolder, undefined);
});

test("skips unreadable descendants and marks an unreadable root unavailable", async (t) => {
  const root = await temporaryDirectory(t);
  await createFiles(root, ["Available/Blocked/hidden.wav", "Available/Kept/audio.wav", "Blocked/hidden.wav"]);
  const blocked = [join(root, "Available", "Blocked"), join(root, "Blocked")];
  const readdir = fs.readdir;
  const mock = t.mock.method(fs, "readdir", (path, options) => {
    if (blocked.includes(path))
      return Promise.reject(Object.assign(new Error("Permission denied"), { code: "EACCES" }));
    return readdir(path, options);
  });
  syncBuiltinESMExports();
  try {
    const good = location("available", join(root, "Available"));
    const bad = location("blocked", join(root, "Blocked"));
    const [available, unavailable] = await scanAllLocationsAudio([good, bad], good.id);
    assert.deepEqual(available.health, { status: "available" });
    assert.deepEqual(
      available.files.map(({ name }) => name),
      ["audio.wav"],
    );
    assert.equal(unavailable.health.status, "inaccessible");
    assert.deepEqual(unavailable.files, []);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});

test("takes shallower files first and reports truncation only when it finds a file beyond the cap", async (t) => {
  const root = await temporaryDirectory(t);
  await createFiles(root, ["A/deep.wav", "B/deeper.wav", "root.wav"]);
  const target = location("capped", root);
  const capped = await scanLocationAudio(target, { cap: 1 });
  assert.deepEqual(
    capped.files.map(({ name }) => name),
    ["root.wav"],
  );
  assert.equal(capped.truncated, true);
  const exact = await scanLocationAudio(target, { cap: 3 });
  assert.equal(exact.files.length, 3);
  assert.equal(exact.truncated, false);
  assert.equal(AUDIO_SCAN_CAP, 5000);
});

test("puts hostile-looking audio paths only in an environment variable or a separate argument", () => {
  const path = "C:\\Projects\\weird '&;$(test) [a] #.wav";
  const windows = buildPreviewCommand(path, "win32", 35.5);
  assert.equal(windows.file, "powershell.exe");
  assert.deepEqual(windows.args.slice(0, -1), ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command"]);
  assert.ok(!windows.args.join(" ").includes(path));
  assert.match(windows.args.at(-1), /\$env:FLS_PREVIEW_PATH\b/u);
  assert.match(windows.args.at(-1), /\$env:FLS_PREVIEW_MAX_SECONDS\b/u);
  assert.deepEqual(windows.env, { FLS_PREVIEW_PATH: path, FLS_PREVIEW_MAX_SECONDS: "35.5" });
  assert.equal(buildPreviewCommand(path, "darwin", 35.5), undefined);
  assert.equal(buildPreviewCommand(path, "linux", 35.5), undefined);
});

test("builds the Windows stop command and rejects expired or invalid process IDs", () => {
  assert.deepEqual(buildStopCommand(420, "win32"), { file: "taskkill.exe", args: ["/PID", "420", "/T", "/F"] });
  assert.equal(buildStopCommand(420, "darwin"), undefined);
  assert.equal(buildStopCommand(-1, "win32"), undefined);
  const preview = { pid: 420, path: "/track.wav", startedAt: 1300, expiresAt: 3000 };
  assert.equal(shouldKill(preview, 2999), true);
  assert.equal(shouldKill(preview, 3000), false);
  assert.equal(shouldKill(preview, 3001), false);
  assert.equal(shouldKill({ ...preview, pid: -1 }, 2999), false);
  assert.equal(shouldKill(undefined, 2999), false);
});

test("keeps the Windows preview process running until stopped", { skip: process.platform !== "win32" }, async (t) => {
  const directory = await temporaryDirectory(t);
  const path = join(directory, "silent preview.wav");
  const seconds = 8;
  const wav = container("RIFF", "WAVE", [wavFormat(16), chunk("data", Buffer.alloc(176_400 * seconds))]);
  await fs.writeFile(path, wav);

  const preview = await startPreview(path, seconds);
  try {
    assert.ok(preview.expiresAt > preview.startedAt, "PowerShell exited before preview playback began");
    assert.doesNotThrow(() => process.kill(preview.pid, 0));
  } finally {
    await stopPreview(preview);
  }
  assert.throws(() => process.kill(preview.pid, 0), { code: "ESRCH" });
});
