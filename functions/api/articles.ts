import { ARTICLE_SELECT, articleConditions, parseArticleFilter, toArticleView } from '../_articles';
import { getDatabase, getSettings, json, requireAuth } from '../_shared';
import type { ArticleRow } from '../_articles';
import type { PageHandler } from '../_shared';

export const onRequestGet: PageHandler = async ({ request, env }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  const db = getDatabase(env);
  if (!db) return json({ ok: false, error: 'D1 数据库尚未配置' }, 503);

  const url = new URL(request.url);
  const filter = parseArticleFilter((key) => url.searchParams.get(key));
  if (typeof filter === 'string') return json({ ok: false, error: filter }, 400);
  const limit = boundedInteger(url.searchParams.get('limit'), 50, 1, 100);
  const offset = boundedInteger(url.searchParams.get('offset'), 0, 0, 1_000_000);
  if (limit === null || offset === null) return json({ ok: false, error: '分页参数不正确' }, 400);

  const settings = await getSettings(env);
  const { conditions, bindings } = articleConditions(filter);
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await db.prepare(
    `${ARTICLE_SELECT}
     ${where}
     ORDER BY COALESCE(a.published_at, a.fetched_at) DESC, a.id DESC
     LIMIT ? OFFSET ?`,
  ).bind(
    settings.targetLanguage,
    settings.targetLanguage,
    settings.targetLanguage,
    ...bindings,
    limit,
    offset,
  ).all<ArticleRow>();
  const articles = rows.results.map(toArticleView);
  return json({ ok: true, data: { articles, limit, offset, hasMore: articles.length === limit } });
};

function boundedInteger(value: string | null, fallback: number, min: number, max: number): number | null {
  if (value === null || value === '') return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}
