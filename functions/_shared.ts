import type { D1Database } from '@cloudflare/workers-types';

export interface Env {
  DB?: D1Database;
  AI?: Ai;
  AI_PROVIDER?: string;
  /** Login account name. */
  READER_USERNAME?: string;
  /** Preferred: `pbkdf2-sha256:<iterations>:<salt>:<hash>` from scripts/create-password-hash.mjs. */
  READER_PASSWORD_HASH?: string;
  /** Simpler alternative: the password in plain text, stored as a Worker Secret. */
  READER_PASSWORD?: string;
  SESSION_SECRET?: string;
  /** Legacy fallback. New installations configure AI from the readerss settings panel. */
  AI_BASE_URL?: string;
  AI_API_KEY?: string;
  AI_MODEL?: string;
}

export interface PageContext {
  request: Request;
  env: Env;
  params?: Record<string, string | undefined>;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export type PageHandler = (context: PageContext) => Response | Promise<Response>;

export interface SettingsRow {
  target_language: string;
  auto_translate_title: number;
  auto_translate_summary: number;
  ai_assistant_enabled: number;
  reader_width: 'narrow' | 'comfortable' | 'wide';
  reader_font_size: number;
  reader_line_height: number;
  reader_font: 'serif' | 'sans';
  ai_base_url: string | null;
  ai_model: string | null;
  ai_api_key_ciphertext: string | null;
}

export interface ReaderSettings {
  targetLanguage: string;
  autoTranslateTitle: boolean;
  autoTranslateSummary: boolean;
  aiAssistantEnabled: boolean;
  readerWidth: 'narrow' | 'comfortable' | 'wide';
  readerFontSize: number;
  readerLineHeight: number;
  readerFont: 'serif' | 'sans';
  aiProvider: 'workers-ai' | 'openai';
  aiActiveModel: string;
  aiConfigured: boolean;
  aiBaseUrl: string;
  aiModel: string;
  aiApiKeyConfigured: boolean;
}

export const WORKERS_AI_MODEL = '@cf/google/gemma-4-26b-a4b-it';

function aiProvider(env: Env): 'workers-ai' | 'openai' {
  if (env.AI_PROVIDER === 'openai') return 'openai';
  if (env.AI_PROVIDER === 'workers-ai' || env.AI) return 'workers-ai';
  return 'openai';
}

interface AiSettingsView {
  provider: 'workers-ai' | 'openai';
  activeModel: string;
  configured: boolean;
  baseUrl: string;
  model: string;
  apiKeyConfigured: boolean;
}

interface AiConfig extends AiSettingsView {
  apiKey: string;
}

export const DEFAULT_SETTINGS: ReaderSettings = {
  targetLanguage: 'zh-CN',
  autoTranslateTitle: true,
  autoTranslateSummary: false,
  aiAssistantEnabled: true,
  readerWidth: 'comfortable',
  readerFontSize: 17,
  readerLineHeight: 1.85,
  readerFont: 'serif',
  aiProvider: 'workers-ai',
  aiActiveModel: WORKERS_AI_MODEL,
  aiConfigured: false,
  aiBaseUrl: '',
  aiModel: '',
  aiApiKeyConfigured: false,
};

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('content-type', 'application/json; charset=utf-8');
  responseHeaders.set('cache-control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers: responseHeaders });
}

export function getDatabase(env: Env): D1Database | null {
  return env.DB ?? null;
}

export function getCookie(request: Request, name: string): string | null {
  const cookies = request.headers.get('cookie')?.split(';') ?? [];
  const item = cookies.find((part) => part.trim().startsWith(`${name}=`));
  return item ? item.trim().slice(name.length + 1) : null;
}

const SESSION_COOKIE = 'readerss_session';

export async function isAuthenticated(request: Request, env: Env): Promise<boolean> {
  const session = getCookie(request, SESSION_COOKIE);
  if (!session || !env.SESSION_SECRET) return false;
  const [payload, signature] = session.split('.');
  if (!payload || !signature) return false;
  try {
    const expiresAt = Number(new TextDecoder().decode(fromBase64Url(payload)));
    if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;
    return constantTimeEqual(signature, await sign(env.SESSION_SECRET, payload));
  } catch {
    return false;
  }
}

/**
 * Login needs an account name plus a password. The password can be stored as a
 * PBKDF2 hash, or in plain text as a Worker Secret (simpler — it can be typed
 * straight into the dashboard).
 */
export function isAuthConfigured(env: Env): boolean {
  return Boolean(
    env.READER_USERNAME
    && (env.READER_PASSWORD_HASH || env.READER_PASSWORD)
    && env.SESSION_SECRET,
  );
}

/**
 * Both fields are compared in constant time, and the username is checked even
 * when the password already failed — a caller must not be able to tell which
 * half was wrong from how long the answer took.
 */
export async function checkReaderCredentials(
  env: Env,
  username: string,
  password: string,
): Promise<boolean> {
  const usernameOk = constantTimeEqual(username, env.READER_USERNAME ?? '');
  let passwordOk = false;
  if (env.READER_PASSWORD_HASH) passwordOk = await verifyPassword(password, env.READER_PASSWORD_HASH);
  else if (env.READER_PASSWORD) passwordOk = constantTimeEqual(password, env.READER_PASSWORD);
  return usernameOk && passwordOk;
}

export async function requireAuth(request: Request, env: Env): Promise<Response | null> {
  if (!isAuthConfigured(env)) {
    return json({ ok: false, error: '阅读器认证尚未配置' }, 503);
  }
  if (!(await isAuthenticated(request, env))) {
    return json({ ok: false, error: 'Unauthorized' }, 401);
  }
  return null;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [algorithm, iterationsText, saltText, hashText] = encoded.split(':');
  if (algorithm !== 'pbkdf2-sha256' || !iterationsText || !saltText || !hashText) return false;
  const iterations = Number(iterationsText);
  if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 2_000_000) return false;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const salt = Uint8Array.from(fromBase64Url(saltText));
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: salt.buffer as ArrayBuffer, iterations, hash: 'SHA-256' },
      key,
      256,
    );
    return constantTimeEqual(toBase64Url(new Uint8Array(bits)), hashText);
  } catch {
    return false;
  }
}

