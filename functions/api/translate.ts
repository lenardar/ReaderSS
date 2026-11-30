import { fromSegments, toSegments, translateSegments } from '../_translate';
import { AiUnavailableError, callAi, getDatabase, getSettings, json, requireAuth, sha256 } from '../_shared';
import type { PageHandler } from '../_shared';

const KINDS = new Set(['title', 'summary', 'content']);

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
  const kind = typeof input.kind === 'string' ? input.kind : '';
  const settings = await getSettings(env);
  const targetLanguage = typeof input.targetLanguage === 'string' ? input.targetLanguage : settings.targetLanguage;
  if (!articleId || !KINDS.has(kind)) return json({ ok: false, error: '文章或翻译类型不正确' }, 422);

  const article = await db.prepare(
    `SELECT id, title, summary, content_text, content_hash FROM articles WHERE id = ? LIMIT 1`,
  ).bind(articleId).first<{ id: string; title: string; summary: string; content_text: string; content_hash: string }>();
  if (!article) return json({ ok: false, error: '文章不存在' }, 404);
  // RSS ingestion currently keeps the cleaned feed body in `summary` and leaves
  // `content_text` empty to avoid storing the same text twice. Keep translation
  // consistent with the reader, which also falls back to summary for the body.
  const source = kind === 'title'
    ? article.title
    : kind === 'summary'
      ? article.summary
      : article.content_text || article.summary;
  if (!source.trim()) return json({ ok: false, error: '文章没有可翻译的内容' }, 422);

  // The hash covers the source text, so an article rewritten by a later fetch
  // re-translates instead of serving a translation of text that is gone.
  const sourceHash = await sha256(`${kind}:${source}`);
  const existing = await db.prepare(
    `SELECT translated_text FROM translations
      WHERE article_id = ? AND target_language = ? AND kind = ? AND source_hash = ?
      LIMIT 1`,
  ).bind(articleId, targetLanguage, kind, sourceHash).first<{ translated_text: string }>();
  if (existing) {
    return json({ ok: true, data: { articleId, kind, targetLanguage, text: existing.translated_text } });
  }

  let translated: string;
  try {
    if (kind === 'title') {
      translated = await callAi(env, [
        { role: 'system', content: `你是一个严谨的私人阅读助手。只把标题翻译成${targetLanguage}，保持简洁，不要添加解释。` },
        { role: 'user', content: source },
      ]);
    } else {
    // Body text is translated paragraph by paragraph and stored newline-joined,
    // so the reader can pair 原文/译文 by index. `aligned: false` means the model
    // would not keep the numbering; the block still gets stored and the reader
    // shows it as one piece rather than mispairing it.
      const result = await translateSegments(env, toSegments(source), targetLanguage);
      translated = fromSegments(result.segments);
    }
  } catch (error) {
    // A missing provider is a configuration answer (503), not a server fault.
    if (error instanceof AiUnavailableError) return json({ ok: false, error: error.message }, 503);
    return json({ ok: false, error: error instanceof Error ? error.message : '翻译失败' }, 502);
  }

  const now = new Date().toISOString();
  await db.prepare(
    `INSERT INTO translations (article_id, target_language, kind, source_hash, translated_text, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(article_id, target_language, kind) DO UPDATE SET
       source_hash = excluded.source_hash,
       translated_text = excluded.translated_text,
       updated_at = excluded.updated_at`,
  ).bind(articleId, targetLanguage, kind, sourceHash, translated, now, now).run();
  return json({ ok: true, data: { articleId, kind, targetLanguage, text: translated } });
};
