import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const read = (relativePath) => readFile(new URL(relativePath, import.meta.url), "utf8");

test("the workbench derives its numbers from the stored body", async () => {
  const [stats, health, workbench] = await Promise.all([
    read("../src/pages/knowledge/workbench/doc-stats.ts"),
    read("../src/pages/knowledge/workbench/doc-health.ts"),
    read("../src/pages/knowledge/workbench/KnowledgeWorkbench.tsx"),
  ]);
  // Reading time, headings and hero copy are measured, never hardcoded.
  assert.match(stats, /export function docStats\(source: string\): DocStats/);
  assert.match(stats, /export function heroDescription\(source: string, limit = 220\)/);
  assert.match(stats, /export function catalogFolders\(documents: KnowledgeDocument\[\]\)/);
  assert.doesNotMatch(stats, /from "react"/);
  // Health is a real deduction ladder, not the 92 that GoGo ships.
  assert.match(health, /score -= 60/);
  assert.match(health, /score -= 30/);
  assert.match(health, /score -= 10/);
  assert.match(health, /score -= 5/g);
  assert.doesNotMatch(health, /92/);
  assert.doesNotMatch(workbench, /\bdetailHealthScore\b|visitTrend/);
  // The reader renders the stored Markdown; it never re-joins overlapping chunks.
  assert.doesNotMatch(workbench, /join\("\\n\\n"\)/);
});

test("all five tabs open a real surface instead of a phase note", async () => {
  const workbench = await read("../src/pages/knowledge/workbench/KnowledgeWorkbench.tsx");
  for (const tab of ["docs", "search", "ask", "wiki", "graph"]) {
    assert.match(workbench, new RegExp(`id: "${tab}"`));
  }
  // No tab is marked unavailable or rendered as a coming-soon card.
  assert.doesNotMatch(workbench, /available: (true|false)/);
  assert.doesNotMatch(workbench, /tabComing|kw-phase|knowledge\.workbench\.phase/);
  assert.match(workbench, /<WorkbenchAsk/);
  assert.match(workbench, /<WorkbenchWiki/);
  assert.match(workbench, /<WorkbenchGraph/);
  // Every surface that names a document can open it in the Documents tab.
  assert.match(workbench, /const selectDocumentById = \(documentId: string\): void =>/);
  assert.match(workbench, /setActiveId\(documentId\);\n    setTab\("docs"\);/);
});

test("search and wiki point at library settings while vectors are missing", async () => {
  const [notice, search, wiki, page] = await Promise.all([
    read("../src/pages/knowledge/workbench/KnowledgeVectorNotice.tsx"),
    read("../src/pages/knowledge/workbench/WorkbenchSearch.tsx"),
    read("../src/pages/knowledge/workbench/WorkbenchWiki.tsx"),
    read("../src/pages/KnowledgePage.tsx"),
  ]);
  assert.match(notice, /library\.embeddedChunkCount/);
  assert.match(notice, /embedded >= total/);
  assert.match(notice, /library\.documentCount === 0/);
  assert.match(notice, /knowledge\.workbench\.vector\.emptyTitle/);
  assert.match(notice, /onOpenSettings/);
  assert.match(search, /<KnowledgeVectorNotice/);
  assert.match(wiki, /<KnowledgeVectorNotice/);
  // The card's button opens a real settings dialog backed by updateLibrary.
  assert.match(page, /api\.knowledgeUpdateLibrary/);
  assert.match(page, /settingsLibrary/);
  assert.match(page, /saveLibrarySettings\(true\)/);
});

test("Ask AI answers from retrieved passages and cites them", async () => {
  const [ask, backend, ipc] = await Promise.all([
    read("../src/pages/knowledge/workbench/WorkbenchAsk.tsx"),
    read("../electron/main/knowledge-ask.ts"),
    read("../electron/main/ipc/knowledge-ipc.ts"),
  ]);
  assert.match(backend, /knowledge\.search/);
  assert.match(backend, /completeOneShot/);
  assert.match(backend, /maxOutputTokens/);
  // The prompt fixes the citation grammar and forbids inventing numbers.
  assert.match(backend, /square brackets/);
  assert.match(backend, /never add facts from outside/);
  assert.match(backend, /Never cite a number that is not listed/);
  assert.match(backend, /NO_MODEL/);
  // A whitespace-free CJK question falls back to shorter index terms.
  assert.match(backend, /function fallbackTerms/);
  assert.match(backend, /if \(hits\.length === 0\)/);
  assert.match(ipc, /askKnowledgeLibrary/);
  assert.match(ipc, /knowledgeRecordAsk/);
  assert.match(ask, /api\.knowledgeAsk/);
  assert.match(ask, /api\.knowledgeRecordAsk/);
  assert.match(ask, /onOpenDocument\(source\.documentId\)/);
  // A failed answer must not be counted as an ask.
  assert.doesNotMatch(ask, /catch \(error\)[\s\S]{0,200}knowledgeRecordAsk/);
});

