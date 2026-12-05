#!/usr/bin/env node

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

// Mirror the host-core package layout: a `.piplug` is a store-only ZIP (no
// compression) that `crates/host-core/src/plugins/install.rs::extract_zip_bytes`
// parses. The host only accepts method 0 (store), so this builder never emits
// a deflated entry. Keep the local/central header bytes aligned with
// `marketplace/catalog.rs::make_zip`.

const EXCLUDED_DIRS = new Set([".git", "node_modules", ".piplug"]);
const EXCLUDED_FILES = new Set([".DS_Store", "Thumbs.db"]);
const MAX_PACKAGE_BYTES = 50 * 1024 * 1024;
const MAX_PACKAGE_FILES = 1000;

const ID_RE = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/;
const SEMVER_RE =
  /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function crc32Table() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = crc32Table();

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function toZipName(relPath) {
  return relPath.split(sep).join("/");
}

async function walkPluginFiles(root, base = root, collected = []) {
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const abs = join(root, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      await walkPluginFiles(abs, base, collected);
    } else if (entry.isFile()) {
      if (EXCLUDED_FILES.has(entry.name)) continue;
      if (entry.name.endsWith(".piplug")) continue;
      const rel = toZipName(relative(base, abs));
      collected.push(rel);
    }
  }
  return collected;
}

/**
 * Read every packaged file under `dir` into ZIP entries.
 *
 * Paths use forward slashes and stay below the package root; absolute paths
 * and `..` segments are rejected the same way `safe_join` does on install.
 */
async function collectPluginFiles(dir) {
  const relNames = await walkPluginFiles(dir);
  relNames.sort();
  if (relNames.length > MAX_PACKAGE_FILES) {
    throw new Error(`PLUGIN_INVALID: too many files in package (${relNames.length})`);
  }
  const entries = [];
  let total = 0;
  for (const name of relNames) {
    if (name.startsWith("/") || name.includes(":") || name.split("/").includes("..")) {
      throw new Error(`PLUGIN_INVALID: unsafe package path: ${name}`);
    }
    const data = await readFile(join(dir, name));
    total += data.length;
    if (total > MAX_PACKAGE_BYTES) {
      throw new Error("PLUGIN_INVALID: package exceeds 50MB limit");
    }
    entries.push({ name, data });
  }
  return entries;
}

/**
 * Build a store-only ZIP buffer, byte-compatible with the host's `make_zip`.
 */
function buildStoreZip(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  let entryCount = 0;

  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const body = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const crc = crc32(body);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(0, 8); // method: store
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0, 12); // date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28); // extra
    chunks.push(local, nameBytes, body);

    const centralRecord = Buffer.alloc(46);
    centralRecord.writeUInt32LE(0x02014b50, 0);
    centralRecord.writeUInt16LE(20, 4);
    centralRecord.writeUInt16LE(20, 6);
    centralRecord.writeUInt16LE(0, 8);
    centralRecord.writeUInt16LE(0, 10);
    centralRecord.writeUInt16LE(0, 12);
    centralRecord.writeUInt16LE(0, 14);
    centralRecord.writeUInt32LE(crc, 16);
    centralRecord.writeUInt32LE(body.length, 20);
    centralRecord.writeUInt32LE(body.length, 24);
    centralRecord.writeUInt16LE(nameBytes.length, 28);
    centralRecord.writeUInt16LE(0, 30);
    centralRecord.writeUInt16LE(0, 32);
    centralRecord.writeUInt16LE(0, 34);
    centralRecord.writeUInt16LE(0, 36);
    centralRecord.writeUInt32LE(0, 38);
    centralRecord.writeUInt32LE(offset, 42);
    central.push(centralRecord, nameBytes);

    offset += local.length + nameBytes.length + body.length;
    entryCount += 1;
  }

  const centralOffset = offset;
  const centralBuffer = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entryCount, 8);
  end.writeUInt16LE(entryCount, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...chunks, centralBuffer, end]);
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== "object") {
    throw new Error("PLUGIN_INVALID: manifest.json must be an object");
  }
  if (typeof manifest.id !== "string" || !ID_RE.test(manifest.id)) {
    throw new Error(`PLUGIN_INVALID: invalid plugin id: ${manifest.id}`);
  }
  if (typeof manifest.version !== "string" || !SEMVER_RE.test(manifest.version)) {
    throw new Error(`PLUGIN_INVALID: invalid semver: ${manifest.version}`);
  }
  if (typeof manifest.name !== "string" || !manifest.name.trim()) {
    throw new Error("PLUGIN_INVALID: manifest.name must be a non-empty string");
  }
  if (typeof manifest.author !== "string" || !manifest.author.trim()) {
    throw new Error("PLUGIN_INVALID: manifest.author must be a non-empty string");
  }
  if (!Array.isArray(manifest.permissions)) {
    throw new Error("PLUGIN_INVALID: manifest.permissions must be an array");
  }
}

/**
 * Build the catalog version entry for one packaged plugin.
 *
 * The catalog uses camelCase keys to match host-core's serde rename. `url` is
 * either an absolute `file://` path (local dev) or a package name relative to
 * the catalog's `artifactBaseUrl` (published mirror).
 */
function buildVersionEntry({ manifest, packageName, url, shasum, sizeBytes, publishedAt, changelog }) {
  const minTrail = manifest.engines?.piDesktop;
  const version = {
    version: manifest.version,
    publishedAt: publishedAt,
    shasum,
    url,
    sizeBytes,
    permissions: manifest.permissions.map(String),
  };
  if (minTrail) version.minTrail = String(minTrail);
  if (changelog) version.changelog = changelog;
  return version;
}

