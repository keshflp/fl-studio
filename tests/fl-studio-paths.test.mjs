import assert from "node:assert/strict";
import test from "node:test";
import "./ts-resolve.mjs";

const {
  MISSING_PROJECTS_FOLDER_MESSAGE,
  compareFlStudioVersionNames,
  defaultFlStudioProjectsPath,
  parseMacRegXmlProjectsPaths,
  parseWindowsFlStudioSubkeys,
  parseWindowsRegQueryValue,
  resolvePrimaryProjectsFolder,
} = await import("../src/lib/fl-studio-paths.ts");

test("orders FL Studio version keys from newest to oldest numerically", () => {
  const keys = ["FL Studio 9.5", "FL Studio 21", "FL Studio 26", "FL Studio 25.2", "FL Studio 25.1", "FL Studio 10"];
  assert.deepEqual(keys.sort(compareFlStudioVersionNames), [
    "FL Studio 26",
    "FL Studio 25.2",
    "FL Studio 25.1",
    "FL Studio 21",
    "FL Studio 10",
    "FL Studio 9.5",
  ]);
});

test("parses macOS reg.xml with newest NewProjectFolder first and Shared data fallback", () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<XMLReg>
  <Key Name="Key1">
    <Key Name="HKEY_CURRENT_USER">
      <Key Name="Software">
        <Key Name="Image-Line">
          <Key Name="Shared">
            <Key Name="Paths">
              <Value Name="Shared data" Type="2">/Volumes/Studio/Image-Line/</Value>
            </Key>
          </Key>
          <Key Name="FL Studio 24">
            <Key Name="General">
              <Value Name="NewProjectFolder" Type="2">/Users/demo/Old &amp; Beats/</Value>
            </Key>
          </Key>
          <Key Name="FL Studio 26">
            <Key Name="General">
              <Value Name="NewProjectFolder" Type="2">/Volumes/SSD/Beats &amp; Stems/</Value>
            </Key>
          </Key>
        </Key>
      </Key>
    </Key>
  </Key>
</XMLReg>`;

  assert.deepEqual(parseMacRegXmlProjectsPaths(xml), [
    "/Volumes/SSD/Beats & Stems",
    "/Users/demo/Old & Beats",
    "/Volumes/Studio/Image-Line/FL Studio/Projects",
  ]);
});

test("parses Windows reg query output for subkeys and string values", () => {
  const rootOutput = [
    "",
    "HKEY_CURRENT_USER\\Software\\Image-Line\\Shared",
    "HKEY_CURRENT_USER\\Software\\Image-Line\\FL Studio 21",
    "HKEY_CURRENT_USER\\Software\\Image-Line\\FL Studio 25",
    "HKEY_CURRENT_USER\\Software\\Image-Line\\FL Studio 24.2",
  ].join("\r\n");

  assert.deepEqual(parseWindowsFlStudioSubkeys(rootOutput), ["FL Studio 25", "FL Studio 24.2", "FL Studio 21"]);

  const valueOutput = [
    "",
    "HKEY_CURRENT_USER\\Software\\Image-Line\\Shared\\Paths",
    "    Shared data    REG_SZ    D:\\Music\\Image-Line\\",
  ].join("\r\n");
  assert.equal(parseWindowsRegQueryValue(valueOutput, "Shared data"), "D:\\Music\\Image-Line\\");
  assert.equal(parseWindowsRegQueryValue(valueOutput, "Missing"), null);
});

test("prefers an explicit extension preference over config and defaults", async () => {
  const result = await resolvePrimaryProjectsFolder({
    preferencePath: "/Custom/Projects/",
    platform: "darwin",
    homeDir: "/Users/demo",
    readFileFn: async () => assert.fail("Should not read FL Studio config when preference is set"),
    isDirectoryFn: async () => assert.fail("Should not probe disk when preference is set"),
  });
  assert.deepEqual(result, { status: "found", path: "/Custom/Projects", source: "preference" });
});

test("auto-detects custom FL Studio folder from macOS reg.xml before checking default path", async () => {
  const xml = `
<XMLReg><Key Name="HKEY_CURRENT_USER"><Key Name="Software"><Key Name="Image-Line">
  <Key Name="Shared"><Key Name="Paths"><Value Name="Shared data" Type="2">/Volumes/External/Image-Line/</Value></Key></Key>
  <Key Name="FL Studio 26"><Key Name="General"><Value Name="NewProjectFolder" Type="2">/Missing/Folder/</Value></Key></Key>
</Key></Key></Key></XMLReg>`;

  const checked = [];
  const result = await resolvePrimaryProjectsFolder({
    platform: "darwin",
    homeDir: "/Users/demo",
    readFileFn: async () => xml,
    isDirectoryFn: async (candidate) => {
      checked.push(candidate);
      return candidate === "/Volumes/External/Image-Line/FL Studio/Projects";
    },
  });

  assert.deepEqual(result, {
    status: "found",
    path: "/Volumes/External/Image-Line/FL Studio/Projects",
    source: "fl-studio-config",
  });
  assert.deepEqual(checked, ["/Missing/Folder", "/Volumes/External/Image-Line/FL Studio/Projects"]);
});

test("skips Windows registry queries when an explicit extension preference is set", async () => {
  const result = await resolvePrimaryProjectsFolder({
    preferencePath: "D:\\Custom\\Projects\\",
    platform: "win32",
    homeDir: "C:\\Users\\demo",
    queryWindowsRegistryFn: async () => assert.fail("Should not query the Windows registry when preference is set"),
    isDirectoryFn: async () => assert.fail("Should not probe disk when preference is set"),
  });
  assert.deepEqual(result, { status: "found", path: "D:\\Custom\\Projects", source: "preference" });
});

test("auto-detects custom FL Studio folder from Windows registry", async () => {
  const queries = new Map([
    ["HKCU\\Software\\Image-Line", "HKEY_CURRENT_USER\\Software\\Image-Line\\FL Studio 25\r\n"],
    [
      "HKCU\\Software\\Image-Line\\FL Studio 25\\General::NewProjectFolder",
      "    NewProjectFolder    REG_SZ    D:\\Producer\\Projects\\\r\n",
    ],
    [
      "HKCU\\Software\\Image-Line\\Shared\\Paths::Shared data",
      "    Shared data    REG_SZ    C:\\Users\\demo\\Documents\\Image-Line\\\r\n",
    ],
  ]);

  const result = await resolvePrimaryProjectsFolder({
    platform: "win32",
    homeDir: "C:\\Users\\demo",
    queryWindowsRegistryFn: async (key, valueName) => queries.get(valueName ? `${key}::${valueName}` : key) ?? null,
    isDirectoryFn: async (candidate) => candidate === "D:\\Producer\\Projects",
  });

  assert.deepEqual(result, {
    status: "found",
    path: "D:\\Producer\\Projects",
    source: "fl-studio-config",
  });
});

test("preserves newest-first Windows candidate order when registry queries resolve out of order", async () => {
  const rootKey = "HKCU\\Software\\Image-Line";
  const outputs = new Map([
    [
      rootKey,
      [
        "HKEY_CURRENT_USER\\Software\\Image-Line\\FL Studio 24",
        "HKEY_CURRENT_USER\\Software\\Image-Line\\Shared",
        "HKEY_CURRENT_USER\\Software\\Image-Line\\FL Studio 26",
        "HKEY_CURRENT_USER\\Software\\Image-Line\\FL Studio 25",
      ].join("\r\n"),
    ],
    [
      "HKCU\\Software\\Image-Line\\FL Studio 26\\General::NewProjectFolder",
      "    NewProjectFolder    REG_SZ    D:\\FL 26\\\r\n",
    ],
    [
      "HKCU\\Software\\Image-Line\\FL Studio 25\\General::NewProjectFolder",
      "    NewProjectFolder    REG_SZ    D:\\FL 25\\\r\n",
    ],
    [
      "HKCU\\Software\\Image-Line\\FL Studio 24\\General::NewProjectFolder",
      "    NewProjectFolder    REG_SZ    D:\\FL 24\\\r\n",
    ],
    [
      "HKCU\\Software\\Image-Line\\Shared\\Paths::Shared data",
      "    Shared data    REG_SZ    D:\\Shared\\\r\n",
    ],
  ]);
  const delays = new Map([
    [rootKey, 1],
    ["HKCU\\Software\\Image-Line\\FL Studio 26\\General::NewProjectFolder", 30],
    ["HKCU\\Software\\Image-Line\\FL Studio 25\\General::NewProjectFolder", 5],
    ["HKCU\\Software\\Image-Line\\FL Studio 24\\General::NewProjectFolder", 15],
    ["HKCU\\Software\\Image-Line\\Shared\\Paths::Shared data", 1],
  ]);

  const queryOrder = [];
  const checked = [];
  let active = 0;
  let maxActive = 0;
  let rootFinished = false;
  let queryStartedBeforeRootFinished = false;

  const result = await resolvePrimaryProjectsFolder({
    platform: "win32",
    homeDir: "C:\\Users\\demo",
    queryWindowsRegistryFn: async (key, valueName) => {
      const queryId = valueName ? `${key}::${valueName}` : key;
      if (!rootFinished && queryId !== rootKey) queryStartedBeforeRootFinished = true;
      queryOrder.push(queryId);
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, delays.get(queryId)));
      active--;
      if (queryId === rootKey) rootFinished = true;
      return outputs.get(queryId) ?? null;
    },
    isDirectoryFn: async (candidate) => {
      checked.push(candidate);
      return candidate === "D:\\FL 25";
    },
  });

  assert.equal(queryStartedBeforeRootFinished, false);
  assert.equal(queryOrder[0], rootKey);
  assert.equal(maxActive, 4);
  assert.deepEqual(result, { status: "found", path: "D:\\FL 25", source: "fl-studio-config" });
  assert.deepEqual(checked, ["D:\\FL 26", "D:\\FL 25"]);
});

test("bounds Windows registry read concurrency and keeps Shared data fallback", async () => {
  const rootKey = "HKCU\\Software\\Image-Line";
  const versionKeys = ["FL Studio 21", "FL Studio 26", "FL Studio 23", "FL Studio 24", "FL Studio 22", "FL Studio 25"];
  const queryIdForVersion = (version) =>
    `HKCU\\Software\\Image-Line\\${version}\\General::NewProjectFolder`;
  const sharedQueryId = "HKCU\\Software\\Image-Line\\Shared\\Paths::Shared data";
  const outputs = new Map([
    [rootKey, versionKeys.map((version) => `HKEY_CURRENT_USER\\Software\\Image-Line\\${version}`).join("\r\n")],
    ...versionKeys.map((version) => [
      queryIdForVersion(version),
      `    NewProjectFolder    REG_SZ    D:\\${version}\\\r\n`,
    ]),
    [sharedQueryId, "    Shared data    REG_SZ    D:\\SharedData\\\r\n"],
  ]);
  const delays = new Map([
    [rootKey, 1],
    [queryIdForVersion("FL Studio 26"), 30],
    [queryIdForVersion("FL Studio 25"), 5],
    [queryIdForVersion("FL Studio 24"), 15],
    [queryIdForVersion("FL Studio 23"), 25],
    [queryIdForVersion("FL Studio 22"), 10],
    [queryIdForVersion("FL Studio 21"), 20],
    [sharedQueryId, 2],
  ]);

  const checked = [];
  let active = 0;
  let maxActive = 0;

  const result = await resolvePrimaryProjectsFolder({
    platform: "win32",
    homeDir: "C:\\Users\\demo",
    queryWindowsRegistryFn: async (key, valueName) => {
      const queryId = valueName ? `${key}::${valueName}` : key;
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, delays.get(queryId)));
      active--;
      if (queryId === queryIdForVersion("FL Studio 23")) return null;
      return outputs.get(queryId) ?? null;
    },
    isDirectoryFn: async (candidate) => {
      checked.push(candidate);
      return candidate === "D:\\SharedData\\FL Studio\\Projects";
    },
  });

  assert.equal(maxActive, 4);
  assert.deepEqual(result, {
    status: "found",
    path: "D:\\SharedData\\FL Studio\\Projects",
    source: "fl-studio-config",
  });
  assert.deepEqual(checked, [
    "D:\\FL Studio 26",
    "D:\\FL Studio 25",
    "D:\\FL Studio 24",
    "D:\\FL Studio 22",
    "D:\\FL Studio 21",
    "D:\\SharedData\\FL Studio\\Projects",
  ]);
});

test("expands environment variables in Windows REG_EXPAND_SZ registry values", async () => {
  const queries = new Map([
    ["HKCU\\Software\\Image-Line", ""],
    [
      "HKCU\\Software\\Image-Line\\Shared\\Paths::Shared data",
      "    Shared data    REG_EXPAND_SZ    %USERPROFILE%\\OneDrive\\Image-Line\\\r\n",
    ],
  ]);

  const result = await resolvePrimaryProjectsFolder({
    platform: "win32",
    homeDir: "C:\\Users\\demo",
    env: { USERPROFILE: "C:\\Users\\demo" },
    queryWindowsRegistryFn: async (key, valueName) => queries.get(valueName ? `${key}::${valueName}` : key) ?? null,
    isDirectoryFn: async (candidate) => candidate === "C:\\Users\\demo\\OneDrive\\Image-Line\\FL Studio\\Projects",
  });

  assert.deepEqual(result, {
    status: "found",
    path: "C:\\Users\\demo\\OneDrive\\Image-Line\\FL Studio\\Projects",
    source: "fl-studio-config",
  });
});

test("falls back to standard Documents FL Studio Projects folder when config is missing", async () => {
  const expected = defaultFlStudioProjectsPath("darwin", "/Users/demo");
  const result = await resolvePrimaryProjectsFolder({
    platform: "darwin",
    homeDir: "/Users/demo",
    readFileFn: async () => {
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    },
    isDirectoryFn: async (candidate) => candidate === expected,
  });

  assert.deepEqual(result, { status: "found", path: expected, source: "default-path" });
});

test("returns actionable guidance when neither FL Studio config nor default folder exists", async () => {
  const result = await resolvePrimaryProjectsFolder({
    platform: "darwin",
    homeDir: "/Users/demo",
    readFileFn: async () => {
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    },
    isDirectoryFn: async () => false,
  });

  assert.equal(result.status, "missing");
  assert.equal(result.message, MISSING_PROJECTS_FOLDER_MESSAGE);
  assert.deepEqual(result.checkedPaths, ["/Users/demo/Documents/Image-Line/FL Studio/Projects"]);
});