export async function createSessionCookie(env: Env, request: Request): Promise<string> {
  const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const payload = toBase64Url(new TextEncoder().encode(String(expiresAt)));
  const signature = await sign(env.SESSION_SECRET!, payload);
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${payload}.${signature}; Path=/; Max-Age=${7 * 24 * 60 * 60}; HttpOnly${secure}; SameSite=Strict`;
}

export function clearSessionCookie(request: Request): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly${secure}; SameSite=Strict`;
}

export function settingsFromRow(
  row: SettingsRow | null,
  ai: AiSettingsView = { provider: 'workers-ai', activeModel: WORKERS_AI_MODEL, configured: false, baseUrl: '', model: '', apiKeyConfigured: false },
): typeof DEFAULT_SETTINGS {
  if (!row) {
    return {
      ...DEFAULT_SETTINGS,
      aiProvider: ai.provider,
      aiActiveModel: ai.activeModel,
      aiConfigured: ai.configured,
      aiBaseUrl: ai.baseUrl,
      aiModel: ai.model,
      aiApiKeyConfigured: ai.apiKeyConfigured,
    };
  }
  return {
    targetLanguage: row.target_language,
    autoTranslateTitle: row.auto_translate_title === 1,
    autoTranslateSummary: row.auto_translate_summary === 1,
    aiAssistantEnabled: row.ai_assistant_enabled === 1,
    readerWidth: row.reader_width,
    readerFontSize: row.reader_font_size,
    readerLineHeight: row.reader_line_height,
    readerFont: row.reader_font,
    aiProvider: ai.provider,
    aiActiveModel: ai.activeModel,
    aiConfigured: ai.configured,
    aiBaseUrl: ai.baseUrl,
    aiModel: ai.model,
    aiApiKeyConfigured: ai.apiKeyConfigured,
  };
}

function aiSettingsView(
  env: Env,
  row: Pick<SettingsRow, 'ai_base_url' | 'ai_model' | 'ai_api_key_ciphertext'> | null,
): AiSettingsView {
  const provider = aiProvider(env);
  const baseUrl = row?.ai_base_url?.trim() || env.AI_BASE_URL?.trim() || '';
  const model = row?.ai_model?.trim() || env.AI_MODEL?.trim() || '';
  const apiKeyConfigured = Boolean(row?.ai_api_key_ciphertext || env.AI_API_KEY?.trim());
  return {
    provider,
    activeModel: provider === 'workers-ai' ? WORKERS_AI_MODEL : model,
    configured: provider === 'workers-ai' ? Boolean(env.AI) : Boolean(baseUrl && model && apiKeyConfigured),
    baseUrl, model, apiKeyConfigured,
  };
}

export async function getSettings(env: Env): Promise<typeof DEFAULT_SETTINGS> {
  if (!env.DB) return settingsFromRow(null, aiSettingsView(env, null));
  const row = await env.DB.prepare(
    `SELECT target_language, auto_translate_title, auto_translate_summary, ai_assistant_enabled,
            reader_width, reader_font_size, reader_line_height, reader_font,
            ai_base_url, ai_model, ai_api_key_ciphertext
       FROM settings WHERE id = 1 LIMIT 1`,
  ).first<SettingsRow>();
  return settingsFromRow(row, aiSettingsView(env, row));
}

async function deriveAiKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptAiApiKey(value: string, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAiKey(secret);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(value),
  );
  const packed = new Uint8Array(iv.byteLength + ciphertext.byteLength);
  packed.set(iv);
  packed.set(new Uint8Array(ciphertext), iv.byteLength);
  return toBase64Url(packed);
}

