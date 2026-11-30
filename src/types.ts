/** What the article belongs to. Chosen in the sidebar. */
export type Scope = 'all' | 'starred' | 'saved';
/** Whether it has been read. Chosen in the list column, so it composes with a feed. */
export type ReadState = 'all' | 'unread' | 'read';
export type TranslationKind = 'title' | 'summary' | 'content';

export interface Feed {
  id: string;
  title: string;
  xmlUrl: string;
  htmlUrl?: string;
  /** OPML folder this feed came from. Absent when it has none. */
  category?: string;
  unread: number;
  enabled?: boolean;
}

export interface FeedInput {
  title: string;
  xmlUrl: string;
  htmlUrl?: string;
  /** OPML folder this feed came from. Absent when it has none. */
  category?: string;
}

export interface Article {
  id: string;
  feedId: string;
  feedTitle: string;
  title: string;
  link: string;
  authors: string[];
  published: string;
  summary: string;
  contentText: string;
  imageUrls: string[];
  isRead: boolean;
  isStarred: boolean;
  isSaved: boolean;
  translatedTitle?: string;
  translatedSummary?: string;
  translatedContent?: string;
}

export type ReaderWidth = 'narrow' | 'comfortable' | 'wide';
export type ReaderFont = 'serif' | 'sans';

export interface Settings {
  targetLanguage: string;
  autoTranslateTitle: boolean;
  autoTranslateSummary: boolean;
  aiAssistantEnabled: boolean;
  readerWidth: ReaderWidth;
  readerFontSize: number;
  readerLineHeight: number;
  readerFont: ReaderFont;
  aiProvider: 'workers-ai' | 'openai';
  aiActiveModel: string;
  aiConfigured: boolean;
  aiBaseUrl: string;
  aiModel: string;
  aiApiKeyConfigured: boolean;
}

export interface SessionState {
  authenticated: boolean;
  setupRequired: boolean;
  /** Whether an AI provider is configured server-side. False hides every
      translation and assistant control instead of offering buttons that 503. */
  aiConfigured: boolean;
}

export interface TranslationResult {
  articleId: string;
  kind: TranslationKind;
  targetLanguage: string;
  text: string;
}

export interface AssistantMessage {
  role: 'user' | 'assistant';
  content: string;
}
