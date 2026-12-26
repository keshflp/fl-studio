import assert from "node:assert/strict";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import "./ts-resolve.mjs";

const [
  { isEmptyRecord, normalizeTags },
  { parseProjectRecords },
  {
    matchProjectRecords,
    moveProjectRecords,
    projectRecordKey,
    relativeProjectPath,
    removeProjectRecordsForLocation,
    removeTagFromRecords,
    upsertProjectRecord,
  },
  { scanLocationProjects },
  { filterAndSortProjects },
] = await Promise.all([
  import("../src/models/project-record.ts"),
  import("../src/repositories/project-record-parse.ts"),
  import("../src/lib/project-records.ts"),
  import("../src/lib/project-scanner.ts"),
  import("../src/lib/project-search.ts"),
]);

const empty = { tags: [], pinned: false, favorite: false };
const album = {
  ...empty,
  id: "889e651f-a887-423d-a2cd-7906982b3674",
  locationId: "library",
  relativePath: "2026/Album",
  name: "Album",
  tags: ["wip"],
  updatedAt: 10,
};
const anotherId = "bb261064-5ea7-42ba-8a97-31a2f673dd24";

function scan(id, path, projects, health = { status: "available" }) {
  const location = { id, path, name: id };
  return {
    location,
    health,
    projects: projects.map(({ path, name }) => ({ id: path, path, name, locationId: id })),
  };
}

test("normalizes tags and recognizes an empty record", () => {
  assert.deepEqual(normalizeTags(["  LoOP", " NEW\t \n IDEAS ", "", "Loop ", "new ideas", "Placed"]), [
    "loop",
    "new ideas",
    "placed",
  ]);
  assert.equal(isEmptyRecord(empty), true);
  for (const values of [{ tags: ["wip"] }, { pinned: true }, { favorite: true }]) {
    assert.equal(isEmptyRecord({ ...empty, ...values }), false);
  }
});

test("parses stored records and normalizes tags when reading", () => {
  const data = { ...album, tags: [" WIP ", "first   draft"], pinned: true, favorite: true };
  assert.deepEqual(parseProjectRecords(JSON.stringify([data]), "Stored records"), [
    { ...album, tags: ["first draft", "wip"], pinned: true, favorite: true },
  ]);
  assert.deepEqual(parseProjectRecords("[]", "Stored records"), []);
});

test("rejects invalid JSON, wrong field types, unsafe paths, and duplicate IDs", () => {
  const parse = (text) => parseProjectRecords(text, "Stored records");
  assert.throws(() => parse("["), /Stored records is not valid JSON.*left unchanged/);
  assert.throws(() => parse(JSON.stringify(album)), /unexpected shape/);
  for (const data of [
    { id: "not-a-uuid" },
    { locationId: "" },
    { name: 5 },
    { relativePath: "../elsewhere" },
    { relativePath: "/elsewhere" },
    { relativePath: "folder/../elsewhere" },
    { tags: [false] },
    { pinned: 1 },
    { favorite: "yes" },
    { updatedAt: "yesterday" },
  ]) {
    assert.throws(
      () => parse(JSON.stringify([{ ...album, ...data }])),
      /Stored records.*unexpected shape.*left unchanged/,
    );
  }
  assert.throws(() => parse(JSON.stringify([album, { ...album, id: album.id.toUpperCase() }])), /duplicate identities/);
});

test("matches by location and relative path even if the project name has changed", () => {
  const samePath = { path: "/library/2026/Album", name: "Renamed" };
  const otherLocation = { path: "/elsewhere/2026/Album", name: "Album" };
  const scans = [scan("elsewhere", "/elsewhere", [otherLocation]), scan("library", "/library", [samePath])];
  const result = matchProjectRecords([album], scans, { platform: "darwin" });
  assert.deepEqual([...result.byProjectId], [[samePath.path, album]]);
  assert.deepEqual(result.relinked, []);
});

