import { DEMO_ARTICLES, DEMO_FEEDS, DEMO_SETTINGS } from './mock';
import type { Article, Feed, FeedInput, ReadState, Scope, Settings, SessionState, TranslationKind, TranslationResult } from './types';

export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';

const demoArticles = structuredClone(DEMO_ARTICLES);
// Start with the original body visible. The fixtures also hold the text
// returned when the reader asks for an offline translation.
for (const article of demoArticles) delete article.translatedContent;
let demoFeeds = structuredClone(DEMO_FEEDS);
let demoSettings = { ...DEMO_SETTINGS };

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

type ApiPayload<T> = { ok?: boolean; data?: T; error?: string };

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  const response = await fetch(path, {
    ...options,
    credentials: 'same-origin',
    headers,
  });
  const payload = await response.json().catch(() => null) as ApiPayload<T> | null;
  if (!response.ok || payload?.ok === false) {
    throw new ApiError(payload?.error || `请求失败（${response.status}）`, response.status);
  }
  return (payload?.data ?? payload) as T;
}

export async function getSession(): Promise<SessionState> {
  if (DEMO_MODE) return { authenticated: true, setupRequired: false, aiConfigured: true };
  return request<SessionState>('/api/session');
}

export async function login(username: string, password: string): Promise<void> {
  if (DEMO_MODE) return;
  await request('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
}

export async function logout(): Promise<void> {
  if (DEMO_MODE) return;
  await request('/api/logout', { method: 'POST' });
}

export async function getFeeds(): Promise<Feed[]> {
  if (DEMO_MODE) return demoFeeds.filter((feed) => feed.enabled !== false).map((feed) => ({ ...feed }));
  const data = await request<{ feeds: Feed[] }>('/api/feeds');
  return data.feeds;
}

export async function addFeeds(inputs: FeedInput[]): Promise<Feed[]> {
  if (DEMO_MODE) {
    return inputs.map((input) => {
      const existing = demoFeeds.find((feed) => feed.xmlUrl === input.xmlUrl);
      if (existing) {
        existing.title = input.title;
        existing.htmlUrl = input.htmlUrl;
        existing.enabled = true;
        return { ...existing };
      }
      const feed: Feed = { id: demoFeedId(input.xmlUrl), title: input.title, xmlUrl: input.xmlUrl, ...(input.htmlUrl ? { htmlUrl: input.htmlUrl } : {}), unread: 0, enabled: true };
      demoFeeds.push(feed);
      return { ...feed };
    });
  }
  const added: Feed[] = [];
  for (const input of inputs) {
    added.push(await request<Feed>('/api/feeds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }));
  }
  return added;
}

export async function removeFeeds(ids: string[]): Promise<number> {
  if (DEMO_MODE) {
    const targets = new Set(ids);
    let removed = 0;
    demoFeeds = demoFeeds.map((feed) => {
      if (!targets.has(feed.id) || feed.enabled === false) return feed;
      removed += 1;
      return { ...feed, enabled: false };
    });
    return removed;
  }
  const data = await request<{ removed: number }>('/api/feeds', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
  return data.removed;
}

/**
 * Renames one feed, or moves a selection into a folder. `category: null` clears
 * the folder. The RSS address is not editable — the feed id is derived from it,
 * so a new address is a new feed.
 */
export async function updateFeeds(
  ids: string[],
  patch: { title?: string; category?: string | null },
): Promise<number> {
  if (ids.length === 0) return 0;
  if (DEMO_MODE) {
    const targets = new Set(ids);
    let updated = 0;
    demoFeeds = demoFeeds.map((feed) => {
      if (!targets.has(feed.id) || feed.enabled === false) return feed;
      updated += 1;
      const next = { ...feed };
      if (patch.title !== undefined) next.title = patch.title;
      if (patch.category !== undefined) {
        if (patch.category) next.category = patch.category;
        else delete next.category;
      }
      return next;
    });
    return updated;
  }
  const data = await request<{ updated: number }>('/api/feeds', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, ...patch }),
  });
  return data.updated;
}

export const ARTICLE_PAGE_SIZE = 100;

export async function listArticles(options: {
  scope: Scope;
  readState: ReadState;
  feedId?: string;
  query?: string;
  offset?: number;
}): Promise<{ articles: Article[]; hasMore: boolean }> {
  const offset = options.offset ?? 0;
  if (DEMO_MODE) {
    const query = options.query?.trim().toLowerCase();
    const matched = demoArticles.filter((article) => {
      if (options.readState === 'unread' && article.isRead) return false;
      if (options.readState === 'read' && !article.isRead) return false;
      if (options.scope === 'starred' && !article.isStarred) return false;
      if (options.scope === 'saved' && !article.isSaved) return false;
      if (options.feedId && article.feedId !== options.feedId) return false;
      if (query && !`${article.title} ${article.summary} ${article.feedTitle}`.toLowerCase().includes(query)) return false;
      return true;
    });
    const page = matched.slice(offset, offset + ARTICLE_PAGE_SIZE);
    return {
      articles: page.map((article) => ({ ...article, authors: [...article.authors], imageUrls: [...article.imageUrls] })),
      hasMore: offset + page.length < matched.length,
    };
  }
  const params = new URLSearchParams({
    filter: options.scope,
    read: options.readState,
    limit: String(ARTICLE_PAGE_SIZE),
    offset: String(offset),
  });
  if (options.feedId) params.set('feed', options.feedId);
  if (options.query?.trim()) params.set('q', options.query.trim());
  const data = await request<{ articles: Article[]; hasMore: boolean }>(`/api/articles?${params}`);
  return { articles: data.articles, hasMore: data.hasMore };
}

/**
 * Marks every article in the caller's current view read or unread. The server
 * rebuilds the same predicate from these fields, so the action always covers
 * exactly what the list is showing — not just the 100 rows fetched.
 */
export async function markAllRead(options: {
  read: boolean;
  scope: Scope;
  readState: ReadState;
  feedId?: string;
  query?: string;
}): Promise<number> {
  if (DEMO_MODE) {
    let changed = 0;
    const query = options.query?.trim().toLowerCase();
    for (const article of demoArticles) {
      if (options.readState === 'unread' && article.isRead) continue;
      if (options.readState === 'read' && !article.isRead) continue;
      if (options.scope === 'starred' && !article.isStarred) continue;
      if (options.scope === 'saved' && !article.isSaved) continue;
      if (options.feedId && article.feedId !== options.feedId) continue;
      if (query && !`${article.title} ${article.summary} ${article.feedTitle}`.toLowerCase().includes(query)) continue;
      article.isRead = options.read;
      changed += 1;
    }
    recountDemoUnread();
    return changed;
  }
  const data = await request<{ changed: number }>('/api/mark-read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      markRead: options.read,
      filter: options.scope,
      read: options.readState,
      ...(options.feedId ? { feed: options.feedId } : {}),
      ...(options.query?.trim() ? { q: options.query.trim() } : {}),
    }),
  });
  return data.changed;
}

