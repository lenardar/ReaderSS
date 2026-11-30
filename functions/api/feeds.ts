import { getDatabase, json, requireAuth, sha256 } from '../_shared';
import type { PageHandler } from '../_shared';

export const onRequestGet: PageHandler = async ({ request, env }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  const db = getDatabase(env);
  if (!db) return json({ ok: false, error: 'D1 数据库尚未配置' }, 503);
  const rows = await db.prepare(
    `SELECT f.id, f.title, f.xml_url, f.html_url, f.category,
            COUNT(CASE WHEN a.id IS NOT NULL AND COALESCE(s.is_read, 0) = 0 THEN 1 END) AS unread
       FROM feeds f
       LEFT JOIN articles a ON a.feed_id = f.id
       LEFT JOIN article_states s ON s.article_id = a.id
      WHERE f.enabled = 1
      GROUP BY f.id
      ORDER BY f.title COLLATE NOCASE`,
  ).all<{ id: string; title: string; xml_url: string; html_url: string | null; category: string | null; unread: number | string }>();
  return json({ feeds: rows.results.map((row) => ({
    id: row.id,
    title: row.title,
    xmlUrl: row.xml_url,
    ...(row.html_url ? { htmlUrl: row.html_url } : {}),
    ...(row.category ? { category: row.category } : {}),
    unread: Number(row.unread),
  })) });
};

export const onRequestPost: PageHandler = async ({ request, env }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  const db = getDatabase(env);
  if (!db) return json({ ok: false, error: 'D1 数据库尚未配置' }, 503);
  let body: unknown;
  try { body = await request.json(); } catch { return json({ ok: false, error: '需要 JSON 请求体' }, 400); }
  if (!body || typeof body !== 'object') return json({ ok: false, error: '请求体格式不正确' }, 400);
  const value = body as Record<string, unknown>;
  const title = typeof value.title === 'string' ? value.title.trim() : '';
  const xmlUrl = typeof value.xmlUrl === 'string' ? value.xmlUrl.trim() : '';
  const htmlUrl = typeof value.htmlUrl === 'string' ? value.htmlUrl.trim() : null;
  const category = typeof value.category === 'string' && value.category.trim() ? value.category.trim().slice(0, 120) : null;
  if (!title || !/^https?:\/\//i.test(xmlUrl)) return json({ ok: false, error: '需要名称和有效的 RSS 地址' }, 422);
  const id = await sha256(xmlUrl);
  const now = new Date().toISOString();
  await db.prepare(
    `INSERT INTO feeds (id, title, xml_url, html_url, category, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(xml_url) DO UPDATE SET
       title = excluded.title,
       html_url = excluded.html_url,
       -- Keep the folder a feed already has when a re-add carries none, so
       -- adding a URL by hand cannot silently strip its grouping.
       category = COALESCE(excluded.category, feeds.category),
       enabled = 1,
       updated_at = excluded.updated_at`,
  ).bind(id, title, xmlUrl, htmlUrl, category, now, now).run();
  return json({ id, title, xmlUrl, ...(htmlUrl ? { htmlUrl } : {}), ...(category ? { category } : {}), unread: 0 }, 201);
};

/**
 * Edits existing feeds: rename one, or move a whole selection into a folder.
 *
 * The RSS address is deliberately not editable. A feed's id is the hash of its
 * xml_url, so changing the address makes it a different feed — it would orphan
 * every article already fetched under the old id. Remove and re-add instead.
 */
export const onRequestPatch: PageHandler = async ({ request, env }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  const db = getDatabase(env);
  if (!db) return json({ ok: false, error: 'D1 数据库尚未配置' }, 503);
  let body: unknown;
  try { body = await request.json(); } catch { return json({ ok: false, error: '需要 JSON 请求体' }, 400); }
  if (!body || typeof body !== 'object') return json({ ok: false, error: '请求体格式不正确' }, 400);
  const value = body as Record<string, unknown>;

  const rawIds: unknown = value.ids;
  const ids = Array.isArray(rawIds)
    ? rawIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0).slice(0, 200)
    : [];
  if (ids.length === 0) return json({ ok: false, error: '至少选择一个订阅源' }, 422);

  const sets: string[] = [];
  const bindings: Array<string | null> = [];

  // Renaming only makes sense one at a time; one shared title for a selection
  // would simply be wrong.
  if (typeof value.title === 'string') {
    const title = value.title.trim();
    if (!title) return json({ ok: false, error: '名称不能为空' }, 422);
    if (ids.length !== 1) return json({ ok: false, error: '一次只能重命名一个订阅源' }, 422);
    sets.push('title = ?');
    bindings.push(title.slice(0, 200));
  }

  // An empty string or null clears the folder (back to 未分组); an absent key
  // leaves the current folder alone.
  if ('category' in value) {
    if (value.category === null) {
      sets.push('category = NULL');
    } else if (typeof value.category === 'string') {
      const category = value.category.trim();
      sets.push('category = ?');
      bindings.push(category ? category.slice(0, 120) : null);
    } else {
      return json({ ok: false, error: 'category 必须是字符串或 null' }, 422);
    }
  }

  if (sets.length === 0) return json({ ok: false, error: '没有需要修改的字段' }, 422);

  const now = new Date().toISOString();
  const placeholders = ids.map(() => '?').join(', ');
  const result = await db.prepare(
    `UPDATE feeds SET ${sets.join(', ')}, updated_at = ?
      WHERE enabled = 1 AND id IN (${placeholders})`,
  ).bind(...bindings, now, ...ids).run();
  return json({ ok: true, data: { updated: result.meta.changes ?? 0 } });
};

export const onRequestDelete: PageHandler = async ({ request, env }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  const db = getDatabase(env);
  if (!db) return json({ ok: false, error: 'D1 数据库尚未配置' }, 503);
  let body: unknown;
  try { body = await request.json(); } catch { return json({ ok: false, error: '需要 JSON 请求体' }, 400); }
  if (!body || typeof body !== 'object') return json({ ok: false, error: '请求体格式不正确' }, 400);
  const rawIds: unknown = (body as Record<string, unknown>).ids;
  const ids = Array.isArray(rawIds)
    ? rawIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0).slice(0, 200)
    : [];
  if (ids.length === 0) return json({ ok: false, error: '至少选择一个订阅源' }, 422);
  const placeholders = ids.map(() => '?').join(', ');
  const now = new Date().toISOString();
  const result = await db.prepare(
    `UPDATE feeds SET enabled = 0, updated_at = ? WHERE enabled = 1 AND id IN (${placeholders})`,
  ).bind(now, ...ids).run();
  return json({ removed: result.meta.changes ?? 0 });
};
