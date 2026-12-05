-- Asset center domain: profile, affect, experience, journal (reflection) and
-- benchmark (evaluation snapshot) modules. host-core owns these tables; the
-- asset center surfaces read them through the host RPC surface.
--
-- Cross-entity references are weak (no CASCADE FK): experience / benchmark
-- rows reference tasks, sessions and runs by id only, and history is retained
-- for review when the referenced entity is reaped explicitly.

CREATE TABLE IF NOT EXISTS asset_profiles (
  id            TEXT PRIMARY KEY NOT NULL,
  scope         TEXT NOT NULL DEFAULT 'project'
                CHECK (scope IN ('global', 'project')),
  project_path  TEXT NOT NULL DEFAULT '',
  subject_type  TEXT NOT NULL DEFAULT 'user'
                CHECK (subject_type IN ('user', 'role')),
  subject_code  TEXT NOT NULL DEFAULT '',
  title         TEXT NOT NULL,
  basic_json    TEXT NOT NULL DEFAULT '{}',
  preference_json TEXT NOT NULL DEFAULT '{}',
  habit_json    TEXT NOT NULL DEFAULT '{}',
  summary       TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  UNIQUE (scope, project_path, subject_type, subject_code)
);
CREATE INDEX IF NOT EXISTS idx_asset_profiles_subject
  ON asset_profiles(subject_type, subject_code);

CREATE TABLE IF NOT EXISTS asset_affects (
  id             TEXT PRIMARY KEY NOT NULL,
  scope          TEXT NOT NULL DEFAULT 'project'
                 CHECK (scope IN ('global', 'project')),
  project_path   TEXT NOT NULL DEFAULT '',
  subject_type   TEXT NOT NULL DEFAULT 'user'
                 CHECK (subject_type IN ('user', 'role')),
  subject_code   TEXT NOT NULL DEFAULT '',
  valence        TEXT NOT NULL DEFAULT 'neutral'
                 CHECK (valence IN ('positive', 'neutral', 'negative')),
  intensity      INTEGER NOT NULL DEFAULT 3 CHECK (intensity BETWEEN 1 AND 5),
  note           TEXT NOT NULL DEFAULT '',
  source_session_id TEXT NOT NULL DEFAULT '',
  recorded_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_asset_affects_subject
  ON asset_affects(subject_type, subject_code, recorded_at DESC);

CREATE TABLE IF NOT EXISTS asset_experiences (
  id              TEXT PRIMARY KEY NOT NULL,
  project_path    TEXT NOT NULL DEFAULT '',
  title           TEXT NOT NULL,
  body            TEXT NOT NULL DEFAULT '',
  source_task_id  TEXT NOT NULL DEFAULT '',
  source_session_id TEXT NOT NULL DEFAULT '',
  tags_json       TEXT NOT NULL DEFAULT '[]',
  reuse_count     INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active', 'archived')),
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_asset_experiences_project
  ON asset_experiences(project_path, updated_at DESC);

CREATE TABLE IF NOT EXISTS asset_journals (
  id                       TEXT PRIMARY KEY NOT NULL,
  project_path             TEXT NOT NULL DEFAULT '',
  period_start             INTEGER,
  period_end               INTEGER,
  summary                  TEXT NOT NULL DEFAULT '',
  improvements_json        TEXT NOT NULL DEFAULT '[]',
  related_experience_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at               INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_asset_journals_project
  ON asset_journals(project_path, created_at DESC);

CREATE TABLE IF NOT EXISTS asset_benchmarks (
  id             TEXT PRIMARY KEY NOT NULL,
  project_path   TEXT NOT NULL DEFAULT '',
  module         TEXT NOT NULL DEFAULT 'quality'
                 CHECK (module IN ('quality', 'performance', 'security', 'business')),
  metric_key     TEXT NOT NULL,
  metric_label   TEXT NOT NULL DEFAULT '',
  score          REAL,
  status         TEXT NOT NULL DEFAULT 'warn'
                 CHECK (status IN ('pass', 'warn', 'fail')),
  detail_json    TEXT NOT NULL DEFAULT '{}',
  source_run_id  TEXT NOT NULL DEFAULT '',
  measured_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_asset_benchmarks_project
  ON asset_benchmarks(project_path, module, measured_at DESC);
