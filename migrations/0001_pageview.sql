PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS feeds (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  xml_url TEXT NOT NULL UNIQUE,
  html_url TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  last_fetched_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY,
  feed_id TEXT NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  link TEXT NOT NULL,
  authors_json TEXT NOT NULL DEFAULT '[]',
  published_at TEXT,
  summary TEXT NOT NULL DEFAULT '',
  -- Reserved for real `content:encoded` full text. Left empty by the fetcher:
  -- `summary` already holds the cleaned feed content, and copying it here
  -- doubled every article's storage. See functions/_rss.ts.
  content_text TEXT NOT NULL DEFAULT '',
  image_urls_json TEXT NOT NULL DEFAULT '[]',
  content_hash TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pageview_articles_feed_date
  ON articles (feed_id, published_at DESC, fetched_at DESC);

CREATE INDEX IF NOT EXISTS idx_pageview_articles_date
  ON articles (published_at DESC, fetched_at DESC);

CREATE TABLE IF NOT EXISTS article_states (
  article_id TEXT PRIMARY KEY REFERENCES articles(id) ON DELETE CASCADE,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  is_starred INTEGER NOT NULL DEFAULT 0 CHECK (is_starred IN (0, 1)),
  is_saved INTEGER NOT NULL DEFAULT 0 CHECK (is_saved IN (0, 1)),
  read_at TEXT,
  updated_at TEXT NOT NULL
);

-- Retention (functions/_articles.ts) prunes by read state and age, so it reads
-- this index-adjacent shape on every refresh.
CREATE INDEX IF NOT EXISTS idx_pageview_states_read
  ON article_states (is_read, is_starred, is_saved);

CREATE TABLE IF NOT EXISTS translations (
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  target_language TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('title', 'summary', 'content')),
  source_hash TEXT NOT NULL,
  translated_text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (article_id, target_language, kind)
);

-- Single-row config table. Every column is declared here rather than bolted on
-- with ALTER TABLE ADD COLUMN: stacking several `NOT NULL DEFAULT ... CHECK(...)`
-- ALTERs onto a table that already holds a row fails in SQLite with
-- "NOT NULL constraint failed", which silently leaves a column missing.
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  target_language TEXT NOT NULL DEFAULT 'zh-CN',
  auto_translate_title INTEGER NOT NULL DEFAULT 1 CHECK (auto_translate_title IN (0, 1)),
  auto_translate_summary INTEGER NOT NULL DEFAULT 0 CHECK (auto_translate_summary IN (0, 1)),
  ai_assistant_enabled INTEGER NOT NULL DEFAULT 1 CHECK (ai_assistant_enabled IN (0, 1)),
  reader_width TEXT NOT NULL DEFAULT 'comfortable'
    CHECK (reader_width IN ('narrow', 'comfortable', 'wide')),
  reader_font_size INTEGER NOT NULL DEFAULT 17
    CHECK (reader_font_size BETWEEN 14 AND 22),
  reader_line_height REAL NOT NULL DEFAULT 1.85
    CHECK (reader_line_height BETWEEN 1.6 AND 2.5),
  reader_font TEXT NOT NULL DEFAULT 'serif'
    CHECK (reader_font IN ('serif', 'sans')),
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO settings (id, updated_at)
VALUES (1, datetime('now'));
