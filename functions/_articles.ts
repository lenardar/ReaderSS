import type { D1Database } from '@cloudflare/workers-types';

import type { ArticleView } from './_types';

export interface ArticleRow {
  id: string;
  feed_id: string;
  feed_title: string;
  title: string;
  link: string;
  authors_json: string;
  published_at: string | null;
  summary: string;
  content_text: string;
  image_urls_json: string;
  is_read: number | null;
  is_starred: number | null;
  is_saved: number | null;
  read_at: string | null;
  translated_title: string | null;
  translated_summary: string | null;
  translated_content: string | null;
}

/** What the article belongs to. Chosen in the sidebar. */
export type Scope = 'all' | 'saved' | 'starred';
/** Whether it has been read. Chosen in the list column, per feed. */
export type ReadState = 'all' | 'unread' | 'read';

export interface ArticleFilter {
  scope: Scope;
  readState: ReadState;
  feedId: string | null;
  query: string | null;
}

const SCOPES = new Set<string>(['all', 'saved', 'starred']);
const READ_STATES = new Set<string>(['all', 'unread', 'read']);

/**
 * Reads a filter out of a query string or a JSON body — hence the getter rather
 * than a URLSearchParams, so the list endpoint and the bulk endpoint share one
 * parser and cannot disagree about what a request means.
 *
 * Returns a message on bad input, so callers can `typeof === 'string'`.
 */
export function parseArticleFilter(get: (key: string) => string | null): ArticleFilter | string {
  let scope = get('filter') ?? 'all';
  let readState = get('read') ?? 'all';
  // `filter=unread` predates splitting scope from read state. A tab left open
  // across a deploy still sends it, so keep translating it rather than 400.
  if (scope === 'unread') {
    scope = 'all';
    readState = 'unread';
  }
  if (!SCOPES.has(scope)) return 'filter 参数不正确';
  if (!READ_STATES.has(readState)) return 'read 参数不正确';
  const feedId = get('feed')?.trim() || null;
  const query = get('q')?.trim() || null;
  return { scope: scope as Scope, readState: readState as ReadState, feedId, query };
}

/**
 * SQL fragments for a filter, against the `a` (articles) and `s`
 * (article_states) aliases. Every caller must use this — the bulk mark action
 * has to hit exactly the rows the list is showing.
 */
export function articleConditions(filter: ArticleFilter): { conditions: string[]; bindings: string[] } {
  const conditions: string[] = [];
  const bindings: string[] = [];
  if (filter.scope === 'starred') conditions.push('COALESCE(s.is_starred, 0) = 1');
  if (filter.scope === 'saved') conditions.push('COALESCE(s.is_saved, 0) = 1');
  if (filter.readState === 'unread') conditions.push('COALESCE(s.is_read, 0) = 0');
  if (filter.readState === 'read') conditions.push('COALESCE(s.is_read, 0) = 1');
  if (filter.feedId) {
    conditions.push('a.feed_id = ?');
    bindings.push(filter.feedId);
  }
  if (filter.query) {
    // Escape LIKE wildcards so a literal % or _ in the query is not a pattern.
    const pattern = `%${filter.query.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
    conditions.push("(a.title LIKE ? ESCAPE '\\' OR a.summary LIKE ? ESCAPE '\\')");
    bindings.push(pattern, pattern);
  }
  return { conditions, bindings };
}

export const ARTICLE_SELECT = `
  SELECT
    a.id,
    a.feed_id,
    f.title AS feed_title,
    a.title,
    a.link,
    a.authors_json,
    a.published_at,
    a.summary,
    a.content_text,
    a.image_urls_json,
    s.is_read,
    s.is_starred,
    s.is_saved,
    s.read_at,
    tt.translated_text AS translated_title,
    ts.translated_text AS translated_summary,
    tc.translated_text AS translated_content
  FROM articles a
  JOIN feeds f ON f.id = a.feed_id
  LEFT JOIN article_states s ON s.article_id = a.id
  LEFT JOIN translations tt ON tt.article_id = a.id AND tt.target_language = ? AND tt.kind = 'title'
  LEFT JOIN translations ts ON ts.article_id = a.id AND ts.target_language = ? AND ts.kind = 'summary'
  LEFT JOIN translations tc ON tc.article_id = a.id AND tc.target_language = ? AND tc.kind = 'content'
`;

export async function getArticle(
  db: D1Database,
  id: string,
  language: string,
): Promise<ArticleView | null> {
  const row = await db.prepare(
    `${ARTICLE_SELECT}
     WHERE a.id = ?
     LIMIT 1`,
  ).bind(language, language, language, id).first<ArticleRow>();
  return row ? toArticleView(row) : null;
}

export function toArticleView(row: ArticleRow): ArticleView {
  return {
    id: row.id,
    feedId: row.feed_id,
    feedTitle: row.feed_title,
    title: row.title,
    link: row.link,
    authors: parseAuthors(row.authors_json),
    published: row.published_at ?? '',
    summary: row.summary,
    contentText: row.content_text,
    imageUrls: parseImages(row.image_urls_json),
    isRead: row.is_read === 1,
    isStarred: row.is_starred === 1,
    isSaved: row.is_saved === 1,
    ...(row.translated_title ? { translatedTitle: row.translated_title } : {}),
    ...(row.translated_summary ? { translatedSummary: row.translated_summary } : {}),
    ...(row.translated_content ? { translatedContent: row.translated_content } : {}),
  };
}

function parseAuthors(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === 'string') ? parsed : [];
  } catch {
    return [];
  }
}

function parseImages(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === 'string') ? parsed : [];
  } catch {
    return [];
  }
}

/** Articles older than this are pruned once read, unless starred or saved. */
const RETENTION_DAYS = 183;

/** Read, unstarred, unsaved, and older than the retention window. */
const PRUNABLE = `
  SELECT a.id
    FROM articles a
    JOIN article_states s ON s.article_id = a.id
   WHERE s.is_read = 1
     AND COALESCE(s.is_starred, 0) = 0
     AND COALESCE(s.is_saved, 0) = 0
     AND COALESCE(a.published_at, a.fetched_at) < ?
`;

/**
 * Nothing else deletes articles, so without this the database only ever grows.
 * Children are removed explicitly rather than relying on ON DELETE CASCADE —
 * whether D1 enforces foreign keys at runtime is not something this code should
 * bet the cleanup on. Order matters: the articles delete reads article_states,
 * so the orphan sweep has to come last.
 */
export async function pruneOldArticles(db: D1Database): Promise<number> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const [, articles] = await db.batch([
    db.prepare(`DELETE FROM translations WHERE article_id IN (${PRUNABLE})`).bind(cutoff),
    db.prepare(`DELETE FROM articles WHERE id IN (${PRUNABLE})`).bind(cutoff),
    db.prepare(
      `DELETE FROM article_states
        WHERE NOT EXISTS (SELECT 1 FROM articles a WHERE a.id = article_states.article_id)`,
    ),
  ]);
  return articles?.meta.changes ?? 0;
}