test("wiki and graph are derived from stored bodies, never persisted", async () => {
  const [wiki, graph, api] = await Promise.all([
    read("../src/pages/knowledge/workbench/WorkbenchWiki.tsx"),
    read("../src/pages/knowledge/workbench/WorkbenchGraph.tsx"),
    read("../src/lib/api.ts"),
  ]);
  assert.match(wiki, /api\.knowledgeWiki/);
  assert.match(wiki, /heading\.level/);
  assert.match(graph, /\.knowledgeGraph\(library\.id\)/);
  // Both read through the new RPCs; neither writes a new table.
  assert.match(api, /knowledgeWiki: \(libraryId: string\)/);
  assert.match(api, /knowledgeGraph: \(libraryId: string\)/);
  assert.doesNotMatch(api, /knowledgeSaveWiki|knowledgeRebuildWiki/);
});

test("the catalog groups documents by their source folder", async () => {
  const [catalog, stats] = await Promise.all([
    read("../src/pages/knowledge/workbench/WorkbenchCatalog.tsx"),
    read("../src/pages/knowledge/workbench/doc-stats.ts"),
  ]);
  assert.match(stats, /folderOf\(document\.sourcePath\)/);
  assert.match(stats, /\.replace\(\/\\\\\/g, "\/"\)/);
  assert.match(catalog, /catalogFolders\(documents\)/);
  assert.match(catalog, /knowledge\.workbench\.root/);
  assert.match(catalog, /knowledge\.workbench\.outline/);
  // Filtering matches the document title and its path, nothing else.
  assert.match(catalog, /document\.title\.toLowerCase\(\)\.includes\(needle\)/);
});

test("the workbench is full-bleed and drops panes by breakpoint", async () => {
  const [styles, globals] = await Promise.all([
    read("../src/styles/knowledge-workbench.css"),
    read("../src/styles/globals.css"),
  ]);
  assert.match(globals, /@import "\.\/knowledge-workbench\.css";/);
  assert.match(styles, /\.knowledge-page\.is-workbench \{[\s\S]*max-width: 100%/);
  assert.match(
    styles,
    /grid-template-columns: var\(--kw-side\) minmax\(0, 1fr\) var\(--kw-rail\)/,
  );
  assert.match(styles, /--kw-side: 264px/);
  assert.match(styles, /--kw-rail: 300px/);
  for (const breakpoint of ["1439px", "1199px", "1023px"]) {
    assert.match(styles, new RegExp(`@media \\(max-width: ${breakpoint}\\)`));
  }
  assert.match(styles, /\.kw-body\.is-rail-open \.kw-rail \{[\s\S]*position: absolute/);
  assert.match(styles, /\.kw-body\.is-catalog-open \.kw-catalog \{[\s\S]*position: absolute/);
});

test("every locale carries the workbench catalog", async () => {
  const localeRoot = new URL("../../../packages/i18n/src/locales/", import.meta.url);
  const locales = (await readdir(localeRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  assert.equal(locales.length, 9);
  for (const locale of locales) {
    const source = await read(`../../../packages/i18n/src/locales/${locale}/index.ts`);
    for (const pattern of [
      /^      tabs: \{/m,
      /^        ask:/m,
      /^      ask: \{/m,
      /^      wiki: \{/m,
      /^      graph: \{/m,
      /^        emptyTitle:/m,
      /^        legendTopic:/m,
      /^      kind: \{/m,
      /^        office:/m,
      /^      hero: \{/m,
      /^      rail: \{/m,
      /^      health: \{/m,
      /^        hintStale:/m,
      /^      info: \{/m,
      /^      related: \{/m,
      /^      activity: \{/m,
      /^      searchHint:/m,
    ]) {
      assert.match(source, pattern, `${locale} is missing ${pattern}`);
    }
  }
});
