import { articleConditions, parseArticleFilter } from '../_articles';
import { getDatabase, json, requireAuth } from '../_shared';
import type { PageHandler } from '../_shared';

/**
 * Marks every article matching the caller's current view as read or unread —
 * the "全部标为已读" action in the list column. The predicate comes from the
 * same builder the list endpoint uses, so the button always hits exactly the
 * rows on screen (current feed, scope and read state included).
 */
export const onRequestPost: PageHandler = async ({ request, env }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  const db = getDatabase(env);
  if (!db) return json({ ok: false, error: 'D1 数据库尚未配置' }, 503);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: '需要 JSON 请求体' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ ok: false, error: '请求体格式不正确' }, 400);
  const input = body as Record<string, unknown>;
  // `markRead` is the action; `read` is the read-state *filter* (all/unread/read),
  // matching the list endpoint's query parameter. Two different things, so they
  // cannot share a key.
  if (typeof input.markRead !== 'boolean') return json({ ok: false, error: 'markRead 必须是布尔值' }, 422);
  const read = input.markRead;

  const filter = parseArticleFilter((key) => (typeof input[key] === 'string' ? input[key] as string : null));
  if (typeof filter === 'string') return json({ ok: false, error: filter }, 400);

  const { conditions, bindings } = articleConditions(filter);
  // `1 = 1` keeps the clause well-formed when there are no conditions at all
  // ("mark everything read"), so the statement needs no branch for that case.
  const where = `WHERE ${['1 = 1', ...conditions].join(' AND ')}`;
  const now = new Date().toISOString();

  const result = await db.prepare(
    `INSERT INTO article_states (article_id, is_read, is_starred, is_saved, read_at, updated_at)
     SELECT
       a.id,
       ?,
       COALESCE(s.is_starred, 0),
       COALESCE(s.is_saved, 0),
       CASE WHEN ? = 1 THEN COALESCE(s.read_at, ?) ELSE NULL END,
       ?
     FROM articles a
     LEFT JOIN article_states s ON s.article_id = a.id
     ${where}
     ON CONFLICT(article_id) DO UPDATE SET
       is_read = excluded.is_read,
       read_at = excluded.read_at,
       updated_at = excluded.updated_at`,
  ).bind(read ? 1 : 0, read ? 1 : 0, now, now, ...bindings).run();

  return json({ ok: true, data: { changed: result.meta.changes ?? 0, read } });
};