test("matches record keys using each platform's case and normalization rules", () => {
  const project = { path: "C:\\LIBRARY\\2026\\ALBUM", name: "Different name" };
  const windowsScan = scan("library", "c:\\Library", [project]);
  assert.equal(relativeProjectPath(windowsScan.location.path, project.path, "win32"), "2026/ALBUM");
  assert.deepEqual(
    [...matchProjectRecords([album], [windowsScan], { platform: "win32" }).byProjectId],
    [[project.path, album]],
  );
  assert.equal(projectRecordKey("library", "2026/Album", "linux"), "library\0" + "2026/Album");
  const linuxScan = scan("library", "/library", [{ ...project, path: "/library/2026/ALBUM" }]);
  assert.equal(matchProjectRecords([album], [linuxScan], { platform: "linux" }).byProjectId.size, 0);

  const record = { ...album, relativePath: "2026/Café" };
  const macProject = { ...project, path: "/library/2026/CAFE\u0301" };
  const macScan = scan("library", "/library", [macProject]);
  assert.equal(projectRecordKey("library", "2026/CAFE\u0301", "darwin"), "library\0" + "2026/café");
  assert.equal(
    matchProjectRecords([record], [macScan], { platform: "darwin" }).byProjectId.get(macProject.path),
    record,
  );
});

test("keeps loose project metadata attached when the location root moves", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "fl-studio-organization-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const oldRoot = join(temp, "old");
  const newRoot = join(temp, "new");
  await mkdir(oldRoot);
  await writeFile(join(oldRoot, "Sketch.flp"), "");
  const location = { id: "library", name: "Library", path: oldRoot };
  const original = await scanLocationProjects(location);
  const records = upsertProjectRecord([], original.projects[0], oldRoot, { ...empty, pinned: true });
  assert.equal(records[0].relativePath, "Sketch.flp");

  await rename(oldRoot, newRoot);
  const moved = await scanLocationProjects({ ...location, path: newRoot });
  const match = matchProjectRecords(records, [moved]);
  assert.equal(match.byProjectId.get(moved.projects[0].id), records[0]);
  assert.deepEqual(match.relinked, []);
});

test("relinks a unique missing record to an unclaimed project in another location", () => {
  const claimed = { ...album, id: anotherId, relativePath: "Album" };
  const moved = { path: "/archive/New/ALBUM", name: "ALBUM" };
  const scans = [
    scan("library", "/library", [{ path: "/library/Album", name: "Album" }]),
    scan("archive", "/archive", [moved]),
  ];
  const records = [album, claimed];
  const result = matchProjectRecords(records, scans, { platform: "darwin" });
  const updated = { ...album, locationId: "archive", relativePath: "New/ALBUM", name: "ALBUM" };
  assert.deepEqual(result.relinked, [updated]);
  assert.equal(result.byProjectId.get("/library/Album"), claimed);
  assert.deepEqual(result.byProjectId.get(moved.path), updated);
  assert.equal(records[0].relativePath, "2026/Album");
  assert.deepEqual(matchProjectRecords([updated, claimed], scans, { platform: "darwin" }).relinked, []);
});

test("does not relink records belonging to a removed location", () => {
  const moved = { path: "/archive/New/Album", name: "Album" };
  const result = matchProjectRecords([album], [scan("archive", "/archive", [moved])], { platform: "darwin" });
  assert.equal(result.byProjectId.size, 0);
  assert.deepEqual(result.relinked, []);
});

test("does not relink if either side of a name match is ambiguous", () => {
  const duplicate = { ...album, id: anotherId, relativePath: "Old/ALBUM", name: "ALBUM" };
  const moved = { path: "/archive/New/Album", name: "Album" };
  for (const [records, projects] of [
    [[album, duplicate], [moved]],
    [[album], [moved, { path: "/archive/Other/ALBUM", name: "ALBUM" }]],
  ]) {
    const result = matchProjectRecords(records, [scan("archive", "/archive", projects)], { platform: "darwin" });
    assert.equal(result.byProjectId.size, 0);
    assert.deepEqual(result.relinked, []);
  }
});

test("keeps an exact match but skips relinking when any location is unavailable", () => {
  const exact = { ...album, id: anotherId, locationId: "archive", relativePath: "Other", name: "Other" };
  const other = { path: "/archive/Other", name: "Other" };
  const scans = [
    scan("library", "/library", [], { status: "missing", message: "Disconnected" }),
    scan("archive", "/archive", [{ path: "/archive/Album", name: "Album" }, other]),
  ];
  const result = matchProjectRecords([album, exact], scans, { platform: "darwin" });
  assert.deepEqual([...result.byProjectId], [[other.path, exact]]);
  assert.deepEqual(result.relinked, []);

  const partialScans = [
    { ...scan("library", "/library", []), incomplete: true },
    scan("archive", "/archive", [{ path: "/archive/Album", name: "Album" }, other]),
  ];
  const partialResult = matchProjectRecords([album, exact], partialScans, { platform: "darwin" });
  assert.deepEqual([...partialResult.byProjectId], [[other.path, exact]]);
  assert.deepEqual(partialResult.relinked, []);
});

