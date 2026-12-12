-- Enforces cross-field ilk11 and ilk10 score invariants at the database layer.
-- SQLite doesn't support ALTER TABLE ADD CHECK, so we recreate `scores` and `ilk10_scores`.
-- Device IDs replace public nicknames as the submission key. Legacy rows get
-- stable synthetic IDs. Preserve excluded rows separately for historical review.
-- No explicit BEGIN/COMMIT: D1 rejects SQL-level transaction statements and
-- instead wraps `wrangler d1 execute --file` submissions in a single atomic
-- batch on the server.

CREATE TABLE scores_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL CHECK(length(device_id) = 36),
  nickname TEXT NOT NULL CHECK(length(nickname) BETWEEN 1 AND 20),
  game_date TEXT NOT NULL,
  difficulty TEXT NOT NULL CHECK(difficulty IN ('easy', 'hard')),
  game_id INTEGER NOT NULL CHECK(game_id >= 0),
  match_name TEXT NOT NULL CHECK(length(match_name) BETWEEN 1 AND 120),
  solved INTEGER NOT NULL CHECK(solved >= 0 AND solved <= 11),
  total_attempts INTEGER NOT NULL CHECK(total_attempts >= 0 AND total_attempts <= 88),
  failed INTEGER NOT NULL CHECK(failed >= 0 AND failed <= 11),
  is_complete BOOLEAN NOT NULL CHECK(is_complete IN (0, 1)),
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK(solved + failed <= 11),
  CHECK(total_attempts >= solved + failed * 8),
  CHECK(is_complete = CASE WHEN solved + failed = 11 THEN 1 ELSE 0 END),
  UNIQUE(device_id, game_date, difficulty)
);

INSERT INTO scores_new
SELECT
  id,
  printf('00000000-0000-4000-8000-%012d', id),
  nickname,
  game_date,
  difficulty,
  game_id,
  match_name,
  solved,
  total_attempts,
  failed,
  CASE WHEN is_complete THEN 1 ELSE 0 END,
  submitted_at
FROM scores
WHERE length(nickname) BETWEEN 1 AND 20
  AND difficulty IN ('easy', 'hard')
  AND game_id >= 0
  AND length(match_name) BETWEEN 1 AND 120
  AND solved BETWEEN 0 AND 11
  AND failed BETWEEN 0 AND 11
  AND solved + failed <= 11
  AND total_attempts >= solved + failed * 8
  AND total_attempts <= 88
  AND (CASE WHEN is_complete THEN 1 ELSE 0 END) = (CASE WHEN solved + failed = 11 THEN 1 ELSE 0 END);

CREATE TABLE scores_archive_0005 AS
SELECT * FROM scores WHERE id NOT IN (SELECT id FROM scores_new);

DROP TABLE scores;
ALTER TABLE scores_new RENAME TO scores;

CREATE INDEX IF NOT EXISTS idx_scores_date ON scores(game_date);
CREATE INDEX IF NOT EXISTS idx_scores_leaderboard
ON scores (
  game_date,
  difficulty,
  is_complete DESC,
  solved DESC,
  total_attempts ASC,
  submitted_at ASC
);

CREATE TABLE ilk10_scores_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL CHECK(length(device_id) = 36),
  nickname TEXT NOT NULL CHECK(length(nickname) BETWEEN 1 AND 20),
  game_date TEXT NOT NULL,
  question_id TEXT NOT NULL CHECK(length(question_id) BETWEEN 1 AND 120),
  question_label TEXT NOT NULL CHECK(length(question_label) BETWEEN 1 AND 120),
  found INTEGER NOT NULL CHECK(found >= 0 AND found <= 10),
  lives_used INTEGER NOT NULL CHECK(lives_used >= 0 AND lives_used <= 5),
  is_complete BOOLEAN NOT NULL CHECK(is_complete IN (0, 1)),
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK(is_complete = CASE WHEN found = 10 THEN 1 ELSE 0 END),
  CHECK(found = 10 OR lives_used = 5),
  UNIQUE(device_id, game_date, question_id)
);

INSERT INTO ilk10_scores_new
SELECT
  id,
  printf('00000000-0000-4000-8010-%012d', id),
  nickname,
  game_date,
  question_id,
  question_label,
  found,
  lives_used,
  CASE WHEN is_complete THEN 1 ELSE 0 END,
  submitted_at
FROM ilk10_scores
WHERE length(nickname) BETWEEN 1 AND 20
  AND length(question_id) BETWEEN 1 AND 120
  AND length(question_label) BETWEEN 1 AND 120
  AND found BETWEEN 0 AND 10
  AND lives_used BETWEEN 0 AND 5
  AND (found = 10 OR lives_used = 5)
  AND (CASE WHEN is_complete THEN 1 ELSE 0 END) = (CASE WHEN found = 10 THEN 1 ELSE 0 END);

CREATE TABLE ilk10_scores_archive_0005 AS
SELECT * FROM ilk10_scores WHERE id NOT IN (SELECT id FROM ilk10_scores_new);

DROP TABLE ilk10_scores;
ALTER TABLE ilk10_scores_new RENAME TO ilk10_scores;

CREATE INDEX IF NOT EXISTS idx_ilk10_scores_date ON ilk10_scores(game_date);
CREATE INDEX IF NOT EXISTS idx_ilk10_scores_leaderboard
ON ilk10_scores (
  game_date,
  is_complete DESC,
  found DESC,
  lives_used ASC,
  submitted_at ASC
);
