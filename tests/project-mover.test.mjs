import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import "./ts-resolve.mjs";

const [{ moveProject, moveLocationProjects }] = await Promise.all([import("../src/lib/project-mover.ts")]);

async function temporaryDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), "fl-studio-mover-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function createFiles(root, files) {
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = join(root, relativePath);
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, content);
  }
}

test("moves a folder project and a loose FLP project across locations and computes record moves", async (t) => {
  const root = await temporaryDirectory(t);
  const sourceDir = join(root, "source");
  const destDir = join(root, "dest");
  await mkdir(destDir, { recursive: true });
  await createFiles(sourceDir, {
    "2026/MyBeat/MyBeat.flp": "flp-data",
    "2026/MyBeat/bounce.wav": "wav-data",
    "Loose.flp": "loose-data",
  });

  const source = { id: "src", name: "Source", path: sourceDir };
  const dest = { id: "dst", name: "Destination", path: destDir };

  const folderOutcome = await moveProject(
    { name: "MyBeat", kind: "folder", path: join(sourceDir, "2026", "MyBeat"), locationId: source.id },
    source,
    dest,
  );
  assert.equal(folderOutcome.destinationPath, join(destDir, "MyBeat"));
  assert.deepEqual(folderOutcome.recordMove, {
    fromLocationId: "src",
    fromRelativePath: "2026/MyBeat",
    toLocationId: "dst",
    toRelativePath: "MyBeat",
    projectName: "MyBeat",
  });
  assert.equal(await readFile(join(destDir, "MyBeat", "MyBeat.flp"), "utf8"), "flp-data");
  await assert.rejects(stat(join(sourceDir, "2026", "MyBeat")), { code: "ENOENT" });

  const fileOutcome = await moveProject(
    { name: "Loose", kind: "file", path: join(sourceDir, "Loose.flp"), locationId: source.id },
    source,
    dest,
  );
  assert.equal(fileOutcome.destinationPath, join(destDir, "Loose.flp"));
  assert.equal(fileOutcome.recordMove.fromRelativePath, "Loose.flp");
  assert.equal(fileOutcome.recordMove.toRelativePath, "Loose.flp");
  assert.equal(await readFile(join(destDir, "Loose.flp"), "utf8"), "loose-data");
  await assert.rejects(stat(join(sourceDir, "Loose.flp")), { code: "ENOENT" });
});

test("falls back to copy and remove on EXDEV and protects files when cleanup fails", async (t) => {
  const root = await temporaryDirectory(t);
  const sourceDir = join(root, "source");
  const destDir = join(root, "dest");
  await mkdir(destDir, { recursive: true });
  await createFiles(sourceDir, {
    "Cross/Cross.flp": "cross-data",
    "Locked.flp": "locked-file",
    "LockedFolder/Locked.flp": "locked-folder",
  });

  const source = { id: "src", name: "Source", path: sourceDir };
  const dest = { id: "dst", name: "Destination", path: destDir };
  const exdevRename = async () => {
    const error = new Error("cross-device link not permitted");
    error.code = "EXDEV";
    throw error;
  };

  await moveProject(
    { name: "Cross", kind: "folder", path: join(sourceDir, "Cross"), locationId: source.id },
    source,
    dest,
    { rename: exdevRename, cp, rm },
  );
  assert.equal(await readFile(join(destDir, "Cross", "Cross.flp"), "utf8"), "cross-data");
  await assert.rejects(stat(join(sourceDir, "Cross")), { code: "ENOENT" });

  // Single-file remove failure rolls back the destination copy cleanly.
  await assert.rejects(
    moveProject({ name: "Locked", kind: "file", path: join(sourceDir, "Locked.flp"), locationId: source.id }, source, dest, {
      rename: exdevRename,
      cp,
      rm: async (targetPath, options) => {
        if (targetPath === join(sourceDir, "Locked.flp")) throw new Error("EBUSY");
        return rm(targetPath, options);
      },
    }),
    /original could not be removed/u,
  );
  assert.equal(await readFile(join(sourceDir, "Locked.flp"), "utf8"), "locked-file");
  await assert.rejects(stat(join(destDir, "Locked.flp")), { code: "ENOENT" });

  // Directory remove failure keeps the complete destination copy so no data is lost.
  await assert.rejects(
    moveProject(
      { name: "LockedFolder", kind: "folder", path: join(sourceDir, "LockedFolder"), locationId: source.id },
      source,
      dest,
      {
        rename: exdevRename,
        cp,
        rm: async (targetPath, options) => {
          if (targetPath === join(sourceDir, "LockedFolder")) throw new Error("EBUSY");
          return rm(targetPath, options);
        },
      },
    ),
    /Review both folders/u,
  );
  assert.equal(await readFile(join(destDir, "LockedFolder", "Locked.flp"), "utf8"), "locked-folder");
});

test("rejects collisions, same-location moves, and moving a project folder into itself", async (t) => {
  const root = await temporaryDirectory(t);
  const sourceDir = join(root, "source");
  const destDir = join(root, "dest");
  const nestedDestDir = join(sourceDir, "Beat", "Sub");
  await createFiles(sourceDir, {
    "Beat/Beat.flp": "beat",
    "Beat/Sub/keep.txt": "x",
  });
  await createFiles(destDir, {
    "Beat/existing.flp": "existing",
  });

  const source = { id: "src", name: "Source", path: sourceDir };
  const dest = { id: "dst", name: "Destination", path: destDir };
  const nestedDest = { id: "nested", name: "Nested", path: nestedDestDir };
  const project = { name: "Beat", kind: "folder", path: join(sourceDir, "Beat"), locationId: source.id };

  await assert.rejects(moveProject(project, source, source), /different destination/u);
  await assert.rejects(moveProject(project, source, nestedDest), /into itself/u);
  await assert.rejects(moveProject(project, source, dest), /already exists/u);
});

test("moves all discovered location projects while reporting collisions without blocking other projects", async (t) => {
  const root = await temporaryDirectory(t);
  const sourceDir = join(root, "source");
  const destDir = join(root, "dest");
  await createFiles(sourceDir, {
    "Good/Good.flp": "good",
    "Collide/Collide.flp": "source-collide",
    "Loose.flp": "loose",
  });
  await createFiles(destDir, {
    "Collide/existing.flp": "dest-collide",
  });

  const source = { id: "src", name: "Source", path: sourceDir };
  const dest = { id: "dst", name: "Destination", path: destDir };
  const outcome = await moveLocationProjects(source, dest, { primaryLocationId: "primary" });

  assert.deepEqual(
    outcome.moved.map(({ project }) => project.name).sort(),
    ["Good", "Loose"],
  );
  assert.deepEqual(
    outcome.failed.map(({ project }) => project.name),
    ["Collide"],
  );
  assert.equal(await readFile(join(destDir, "Good", "Good.flp"), "utf8"), "good");
  assert.equal(await readFile(join(destDir, "Loose.flp"), "utf8"), "loose");
  assert.equal(await readFile(join(sourceDir, "Collide", "Collide.flp"), "utf8"), "source-collide");
});