test("upserts normalized records with stable IDs and deletes empty records", () => {
  const root = join(tmpdir(), "library");
  const project = { id: "path-id", locationId: "library", path: join(root, "Loose.flp"), name: "Loose" };
  const created = upsertProjectRecord([album], project, root, { ...empty, tags: [" LOOP ", "Loop"] }, undefined, 20);
  assert.deepEqual(created[1], {
    id: created[1].id,
    relativePath: "Loose.flp",
    locationId: "library",
    name: "Loose",
    tags: ["loop"],
    pinned: false,
    favorite: false,
    updatedAt: 20,
  });
  assert.notEqual(created[1].id, project.id);
  assert.doesNotThrow(() => parseProjectRecords(JSON.stringify(created), "Stored records"));

  const updated = upsertProjectRecord(created, project, root, { ...empty, pinned: true }, undefined, 21);
  assert.equal(updated.length, 2);
  assert.equal(updated[1].id, created[1].id);
  assert.equal(updated[1].updatedAt, 21);
  assert.equal(updated[1].pinned, true);
  assert.deepEqual(upsertProjectRecord(updated, project, root, { ...empty, tags: [" "] }), [album]);
  assert.deepEqual(upsertProjectRecord([album], project, root, empty), [album]);

  const updatedAfterMove = upsertProjectRecord([album], project, root, { ...empty, pinned: true }, album, 22);
  assert.deepEqual(
    updatedAfterMove.map(({ id, relativePath }) => [id, relativePath]),
    [[album.id, "Loose.flp"]],
  );
});

test("removes a deleted tag across all records while preserving pinned and favorited records", () => {
  const onlyTag = { ...album, tags: ["wip"], pinned: false, favorite: false };
  const keptByFavorite = { ...album, id: anotherId, tags: ["wip"], pinned: false, favorite: true };
  const keptByOtherTag = {
    ...album,
    id: "cc261064-5ea7-42ba-8a97-31a2f673dd24",
    tags: ["beat", "wip"],
    pinned: false,
    favorite: false,
  };
  const untouched = {
    ...album,
    id: "dd261064-5ea7-42ba-8a97-31a2f673dd24",
    tags: ["loop"],
    pinned: true,
    favorite: false,
  };

  const result = removeTagFromRecords([onlyTag, keptByFavorite, keptByOtherTag, untouched], "wip", 99);
  assert.deepEqual(result, [
    { ...keptByFavorite, tags: [], updatedAt: 99 },
    { ...keptByOtherTag, tags: ["beat"], updatedAt: 99 },
    untouched,
  ]);
});

test("rebinds moved project records and prunes records for removed locations", () => {
  const staleDestination = {
    ...album,
    id: anotherId,
    locationId: "archive",
    relativePath: "Album",
    tags: ["stale"],
    pinned: false,
  };
  const untouched = {
    ...album,
    id: "cc261064-5ea7-42ba-8a97-31a2f673dd24",
    locationId: "other",
    relativePath: "Keep",
    name: "Keep",
  };
  const records = [album, staleDestination, untouched];
  const moved = moveProjectRecords(
    records,
    [
      {
        fromLocationId: "library",
        fromRelativePath: "2026/Album",
        toLocationId: "archive",
        toRelativePath: "Album",
        projectName: "Album",
      },
    ],
    500,
    "darwin",
  );
  assert.notEqual(moved, records);
  assert.deepEqual(moved, [{ ...album, locationId: "archive", relativePath: "Album", updatedAt: 500 }, untouched]);
  assert.deepEqual(records, [album, staleDestination, untouched]);

  assert.deepEqual(removeProjectRecordsForLocation(moved, "archive"), [untouched]);
  assert.deepEqual(removeProjectRecordsForLocation(moved, "missing"), moved);
});

