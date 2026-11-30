import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  addFeeds,
  askAssistant,
  getFeeds,
  getSession,
  getSettings,
  listArticles,
  markAllRead,
  login,
  logout,
  refreshArticles,
  removeFeeds,
  updateFeeds,
  translateArticle,
  translateTitles,
  updateArticleState,
  updateSettings,
} from './api';
import FeedManagerPanel from './feed-manager';
import {
  ICON,
  IconArrowLeft,
  IconArrowRight,
  IconAsk,
  IconAssist,
  IconBook,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconCrystal,
  IconDisplay,
  IconDot,
  IconFeeds,
  IconInbox,
  IconLang,
  IconLeave,
  IconMark,
  IconMoon,
  IconPage,
  IconRefresh,
  IconSearch,
  IconSliders,
  IconSpinner,
  IconSun,
} from './icons';
import { applyTheme, nextTheme, readTheme, watchSystemTheme } from './theme';
import { useEscape } from './use-escape';
import type { ThemeChoice } from './theme';
import { LayoutControls, readLayout, useMediaQuery, writeLayout } from './viewport';
import type { PaneLayout } from './viewport';
import type { Article, Feed, FeedInput, ReadState, Scope, SessionState, Settings, TranslationKind } from './types';
import './styles.css';

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || '未注明日期';
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' }).format(date);
}

function formatFullDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || '未注明日期';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

function initials(value: string): string {
  return [...value.trim()][0]?.toUpperCase() || '·';
}

/** Built once — a fresh Intl.Collator per render is expensive. */
const FEED_COLLATOR = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' });

const COLLAPSED_GROUPS_KEY = 'readerss-collapsed-groups';

