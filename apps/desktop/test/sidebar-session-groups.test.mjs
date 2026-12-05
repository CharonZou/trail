import assert from "node:assert/strict";
import test from "node:test";
import {
  groupSidebarSessions,
  groupSessionsBySource,
  getGlobalPinnedSessions,
  normalizeProjectPath,
  projectPathsForNewSessions,
  sessionMatchesProject,
} from "../src/lib/sidebar-session-groups.ts";

function session(overrides) {
  return {
    id: "session-1",
    title: "Session",
    projectPath: undefined,
    mode: "agent",
    createdAt: "2026-07-25T10:00:00.000Z",
    updatedAt: "2026-07-25T11:00:00.000Z",
    ...overrides,
  };
}

test("shows only the current project and path-less temporary sessions", () => {
  const groups = groupSidebarSessions(
    [
      session({ id: "current", projectPath: "/work/current" }),
      session({ id: "other", projectPath: "/work/other" }),
      session({ id: "temporary" }),
    ],
    "/work/current/",
  );

  assert.deepEqual(
    groups.projectSessions.map((item) => item.id),
    ["current"],
  );
  assert.deepEqual(
    groups.temporarySessions.map((item) => item.id),
    ["temporary"],
  );
});

test("normalizes separators and trailing slashes for project matching", () => {
  assert.equal(normalizeProjectPath("C:\\work\\project\\"), "C:/work/project");
  assert.equal(
    sessionMatchesProject(session({ projectPath: "C:\\work\\project" }), "C:/work/project/"),
    true,
  );
});

test("strips Windows extended-length path prefix", () => {
  // Forward-slash variant stored by older DB versions
  assert.equal(normalizeProjectPath("//?/C:/Users/mi/project"), "C:/Users/mi/project");
  assert.equal(normalizeProjectPath("//?/D:/work/app"), "D:/work/app");
  // Backslash variant from canonicalize
  assert.equal(normalizeProjectPath("\\\\?\\C:\\Users\\mi\\project"), "C:/Users/mi/project");
  // Drive-root path (trailing slash preserved as single slash)
  assert.equal(normalizeProjectPath("//?/C:/"), "C:/");
  assert.equal(normalizeProjectPath("\\\\?\\C:\\"), "C:/");
  // Non-drive UNC paths are left intact (stripped of leading slashes by the normalize logic)
  assert.equal(normalizeProjectPath("//?/UNC/server/share"), "//?/UNC/server/share");
});

test("treats blank project paths as temporary", () => {
  const groups = groupSidebarSessions(
    [session({ id: "blank", projectPath: "   " }), session({ id: "missing" })],
    "/work/current",
  );

  assert.deepEqual(
    groups.temporarySessions.map((item) => item.id),
    ["blank", "missing"],
  );
});

test("finds only newly imported project-bound sessions", () => {
  assert.deepEqual(
    projectPathsForNewSessions(
      [session({ id: "existing", projectPath: "/work/archived" })],
      [
        session({ id: "existing", projectPath: "/work/archived" }),
        session({ id: "new-a", projectPath: "/work/archived/" }),
        session({ id: "new-b", projectPath: "C:\\work\\new" }),
        session({ id: "temporary", projectPath: " " }),
      ],
    ),
    ["/work/archived", "C:/work/new"],
  );
});

test("global pins include closed projects and temporary sessions", () => {
  const sessions = [
    session({ id: "today", projectPath: "/open", updatedAt: "2026-09-13T01:00:00Z" }),
    session({ id: "old-pin", projectPath: "/open", updatedAt: "2025-01-01T00:00:00Z" }),
    session({ id: "closed-pin", projectPath: "/closed", updatedAt: "2024-01-01T00:00:00Z" }),
    session({ id: "temporary-pin" }),
  ];
  const meta = Object.fromEntries(sessions.slice(1).map((row) => [row.id, { pinned: true }]));
  const pins = getGlobalPinnedSessions(sessions, meta, {}, false);
  assert.deepEqual(
    pins.map((row) => row.id),
    ["old-pin", "closed-pin", "temporary-pin"],
  );
  const ids = new Set(pins.map((row) => row.id));
  const rendered = [...pins, ...sessions.filter((row) => !ids.has(row.id))].map((row) => row.id);
  assert.deepEqual(rendered, ["old-pin", "closed-pin", "temporary-pin", "today"]);
  assert.equal(new Set(rendered).size, sessions.length);
  assert.equal(sessions[1].projectPath, "/open", "pinning must not rebind a conversation");
});