function buildCatalogEntry({ manifest, versionEntry, categories }) {
  const entry = {
    id: manifest.id,
    name: manifest.name,
    description: typeof manifest.description === "string" ? manifest.description : "",
    author: manifest.author,
    categories: categories ?? [],
    verified: false,
    versions: [versionEntry],
  };
  if (typeof manifest.homepage === "string" && manifest.homepage.trim()) {
    entry.homepage = manifest.homepage;
  }
  if (typeof manifest.repository === "string" && manifest.repository.trim()) {
    entry.repository = manifest.repository;
  }
  return entry;
}

/**
 * Package one plugin directory and return the package bytes, digest, and the
 * catalog entry that describes it.
 */
export async function packagePlugin(options) {
  const {
    dir,
    outDir,
    artifactBaseUrl,
    publishedAt = new Date().toISOString(),
    changelog,
    categories,
  } = options;

  const manifestPath = join(dir, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  validateManifest(manifest);

  const entries = await collectPluginFiles(dir);
  const hasManifest = entries.some((entry) => entry.name === "manifest.json");
  if (!hasManifest) {
    throw new Error("PLUGIN_INVALID: manifest.json missing in package");
  }

  const zip = buildStoreZip(entries);
  const shasum = sha256Hex(zip);
  const sizeBytes = zip.length;
  const packageName = `${manifest.id}-${manifest.version}.piplug`;

  let url;
  if (artifactBaseUrl && artifactBaseUrl.trim()) {
    const base = artifactBaseUrl.trim();
    url = `${base.endsWith("/") ? base : `${base}/`}${packageName}`;
  } else {
    url = pathToFileURL(join(outDir, packageName)).href;
  }

  const versionEntry = buildVersionEntry({
    manifest,
    packageName,
    url,
    shasum,
    sizeBytes,
    publishedAt,
    changelog,
  });
  const catalogEntry = buildCatalogEntry({ manifest, versionEntry, categories });

  await mkdir(outDir, { recursive: true });
  const packagePath = join(outDir, packageName);
  await writeFile(packagePath, zip);

  return {
    manifest,
    packagePath,
    packageName,
    bytes: zip,
    shasum,
    sizeBytes,
    url,
    versionEntry,
    catalogEntry,
  };
}

/**
 * Merge one catalog entry into an existing catalog document, replacing any
 * prior entry with the same id, or appending it otherwise. A v1 catalog is
 * created when no file exists yet.
 */
export function mergeCatalog(existing, entry) {
  const catalog =
    existing && typeof existing === "object" && Array.isArray(existing.plugins)
      ? { ...existing, plugins: [...existing.plugins] }
      : { schemaVersion: 1, providerId: "official", plugins: [] };

  const index = catalog.plugins.findIndex((plugin) => plugin.id === entry.id);
  if (index >= 0) {
    const previous = catalog.plugins[index];
    const versionIndex = previous.versions.findIndex(
      (version) => version.version === entry.versions[0].version,
    );
    const versions = previous.versions.filter(
      (version) => version.version !== entry.versions[0].version,
    );
    versions.push(entry.versions[0]);
    versions.sort((a, b) => a.version.localeCompare(b.version));
    catalog.plugins[index] = { ...previous, versions };
    if (versionIndex < 0) {
      // New version: surface the entry's latest descriptive fields too.
      catalog.plugins[index] = { ...entry, versions };
    }
  } else {
    catalog.plugins.push(entry);
  }
  return catalog;
}

function parseArgs(argv) {
  const options = { categories: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case "--dir":
        options.dir = argv[++index];
        break;
      case "--out":
        options.outDir = argv[++index];
        break;
      case "--artifact-base-url":
        options.artifactBaseUrl = argv[++index];
        break;
      case "--catalog":
        options.catalogPath = argv[++index];
        break;
      case "--published-at":
        options.publishedAt = argv[++index];
        break;
      case "--changelog":
        options.changelog = argv[++index];
        break;
      case "--category":
        options.categories.push(argv[++index]);
        break;
      case "--help":
      case "-h":
        options.help = true;
        break;
      default:
        throw new Error(`unknown argument: ${arg}`);
    }
  }
  return options;
}

function usage() {
  console.error(
    [
      "Usage: node scripts/package-plugin.mjs --dir <plugin-dir> --out <dir>",
      "  [--artifact-base-url <url>] [--catalog <catalog.json>] [--category <name>]",
      "  [--published-at <iso>] [--changelog <text>]",
    ].join("\n"),
  );
}

export { buildStoreZip, collectPluginFiles, crc32, sha256Hex, validateManifest };

const invokedDirectly =
  !!process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

if (invokedDirectly) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help || !options.dir || !options.outDir) {
      usage();
      process.exit(options.help ? 0 : 1);
    }
    const packed = await packagePlugin(options);
    console.log(`packaged ${packed.packageName} (${packed.sizeBytes} bytes)`);
    console.log(`  shasum ${packed.shasum}`);
    console.log(`  url    ${packed.url}`);

    if (options.catalogPath) {
      let existing = null;
      if (existsSync(options.catalogPath)) {
        existing = JSON.parse(await readFile(options.catalogPath, "utf8"));
      }
      const catalog = mergeCatalog(existing, packed.catalogEntry);
      await mkdir(dirname(options.catalogPath), { recursive: true });
      await writeFile(options.catalogPath, `${JSON.stringify(catalog, null, 2)}\n`);
      console.log(`  catalog ${options.catalogPath}`);
    } else {
      const entryPath = join(options.outDir, `${packed.manifest.id}.entry.json`);
      await writeFile(entryPath, `${JSON.stringify(packed.catalogEntry, null, 2)}\n`);
      console.log(`  entry   ${entryPath}`);
    }
  } catch (error) {
    usage();
    console.error(`package failed: ${error.message}`);
    process.exitCode = 1;
  }
}