test("returns the same records array when moves leave saved records unchanged", () => {
  const records = [album];
  const moves = [
    {
      fromLocationId: "library",
      fromRelativePath: "Untracked",
      toLocationId: "archive",
      toRelativePath: "Untracked",
      projectName: "Untracked",
    },
    {
      fromLocationId: "library",
      fromRelativePath: "Other",
      toLocationId: "archive",
      toRelativePath: "Other",
      projectName: "Other",
    },
  ];

  assert.equal(moveProjectRecords(records, []), records);
  assert.equal(moveProjectRecords(records, moves, 500, "darwin"), records);
  assert.deepEqual(records, [album]);

  const emptyRecords = [];
  assert.equal(moveProjectRecords(emptyRecords, moves, 500, "darwin"), emptyRecords);
  assert.equal(moveProjectRecords(emptyRecords, [], 500, "darwin"), emptyRecords);
});

test("removes a stale destination record even when the moved source project is untracked", () => {
  const staleDestination = {
    ...album,
    id: anotherId,
    locationId: "archive",
    relativePath: "Untracked",
    name: "Untracked",
    tags: ["stale"],
  };
  const untouched = {
    ...album,
    id: "cc261064-5ea7-42ba-8a97-31a2f673dd24",
    locationId: "other",
    relativePath: "Keep",
    name: "Keep",
  };
  const records = [staleDestination, untouched];
  const moved = moveProjectRecords(
    records,
    [
      {
        fromLocationId: "library",
        fromRelativePath: "Untracked",
        toLocationId: "archive",
        toRelativePath: "Untracked",
        projectName: "Untracked",
      },
    ],
    500,
    "darwin",
  );

  assert.notEqual(moved, records);
  assert.deepEqual(moved, [untouched]);
  assert.deepEqual(records, [staleDestination, untouched]);
});

function searchable(name, modifiedAt, fields = {}) {
  return { name, modifiedAt, locationName: "Library", files: [], ...fields };
}

test("matches #tokens only against exact or prefix tags and ignores a bare #", () => {
  const prefix = searchable("Ideas", 3, { tags: ["placed soon"], pinned: true });
  const exact = searchable("Track", 1, { tags: ["placed"] });
  const inText = searchable("Placed", 2, { extraTerms: ["placed"], tags: ["unplaced", "plcaed"] });
  const projects = [prefix, inText, exact];
  const sort = { field: "date", direction: "desc" };
  assert.deepEqual(filterAndSortProjects(projects, "#PLACED #", sort), [exact, prefix]);
  assert.deepEqual(filterAndSortProjects(projects, "#pla", sort), [prefix, exact]);
  assert.deepEqual(filterAndSortProjects(projects, "#laced", sort), []);
  assert.deepEqual(filterAndSortProjects(projects, "#plca", sort), [inText]);
  assert.deepEqual(filterAndSortProjects(projects, "#", sort), [prefix, inText, exact]);
});

test("searches tags and notes alongside project names", () => {
  const target = searchable("John Ferrari", 20, {
    tags: ["starter"],
    extraTerms: ["starter", "Needs a bridge"],
  });
  const another = searchable("John Ferrari Demo", 30, {
    tags: ["loop"],
    extraTerms: ["loop", "Needs a bridge"],
  });
  const projects = [another, target];
  const sort = { field: "date", direction: "desc" };
  assert.deepEqual(filterAndSortProjects(projects, "rari starter bridge", sort), [target]);
  assert.deepEqual(filterAndSortProjects(projects, "#sta bridge rari", sort), [target]);
  assert.deepEqual(filterAndSortProjects(projects, "#bridge", sort), []);
});

test("pinned projects come first under each sort mode, with search score taking priority", () => {
  const exact = searchable("Bass", 50);
  const old = searchable("Bass Zebra", 10, { pinned: true });
  const recent = searchable("Bass Amber", 40, { pinned: true });
  const normal = searchable("Bass Bronze", 20);
  const projects = [normal, old, exact, recent];
  for (const [sort, first, second, rest] of [
    [{ field: "date", direction: "desc" }, recent, old, [exact, normal]],
    [{ field: "date", direction: "asc" }, old, recent, [normal, exact]],
    [{ field: "name", direction: "asc" }, recent, old, [exact, normal]],
    [{ field: "name", direction: "desc" }, old, recent, [normal, exact]],
  ]) {
    assert.deepEqual(filterAndSortProjects(projects, "", sort), [first, second, ...rest]);
    assert.deepEqual(filterAndSortProjects(projects, "bass", sort), [exact, first, second, normal]);
  }
  assert.deepEqual(projects, [normal, old, exact, recent]);
});
