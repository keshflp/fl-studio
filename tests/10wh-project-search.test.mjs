import assert from "node:assert/strict";
import test from "node:test";
import "./ts-resolve.mjs";

const { filterAndSortProjects } = await import("../src/lib/project-search.ts");

const project = (name, modifiedAt, pinned = false) => ({ name, modifiedAt, pinned });

test("date sort uses dates before names and falls back to base then normal collation on ties", () => {
  const sort = { field: "date", direction: "desc" };
  const older = project("Aardvark", 10);
  const newer = project("Zebra", 20);
  assert.deepEqual(filterAndSortProjects([older, newer], "", sort), [newer, older]);

  const lower = project("cafe", 30);
  const accented = project("café", 30);
  const upper = project("CAFE", 30);
  assert.deepEqual(filterAndSortProjects([upper, accented, lower], "", sort), [lower, upper, accented]);
});

test("name sort preserves direction, date tiebreak, and pinned priority", () => {
  const pinned = project("Zebra", 1, true);
  const recent = project("cafe", 20);
  const older = project("café", 10);
  const upper = project("CAFE", 30);
  assert.deepEqual(filterAndSortProjects([upper, older, pinned, recent], "", { field: "name", direction: "asc" }), [
    pinned,
    recent,
    upper,
    older,
  ]);
  assert.deepEqual(filterAndSortProjects([upper, older, pinned, recent], "", { field: "name", direction: "desc" }), [
    pinned,
    older,
    upper,
    recent,
  ]);
  const earlier = project("cafe", 10);
  assert.deepEqual(filterAndSortProjects([earlier, recent], "", { field: "name", direction: "asc" }), [
    recent,
    earlier,
  ]);
});
