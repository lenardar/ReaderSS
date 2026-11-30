import { encryptAiApiKey, getDatabase, getSettings, json, requireAuth } from '../_shared';
import type { PageHandler } from '../_shared';

export const onRequestGet: PageHandler = async ({ request, env }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  return json(await getSettings(env));
};

export const onRequestPut: PageHandler = async ({ request, env }) => {
  const denied = await requireAuth(request, env);
  if (denied) return denied;
  const db = getDatabase(env);
  if (!db) return json({ ok: false, error: 'D1 数据库尚未配置' }, 503);

  const current = await getSettings(env);
  const existing = await db.prepare(
    'SELECT ai_api_key_ciphertext FROM settings WHERE id = 1 LIMIT 1',
  ).first<{ ai_api_key_ciphertext: string | null }>();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: '需要 JSON 请求体' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ ok: false, error: '请求体格式不正确' }, 400);
  const value = body as Record<string, unknown>;
  const targetLanguage = typeof value.targetLanguage === 'string' && value.targetLanguage.length <= 20
    ? value.targetLanguage
    : 'zh-CN';
  const autoTranslateTitle = value.autoTranslateTitle === true ? 1 : 0;
  const autoTranslateSummary = value.autoTranslateSummary === true ? 1 : 0;
  const aiAssistantEnabled = value.aiAssistantEnabled !== false ? 1 : 0;
  const readerWidth = value.readerWidth === 'narrow' || value.readerWidth === 'wide' ? value.readerWidth : 'comfortable';
  const readerFontSize = typeof value.readerFontSize === 'number' && value.readerFontSize >= 14 && value.readerFontSize <= 22 ? value.readerFontSize : 17;
  const readerLineHeight = typeof value.readerLineHeight === 'number' && value.readerLineHeight >= 1.6 && value.readerLineHeight <= 2.5 ? value.readerLineHeight : 1.85;
  const readerFont = value.readerFont === 'sans' ? 'sans' : 'serif';
  const aiBaseUrl = typeof value.aiBaseUrl === 'string' && value.aiBaseUrl.length <= 500
    ? value.aiBaseUrl.trim()
    : current.aiBaseUrl;
  const aiModel = typeof value.aiModel === 'string' && value.aiModel.length <= 200
    ? value.aiModel.trim()
    : current.aiModel;
  const newAiApiKey = typeof value.aiApiKey === 'string' ? value.aiApiKey.trim() : '';
  let aiApiKeyCiphertext = existing?.ai_api_key_ciphertext ?? null;
  if (newAiApiKey) {
    if (!env.SESSION_SECRET) return json({ ok: false, error: '会话密钥尚未配置，无法保存 AI Key' }, 503);
    aiApiKeyCiphertext = await encryptAiApiKey(newAiApiKey, env.SESSION_SECRET);
  }
  await db.prepare(
    `INSERT INTO settings (id, target_language, auto_translate_title, auto_translate_summary, ai_assistant_enabled,
                           reader_width, reader_font_size, reader_line_height, reader_font,
                           ai_base_url, ai_model, ai_api_key_ciphertext, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       target_language = excluded.target_language,
       auto_translate_title = excluded.auto_translate_title,
       auto_translate_summary = excluded.auto_translate_summary,
       ai_assistant_enabled = excluded.ai_assistant_enabled,
       reader_width = excluded.reader_width,
       reader_font_size = excluded.reader_font_size,
       reader_line_height = excluded.reader_line_height,
       reader_font = excluded.reader_font,
       ai_base_url = excluded.ai_base_url,
       ai_model = excluded.ai_model,
       ai_api_key_ciphertext = excluded.ai_api_key_ciphertext,
       updated_at = excluded.updated_at`,
  ).bind(
    targetLanguage,
    autoTranslateTitle,
    autoTranslateSummary,
    aiAssistantEnabled,
    readerWidth,
    readerFontSize,
    readerLineHeight,
    readerFont,
    aiBaseUrl,
    aiModel,
    aiApiKeyCiphertext,
    new Date().toISOString(),
  ).run();
  return json(await getSettings(env));
};
