import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  buildStoreZip,
  crc32,
  mergeCatalog,
  packagePlugin,
  validateManifest,
} from "./package-plugin.mjs";

const here = dirname(fileURLToPath(import.meta.url));

function makePluginRoot() {
  const root = mkdtempSync(join(tmpdir(), "trail-pkg-"));
  mkdirSync(join(root, "views"), { recursive: true });
  writeFileSync(
    join(root, "manifest.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "demo.test-plugin",
      name: "Test Plugin",
      version: "1.0.0",
      description: "Package script fixture.",
      author: "Trail",
      main: "main.js",
      engines: { piDesktop: ">=0.9.0" },
      permissions: ["ui.view", "models.list"],
    }),
  );
  writeFileSync(join(root, "main.js"), "export default {};\n");
  writeFileSync(join(root, "views/index.html"), "<!doctype html><title>t</title>\n");
  return root;
}

// Mirror the host's store-only ZIP reader: local headers, method 0, UTF-8 names.
function readStoreZip(bytes) {
  const entries = new Map();
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    const sig = bytes.readUInt32LE(offset);
    if (sig === 0x02014b50 || sig === 0x06054b50) break;
    assert.equal(sig, 0x04034b50, "bad local header signature");
    const method = bytes.readUInt16LE(offset + 8);
    assert.equal(method, 0, "only store entries are supported");
    const compSize = bytes.readUInt32LE(offset + 18);
    const nameLen = bytes.readUInt16LE(offset + 26);
    const extraLen = bytes.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = bytes.toString("utf8", nameStart, nameStart + nameLen);
    const dataStart = nameStart + nameLen + extraLen;
    entries.set(name, Buffer.from(bytes.subarray(dataStart, dataStart + compSize)));
    offset = dataStart + compSize;
  }
  return entries;
}

test("crc32 matches the host polynomial", () => {
  assert.equal(crc32(Buffer.from("")), 0);
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
});

test("buildStoreZip emits store entries the host reader can recover", () => {
  const zip = buildStoreZip([
    { name: "manifest.json", data: Buffer.from('{"id":"x"}') },
    { name: "views/index.html", data: Buffer.from("<title>x</title>") },
  ]);
  const entries = readStoreZip(zip);
  assert.deepEqual([...entries.keys()].sort(), ["manifest.json", "views/index.html"]);
  assert.equal(entries.get("manifest.json").toString(), '{"id":"x"}');
});

test("packagePlugin writes a .piplug and a camelCase catalog version entry", async () => {
  const pluginDir = makePluginRoot();
  const outDir = mkdtempSync(join(tmpdir(), "trail-pkg-out-"));
  try {
    const packed = await packagePlugin({ dir: pluginDir, outDir });
    assert.equal(packed.packageName, "demo.test-plugin-1.0.0.piplug");
    assert.equal(packed.sizeBytes, packed.bytes.length);
    assert.match(packed.shasum, /^[a-f0-9]{64}$/);
    assert.equal(packed.url, pathToFileURL(packed.packagePath).href);

    const entries = readStoreZip(packed.bytes);
    assert.ok(entries.has("manifest.json"));
    const manifest = JSON.parse(entries.get("manifest.json").toString());
    assert.equal(manifest.id, "demo.test-plugin");

    const version = packed.catalogEntry.versions[0];
    assert.equal(version.version, "1.0.0");
    assert.equal(version.sizeBytes, packed.sizeBytes);
    assert.equal(version.shasum, packed.shasum);
    assert.deepEqual(version.permissions, ["ui.view", "models.list"]);
    assert.equal(version.minTrail, ">=0.9.0");
    assert.match(version.publishedAt, /^\d{4}-\d{2}-\d{2}T/);

    const entry = packed.catalogEntry;
    assert.equal(entry.id, "demo.test-plugin");
    assert.equal(entry.author, "Trail");
    assert.equal(entry.verified, false);
  } finally {
    rmSync(pluginDir, { recursive: true, force: true });
    rmSync(outDir, { recursive: true, force: true });
  }
});

test("artifactBaseUrl produces a relative package URL", async () => {
  const pluginDir = makePluginRoot();
  const outDir = mkdtempSync(join(tmpdir(), "trail-pkg-out-"));
  try {
    const packed = await packagePlugin({
      dir: pluginDir,
      outDir,
      artifactBaseUrl: "https://raw.example.com/plugins/main/packages/",
    });
    assert.equal(
      packed.url,
      "https://raw.example.com/plugins/main/packages/demo.test-plugin-1.0.0.piplug",
    );
  } finally {
    rmSync(pluginDir, { recursive: true, force: true });
    rmSync(outDir, { recursive: true, force: true });
  }
});

test("mergeCatalog appends a new version and replaces a duplicate", () => {
  const entry = (version) => ({
    id: "demo.test-plugin",
    name: "Test",
    author: "Trail",
    versions: [{ version, publishedAt: "2026-12-01T00:00:00Z", shasum: "a", url: "u", sizeBytes: 1, permissions: [] }],
  });

  let catalog = mergeCatalog(null, entry("1.0.0"));
  assert.equal(catalog.plugins.length, 1);
  assert.equal(catalog.schemaVersion, 1);

  catalog = mergeCatalog(catalog, entry("1.1.0"));
  assert.deepEqual(
    catalog.plugins[0].versions.map((v) => v.version),
    ["1.0.0", "1.1.0"],
  );

  catalog = mergeCatalog(catalog, entry("1.1.0"));
  assert.equal(catalog.plugins[0].versions.length, 2);
});

test("validateManifest rejects an entry without author", () => {
  assert.throws(
    () => validateManifest({ id: "demo.x", name: "X", version: "1.0.0" }),
    /author/,
  );
  assert.throws(() => validateManifest({ id: "bad id", version: "1.0.0" }), /id/);
});
