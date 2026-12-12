CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  identity_id TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  username_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE TABLE decks (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  front_lang TEXT NOT NULL DEFAULT 'auto',
  back_lang TEXT NOT NULL DEFAULT 'auto',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE cards (
  id INTEGER PRIMARY KEY,
  deck_id INTEGER NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  image_file TEXT,
  image_url TEXT,
  image_side TEXT NOT NULL DEFAULT 'both' CHECK (image_side IN ('front', 'back', 'both')),
  position INTEGER NOT NULL CHECK (position >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (image_file IS NULL OR image_url IS NULL)
);
CREATE TABLE learning_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('pl_en', 'en_pl')),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 6),
  unlocked_rating INTEGER CHECK (unlocked_rating BETWEEN 1 AND 6),
  next_review_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, card_id, direction)
);
CREATE TABLE review_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('pl_en', 'en_pl')),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 6),
  reviewed_at TEXT NOT NULL
);
CREATE TABLE study_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  interval_1 INTEGER NOT NULL CHECK (interval_1 BETWEEN 0 AND 525600),
  interval_2 INTEGER NOT NULL CHECK (interval_2 BETWEEN 1 AND 525600),
  interval_3 INTEGER NOT NULL CHECK (interval_3 BETWEEN 1 AND 525600),
  interval_4 INTEGER NOT NULL CHECK (interval_4 BETWEEN 1 AND 525600),
  interval_5 INTEGER NOT NULL CHECK (interval_5 BETWEEN 1 AND 525600),
  interval_6 INTEGER NOT NULL CHECK (interval_6 BETWEEN 1 AND 525600)
);
CREATE INDEX decks_owner ON decks(user_id, updated_at, id);
CREATE INDEX cards_deck ON cards(deck_id, position, id);
CREATE INDEX review_log_owner ON review_log(user_id, reviewed_at, id);
CREATE INDEX review_log_card ON review_log(card_id);
CREATE INDEX learning_progress_card ON learning_progress(card_id);
