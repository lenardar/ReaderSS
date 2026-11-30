import { getArticle } from '../../_articles';
import { getDatabase, getSettings, json, requireAuth } from '../../_shared';
import type { PageHandler } from '../../_shared';

export const onRequestGet: PageHandler = async ({ request, env, params }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  const db = getDatabase(env);
  if (!db) return json({ ok: false, error: 'D1 数据库尚未配置' }, 503);
  const id = params?.id;
  if (!id) return json({ ok: false, error: '缺少文章 ID' }, 400);
  const settings = await getSettings(env);
  const article = await getArticle(db, id, settings.targetLanguage);
  return article ? json({ ok: true, data: article }) : json({ ok: false, error: '文章不存在' }, 404);
};
