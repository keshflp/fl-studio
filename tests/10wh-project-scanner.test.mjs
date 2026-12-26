import assert from "node:assert/strict";
import fs, { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import "./ts-resolve.mjs";

const { discoverProjectFiles } = await import("../src/lib/project-scanner.ts");

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "fl-projects-"));
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    return rm(root, { recursive: true, force: true });
  });
  return root;
}

test("returns subtrees in directory order when the second project finishes first", { timeout: 5000 }, async (t) => {
  const root = await fixture(t);
  for (const name of ["Alpha", "Beta"]) {
    await mkdir(join(root, name, "Song"), { recursive: true });
    await writeFile(join(root, name, "Song", "v1.flp"), "");
  }
  const order = await fs.readdir(root);
  const { promise, resolve } = Promise.withResolvers();
  const stat = fs.stat;
  t.mock.method(fs, "stat", async (path) => {
    if (path === join(root, order[0], "Song", "v1.flp")) await promise;
    const result = await stat(path);
    if (path === join(root, order[1], "Song", "v1.flp")) resolve();
    return result;
  });
  syncBuiltinESMExports();
  const scan = await discoverProjectFiles(root, 2, []);
  assert.deepEqual(
    scan.folders.map((folder) => folder.path),
    order.map((name) => join(root, name, "Song")),
  );
  assert.equal(scan.incomplete, false);
});

test("concurrent scans share a filesystem budget and retain every file", async (t) => {
  const root = await fixture(t);
  for (let i = 0; i < 48; i++) await writeFile(join(root, i + ".flp"), "");
  const stat = fs.stat;
  let active = 0,
    peak = 0;
  t.mock.method(fs, "stat", async (path) => {
    peak = Math.max(peak, ++active);
    try {
      return await stat(path);
    } finally {
      active--;
    }
  });
  syncBuiltinESMExports();
  const scans = await Promise.all(Array.from({ length: 4 }, () => discoverProjectFiles(root, 1, [])));
  for (const scan of scans) assert.equal(scan.looseFiles.length, 48);
  assert.ok(peak > 1 && peak <= 32, `peak concurrent stats: ${peak}`);
});
