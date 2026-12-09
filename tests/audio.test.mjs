import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, sep } from "node:path";
import test from "node:test";
import "./ts-resolve.mjs";

const [
  { formatFromExtension, parseAudioFile, parseAudioHeader },
  { AUDIO_SCAN_CAP, AUDIO_SCAN_DEPTH, scanAllLocationsAudio, scanLocationAudio },
  { scanLocationSummary },
  { normalizePathForCompare },
] = await Promise.all([
  import("../src/lib/audio-metadata.ts"),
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

  // IEEE float (format tag 3) and WAVE_FORMAT_EXTENSIBLE PCM (0xfffe + subformat 1) compute uncompressed duration.
  const ieeeFmt = wavFormat(32);
  ieeeFmt.writeUInt16LE(3, 8);
  const ieeeWav = container("RIFF", "WAVE", [ieeeFmt, chunk("data", Buffer.alloc(352_800))]);
  assert.deepEqual(parseAudioHeader(ieeeWav, ieeeWav.length, "wav"), {
    format: "wav",
    sampleRate: 44_100,
    bitDepth: 32,
    channels: 2,
    durationSeconds: 1,
  });

  const extFmt = Buffer.alloc(40);
  extFmt.writeUInt16LE(0xfffe, 0);
  extFmt.writeUInt16LE(2, 2);
  extFmt.writeUInt32LE(48_000, 4);
  extFmt.writeUInt16LE(24, 14);
  extFmt.writeUInt16LE(1, 24);
  const extWav = container("RIFF", "WAVE", [chunk("fmt ", extFmt), chunk("data", Buffer.alloc(288_000))]);
  assert.deepEqual(parseAudioHeader(extWav, extWav.length, "wav"), {
    format: "wav",
    sampleRate: 48_000,
    bitDepth: 24,
    channels: 2,
    durationSeconds: 1,
  });

  // Compressed WAV (e.g. MS ADPCM format tag 2) omits durationSeconds rather than reporting a wrong uncompressed length.
  const adpcmFmt = wavFormat(4);
  adpcmFmt.writeUInt16LE(2, 8);
  const adpcmWav = container("RIFF", "WAVE", [adpcmFmt, chunk("data", Buffer.alloc(44_100))]);
  assert.deepEqual(parseAudioHeader(adpcmWav, adpcmWav.length, "wav"), {
    format: "wav",
    sampleRate: 44_100,
    bitDepth: 4,
    channels: 2,
  });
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

test("scans root through depth six, applies the right ignores, and groups nested project folders under the outer project", async (t) => {
  const root = await temporaryDirectory(t);
  await createFiles(root, [
    "loose.flp",
    "on-root.WAV",
    "Backup/backup.aac",
    "Backups/backups.aac",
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
  assert.equal(rootAudio.projectIsRoot, true);
  assert.equal(byName.get("vocals.mp3").projectFolder, join(root, "Nest"));
  assert.equal(byName.get("vocals.mp3").projectIsRoot, undefined);
  assert.equal(byName.get("version.mp3").projectFolder, join(root, "Nest"));
  assert.equal(byName.get("version.mp3").projectName, "Nest");

  // Directly registering a folder with its own FLP applies project exclusions and scanRenders.
  const saved = await scanLocationAudio(target);
  assert.deepEqual(
    saved.files.map(({ name }) => name).sort(),
    ["at-depth.wma", "on-root.WAV", "version.mp3", "vocals.mp3"],
  );
  const directProject = join(await temporaryDirectory(t), "DirectProject");
  await createFiles(directProject, [
    "Direct.flp",
    "bounce.wav",
    "Renders/mix.wav",
    "Samples/kick.wav",
    "Masters/final.wav",
  ]);
  const directWithRenders = await scanLocationAudio(location("direct", directProject), { scanRenders: true });
  assert.deepEqual(directWithRenders.files.map(({ name }) => name).sort(), ["bounce.wav", "final.wav", "mix.wav"]);
  const directWithoutRenders = await scanLocationAudio(location("direct", directProject), { scanRenders: false });
  assert.deepEqual(directWithoutRenders.files.map(({ name }) => name).sort(), ["bounce.wav", "final.wav"]);
  const shallow = await scanLocationAudio(target, { maxDepth: 0 });
  assert.deepEqual(
    shallow.files.map(({ name }) => name),
    ["on-root.WAV"],
  );
  const summary = await scanLocationSummary(root, { isPrimary: true, maxDepth: 1 });
  assert.equal(summary.audioCount, primary.files.length);
});

const builtInProjectFolders = ["BACKUP", "Backups", "tEMPLATES", "PROJECT Bones", "Samples", "Audio", "Recorded", "Sliced audio"];

test("skips built-in FL Studio project subfolders, respects scanRenders, and keeps custom subfolders", async (t) => {
  const root = await temporaryDirectory(t);
  await createFiles(root, [
    ...builtInProjectFolders.map((name) => `Collection/Session/${name}/internal.wav`),
    "Sliced audio/root-slice.wav",
    "Recorded/root-rec.wav",
    "Collection/Session/Beat.flp",
    "Collection/Session/MyTrack.mp3",
    "Collection/Session/Renders/mix.wav",
    "Collection/Session/Masters/final.wav",
  ]);

  const target = location("primary", root);
  const [withRenders] = await scanAllLocationsAudio([target], target.id, { scanRenders: true });
  assert.deepEqual(withRenders.files.map(({ name }) => name).sort(), ["MyTrack.mp3", "final.wav", "mix.wav"]);
  const summaryWithRenders = await scanLocationSummary(root, { isPrimary: true, maxDepth: 3, scanRenders: true });
  assert.equal(summaryWithRenders.audioCount, withRenders.files.length);

  const [withoutRenders] = await scanAllLocationsAudio([target], target.id, { scanRenders: false });
  assert.deepEqual(withoutRenders.files.map(({ name }) => name).sort(), ["MyTrack.mp3", "final.wav"]);
  const summaryWithoutRenders = await scanLocationSummary(root, { isPrimary: true, maxDepth: 3, scanRenders: false });
  assert.equal(summaryWithoutRenders.audioCount, withoutRenders.files.length);
});

test("skips built-in asset folders inside secondary projects and scoped project scans while keeping standalone libraries intact", async (t) => {
  const root = await temporaryDirectory(t);
  const project = join(root, "Session");
  await createFiles(root, [
    ...builtInProjectFolders.map((name) => `Session/${name}/internal.wav`),
    "Session/Beat.FLP",
    "Session/MyTrack.mp3",
    "Session/Renders/mix.wav",
    "Session/Bounces/alt.mp3",
    "Samples/StandaloneKick.wav",
    "Renders/Standalone.wav",
  ]);

  const standalone = join(root, "Samples");
  const standaloneScan = await scanLocationAudio(location("standalone", standalone));
  assert.deepEqual(standaloneScan.files.map(({ name }) => name), ["StandaloneKick.wav"]);
  assert.equal(standaloneScan.files[0].projectFolder, undefined);

  const [scan] = await scanAllLocationsAudio([location("saved", root)], "primary", { scanRenders: true });
  assert.deepEqual(
    scan.files.map(({ name, projectFolder }) => [name, projectFolder]).sort(),
    [
      ["MyTrack.mp3", project],
      ["Standalone.wav", undefined],
      ["StandaloneKick.wav", undefined],
      ["alt.mp3", project],
      ["mix.wav", project],
    ],
  );
  const summary = await scanLocationSummary(root, { maxDepth: 3, scanRenders: true });
  assert.equal(summary.audioCount, scan.files.length);

  const [scoped] = await scanAllLocationsAudio([location("scoped", project)], "primary", {
    isProjectScope: true,
    scanRenders: false,
  });
  assert.deepEqual(
    scoped.files.map(({ name, projectFolder }) => [name, projectFolder]).sort(),
    [
      ["MyTrack.mp3", project],
      ["alt.mp3", project],
    ],
  );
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
