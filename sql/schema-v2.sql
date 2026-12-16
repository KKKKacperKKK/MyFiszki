PRAGMA foreign_keys=ON;
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  identity_id TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  username_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS decks (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  front_lang TEXT NOT NULL DEFAULT 'auto',
  back_lang TEXT NOT NULL DEFAULT 'auto',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cards (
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
CREATE TABLE IF NOT EXISTS learning_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('pl_en', 'en_pl')),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 6),
  unlocked_rating INTEGER CHECK (unlocked_rating BETWEEN 1 AND 6),
  next_review_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, card_id, direction)
);
CREATE TABLE IF NOT EXISTS review_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('pl_en', 'en_pl')),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 6),
  reviewed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS study_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  interval_1 INTEGER NOT NULL CHECK (interval_1 BETWEEN 0 AND 525600),
  interval_2 INTEGER NOT NULL CHECK (interval_2 BETWEEN 1 AND 525600),
  interval_3 INTEGER NOT NULL CHECK (interval_3 BETWEEN 1 AND 525600),
  interval_4 INTEGER NOT NULL CHECK (interval_4 BETWEEN 1 AND 525600),
  interval_5 INTEGER NOT NULL CHECK (interval_5 BETWEEN 1 AND 525600),
  interval_6 INTEGER NOT NULL CHECK (interval_6 BETWEEN 1 AND 525600)
);
CREATE INDEX IF NOT EXISTS decks_owner ON decks(user_id, updated_at, id);
CREATE INDEX IF NOT EXISTS cards_deck ON cards(deck_id, position, id);
CREATE INDEX IF NOT EXISTS review_log_owner ON review_log(user_id, reviewed_at, id);
CREATE INDEX IF NOT EXISTS review_log_card ON review_log(card_id);
CREATE INDEX IF NOT EXISTS learning_progress_card ON learning_progress(card_id);

-- Zdarzenia pozostają przypisane do konta po usunięciu fiszki.
CREATE TABLE IF NOT EXISTS review_receipts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  operation TEXT NOT NULL,
  deck_id INTEGER NOT NULL,
  card_id INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK(direction IN ('pl_en','en_pl')),
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 6),
  result TEXT NOT NULL CHECK(json_valid(result)),
  day TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  eligible INTEGER NOT NULL CHECK (eligible IN (0,1)),
  pending INTEGER NOT NULL CHECK (pending IN (0,1)),
  PRIMARY KEY (user_id, operation)
);
CREATE INDEX IF NOT EXISTS review_days ON review_receipts(user_id, day);
CREATE INDEX IF NOT EXISTS pending_rewards ON review_receipts(user_id) WHERE pending = 1;
CREATE TABLE IF NOT EXISTS xp_events (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  operation TEXT NOT NULL,
  day TEXT NOT NULL,
  card_id INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK(direction IN ('pl_en','en_pl')),
  fingerprint TEXT NOT NULL,
  PRIMARY KEY (user_id, operation),
  FOREIGN KEY (user_id, operation) REFERENCES review_receipts(user_id, operation) ON DELETE CASCADE,
  UNIQUE (user_id, day, card_id, direction)
);
CREATE TABLE IF NOT EXISTS earned_badges (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  operation TEXT NOT NULL,
  PRIMARY KEY (user_id, code)
);
CREATE TABLE IF NOT EXISTS ranking_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  avatar TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS explorers (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 handle TEXT UNIQUE NOT NULL, settings TEXT NOT NULL CHECK(json_valid(settings))
);
CREATE TABLE IF NOT EXISTS practice_answers (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 operation TEXT NOT NULL, day TEXT NOT NULL, card_id INTEGER NOT NULL,
 mode TEXT NOT NULL CHECK(mode IN ('type','listen')), correct INTEGER NOT NULL CHECK(correct IN (0,1)), combo INTEGER NOT NULL CHECK(combo >=0),
 PRIMARY KEY(user_id,operation)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_success ON practice_answers(user_id,day,card_id,mode) WHERE correct=1;
CREATE TABLE IF NOT EXISTS finals (period TEXT NOT NULL CHECK(period IN ('week','month')), start TEXT NOT NULL, PRIMARY KEY(period,start));
CREATE TABLE IF NOT EXISTS trophies (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 period TEXT NOT NULL, start TEXT NOT NULL, place INTEGER NOT NULL CHECK(place BETWEEN 1 AND 3), points INTEGER NOT NULL CHECK(points >=0),
 PRIMARY KEY(user_id,period,start), FOREIGN KEY(period,start) REFERENCES finals(period,start)
);
CREATE TABLE IF NOT EXISTS discoveries (
 user_id INTEGER NOT NULL, code TEXT NOT NULL, day TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0 CHECK(seen IN (0,1)),
 PRIMARY KEY(user_id,code), FOREIGN KEY(user_id,code) REFERENCES earned_badges(user_id,code) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS xp_dates ON xp_events(day,user_id);
CREATE INDEX IF NOT EXISTS answers_owner ON practice_answers(user_id,mode,correct);
CREATE TABLE IF NOT EXISTS participation (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 joined TEXT NOT NULL, departed TEXT
);
CREATE INDEX IF NOT EXISTS participation_dates ON participation(user_id,joined,departed);
CREATE TABLE IF NOT EXISTS practice_prompts (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
 mode TEXT NOT NULL CHECK(mode IN ('type','listen')), reverse INTEGER NOT NULL CHECK(reverse IN (0,1)), operation TEXT UNIQUE NOT NULL,
 version TEXT NOT NULL, expires INTEGER NOT NULL,
 PRIMARY KEY(user_id,card_id,mode)
);

CREATE UNIQUE INDEX IF NOT EXISTS one_membership ON participation(user_id) WHERE departed IS NULL;
CREATE INDEX IF NOT EXISTS prompts_card ON practice_prompts(card_id);
CREATE INDEX IF NOT EXISTS trophies_period ON trophies(period,start);
SELECT user_id, operation, deck_id, card_id, direction, rating, result, day, fingerprint, eligible, pending FROM review_receipts LIMIT 0;
SELECT user_id, operation, day, card_id, direction, fingerprint FROM xp_events LIMIT 0;
SELECT user_id, code, operation FROM earned_badges LIMIT 0;
SELECT user_id, display_name, avatar FROM ranking_profiles LIMIT 0;
SELECT user_id, handle, settings FROM explorers LIMIT 0;
SELECT user_id, operation, day, card_id, mode, correct, combo FROM practice_answers LIMIT 0;
SELECT period, start FROM finals LIMIT 0;
SELECT user_id, period, start, place, points FROM trophies LIMIT 0;
SELECT user_id, code, day, seen FROM discoveries LIMIT 0;
SELECT user_id, joined, departed FROM participation LIMIT 0;
SELECT user_id, card_id, mode, reverse, operation, version, expires FROM practice_prompts LIMIT 0;
CREATE TABLE mf_integrity_guard (n INTEGER CHECK(n=0));
INSERT OR ROLLBACK INTO mf_integrity_guard SELECT count(*) FROM pragma_foreign_key_check;
DROP TABLE mf_integrity_guard;
COMMIT;