test("global pins honor session and project archives including normalized paths", () => {
  const sessions = [
    session({ id: "visible", projectPath: "/open" }),
    session({ id: "session-archived" }),
    session({ id: "project-archived", projectPath: "C:\\work\\archived\\" }),
    session({ id: "legacy", pinned: true, archived: true }),
  ];
  const meta = {
    visible: { pinned: true },
    "session-archived": { pinned: true, archived: true },
    "project-archived": { pinned: true },
  };
  const projects = { "C:/work/archived": { archived: true } };
  assert.deepEqual(
    getGlobalPinnedSessions(sessions, meta, projects, false).map((row) => row.id),
    ["visible"],
  );
  assert.equal(getGlobalPinnedSessions(sessions, meta, projects, true).length, 4);
  assert.equal(
    getGlobalPinnedSessions([], meta, projects, false).length,
    0,
    "stale preferences cannot restore deleted rows",
  );
  assert.equal(
    getGlobalPinnedSessions(sessions, { ...meta, visible: { pinned: false } }, projects, false)
      .length,
    0,
  );
});

test("groups plugin-imported sessions by sessionSource with label fallback", () => {
  const sessions = [
    session({ id: "a", sessionSource: "orchestration-sessions", sessionSourceLabel: "编排会话" }),
    session({ id: "b", sessionSource: "orchestration-sessions" }),
    session({ id: "c", sessionSource: "knowledge-sessions", sessionSourceLabel: "知识库" }),
    session({ id: "d" }),
    session({ id: "pin", sessionSource: "orchestration-sessions" }),
  ];
  const pinned = new Set(["pin"]);
  const byId = (x, y) => x.id.localeCompare(y.id);

  const groups = groupSessionsBySource(sessions, pinned, byId);
  const bySource = Object.fromEntries(groups.map((group) => [group.sourceId, group]));

  assert.equal(bySource["knowledge-sessions"].label, "知识库");
  assert.deepEqual(bySource["knowledge-sessions"].sessions.map((s) => s.id), ["c"]);
  assert.equal(bySource["orchestration-sessions"].label, "编排会话");
  assert.deepEqual(bySource["orchestration-sessions"].sessions.map((s) => s.id), ["a", "b"]);
  // The unpinned session without a label falls back to its source id within the group.
  assert.equal(bySource["orchestration-sessions"].sessions[1].sessionSourceLabel, undefined);
  // Pinned and source-less sessions never enter a source group.
  assert.ok(!groups.some((group) => group.sessions.some((s) => s.id === "pin" || s.id === "d")));
});

test("sub-groups orchestration sessions by task and role ownership", () => {
  const sessions = [
    session({ id: "task-1", sessionSource: "orchestration-sessions", kind: "task", taskId: "t-9" }),
    session({ id: "task-2", sessionSource: "orchestration-sessions", kind: "task", taskId: "t-9" }),
    session({ id: "bot-1", sessionSource: "orchestration-sessions", kind: "duty", roleCode: "planner" }),
    session({ id: "chat-1", sessionSource: "orchestration-sessions", kind: "chat" }),
  ];
  const groups = groupSessionsBySource(sessions, new Set(), (x, y) => x.id.localeCompare(y.id));
  const group = groups.find((item) => item.sourceId === "orchestration-sessions");

  assert.ok(group.subgroups, "ownership links should produce sub groups");
  const byKey = Object.fromEntries(group.subgroups.map((sub) => [sub.key, sub]));
  assert.deepEqual(byKey["task:t-9"].sessions.map((s) => s.id), ["task-1", "task-2"]);
  assert.equal(byKey["task:t-9"].kind, "task");
  assert.equal(byKey["task:t-9"].value, "t-9");
  assert.deepEqual(byKey["role:planner"].sessions.map((s) => s.id), ["bot-1"]);
  assert.equal(byKey["role:planner"].kind, "role");
  assert.equal(byKey["role:planner"].value, "planner");
  assert.deepEqual(byKey["chat"].sessions.map((s) => s.id), ["chat-1"]);
  assert.equal(byKey["chat"].kind, "chat");
});

test("keeps a flat source group when no session carries ownership", () => {
  const sessions = [
    session({ id: "a", sessionSource: "orchestration-sessions" }),
    session({ id: "b", sessionSource: "orchestration-sessions" }),
  ];
  const groups = groupSessionsBySource(sessions, new Set(), (x, y) => x.id.localeCompare(y.id));
  assert.equal(groups[0].subgroups, undefined);
  assert.deepEqual(groups[0].sessions.map((s) => s.id), ["a", "b"]);
});
