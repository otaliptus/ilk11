CREATE TABLE IF NOT EXISTS game_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game TEXT NOT NULL CHECK(length(game) BETWEEN 1 AND 20),
  game_date TEXT NOT NULL,
  device_id TEXT NOT NULL CHECK(length(device_id) = 36),
  nickname TEXT NOT NULL CHECK(length(nickname) BETWEEN 1 AND 20),
  score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 100),
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(game, game_date, device_id)
);

CREATE INDEX IF NOT EXISTS idx_game_scores_order ON game_scores(game, game_date, score DESC, submitted_at);
