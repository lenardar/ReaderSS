import { pruneOldArticles } from '../_articles';
import { parseFeed } from '../_rss';
import { getDatabase, json, requireAuth } from '../_shared';
import type { PageHandler } from '../_shared';

export const onRequestPost: PageHandler = async ({ request, env }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  const db = getDatabase(env);
  if (!db) return json({ ok: false, error: 'D1 数据库尚未配置' }, 503);

  const url = new URL(request.url);
  const requestedFeed = url.searchParams.get('feed');
  const feeds = await db.prepare(
    `SELECT id, title, xml_url, html_url FROM feeds WHERE enabled = 1 ${requestedFeed ? 'AND id = ?' : ''} ORDER BY title`,
  ).bind(...(requestedFeed ? [requestedFeed] : [])).all<{ id: string; title: string; xml_url: string; html_url: string | null }>();
  let fetched = 0;
  let newArticles = 0;
  const errors: string[] = [];

  for (const feed of feeds.results) {
    try {
      const response = await fetch(feed.xml_url, {
        headers: { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8', 'user-agent': 'readerss/0.1' },
        redirect: 'follow',
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const xml = await response.text();
      if (xml.length > 8 * 1024 * 1024) throw new Error('RSS 响应过大');
      const articles = await parseFeed(xml, {
        id: feed.id,
        title: feed.title,
        xmlUrl: feed.xml_url,
        htmlUrl: feed.html_url,
      });
      fetched += articles.length;
      const ids = articles.map((article) => article.id);
      const existingIds = ids.length > 0
        ? await db.prepare(`SELECT id FROM articles WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<{ id: string }>()
        : { results: [] };
      const existing = new Set(existingIds.results.map((row) => row.id));
      newArticles += articles.filter((article) => !existing.has(article.id)).length;
      const now = new Date().toISOString();
      await db.batch(articles.map((article) => db.prepare(
        `INSERT INTO articles
          (id, feed_id, title, link, authors_json, published_at, summary, content_text, image_urls_json, content_hash, fetched_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           link = excluded.link,
           authors_json = excluded.authors_json,
           published_at = excluded.published_at,
           summary = excluded.summary,
           content_text = excluded.content_text,
           image_urls_json = excluded.image_urls_json,
           content_hash = excluded.content_hash,
           fetched_at = excluded.fetched_at,
           updated_at = excluded.updated_at`,
      ).bind(
        article.id,
        article.feedId,
        article.title,
        article.link,
        JSON.stringify(article.authors),
        article.publishedAt,
        article.summary,
        article.contentText,
        JSON.stringify(article.imageUrls),
        article.contentHash,
        now,
        now,
        now,
      )));
      await db.prepare(`UPDATE feeds SET last_fetched_at = ?, updated_at = ? WHERE id = ?`).bind(now, now, feed.id).run();
    } catch (error) {
      errors.push(`${feed.title}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Nothing else deletes articles, so retention runs alongside the fetch.
  let pruned = 0;
  try {
    pruned = await pruneOldArticles(db);
  } catch (error) {
    errors.push(`清理旧文章: ${error instanceof Error ? error.message : String(error)}`);
  }

  return json({ ok: true, data: { feeds: feeds.results.length, fetched, newArticles, pruned, errors } });
};
