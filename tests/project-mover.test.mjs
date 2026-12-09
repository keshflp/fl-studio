import assert from "node:assert/strict";
import { copyFile, cp, link, mkdir, mkdtemp, readFile, rm, stat, unlink, writeFile } from "node:fs/promises";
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

function createFakeTrash(trashed = []) {
  return async (targetPath) => {
    trashed.push(targetPath);
    await rm(targetPath, { recursive: true, force: true });
  };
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
  const trash = createFakeTrash();

  const folderOutcome = await moveProject(
    { name: "MyBeat", kind: "folder", path: join(sourceDir, "2026", "MyBeat"), locationId: source.id },
    source,
    dest,
    { trash },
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
    { trash },
  );
  assert.equal(fileOutcome.destinationPath, join(destDir, "Loose.flp"));
  assert.equal(fileOutcome.recordMove.fromRelativePath, "Loose.flp");
  assert.equal(fileOutcome.recordMove.toRelativePath, "Loose.flp");
  assert.equal(await readFile(join(destDir, "Loose.flp"), "utf8"), "loose-data");
  await assert.rejects(stat(join(sourceDir, "Loose.flp")), { code: "ENOENT" });
});

test("falls back to copy and trash on EXDEV without permanently deleting originals", async (t) => {
  const root = await temporaryDirectory(t);
  const sourceDir = join(root, "source");
  const destDir = join(root, "dest");
  await mkdir(destDir, { recursive: true });
  await createFiles(sourceDir, {
    "Cross/Cross.flp": "cross-data",
    "CrossLoose.flp": "cross-loose",
    "Locked.flp": "locked-file",
    "LockedFolder/Locked.flp": "locked-folder",
  });

  const source = { id: "src", name: "Source", path: sourceDir };
  const dest = { id: "dst", name: "Destination", path: destDir };
  const exdevError = () => Object.assign(new Error("cross-device link not permitted"), { code: "EXDEV" });
  const exdevOp = async () => {
    throw exdevError();
  };

  const trashed = [];
  const trash = createFakeTrash(trashed);

  await moveProject(
    { name: "Cross", kind: "folder", path: join(sourceDir, "Cross"), locationId: source.id },
    source,
    dest,
    { trash, rename: exdevOp, cp, rm },
  );
  assert.equal(await readFile(join(destDir, "Cross", "Cross.flp"), "utf8"), "cross-data");
  assert.deepEqual(trashed, [join(sourceDir, "Cross")]);

  await moveProject(
    { name: "CrossLoose", kind: "file", path: join(sourceDir, "CrossLoose.flp"), locationId: source.id },
    source,
    dest,
    { trash, link: exdevOp, copyFile, rm },
  );
  assert.equal(await readFile(join(destDir, "CrossLoose.flp"), "utf8"), "cross-loose");
  assert.deepEqual(trashed, [join(sourceDir, "Cross"), join(sourceDir, "CrossLoose.flp")]);

  // Single-file trash failure rolls back the destination copy cleanly.
  await assert.rejects(
    moveProject(
      { name: "Locked", kind: "file", path: join(sourceDir, "Locked.flp"), locationId: source.id },
      source,
      dest,
      {
        trash: async () => {
          throw new Error("Trash failed");
        },
        link: exdevOp,
        copyFile,
        rm,
      },
    ),
    /could not be moved to Trash/u,
  );
  assert.equal(await readFile(join(sourceDir, "Locked.flp"), "utf8"), "locked-file");
  await assert.rejects(stat(join(destDir, "Locked.flp")), { code: "ENOENT" });

  // Directory trash failure keeps the complete destination copy so no data is lost.
  await assert.rejects(
    moveProject(
      { name: "LockedFolder", kind: "folder", path: join(sourceDir, "LockedFolder"), locationId: source.id },
      source,
      dest,
      {
        trash: async () => {
          throw new Error("Trash failed");
        },
        rename: exdevOp,
        cp,
        rm,
      },
    ),
    /Review both folders/u,
  );
  assert.equal(await readFile(join(destDir, "LockedFolder", "Locked.flp"), "utf8"), "locked-folder");
});

test("refuses concurrent overwrites, existing empty directories, collisions, and self-moves", async (t) => {
  const root = await temporaryDirectory(t);
  const sourceA = join(root, "source-a");
  const sourceB = join(root, "source-b");
  const destDir = join(root, "dest");
  const nestedDestDir = join(sourceA, "Beat", "Sub");
  await createFiles(sourceA, {
    "Beat/Beat.flp": "beat",
    "Beat/Sub/keep.txt": "x",
    "Shared.flp": "from-a",
  });
  await createFiles(sourceB, {
    "Shared.flp": "from-b",
  });
  await mkdir(join(destDir, "EmptyCollision"), { recursive: true });
  await createFiles(sourceA, {
    "EmptyCollision/song.flp": "do-not-overwrite-empty",
  });
  await createFiles(destDir, {
    "Beat/existing.flp": "existing",
  });

  const locA = { id: "a", name: "Source A", path: sourceA };
  const locB = { id: "b", name: "Source B", path: sourceB };
  const dest = { id: "dst", name: "Destination", path: destDir };
  const nestedDest = { id: "nested", name: "Nested", path: nestedDestDir };
  const trash = createFakeTrash();
  const project = { name: "Beat", kind: "folder", path: join(sourceA, "Beat"), locationId: locA.id };

  await assert.rejects(moveProject(project, locA, locA, { trash }), /different destination/u);
  await assert.rejects(moveProject(project, locA, nestedDest, { trash }), /into itself/u);
  await assert.rejects(moveProject(project, locA, dest, { trash }), /already exists/u);
  await assert.rejects(
    moveProject(
      { name: "EmptyCollision", kind: "folder", path: join(sourceA, "EmptyCollision"), locationId: locA.id },
      locA,
      dest,
      { trash },
    ),
    /already exists/u,
  );

  // Concurrent moves targeting the same filename cannot overwrite each other.
  let releaseFirstLink;
  const firstLinkWaiting = new Promise((resolve) => {
    releaseFirstLink = resolve;
  });
  let linkCalls = 0;
  const results = await Promise.allSettled([
    moveProject({ name: "Shared", kind: "file", path: join(sourceA, "Shared.flp"), locationId: locA.id }, locA, dest, {
      trash,
      link: async (src, dst) => {
        linkCalls += 1;
        if (linkCalls === 1) await firstLinkWaiting;
        return link(src, dst);
      },
      unlink,
    }),
    (async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      const second = moveProject(
        { name: "Shared", kind: "file", path: join(sourceB, "Shared.flp"), locationId: locB.id },
        locB,
        dest,
        { trash },
      );
      releaseFirstLink();
      return second;
    })(),
  ]);
  assert.equal(results.filter((entry) => entry.status === "fulfilled").length, 1);
  assert.equal(results.filter((entry) => entry.status === "rejected").length, 1);
  assert.equal(await readFile(join(destDir, "Shared.flp"), "utf8"), "from-a");
  assert.equal(await readFile(join(sourceB, "Shared.flp"), "utf8"), "from-b");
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
  const outcome = await moveLocationProjects(source, dest, {
    primaryLocationId: "primary",
    deps: { trash: createFakeTrash() },
  });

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