/**
 * Batch title translation for rows that just scrolled into view. Returns only
 * ids it actually has text for — untranslated ones simply stay untranslated.
 */
export async function translateTitles(ids: string[], targetLanguage: string): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  if (DEMO_MODE) {
    const out: Record<string, string> = {};
    for (const id of ids) {
      const article = demoArticles.find((item) => item.id === id);
      if (!article) continue;
      out[id] = demoTranslation(article, 'title', targetLanguage);
    }
    return out;
  }
  const data = await request<{ translations: Record<string, string> }>('/api/translate-titles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, targetLanguage }),
  });
  return data.translations;
}

export async function updateArticleState(
  articleId: string,
  patch: { read?: boolean; starred?: boolean; saved?: boolean },
): Promise<Article> {
  if (DEMO_MODE) {
    const article = demoArticles.find((item) => item.id === articleId);
    if (!article) throw new ApiError('文章不存在', 404);
    // Mapped field by field, not Object.assign: the patch keys are read/starred/
    // saved while the article fields are isRead/isStarred/isSaved, so assigning
    // the patch wholesale just added dead properties and changed nothing.
    if (patch.read !== undefined) article.isRead = patch.read;
    if (patch.starred !== undefined) article.isStarred = patch.starred;
    if (patch.saved !== undefined) article.isSaved = patch.saved;
    recountDemoUnread();
    return { ...article, authors: [...article.authors], imageUrls: [...article.imageUrls] };
  }
  const data = await request<Article>(`/api/articles/${encodeURIComponent(articleId)}/state`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return data;
}

export async function getSettings(): Promise<Settings> {
  if (DEMO_MODE) return { ...demoSettings };
  return request<Settings>('/api/settings');
}

export async function updateSettings(settings: Settings, aiApiKey = ''): Promise<Settings> {
  if (DEMO_MODE) {
    demoSettings = { ...settings };
    return { ...demoSettings };
  }
  return request<Settings>('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...settings,
      ...(aiApiKey.trim() ? { aiApiKey: aiApiKey.trim() } : {}),
    }),
  });
}

export async function translateArticle(
  articleId: string,
  kind: TranslationKind,
  targetLanguage: string,
): Promise<TranslationResult> {
  if (DEMO_MODE) {
    const article = demoArticles.find((item) => item.id === articleId);
    if (!article) throw new ApiError('文章不存在', 404);
    const text = demoTranslation(article, kind, targetLanguage);
    return { articleId, kind, targetLanguage, text };
  }
  return request<TranslationResult>('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ articleId, kind, targetLanguage }),
  });
}

function demoTranslation(article: Article, kind: TranslationKind, targetLanguage: string): string {
  const field = { title: 'translatedTitle', summary: 'translatedSummary', content: 'translatedContent' } as const;
  const sample = DEMO_ARTICLES.find((item) => item.id === article.id);
  const source = kind === 'content' ? article.contentText || article.summary : article[kind];
  let text = source;
  if (targetLanguage === DEMO_SETTINGS.targetLanguage) text = sample?.[field[kind]] || source;
  else if (targetLanguage !== 'en') text = `（${targetLanguage} 演示占位）${source}`;
  article[field[kind]] = text;
  return text;
}

export async function askAssistant(articleId: string, question: string): Promise<string> {
  if (DEMO_MODE) {
    return `这是一个演示回答。你问的是“${question}”。正式模式下，阅读器会把文章内容发送给配置好的 AI 接口，并将回答显示在右侧助手面板。`;
  }
  const data = await request<{ answer: string }>('/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ articleId, question }),
  });
  return data.answer;
}

export async function refreshArticles(): Promise<{ fetched: number; newArticles: number }> {
  if (DEMO_MODE) return { fetched: DEMO_FEEDS.length, newArticles: 0 };
  return request<{ fetched: number; newArticles: number }>('/api/refresh', { method: 'POST' });
}

function demoFeedId(value: string): string {
  let hash = 0;
  for (const character of value) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return `demo-feed-${hash.toString(36)}`;
}

/**
 * In the real backend `/api/feeds` recounts unread on every read, so the sidebar
 * badges follow any state change. Demo mode has to do the same by hand, or the
 * counts silently drift from the articles and demo mode stops being a usable
 * check of the UI.
 */
function recountDemoUnread(): void {
  for (const feed of demoFeeds) {
    feed.unread = demoArticles.filter((article) => article.feedId === feed.id && !article.isRead).length;
  }
}