function readCollapsedGroups(): Set<string> {
  try {
    const stored = JSON.parse(localStorage.getItem(COLLAPSED_GROUPS_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(stored) ? stored.filter((item): item is string => typeof item === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeCollapsedGroups(value: ReadonlySet<string>): void {
  try {
    localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify([...value]));
  } catch {
    // Private browsing or a full quota — collapse still works for this session.
  }
}

function FeedRow({
  feed,
  feedId,
  onFeed,
}: {
  feed: Feed;
  feedId: string;
  onFeed: (value: string) => void;
}) {
  return (
    <button
      aria-current={feed.id === feedId ? 'true' : undefined}
      className={`feed-button ${feed.id === feedId ? 'active' : ''} ${feed.unread > 0 ? 'has-unread' : ''}`}
      onClick={() => onFeed(feed.id)}
      title={feed.title}
      type="button"
    >
      <span className="feed-name">{feed.title}</span>
      {feed.unread > 0 && <em>{feed.unread > 999 ? '999+' : feed.unread}</em>}
    </button>
  );
}

function authors(value: string[]): string {
  if (value.length === 0) return '';
  return value.length > 2 ? `${value.slice(0, 2).join('、')} 等` : value.join('、');
}

function paragraphs(value: string): string[] {
  return value.split(/\n{2,}|\n/).map((item) => item.trim()).filter(Boolean);
}

const THEME_LABEL: Record<ThemeChoice, string> = {
  auto: '跟随系统',
  light: '浅色',
  dark: '深色',
};

function ThemeIcon({ choice }: { choice: ThemeChoice }) {
  if (choice === 'light') return <IconSun size={ICON.md} />;
  if (choice === 'dark') return <IconMoon size={ICON.md} />;
  return <IconDisplay size={ICON.md} />;
}

function LoginScreen({
  setupRequired,
  onLogin,
}: {
  setupRequired: boolean;
  onLogin: (username: string, password: string) => Promise<void>;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await onLogin(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-screen">
      <div className="login-panel">
        <h1>readerss</h1>
        <p className="login-intro">把值得看的页面留下来，随时在任何设备继续阅读。</p>
        {setupRequired ? (
          <div className="setup-notice">
            <strong>还差一步配置</strong>
            <span>请先在 Cloudflare Worker 的 Secrets 中配置账号、密码和会话密钥。</span>
          </div>
        ) : (
          <form className="login-form" onSubmit={submit}>
            <label>
              账号
              <input
                autoComplete="username"
                autoFocus
                onChange={(event) => setUsername(event.target.value)}
                required
                type="text"
                value={username}
              />
            </label>
            <label>
              密码
              <input
                autoComplete="current-password"
                onChange={(event) => setPassword(event.target.value)}
                required
                type="password"
                value={password}
              />
            </label>
            {error && <p className="form-error">{error}</p>}
            <button className="primary-button full-width" disabled={submitting} type="submit">
              {submitting ? '正在进入…' : '进入阅读器'}
            </button>
          </form>
        )}
        <p className="login-footnote">文章与阅读状态保存在云端，浏览器只保留临时缓存。</p>
      </div>
    </main>
  );
}

function Sidebar({
  scope,
  readState,
  feedId,
  feeds,
  unread,
  theme,
  onScope,
  onFeed,
  onSettings,
  onLogout,
  onManageFeeds,
  onTheme,
}: {
  scope: Scope;
  readState: ReadState;
  feedId: string;
  feeds: Feed[];
  unread: number;
  theme: ThemeChoice;
  onScope: (scope: Scope, readState: ReadState) => void;
  onFeed: (value: string) => void;
  onSettings: () => void;
  onLogout: () => void;
  onManageFeeds: () => void;
  onTheme: () => void;
}) {
  const [feedQuery, setFeedQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => readCollapsedGroups());

  const toggleGroup = useCallback((key: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      writeCollapsedGroups(next);
      return next;
    });
  }, []);

  /* Shortcuts, not a separate filter dimension: each one sets a scope and a read
     state that the list column then shows and can change. '未读' is exactly
     '全部文章' + 未读, which is why it no longer needs its own duplicate control
     in this rail. */
  const nav = [
    { id: 'all', scope: 'all' as const, readState: 'all' as const, label: '全部文章', icon: <IconInbox size={ICON.md} /> },
    { id: 'unread', scope: 'all' as const, readState: 'unread' as const, label: '未读', icon: <IconDot size={ICON.md} />, count: unread },
    { id: 'saved', scope: 'saved' as const, readState: 'all' as const, label: '稍后阅读', icon: <IconMark size={ICON.md} /> },
    { id: 'starred', scope: 'starred' as const, readState: 'all' as const, label: '收藏', icon: <IconCrystal size={ICON.md} /> },
  ];

  // Sorted with a Chinese collator so CJK titles order by pinyin and interleave
  // with Latin ones. SQLite's COLLATE NOCASE sorts CJK by code point, which
  // lands every Chinese feed in one unreadable clump after the English ones.
  const sortedFeeds = useMemo(
    () => [...feeds].sort((left, right) => FEED_COLLATOR.compare(left.title, right.title)),
    [feeds],
  );
  const needle = feedQuery.trim().toLowerCase();
  const visibleFeeds = needle
    ? sortedFeeds.filter((feed) => feed.title.toLowerCase().includes(needle))
    : sortedFeeds;
  const searchable = sortedFeeds.length > 12;

  /* Grouped by the OPML folder each feed was imported from. Feeds with no folder
     collect under 未分组 last. While searching, grouping only gets in the way of
     scanning a short result set, so the list goes flat. */
  const groups = useMemo(() => {
    const byCategory = new Map<string, Feed[]>();
    for (const feed of visibleFeeds) {
      const key = feed.category?.trim() || '';
      const bucket = byCategory.get(key);
      if (bucket) bucket.push(feed);
      else byCategory.set(key, [feed]);
    }
    return [...byCategory.entries()]
      .sort(([left], [right]) => {
        if (left === right) return 0;
        if (!left) return 1;
        if (!right) return -1;
        return FEED_COLLATOR.compare(left, right);
      })
      .map(([category, items]) => ({
        category,
        items,
        unread: items.reduce((total, feed) => total + feed.unread, 0),
      }));
  }, [visibleFeeds]);
  const grouped = !needle && groups.some((group) => group.category);

  return (
    <aside className="sidebar" id="subscription-pane">
      <div className="sidebar-inner">
        <nav className="sidebar-nav" aria-label="文章筛选">
          {nav.map((item) => {
            const active = !feedId && scope === item.scope && readState === item.readState;
            return (
              <button
                aria-current={active ? 'true' : undefined}
                className={`nav-button ${active ? 'active' : ''}`}
                key={item.id}
                onClick={() => { onFeed(''); onScope(item.scope, item.readState); }}
                type="button"
              >
                <span className="nav-icon">{item.icon}</span>
                <span>{item.label}</span>
                {item.count ? <em>{item.count > 99 ? '99+' : item.count}</em> : null}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-heading">
          <span>订阅源</span>
          <i aria-hidden="true" />
        </div>
        {searchable && (
          <label className="feed-search">
            <IconSearch size={ICON.sm} />
            <input
              onChange={(event) => setFeedQuery(event.target.value)}
              placeholder={`在 ${sortedFeeds.length} 个源里找`}
              value={feedQuery}
            />
            {feedQuery && (
              <button aria-label="清除" onClick={() => setFeedQuery('')} type="button">
                <IconClose size={ICON.sm} />
              </button>
            )}
          </label>
        )}
        <div className="feed-list">
          {grouped
            ? groups.map((group) => {
              const key = group.category || '__none__';
              // Default open. A folder holding the feed you are reading stays
              // open regardless, so the active row can never hide inside a
              // collapsed group.
              const open = !collapsed.has(key) || group.items.some((feed) => feed.id === feedId);
              return (
                <div className="feed-group" key={key}>
                  <button
                    aria-expanded={open}
                    className={`feed-group-heading ${open ? '' : 'closed'}`}
                    onClick={() => toggleGroup(key)}
                    type="button"
                  >
                    <IconChevronRight className="feed-group-caret" size={ICON.sm} />
                    <span>{group.category || '未分组'}</span>
                    {group.unread > 0 && <em>{group.unread > 999 ? '999+' : group.unread}</em>}
                  </button>
                  {open && group.items.map((feed) => (
                    <FeedRow feed={feed} feedId={feedId} key={feed.id} onFeed={onFeed} />
                  ))}
                </div>
              );
            })
            : visibleFeeds.map((feed) => (
              <FeedRow feed={feed} feedId={feedId} key={feed.id} onFeed={onFeed} />
            ))}
          {feeds.length === 0 && <p className="muted-copy">还没有订阅源。可以从 OPML 导入。</p>}
          {feeds.length > 0 && visibleFeeds.length === 0 && (
            <p className="muted-copy">没有匹配的订阅源。</p>
          )}
        </div>
        <div className="sidebar-bottom">
          <button className="sidebar-link" onClick={onManageFeeds} type="button">
            <IconFeeds size={ICON.md} /> 订阅管理
          </button>
          <button className="sidebar-link" onClick={onSettings} type="button">
            <IconSliders size={ICON.md} /> 阅读器设置
          </button>
          <button className="sidebar-link" onClick={onTheme} title={`外观：${THEME_LABEL[theme]}`} type="button">
            <ThemeIcon choice={theme} /> {THEME_LABEL[theme]}
          </button>
          <button className="sidebar-link" onClick={onLogout} type="button">
            <IconClose size={ICON.md} /> 退出登录
          </button>
        </div>
      </div>
    </aside>
  );
}

function ArticleList({
  layoutControls,
  articles,
  selectedId,
  scope,
  readState,
  feedTitle,
  query,
  loading,
  syncing,
  marking,
  hasMore,
  loadingMore,
  settings,
  onQuery,
  onReadState,
  onSelect,
  onStar,
  onRefresh,
  onMarkAll,
  onLoadMore,
  onTitlesVisible,
}: {
  layoutControls: ReactNode;
  articles: Article[];
  selectedId: string | null;
  scope: Scope;
  readState: ReadState;
  feedTitle: string;
  query: string;
  loading: boolean;
  syncing: boolean;
  marking: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  settings: Settings;
  onQuery: (value: string) => void;
  onReadState: (value: ReadState) => void;
  onSelect: (id: string) => void;
  onStar: (article: Article) => void;
  onRefresh: () => void;
  onMarkAll: (read: boolean) => void;
  onLoadMore: () => void;
  onTitlesVisible: (ids: string[]) => void;
}) {
  // Inside a feed the feed's own name is the heading — otherwise you cannot tell
  // which of 28 sources you are looking at.
  const title = feedTitle
    || (scope === 'saved' ? '稍后阅读' : scope === 'starred' ? '收藏' : '全部文章');
  const readTabs: Array<{ id: ReadState; label: string }> = [
    { id: 'all', label: '全部' },
    { id: 'unread', label: '未读' },
    { id: 'read', label: '已读' },
  ];
  /* In the 已读 view the useful bulk action is the reverse one — that is also the
     way back from an accidental mark-all. */
  const markingRead = readState !== 'read';

  /* Loads the next page when the foot of the list comes into view. rootMargin
     starts the fetch a screen early, so scrolling stays continuous instead of
     stalling at the bottom. The observer watches the scroll container, not the
     viewport — the list is its own scroller.

     `articles.length` and `loadingMore` are in the deps for a reason:
     IntersectionObserver reports threshold *crossings*, not states. Once the
     sentinel is inside the margin it stays inside after an append, no further
     callback fires, and paging dies after a single page — measured, not
     theoretical. Rebuilding the observer forces a fresh report each round. */
  const sentinel = useRef<HTMLDivElement>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;
  useEffect(() => {
    const target = sentinel.current;
    if (!target || !hasMore || loadingMore) return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((entry) => entry.isIntersecting)) onLoadMoreRef.current(); },
      { root: target.closest('.article-list'), rootMargin: '600px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [articles.length, hasMore, loadingMore]);

  /* Progressive title translation: report which rows are actually on screen and
     let the App batch them. Rows the reader never scrolled to are never sent, so
     a 2000-article list costs nothing until it is looked at. One observer for the
     whole list rather than one per card — 100 observers is 100 times the work for
     the same information. */
  const list = useRef<HTMLDivElement>(null);
  const onVisibleRef = useRef(onTitlesVisible);
  onVisibleRef.current = onTitlesVisible;
  useEffect(() => {
    const root = list.current;
    if (!root) return;
    const observer = new IntersectionObserver((entries) => {
      const ids = entries
        .filter((entry) => entry.isIntersecting)
        .map((entry) => (entry.target as HTMLElement).dataset.articleId)
        .filter((id): id is string => Boolean(id));
      if (ids.length > 0) onVisibleRef.current(ids);
    }, { root, rootMargin: '200px 0px' });
    for (const card of root.querySelectorAll('[data-article-id]')) observer.observe(card);
    return () => observer.disconnect();
  }, [articles]);

  return (
    <section className="article-list-pane" id="article-list-pane">
      <div className="list-inner">
        <div className="pane-heading">
          <h2>{title}</h2>
          <div className="pane-heading-actions">
            <div className="list-layout-controls">{layoutControls}</div>
            {/* A bare "100" would read as "there are 100", which was the whole
                confusion. The + says the list is not the whole set yet. */}
            <span className="result-count">{articles.length}{hasMore ? '+' : ''}</span>
            <button
              aria-label="刷新文章"
              className={`list-refresh ${syncing ? 'spinning' : ''}`}
              disabled={syncing}
              onClick={onRefresh}
              title="刷新文章"
              type="button"
            >
              <IconRefresh size={ICON.md} />
            </button>
          </div>
        </div>
        <div className="list-filters">
          <div className="read-tabs" role="group" aria-label="按读过与否筛选">
            {readTabs.map((tab) => (
              <button
                aria-pressed={readState === tab.id}
                className={`read-tab ${readState === tab.id ? 'active' : ''}`}
                key={tab.id}
                onClick={() => onReadState(tab.id)}
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button
            className="bulk-action"
            disabled={marking || articles.length === 0}
            onClick={() => onMarkAll(markingRead)}
            title={`把当前列表里的文章全部标为${markingRead ? '已读' : '未读'}`}
            type="button"
          >
            {marking ? '处理中…' : markingRead ? '全标为已读' : '全标为未读'}
          </button>
        </div>
        <label className="search-input">
          <IconSearch size={ICON.sm} />
          <input value={query} onChange={(event) => onQuery(event.target.value)} placeholder="搜索标题、来源或摘要" />
          {query && <button type="button" aria-label="清除搜索" onClick={() => onQuery('')}><IconClose size={ICON.sm} /></button>}
        </label>
        <div className="article-list" ref={list}>
          {loading && <div className="loading-state"><IconSpinner className="spin" size={ICON.lg} />正在同步文章…</div>}
          {!loading && articles.length === 0 && (
            <div className="empty-state">
              <IconPage size={ICON.art} />
              <strong>{query ? '没有找到相关文章' : '这里还没有文章'}</strong>
              <span>{query ? '试试换一个关键词。' : '点击标题旁的刷新，抓取最新 RSS。'}</span>
            </div>
          )}
          {!loading && articles.map((article) => (
            <ArticleCard key={article.id} article={article} selected={article.id === selectedId} settings={settings} onSelect={onSelect} onStar={onStar} />
          ))}
          {!loading && hasMore && (
            <div className="list-more" ref={sentinel}>
              {loadingMore
                ? <><IconSpinner className="spin" size={ICON.sm} />正在加载更多…</>
                /* Also a real button: if the observer never fires (a very tall
                   window, or reduced-motion scroll jumps), it is still loadable. */
                : <button className="list-more-button" onClick={onLoadMore} type="button">加载更多</button>}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function ArticleCard({
  article,
  selected,
  settings,
  onSelect,
  onStar,
}: {
  article: Article;
  selected: boolean;
  settings: Settings;
  onSelect: (id: string) => void;
  onStar: (article: Article) => void;
}) {
  const title = settings.autoTranslateTitle && article.translatedTitle ? article.translatedTitle : article.title;
  const summary = settings.autoTranslateSummary && article.translatedSummary ? article.translatedSummary : article.summary;
  return (
    <div
      className={`article-card ${selected ? 'selected' : ''} ${article.isRead ? 'read' : 'unread'}`}
      /* Read by the list's IntersectionObserver to know which titles are worth
         paying to translate. */
      data-article-id={article.id}
      role="button"
      tabIndex={0}
      onClick={() => onSelect(article.id)}
      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(article.id); } }}
    >
      <div className="card-meta"><span>{article.feedTitle}</span><time>{formatDate(article.published)}</time></div>
      <div className="card-title-row">
        <h3>{title}</h3>
        <button
          className={`star-icon ${article.isStarred ? 'active' : ''}`}
          onClick={(event) => { event.stopPropagation(); onStar(article); }}
          aria-label={article.isStarred ? '取消收藏' : '收藏'}
          type="button"
        >
          <IconCrystal filled={article.isStarred} size={ICON.sm} />
        </button>
      </div>
      <p>{summary}</p>
      {article.isSaved && <span className="saved-label"><IconMark filled size={ICON.sm} /> 稍后阅读</span>}
    </div>
  );
}

/** The title as the reader actually sees it, translation included. */
function displayTitle(article: Article, settings: Settings): string {
  return settings.autoTranslateTitle && article.translatedTitle ? article.translatedTitle : article.title;
}

function Reader({
  layoutControls,
  article,
  settings,
  translating,
  previous,
  next,
  aiConfigured,
  onBack,
  onState,
  onTranslate,
  onAssistant,
  onNavigate,
}: {
  layoutControls: ReactNode;
  article: Article | null;
  settings: Settings;
  translating: ReadonlySet<TranslationKind>;
  previous: Article | null;
  next: Article | null;
  onBack: () => void;
  onState: (patch: { read?: boolean; starred?: boolean; saved?: boolean }) => void;
  onTranslate: (kind: TranslationKind) => void;
  onAssistant: () => void;
  onNavigate: (target: Article) => void;
  aiConfigured: boolean;
}) {
  const pane = useRef<HTMLDivElement>(null);
  const title = article && settings.autoTranslateTitle && article.translatedTitle ? article.translatedTitle : article?.title ?? '';
  const body = article?.translatedContent || article?.contentText || article?.summary || '';
  const hasTranslation = Boolean(article?.translatedSummary);

  /* 原文 and 译文 are paired by index. The server writes a segment list only when
     the model returned every numbered paragraph, so equal counts here mean the
     pairing is trustworthy; unequal means it fell back to a block translation. */
  const sourceSegments = paragraphs(article?.summary ?? '');
  const translatedSegments = paragraphs(article?.translatedSummary ?? '');
  const bilingual = translatedSegments.length > 0 && translatedSegments.length === sourceSegments.length;

  const readerBodyStyle = {
    fontSize: `${settings.readerFontSize}px`,
    lineHeight: settings.readerLineHeight,
  };

  // Switching articles while scrolled down would otherwise drop you into the
  // middle of the new one.
  useEffect(() => {
    pane.current?.scrollTo({ top: 0 });
  }, [article?.id]);

  return (
    <div className="reader-column">
      <div className="reader-pane" ref={pane}>
        {article ? (
          <article className={`reader-article reader-width-${settings.readerWidth}`}>
            {/* Bare label, no title: at the top of the page a second headline
                would compete with the article's own. */}
            {previous && (
              <button className="step-up" onClick={() => onNavigate(previous)} type="button">
                <IconArrowLeft size={ICON.sm} />
                上一篇
              </button>
            )}
            <div className="reader-source">
              <span className="source-avatar">{initials(article.feedTitle)}</span>
              <span>{article.feedTitle}</span>
              <span>·</span>
              <time>{formatFullDate(article.published)}</time>
            </div>
            <h1>{title}</h1>
            {article.translatedTitle && settings.autoTranslateTitle && <p className="original-title">原题：{article.title}</p>}
            {article.authors.length > 0 && <p className="reader-authors">{authors(article.authors)}</p>}
            <div className="reader-divider" />
            <div className="reader-actions-row">
              <button className={`text-action ${article.isRead ? 'active' : ''}`} onClick={() => onState({ read: !article.isRead })} type="button">
                {article.isRead ? <IconCheck size={ICON.sm} /> : <IconDot size={ICON.sm} />}
                {article.isRead ? '已读' : '标为已读'}
              </button>
              {/* Hidden rather than disabled when unconfigured: a permanently
                  greyed-out button is just clutter in a private reader. */}
              {aiConfigured && (
              <button className="text-action" onClick={() => onTranslate('summary')} disabled={translating.has('summary')} type="button">
                {translating.has('summary') ? <IconSpinner className="spin" size={ICON.sm} /> : <IconLang size={ICON.sm} />}
                {hasTranslation ? '重新翻译摘要' : '翻译摘要'}
              </button>
              )}
            </div>
            {bilingual && (
              <p className="translation-note"><IconLang size={ICON.sm} /> 中英对照</p>
            )}
            <div className="reader-body" data-font={settings.readerFont} style={readerBodyStyle}>
              {bilingual
                /* Interleaved 原文/译文, one paragraph at a time. Pairing is by
                   index and the server only stores a segment list when the
                   numbering came back complete, so a paragraph can never end up
                   under the wrong source text. */
                ? sourceSegments.map((paragraph, index) => (
                  <div className="bilingual-pair" key={`pair-${index}`}>
                    <p className="source-line">{paragraph}</p>
                    <p className="translated-line">{translatedSegments[index]}</p>
                  </div>
                ))
                : sourceSegments.map((paragraph, index) => <p key={`summary-${index}`}>{paragraph}</p>)}
            </div>
            {/* The model would not keep the paragraph numbering, so the translation
                is shown whole rather than paired up wrongly. */}
            {!bilingual && translatedSegments.length > 0 && (
              <>
                <h3 className="section-label">译文</h3>
                <div className="reader-body" data-font={settings.readerFont} style={readerBodyStyle}>
                  {translatedSegments.map((paragraph, index) => <p key={`tr-${index}`}>{paragraph}</p>)}
                </div>
              </>
            )}
            {body !== article.summary && (
              <>
                <h3 className="section-label">正文</h3>
                <div className="reader-body muted-body" data-font={settings.readerFont} style={readerBodyStyle}>
                  {paragraphs(body).map((paragraph, index) => <p key={`body-${index}`}>{paragraph}</p>)}
                </div>
              </>
            )}
            {article.link && (
              <div className="reader-footer-actions">
                <a className="original-button" href={article.link} target="_blank" rel="noreferrer">
                  阅读原文 <IconLeave size={ICON.sm} />
                </a>
              </div>
            )}
            {/* Only the forward direction down here — reaching the end is when
                you want the next one, and 上一篇 already sits at the top. The
                title stays, at body size rather than headline size. */}
            {next && (
              <button className="step-down" onClick={() => onNavigate(next)} type="button">
                <span className="step-down-label">下一篇</span>
                <span className="step-down-title">{displayTitle(next, settings)}</span>
                <IconArrowRight size={ICON.sm} />
              </button>
            )}
          </article>
        ) : (
          <section className="reader-placeholder">
            <IconBook size={ICON.art} />
            <h2>选择一篇文章开始阅读</h2>
            <p>把值得看的页面留下来，慢慢读。</p>
          </section>
        )}
      </div>

      {/* Chrome lives outside the scroller, so article text never slides beneath
          an invisible hit target. Rendered even with no article selected — it is
          the frame's control surface, not the article's. */}
      <div className="reader-chrome">
        <div className="reader-topbar">
          <button className="back-button" onClick={onBack} type="button">
            <IconChevronLeft size={ICON.md} />返回列表
          </button>
          <div className="reader-top-actions">
            {layoutControls}
            {article && (
              <>
                <button
                  className={`reader-icon-button ${article.isStarred ? 'active' : ''}`}
                  aria-label={article.isStarred ? '取消收藏' : '收藏'}
                  onClick={() => onState({ starred: !article.isStarred })}
                  title="收藏"
                  type="button"
                >
                  <IconCrystal filled={article.isStarred} size={ICON.md} />
                </button>
                <button
                  className={`reader-icon-button ${article.isSaved ? 'active' : ''}`}
                  aria-label={article.isSaved ? '取消稍后阅读' : '稍后阅读'}
                  onClick={() => onState({ saved: !article.isSaved })}
                  title="稍后阅读"
                  type="button"
                >
                  <IconMark filled={article.isSaved} size={ICON.md} />
                </button>
              </>
            )}
          </div>
          {/* Outside .reader-top-actions so space-between pushes it to the far
              right edge, on its own. */}
          {article && aiConfigured && settings.aiAssistantEnabled && (
            <button className="reader-ai-button" onClick={onAssistant} title="向 AI 提问" type="button">
              <IconAsk size={ICON.sm} /><span>AI 提问</span>
            </button>
          )}
        </div>
      </div>
      <div className="reader-progress" />
    </div>
  );
}

function AssistantPanel({
  article,
  onClose,
}: {
  article: Article | null;
  onClose: () => void;
}) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  useEscape(onClose);

  async function ask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!article || !question.trim()) return;
    setAsking(true);
    setError('');
    try {
      setAnswer(await askAssistant(article.id, question.trim()));
      setQuestion('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '提问失败');
    } finally {
      setAsking(false);
    }
  }

  return (
    <aside className="assistant-panel">
      <div className="drawer-heading">
        <div className="drawer-title"><IconAssist size={ICON.lg} /><h2>文章助手</h2></div>
        <button onClick={onClose} type="button" aria-label="关闭助手"><IconClose size={ICON.lg} /></button>
      </div>
      {/* Prefer the translated title: it is what the reader is actually looking at. */}
      <div className="assistant-context"><span>正在阅读</span><strong>{article?.translatedTitle || article?.title || '未选择文章'}</strong></div>
      <div className="assistant-suggestions">
        <span>可以问我</span>
        <button onClick={() => setQuestion('用三句话总结这篇文章')} type="button">三句话总结</button>
        <button onClick={() => setQuestion('这篇文章的核心论点是什么？')} type="button">核心论点</button>
        <button onClick={() => setQuestion('它和我的研究可能有什么关系？')} type="button">研究关联</button>
      </div>
      {answer && <div className="assistant-answer"><span>回答</span><p>{answer}</p></div>}
      {error && <p className="assistant-error">{error}</p>}
      <form className="assistant-form" onSubmit={ask}>
        <textarea value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="问问这篇文章…" rows={3} />
        <button className="primary-button" disabled={asking || !question.trim()} type="submit">
          {asking ? <IconSpinner className="spin" size={ICON.md} /> : '发送'}
        </button>
      </form>
      <p className="ai-disclaimer">AI 只使用当前文章内容回答。接口和模型在设置中配置。</p>
    </aside>
  );
}

type SettingsTab = 'translation' | 'reading' | 'ai';

const SETTINGS_TABS = [
  { id: 'translation' as const, label: '翻译', description: '语言与自动翻译', icon: IconLang },
  { id: 'reading' as const, label: '阅读显示', description: '宽度、字体与行距', icon: IconBook },
  { id: 'ai' as const, label: 'AI 助手', description: '服务、模型与状态', icon: IconAssist },
];

function SettingsPanel({
  settings,
  onChange,
  onClose,
}: {
  settings: Settings;
  onChange: (settings: Settings) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(settings);
  const [aiApiKey, setAiApiKey] = useState('');
  const [activeTab, setActiveTab] = useState<SettingsTab>('translation');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEscape(onClose);

  const activeTabInfo = SETTINGS_TABS.find((tab) => tab.id === activeTab) ?? SETTINGS_TABS[0]!;

  async function save() {
    setSaving(true);
    setError('');
    try {
      onChange(await updateSettings(draft, aiApiKey));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存设置失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="drawer-heading">
          <div className="drawer-title"><IconSliders size={ICON.lg} /><h2 id="settings-title">阅读器设置</h2></div>
          <button onClick={onClose} type="button" aria-label="关闭设置"><IconClose size={ICON.lg} /></button>
        </div>

        <div className="settings-layout">
          <nav className="settings-tabs" aria-label="设置分类" role="tablist">
            <span className="settings-tabs-label">设置分类</span>
            {SETTINGS_TABS.map(({ id, label, description, icon: TabIcon }) => (
              <button
                className={`settings-tab ${activeTab === id ? 'active' : ''}`}
                id={`settings-tab-${id}`}
                key={id}
                onClick={() => setActiveTab(id)}
                role="tab"
                aria-controls={`settings-panel-${id}`}
                aria-selected={activeTab === id}
                type="button"
              >
                <TabIcon size={ICON.md} />
                <span><strong>{label}</strong><small>{description}</small></span>
              </button>
            ))}
            <p className="settings-tabs-note">设置会在点击“保存设置”后统一生效。</p>
          </nav>

          <div className="settings-content">
            <div className="settings-content-heading">
              <span className="settings-label">{activeTabInfo.label}</span>
              <h3>{activeTabInfo.label}</h3>
              <p>{activeTabInfo.description}</p>
            </div>

            <div className="settings-page" id={`settings-panel-${activeTab}`} role="tabpanel" aria-labelledby={`settings-tab-${activeTab}`}>
              {activeTab === 'translation' && (
                <div className="settings-group">
                  <label className="setting-row">
                    <span><strong>自动翻译标题</strong><small>文章打开时优先显示目标语言标题</small></span>
                    <Toggle checked={draft.autoTranslateTitle} onChange={(value) => setDraft({ ...draft, autoTranslateTitle: value })} />
                  </label>
                  <label className="setting-row">
                    <span><strong>自动翻译摘要</strong><small>默认关闭，需要时可以手动翻译</small></span>
                    <Toggle checked={draft.autoTranslateSummary} onChange={(value) => setDraft({ ...draft, autoTranslateSummary: value })} />
                  </label>
                  <label className="setting-row">
                    <span><strong>目标语言</strong><small>AI 翻译和助手使用的语言</small></span>
                    <select value={draft.targetLanguage} onChange={(event) => setDraft({ ...draft, targetLanguage: event.target.value })}>
                      <option value="zh-CN">简体中文</option>
                      <option value="zh-TW">繁體中文</option>
                      <option value="en">English</option>
                      <option value="ja">日本語</option>
                    </select>
                  </label>
                </div>
              )}

              {activeTab === 'reading' && (
                <div className="settings-group">
                  <label className="setting-row">
                    <span><strong>正文宽度</strong><small>调整文章在屏幕上的最大阅读宽度</small></span>
                    <select value={draft.readerWidth} onChange={(event) => setDraft({ ...draft, readerWidth: event.target.value as Settings['readerWidth'] })}>
                      <option value="narrow">窄</option>
                      <option value="comfortable">舒适</option>
                      <option value="wide">宽</option>
                    </select>
                  </label>
                  <label className="setting-row">
                    <span><strong>字体</strong><small>衬线字体适合长文，无衬线字体更利落</small></span>
                    <select value={draft.readerFont} onChange={(event) => setDraft({ ...draft, readerFont: event.target.value as Settings['readerFont'] })}>
                      <option value="serif">衬线</option>
                      <option value="sans">无衬线</option>
                    </select>
                  </label>
                  <label className="setting-row">
                    <span><strong>字号</strong><small>正文文字大小</small></span>
                    <select value={draft.readerFontSize} onChange={(event) => setDraft({ ...draft, readerFontSize: Number(event.target.value) })}>
                      <option value="16">小</option>
                      <option value="17">标准</option>
                      <option value="19">大</option>
                      <option value="21">更大</option>
                    </select>
                  </label>
                  <label className="setting-row">
                    <span><strong>行距</strong><small>段落之间的呼吸感</small></span>
                    <select value={draft.readerLineHeight} onChange={(event) => setDraft({ ...draft, readerLineHeight: Number(event.target.value) })}>
                      <option value="1.7">紧凑</option>
                      <option value="1.85">标准</option>
                      <option value="2.08">舒适</option>
                      <option value="2.3">宽松</option>
                    </select>
                  </label>
                </div>
              )}

              {activeTab === 'ai' && (
                <div className="settings-group">
                  <label className="setting-row">
                    <span><strong>启用文章助手</strong><small>在阅读区向 AI 提问和总结</small></span>
                    <Toggle checked={draft.aiAssistantEnabled} onChange={(value) => setDraft({ ...draft, aiAssistantEnabled: value })} />
                  </label>
                  {draft.aiProvider === 'workers-ai' ? (
                    <div className="settings-field">
                      <span className="settings-field-label">Cloudflare Workers AI</span>
                      <strong>Gemma 4 26B A4B</strong>
                      <small>用于标题翻译、段落翻译和文章问答，无需填写 API Key。</small>
                      <small>{draft.aiConfigured ? '已配置，发起翻译或提问即可使用。' : '尚未配置，请为 Worker 添加 AI 绑定后重新部署。'}</small>
                    </div>
                  ) : (
                    <>
                      <label className="settings-field">
                        <span className="settings-field-label">接口地址</span>
                        <input
                          type="url"
                          value={draft.aiBaseUrl}
                          onChange={(event) => setDraft({ ...draft, aiBaseUrl: event.target.value })}
                          placeholder="https://api.openai.com/v1"
                          spellCheck={false}
                        />
                        <small>使用 OpenAI 兼容接口，程序会自动请求 /chat/completions</small>
                      </label>
                      <label className="settings-field">
                        <span className="settings-field-label">模型</span>
                        <input
                          type="text"
                          value={draft.aiModel}
                          onChange={(event) => setDraft({ ...draft, aiModel: event.target.value })}
                          placeholder="模型名称"
                          autoComplete="off"
                          spellCheck={false}
                        />
                      </label>
                      <label className="settings-field">
                        <span className="settings-field-label">API Key</span>
                        <input
                          type="password"
                          value={aiApiKey}
                          onChange={(event) => setAiApiKey(event.target.value)}
                          placeholder={draft.aiApiKeyConfigured ? '已配置，留空保持不变' : '粘贴 API Key'}
                          autoComplete="new-password"
                          spellCheck={false}
                        />
                        <small>{draft.aiApiKeyConfigured ? 'Key 已保存；输入新的 Key 可替换。' : 'Key 只会加密保存在服务端。'}</small>
                      </label>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {error && <p className="settings-error">{error}</p>}
        <div className="settings-actions">
          <button className="ghost-button" onClick={onClose} type="button">取消</button>
          <button className="primary-button" disabled={saving} onClick={() => void save()} type="button">
            {saving ? '保存中…' : '保存设置'}
          </button>
        </div>
      </section>
    </div>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <button className={`toggle ${checked ? 'on' : ''}`} aria-pressed={checked} onClick={() => onChange(!checked)} type="button">
      <span />
    </button>
  );
}

export default function App() {
  const [session, setSession] = useState<SessionState | null>(null);
  const [settings, setSettings] = useState<Settings>({ targetLanguage: 'zh-CN', autoTranslateTitle: true, autoTranslateSummary: false, aiAssistantEnabled: true, readerWidth: 'comfortable', readerFontSize: 17, readerLineHeight: 1.85, readerFont: 'serif', aiProvider: 'workers-ai', aiActiveModel: '', aiConfigured: false, aiBaseUrl: '', aiModel: '', aiApiKeyConfigured: false });
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [scope, setScope] = useState<Scope>('all');
  const [readState, setReadState] = useState<ReadState>('unread');
  const [marking, setMarking] = useState(false);
  const [feedId, setFeedId] = useState('');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [translating, setTranslating] = useState<ReadonlySet<TranslationKind>>(new Set());
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [feedManagerOpen, setFeedManagerOpen] = useState(false);
  const [layout, setLayout] = useState<PaneLayout>(() => readLayout());
  const narrow = useMediaQuery('(max-width: 860px)');
  const mobile = useMediaQuery('(max-width: 620px)');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sidebarOpen = narrow ? drawerOpen : layout.sidebarOpen;
  useEscape(() => setDrawerOpen(false));
  useEffect(() => { setDrawerOpen(false); }, [narrow]);
  useEffect(() => { writeLayout(layout); }, [layout]);
  const [theme, setTheme] = useState<ThemeChoice>(() => readTheme());
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  /** Keys already requested, so the auto-translate effect cannot double-fire in
      the window between dispatch and the state update landing. */
  const titleRequests = useRef<Set<string>>(new Set());
  /** Mirrors `articles` so the visibility callback can read the current list
      without being re-created on every change — a new callback identity would
      tear down and rebuild the IntersectionObserver constantly. */
  const articlesRef = useRef<Article[]>([]);
  articlesRef.current = articles;
  /** Ids seen on screen and not yet asked about. */
  const pendingTitles = useRef<Set<string>>(new Set());
  const titleTimer = useRef<number | null>(null);

  /** Rows the server has handed over for the current filter — the paging offset.
      Counting rows received rather than rows still on screen means removing one
      locally cannot make the next page skip an article. */
  const fetched = useRef(0);

  const aiConfigured = session?.aiConfigured ?? false;
  const selectedArticle = articles.find((article) => article.id === selectedId) ?? null;
  const unread = useMemo(() => feeds.reduce((total, feed) => total + feed.unread, 0), [feeds]);

  const markTranslating = useCallback((kind: TranslationKind, active: boolean) => {
    setTranslating((current) => {
      const next = new Set(current);
      if (active) next.add(kind);
      else next.delete(kind);
      return next;
    });
  }, []);

  function toggleSidebar() {
    if (narrow) setDrawerOpen((open) => !open);
    else setLayout((current) => ({ ...current, sidebarOpen: !current.sidebarOpen }));
  }

  function toggleList() {
    if (mobile) setSelectedId(null);
    else setLayout((current) => ({ ...current, listOpen: !current.listOpen }));
  }

  const cycleTheme = useCallback(() => {
    setTheme((current) => {
      const next = nextTheme(current);
      applyTheme(next);
      return next;
    });
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Keeps the theme-color meta tag right when the OS flips during an 'auto' session.
  useEffect(() => watchSystemTheme(() => applyTheme(readTheme())), []);

  const loadFeeds = useCallback(async () => setFeeds(await getFeeds()), []);
  const loadArticles = useCallback(async () => {
    setLoading(true);
    try {
      const page = await listArticles({ scope, readState, feedId: feedId || undefined, query });
      fetched.current = page.articles.length;
      setArticles(page.articles);
      setHasMore(page.hasMore);
      setSelectedId((current) => current && page.articles.some((article) => article.id === current)
        ? current
        : page.articles[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '文章加载失败');
    } finally {
      setLoading(false);
    }
  }, [feedId, query, readState, scope]);

  /** Appends the next page. Dedupes by id, because a refresh landing between two
      pages can shift rows and hand back one we already have. */
  const loadMoreArticles = useCallback(async () => {
    if (loadingMore || loading || !hasMore) return;
    setLoadingMore(true);
    try {
      const page = await listArticles({
        scope,
        readState,
        feedId: feedId || undefined,
        query,
        offset: fetched.current,
      });
      fetched.current += page.articles.length;
      setArticles((current) => {
        const seen = new Set(current.map((article) => article.id));
        return [...current, ...page.articles.filter((article) => !seen.has(article.id))];
      });
      setHasMore(page.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载更多失败');
    } finally {
      setLoadingMore(false);
    }
  }, [feedId, hasMore, loading, loadingMore, query, readState, scope]);

  useEffect(() => {
    void getSession().then((nextSession) => {
      setSession(nextSession);
      if (nextSession.authenticated) {
        return Promise.all([loadFeeds(), getSettings()]).then(([, nextSettings]) => setSettings(nextSettings));
      }
      return undefined;
    }).catch((err: unknown) => setError(err instanceof Error ? err.message : '无法连接阅读器')).finally(() => setBooting(false));
  }, [loadFeeds]);

  useEffect(() => {
    if (session?.authenticated) void loadArticles();
  }, [loadArticles, session?.authenticated]);

  const selectedArticleId = selectedArticle?.id ?? null;
  /**
   * Sends one request for a whole batch of the titles currently on screen.
   *
   * Every requested id is recorded in `titleRequests` whether or not a
   * translation came back. That is what stops an already-Chinese title (which the
   * server correctly declines to translate) from being asked about again every
   * time it scrolls past.
   */
  const flushTitles = useCallback(async () => {
    titleTimer.current = null;
    const language = settings.targetLanguage;
    const ids = [...pendingTitles.current].slice(0, 24);
    if (ids.length === 0) return;
    for (const id of ids) {
      pendingTitles.current.delete(id);
      titleRequests.current.add(`${id}:${language}`);
    }
    try {
      const translations = await translateTitles(ids, language);
      setArticles((current) => current.map((article) => (
        translations[article.id] ? { ...article, translatedTitle: translations[article.id] } : article
      )));
    } catch {
      // Let a failed batch be retried the next time those rows come into view.
      for (const id of ids) titleRequests.current.delete(`${id}:${language}`);
    }
    if (pendingTitles.current.size > 0 && titleTimer.current === null) {
      titleTimer.current = window.setTimeout(() => void flushTitles(), 400);
    }
  }, [settings.targetLanguage]);

  /** Collects ids from the list's observer and debounces them into one call. */
  const noteVisibleTitles = useCallback((ids: string[]) => {
    // No provider means every batch would come back 503, and the client would
    // re-ask on each scroll. Not asking at all is the correct behaviour.
    if (!aiConfigured || !settings.autoTranslateTitle) return;
    let queued = false;
    for (const id of ids) {
      if (titleRequests.current.has(`${id}:${settings.targetLanguage}`)) continue;
      if (pendingTitles.current.has(id)) continue;
      const article = articlesRef.current.find((item) => item.id === id);
      if (!article || article.translatedTitle) continue;
      pendingTitles.current.add(id);
      queued = true;
    }
    // Debounced: a fast scroll fires the observer many times, and one call for
    // everything that settled on screen is far cheaper than one per row.
    if (queued && titleTimer.current === null) {
      titleTimer.current = window.setTimeout(() => void flushTitles(), 400);
    }
  }, [aiConfigured, flushTitles, settings.autoTranslateTitle, settings.targetLanguage]);

  useEffect(() => () => {
    if (titleTimer.current !== null) window.clearTimeout(titleTimer.current);
  }, []);

  /* Derived as a boolean on purpose: depending on the article object would refire
     this effect on every setArticles (marking read, starring), which duplicated
     the request whenever state changed mid-flight. */
  const needsTitleTranslation = Boolean(aiConfigured && selectedArticle && settings.autoTranslateTitle && !selectedArticle.translatedTitle);

  useEffect(() => {
    if (!selectedArticleId || !needsTitleTranslation) return;
    const key = `${selectedArticleId}:${settings.targetLanguage}`;
    if (titleRequests.current.has(key)) return;
    titleRequests.current.add(key);

    let cancelled = false;
    markTranslating('title', true);
    void translateArticle(selectedArticleId, 'title', settings.targetLanguage).then((result) => {
      if (cancelled) return;
      setArticles((current) => current.map((article) => article.id === result.articleId ? { ...article, translatedTitle: result.text } : article));
    }).catch(() => {
      titleRequests.current.delete(key);
    }).finally(() => {
      if (!cancelled) markTranslating('title', false);
    });
    return () => { cancelled = true; };
  }, [markTranslating, needsTitleTranslation, selectedArticleId, settings.targetLanguage]);

  const applyState = useCallback(async (patch: { read?: boolean; starred?: boolean; saved?: boolean }) => {
    if (!selectedArticle) return;
    try {
      const next = await updateArticleState(selectedArticle.id, patch);
      setArticles((current) => {
        /* Patch in place rather than re-querying. A reload would drop every page
           past the first, so scrolling deep into 2000+ articles and then hitting
           标为已读 would throw the list back to the top.

           Read state deliberately does NOT remove a row: you are reading it, and
           having it vanish mid-read is worse than the list being briefly out of
           step with the 未读 filter. Losing the scope it was listed under does
           remove it — un-starring inside 收藏 should leave 收藏. */
        const dropped = (scope === 'starred' && !next.isStarred) || (scope === 'saved' && !next.isSaved);
        if (dropped) return current.filter((article) => article.id !== next.id);
        return current.map((article) => article.id === next.id ? next : article);
      });
      await loadFeeds();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存状态失败');
    }
  }, [loadFeeds, scope, selectedArticle]);

  const selectArticle = useCallback((id: string) => {
    setSelectedId(id);
    const article = articles.find((item) => item.id === id);
    if (article && !article.isRead) {
      void updateArticleState(id, { read: true })
        .then((next) => setArticles((current) => current.map((item) => item.id === next.id ? next : item)))
        .catch(() => undefined);
    }
  }, [articles]);

  /* Neighbours in the current filtered list, so stepping follows whatever the
     reader is actually looking at. */
  const selectedIndex = selectedId ? articles.findIndex((article) => article.id === selectedId) : -1;
  const previousArticle = selectedIndex > 0 ? articles[selectedIndex - 1] ?? null : null;
  const nextArticle = selectedIndex >= 0 ? articles[selectedIndex + 1] ?? null : null;

  async function handleLogin(username: string, password: string) {
    await login(username, password);
    setSession((current) => ({ authenticated: true, setupRequired: false, aiConfigured: current?.aiConfigured ?? false }));
    const [, nextSettings] = await Promise.all([loadFeeds(), getSettings()]);
    setSettings(nextSettings);
  }

  async function handleRefresh() {
    setSyncing(true);
    try {
      await refreshArticles();
      await Promise.all([loadFeeds(), loadArticles()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '刷新失败');
    } finally {
      setSyncing(false);
    }
  }

  async function handleMarkAll(read: boolean) {
    setMarking(true);
    try {
      await markAllRead({ read, scope, readState, feedId: feedId || undefined, query });
      await Promise.all([loadFeeds(), loadArticles()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '批量标记失败');
    } finally {
      setMarking(false);
    }
  }

  async function handleAddFeeds(inputs: FeedInput[]) {
    const added = await addFeeds(inputs);
    await loadFeeds();
    return added.length;
  }

  async function handleUpdateFeeds(ids: string[], patch: { title?: string; category?: string | null }) {
    await updateFeeds(ids, patch);
    // Feed rows carry the name and the sidebar groups by category, so both are
    // rebuilt from the server rather than patched by hand.
    await loadFeeds();
  }

  async function handleRemoveFeeds(ids: string[]) {
    await removeFeeds(ids);
    if (feedId && ids.includes(feedId)) {
      setFeedId('');
      setScope('all');
    }
    await loadFeeds();
    await loadArticles();
  }

  async function handleTranslate(kind: TranslationKind) {
    if (!selectedArticle) return;
    markTranslating(kind, true);
    try {
      const result = await translateArticle(selectedArticle.id, kind, settings.targetLanguage);
      setArticles((current) => current.map((article) => {
        if (article.id !== result.articleId) return article;
        if (kind === 'title') return { ...article, translatedTitle: result.text };
        if (kind === 'summary') return { ...article, translatedSummary: result.text };
        return { ...article, translatedContent: result.text };
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : '翻译失败');
    } finally {
      markTranslating(kind, false);
    }
  }

  async function handleLogout() {
    await logout();
    setSession((current) => ({ authenticated: false, setupRequired: false, aiConfigured: current?.aiConfigured ?? false }));
    setArticles([]);
    setSelectedId(null);
  }

  const layoutControls = (
    <LayoutControls
      sidebarOpen={sidebarOpen}
      listOpen={mobile ? !selectedArticle : layout.listOpen}
      mobile={mobile}
      onSidebar={toggleSidebar}
      onList={toggleList}
    />
  );

  if (booting) return <main className="splash-screen"><p>正在打开阅读器…</p></main>;
  if (!session?.authenticated) {
    return <LoginScreen setupRequired={session?.setupRequired ?? false} onLogin={handleLogin} />;
  }

  return (
    <>
      <main className={`app-shell ${selectedArticle ? 'has-reader' : ''}`} data-sidebar-open={sidebarOpen} data-list-open={layout.listOpen}>
        <Sidebar
          scope={scope}
          readState={readState}
          feedId={feedId}
          feeds={feeds}
          unread={unread}
          theme={theme}
          onScope={(nextScope, nextReadState) => {
            setScope(nextScope);
            setReadState(nextReadState);
            setFeedId('');
            setDrawerOpen(false);
          }}
          /* Picking a feed keeps the read state — coming from 未读 into a feed
             should show that feed's unread — but drops back to the plain scope,
             because "this feed's starred only" is not what a click on a source
             means. */
          onFeed={(next) => { setFeedId(next); setScope('all'); setDrawerOpen(false); }}
          onManageFeeds={() => setFeedManagerOpen(true)}
          onSettings={() => setSettingsOpen(true)}
          onTheme={cycleTheme}
          onLogout={() => void handleLogout()}
        />
        {/* Drawer visibility is independent of the saved desktop layout. */}
        {narrow && drawerOpen && (
          <button
            aria-label="收起订阅栏"
            className="sidebar-scrim"
            onClick={() => setDrawerOpen(false)}
            type="button"
          />
        )}
        <section className="main-workspace">
          <div className="reading-columns">
            <ArticleList
              layoutControls={layoutControls}
              articles={articles}
              selectedId={selectedId}
              scope={scope}
              readState={readState}
              feedTitle={feeds.find((feed) => feed.id === feedId)?.title ?? ''}
              query={query}
              loading={loading}
              syncing={syncing}
              marking={marking}
              hasMore={hasMore}
              loadingMore={loadingMore}
              settings={settings}
              onQuery={setQuery}
              onReadState={setReadState}
              onSelect={selectArticle}
              onRefresh={() => void handleRefresh()}
              onMarkAll={(read) => void handleMarkAll(read)}
              onLoadMore={() => void loadMoreArticles()}
              onTitlesVisible={noteVisibleTitles}
              onStar={(article) => {
                void updateArticleState(article.id, { starred: !article.isStarred })
                  .then((next) => setArticles((current) => current.map((item) => item.id === next.id ? next : item)))
                  .catch(() => undefined);
              }}
            />
            <Reader
              layoutControls={layoutControls}
              aiConfigured={aiConfigured}
              article={selectedArticle}
              settings={settings}
              translating={translating}
              previous={previousArticle}
              next={nextArticle}
              onBack={() => setSelectedId(null)}
              onState={(patch) => void applyState(patch)}
              onTranslate={(kind) => void handleTranslate(kind)}
              onAssistant={() => setAssistantOpen(true)}
              onNavigate={(target) => selectArticle(target.id)}
            />
          </div>
        </section>
      </main>
      {assistantOpen && <AssistantPanel article={selectedArticle} onClose={() => setAssistantOpen(false)} />}
      {feedManagerOpen && <FeedManagerPanel feeds={feeds} onAdd={handleAddFeeds} onRemove={handleRemoveFeeds} onUpdate={handleUpdateFeeds} onClose={() => setFeedManagerOpen(false)} />}
      {settingsOpen && (
        <SettingsPanel
          settings={settings}
          onChange={(next) => {
            setSettings(next);
            setSession((current) => current ? {
              ...current,
              aiConfigured: next.aiConfigured,
            } : current);
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {error && (
        <div className="error-toast">
          <span>{error}</span>
          <button onClick={() => setError('')} type="button" aria-label="关闭提示"><IconClose size={ICON.md} /></button>
        </div>
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
