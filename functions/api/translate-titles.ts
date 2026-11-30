import { needsTranslation, translateTitles } from '../_translate';
import { AiUnavailableError, getDatabase, getSettings, json, requireAuth, sha256 } from '../_shared';
import type { PageHandler } from '../_shared';

/** One screenful. Larger batches make a single malformed reply lose more work. */
const MAX_IDS = 24;

/**
 * Translates the titles of the rows that just scrolled into view.
 *
 * Three separate savings, all of which matter because this is billed per token:
 *   - only what the reader actually looked at is ever sent (the client observes
 *     visibility and asks for those ids);
 *   - anything already in `translations` is served from the table, never re-sent;
 *   - titles that are already Chinese are dropped before the call.
 * Whatever survives all three goes out as ONE call for the whole batch.
 */
export const onRequestPost: PageHandler = async ({ request, env }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  const db = getDatabase(env);
  if (!db) return json({ ok: false, error: 'D1 数据库尚未配置' }, 503);

  let body: unknown;
  try { body = await request.json(); } catch { return json({ ok: false, error: '需要 JSON 请求体' }, 400); }
  if (!body || typeof body !== 'object') return json({ ok: false, error: '请求体格式不正确' }, 400);
  const input = body as Record<string, unknown>;
  const rawIds: unknown = input.ids;
  const ids = Array.isArray(rawIds)
    ? [...new Set(rawIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0))].slice(0, MAX_IDS)
    : [];
  if (ids.length === 0) return json({ ok: false, error: '至少提供一个文章 ID' }, 422);
  const settings = await getSettings(env);
  const targetLanguage = typeof input.targetLanguage === 'string' ? input.targetLanguage : settings.targetLanguage;

  const placeholders = ids.map(() => '?').join(', ');
  const rows = await db.prepare(
    `SELECT a.id, a.title, t.translated_text, t.source_hash
       FROM articles a
       LEFT JOIN translations t
         ON t.article_id = a.id AND t.target_language = ? AND t.kind = 'title'
      WHERE a.id IN (${placeholders})`,
  ).bind(targetLanguage, ...ids).all<{
    id: string;
    title: string;
    translated_text: string | null;
    source_hash: string | null;
  }>();

  const translations: Record<string, string> = {};
  const pending: Array<{ id: string; title: string }> = [];
  for (const row of rows.results) {
    const expectedHash = await sha256(`title:${row.title}`);
    if (row.translated_text && row.source_hash === expectedHash) {
      translations[row.id] = row.translated_text;
      continue;
    }
    if (needsTranslation(row.title)) pending.push({ id: row.id, title: row.title });
  }

  if (pending.length === 0) {
    return json({ ok: true, data: { translations, translated: 0, skipped: ids.length } });
  }

  let fresh: Map<string, string>;
  try {
    fresh = await translateTitles(env, pending, targetLanguage);
  } catch (error) {
    if (error instanceof AiUnavailableError) return json({ ok: false, error: error.message }, 503);
    return json({ ok: false, error: error instanceof Error ? error.message : '翻译失败' }, 502);
  }
  const now = new Date().toISOString();
  const writes = [];
  for (const item of pending) {
    const text = fresh.get(item.id);
    if (!text) continue;
    translations[item.id] = text;
    writes.push(db.prepare(
      `INSERT INTO translations (article_id, target_language, kind, source_hash, translated_text, created_at, updated_at)
       VALUES (?, ?, 'title', ?, ?, ?, ?)
       ON CONFLICT(article_id, target_language, kind) DO UPDATE SET
         source_hash = excluded.source_hash,
         translated_text = excluded.translated_text,
         updated_at = excluded.updated_at`,
    ).bind(item.id, targetLanguage, await sha256(`title:${item.title}`), text, now, now));
  }
  if (writes.length > 0) await db.batch(writes);

  return json({ ok: true, data: { translations, translated: writes.length, skipped: ids.length - pending.length } });
};