async function decryptAiApiKey(value: string, secret: string): Promise<string> {
  const packed = fromBase64Url(value);
  if (packed.byteLength <= 12) throw new Error('AI Key 密文无效');
  const key = await deriveAiKey(secret);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: packed.slice(0, 12) },
    key,
    packed.slice(12),
  );
  return new TextDecoder().decode(plaintext);
}

export async function getAiConfig(env: Env): Promise<AiConfig> {
  let row: Pick<SettingsRow, 'ai_base_url' | 'ai_model' | 'ai_api_key_ciphertext'> | null = null;
  if (env.DB) {
    row = await env.DB.prepare(
      `SELECT ai_base_url, ai_model, ai_api_key_ciphertext
         FROM settings WHERE id = 1 LIMIT 1`,
    ).first<Pick<SettingsRow, 'ai_base_url' | 'ai_model' | 'ai_api_key_ciphertext'>>();
  }
  const view = aiSettingsView(env, row);
  let apiKey = '';
  if (row?.ai_api_key_ciphertext && env.SESSION_SECRET) {
    try {
      apiKey = await decryptAiApiKey(row.ai_api_key_ciphertext, env.SESSION_SECRET);
    } catch {
      apiKey = '';
    }
  }
  if (!apiKey) apiKey = env.AI_API_KEY?.trim() || '';
  return { ...view, apiKey };
}

/** Native Workers AI uses its binding; external providers require credentials. */
export async function isAiConfigured(env: Env): Promise<boolean> {
  if (aiProvider(env) === 'workers-ai') return Boolean(env.AI);
  const config = await getAiConfig(env);
  return Boolean(config.baseUrl && config.apiKey && config.model);
}

/** Raised when the provider is missing rather than broken, so handlers can answer
    503 with a useful message instead of a 500. */
export class AiUnavailableError extends Error {}

export async function callAi(
  env: Env,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
): Promise<string> {
  if (aiProvider(env) === 'workers-ai') {
    if (!env.AI) throw new AiUnavailableError('Workers AI 尚未绑定，请配置 AI 绑定后重新部署');
    const payload = await env.AI.run(WORKERS_AI_MODEL, {
      messages,
      stream: false,
      temperature: 0.2,
      max_completion_tokens: 16_384,
      chat_template_kwargs: { enable_thinking: false },
    });
    return aiText(payload as AiPayload);
  }
  const config = await getAiConfig(env);
  if (!config.baseUrl || !config.apiKey || !config.model) {
    throw new AiUnavailableError('AI 接口尚未配置');
  }
  const response = await fetch(`${config.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      authorization: `Bearer ${config.apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ model: config.model, messages, temperature: 0.2 }),
    signal: AbortSignal.timeout(60_000),
  });
  const responseText = await response.text();
  const payload = parseAiPayload(responseText);
  if (!response.ok) {
    const detail = aiErrorMessage(payload) || responseText.replace(/\s+/g, ' ').trim().slice(0, 500);
    throw new Error(detail ? `AI 请求失败（${response.status}）：${detail}` : `AI 请求失败（${response.status}）`);
  }
  return aiText(payload);
}

function aiText(payload: AiPayload | null): string {
  const choice = payload?.choices?.[0];
  if (choice?.finish_reason === 'length') throw new Error('AI 输出达到长度上限，请缩短文章后重试');
  if (choice?.finish_reason === 'content_filter') throw new Error('AI 未能返回此内容');
  const rawContent = choice?.message?.content;
  // OpenAI returns a string, but some compatible gateways return the multimodal
  // content form: [{ type: 'text', text: '...' }]. Normalize both forms so a
  // successful proxy response is not reported as “AI 没有返回文本”.
  const content = typeof rawContent === 'string'
    ? rawContent
    : Array.isArray(rawContent)
      ? rawContent
        .map((part) => {
          if (!part || typeof part !== 'object') return '';
          const text = (part as { text?: unknown }).text;
          return typeof text === 'string' ? text : '';
        })
        .join('')
      : '';
  if (!content.trim()) throw new Error('AI 没有返回文本');
  return content.trim();
}

type AiPayload = {
  choices?: Array<{ finish_reason?: string | null; message?: { content?: unknown } }>;
  error?: { message?: unknown } | string;
};

function parseAiPayload(value: string): AiPayload | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed as AiPayload : null;
  } catch {
    return null;
  }
}

function aiErrorMessage(payload: AiPayload | null): string {
  if (typeof payload?.error === 'string') return payload.error;
  const message = payload?.error?.message;
  return typeof message === 'string' ? message : '';
}

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function constantTimeEqual(left: string, right: string): boolean {
  const length = Math.max(left.length, right.length);
  let difference = left.length ^ right.length;
  for (let index = 0; index < length; index += 1) {
    difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return difference === 0;
}

async function sign(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return toBase64Url(new Uint8Array(signature));
}
