import { AiUnavailableError, callAi, getDatabase, json, requireAuth } from '../_shared';
import type { PageHandler } from '../_shared';

export const onRequestPost: PageHandler = async ({ request, env }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  const db = getDatabase(env);
  if (!db) return json({ ok: false, error: 'D1 数据库尚未配置' }, 503);

  let body: unknown;
  try { body = await request.json(); } catch { return json({ ok: false, error: '需要 JSON 请求体' }, 400); }
  if (!body || typeof body !== 'object') return json({ ok: false, error: '请求体格式不正确' }, 400);
  const input = body as Record<string, unknown>;
  const articleId = typeof input.articleId === 'string' ? input.articleId : '';
  const question = typeof input.question === 'string' ? input.question.trim() : '';
  if (!articleId || !question) return json({ ok: false, error: '需要文章和问题' }, 422);
  if (question.length > 2000) return json({ ok: false, error: '问题太长了' }, 413);

  const article = await db.prepare(
    `SELECT title, summary, content_text FROM articles WHERE id = ? LIMIT 1`,
  ).bind(articleId).first<{ title: string; summary: string; content_text: string }>();
  if (!article) return json({ ok: false, error: '文章不存在' }, 404);
  const context = [article.title, article.summary, article.content_text].filter(Boolean).join('\n\n').slice(0, 40_000);
  let answer: string;
  try {
    answer = await callAi(env, [
      { role: 'system', content: '你是私人 RSS 阅读器里的文章助手。只能依据用户提供的文章内容回答；如果文章中没有答案，请明确说不知道。回答使用中文，结构清晰但不要冗长。' },
      { role: 'user', content: `文章内容：\n${context}\n\n问题：${question}` },
    ]);
  } catch (error) {
    // A missing provider is a configuration answer (503), not a server fault.
    if (error instanceof AiUnavailableError) return json({ ok: false, error: error.message }, 503);
    return json({ ok: false, error: error instanceof Error ? error.message : 'AI 请求失败' }, 502);
  }
  return json({ ok: true, data: { answer } });
};
