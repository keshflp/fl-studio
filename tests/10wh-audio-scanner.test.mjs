import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
import test from "node:test";
import "./ts-resolve.mjs";

const { scanAllLocationsAudio, scanLocationAudio } = await import("../src/lib/audio-scanner.ts");

async function temporaryDirectory(t) {
  const directory = await fs.mkdtemp(join(tmpdir(), "fl-studio-audio-10wh-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

async function writeAudio(root, names) {
  for (const name of names) {
    const path = join(root, name);
    await fs.mkdir(dirname(path), { recursive: true });
    await fs.writeFile(path, "audio");
  }
}

test("preserves breadth-first order across chunks and truncates only on a successful stat past the cap", async (t) => {
  const root = await temporaryDirectory(t);
  const names = ["root-0.wav", "root-bad.wav", "root-1.wav"];
  for (let directory = 0; directory < 11; directory++) {
    names.push(`d${directory}/a.wav`, `d${directory}/bad.wav`, `d${directory}/b.wav`);
    if (directory % 3 === 0) names.push(`d${directory}/nested/c.wav`, `d${directory}/nested/bad.wav`);
  }
  await writeAudio(root, names);
  const onlyFailed = join(root, "only-failed");
  await writeAudio(onlyFailed, ["bad.wav"]);

  const realStat = fs.stat;
  const mock = t.mock.method(fs, "stat", (path, options) => {
    if (basename(path).endsWith("bad.wav")) {
      return Promise.reject(Object.assign(new Error("injected stat failure"), { code: "EACCES" }));
    }
    return realStat(path, options);
  });
  syncBuiltinESMExports();
  try {
    const location = { id: "primary", name: "Projects", path: root };
    const full = await scanLocationAudio(location, { isPrimary: true, cap: 1000 });
    assert.equal(full.truncated, false);
    assert.equal(full.files.length, 28);

    // Files are visited in BFS order without moving back to shallower levels.
    const depths = full.files.map(({ path }) => relative(root, path).split(sep).length);
    assert.deepEqual(
      depths,
      depths.toSorted((a, b) => a - b),
    );
    const rootNames = await fs.readdir(root, { withFileTypes: true });
    assert.deepEqual(
      full.files.filter(({ path }) => dirname(path) === root).map(({ name }) => name),
      rootNames
        .filter((entry) => entry.isFile() && entry.name.endsWith(".wav") && !entry.name.includes("bad"))
        .map(({ name }) => name),
    );

    for (const cap of [0, 1, 2, 7, 8, 9, 16, full.files.length - 1, full.files.length]) {
      const scan = await scanLocationAudio(location, { isPrimary: true, cap });
      assert.deepEqual(scan.files, full.files.slice(0, cap));
      assert.equal(scan.truncated, full.files.length > cap);
    }

    const failed = await scanLocationAudio({ id: "failed", name: "Failed", path: onlyFailed }, { cap: 0 });
    assert.equal(failed.truncated, false);
    assert.deepEqual(failed.files, []);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});

test("shares one sixteen-operation I/O budget across concurrent locations and scan calls", async (t) => {
  const root = await temporaryDirectory(t);
  const locations = [];
  for (let index = 0; index < 4; index++) {
    const path = join(root, `loc-${index}`);
    const names = ["root.wav"];
    for (let directory = 0; directory < 8; directory++) {
      names.push(`d${directory}/a.wav`, `d${directory}/b.wav`);
    }
    await writeAudio(path, names);
    locations.push({ id: index === 0 ? "primary" : `loc-${index}`, name: `Location ${index}`, path });
  }

  let active = 0;
  let peak = 0;
  const mocks = ["access", "readdir", "realpath", "stat"].map((name) => {
    const original = fs[name];
    return t.mock.method(fs, name, async (...args) => {
      active++;
      peak = Math.max(peak, active);
      try {
        await new Promise((resolve) => setTimeout(resolve, 2));
        return await original(...args);
      } finally {
        active--;
      }
    });
  });
  syncBuiltinESMExports();
  try {
    const call = () => scanAllLocationsAudio(locations, "primary");
    const runs = await Promise.all([call(), call(), call(), call()]);
    assert.ok(peak > 1, `expected overlapping audio I/O, saw peak ${peak}`);
    assert.ok(peak <= 16, `audio I/O peak ${peak} exceeded shared budget of 16`);
    assert.equal(active, 0);
    for (const scans of runs) {
      assert.equal(scans.length, locations.length);
      assert.equal(
        scans.reduce((count, scan) => count + scan.files.length, 0),
        locations.length * 17,
      );
    }
  } finally {
    for (const mock of mocks) mock.mock.restore();
    syncBuiltinESMExports();
  }
});
