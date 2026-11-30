import { getArticle } from '../../../_articles';
import { getDatabase, getSettings, json, requireAuth } from '../../../_shared';
import type { PageHandler } from '../../../_shared';

export const onRequestPost: PageHandler = async ({ request, env, params }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  const db = getDatabase(env);
  if (!db) return json({ ok: false, error: 'D1 数据库尚未配置' }, 503);
  const id = params?.id;
  if (!id) return json({ ok: false, error: '缺少文章 ID' }, 400);

  let body: unknown;
  try { body = await request.json(); } catch { return json({ ok: false, error: '需要 JSON 请求体' }, 400); }
  if (!body || typeof body !== 'object') return json({ ok: false, error: '请求体格式不正确' }, 400);
  const input = body as Record<string, unknown>;
  const patch: { read?: boolean; starred?: boolean; saved?: boolean } = {};
  for (const field of ['read', 'starred', 'saved'] as const) {
    if (field in input) {
      if (typeof input[field] !== 'boolean') return json({ ok: false, error: `${field} 必须是布尔值` }, 422);
      patch[field] = input[field];
    }
  }
  if (Object.keys(patch).length === 0) return json({ ok: false, error: '至少提供一个状态字段' }, 400);

  const existing = await db.prepare(
    `SELECT is_read, is_starred, is_saved, read_at FROM article_states WHERE article_id = ? LIMIT 1`,
  ).bind(id).first<{ is_read: number; is_starred: number; is_saved: number; read_at: string | null }>();
  const articleExists = await db.prepare(`SELECT id FROM articles WHERE id = ? LIMIT 1`).bind(id).first<{ id: string }>();
  if (!articleExists) return json({ ok: false, error: '文章不存在' }, 404);
  const isRead = patch.read ?? (existing ? existing.is_read === 1 : false);
  const isStarred = patch.starred ?? (existing ? existing.is_starred === 1 : false);
  const isSaved = patch.saved ?? (existing ? existing.is_saved === 1 : false);
  const now = new Date().toISOString();
  const readAt = isRead ? existing?.read_at ?? now : null;
  await db.prepare(
    `INSERT INTO article_states (article_id, is_read, is_starred, is_saved, read_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(article_id) DO UPDATE SET
       is_read = excluded.is_read,
       is_starred = excluded.is_starred,
       is_saved = excluded.is_saved,
       read_at = excluded.read_at,
       updated_at = excluded.updated_at`,
  ).bind(id, isRead ? 1 : 0, isStarred ? 1 : 0, isSaved ? 1 : 0, readAt, now).run();
  const settings = await getSettings(env);
  const article = await getArticle(db, id, settings.targetLanguage);
  return json({ ok: true, data: article });
};
