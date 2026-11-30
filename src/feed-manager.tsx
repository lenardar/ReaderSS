import { useState } from 'react';
import { ICON, IconClose, IconFolder, IconPencil, IconPlus, IconSpinner, IconTrash, IconUpload } from './icons';
import { useEscape } from './use-escape';
import type { Feed, FeedInput } from './types';

export interface FeedManagerProps {
  feeds: Feed[];
  onAdd: (inputs: FeedInput[]) => Promise<number>;
  onRemove: (ids: string[]) => Promise<void>;
  onUpdate: (ids: string[], patch: { title?: string; category?: string | null }) => Promise<void>;
  onClose: () => void;
}

function attribute(element: Element, names: string[]): string {
  const wanted = names.map((name) => name.toLowerCase());
  const found = Array.from(element.attributes).find((item) => wanted.includes(item.name.toLowerCase()));
  return found?.value.trim() || '';
}

/**
 * An OPML folder is an `<outline>` with no `xmlUrl` wrapping the feeds that
 * belong to it. Walking the tree (rather than flattening every `<outline>`) is
 * what preserves that grouping; nested folders join with " / ".
 */
export function parseOpml(value: string): FeedInput[] {
  const document = new DOMParser().parseFromString(value, 'application/xml');
  if (document.querySelector('parsererror')) throw new Error('OPML 文件格式无法解析');

  const seen = new Set<string>();
  const feeds: FeedInput[] = [];

  function walk(parent: Element, trail: string[]): void {
    for (const outline of Array.from(parent.children)) {
      if (outline.tagName.toLowerCase() !== 'outline') continue;
      const xmlUrl = attribute(outline, ['xmlUrl']);
      const label = attribute(outline, ['title', 'text']);
      if (xmlUrl) {
        if (!/^https?:\/\//i.test(xmlUrl) || seen.has(xmlUrl)) continue;
        seen.add(xmlUrl);
        const htmlUrl = attribute(outline, ['htmlUrl']);
        const category = trail.join(' / ');
        feeds.push({
          title: label || xmlUrl,
          xmlUrl,
          ...(htmlUrl ? { htmlUrl } : {}),
          ...(category ? { category } : {}),
        });
        continue;
      }
      // A folder. Unlabelled wrappers add nothing, so they do not extend the trail.
      walk(outline, label ? [...trail, label] : trail);
    }
  }

  const body = document.querySelector('body') ?? document.documentElement;
  walk(body, []);
  return feeds;
}

export default function FeedManagerPanel({ feeds, onAdd, onRemove, onUpdate, onClose }: FeedManagerProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState('');
  const [xmlUrl, setXmlUrl] = useState('');
  const [category, setCategory] = useState('');
  /** Id of the row being edited, and its draft values. */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCategory, setDraftCategory] = useState('');
  const [busy, setBusy] = useState<'add' | 'import' | 'remove' | 'save' | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  useEscape(onClose);

  const allSelected = feeds.length > 0 && feeds.every((feed) => selectedIds.has(feed.id));
  /** Existing folders, offered as suggestions so a typo cannot silently create a
      near-duplicate group like "论文 " or "論文". */
  const knownCategories = [...new Set(feeds.map((feed) => feed.category?.trim()).filter((value): value is string => Boolean(value)))].sort();

  function setFeedback(nextNotice = '', nextError = '') {
    setNotice(nextNotice);
    setError(nextError);
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelectedIds(allSelected ? new Set() : new Set(feeds.map((feed) => feed.id)));
  }

  async function addSingle(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanTitle = title.trim();
    const cleanUrl = xmlUrl.trim();
    if (!cleanTitle || !/^https?:\/\//i.test(cleanUrl)) {
      setFeedback('', '请输入名称和有效的 RSS 地址');
      return;
    }
    setBusy('add');
    setFeedback();
    try {
      const cleanCategory = category.trim();
      const count = await onAdd([{ title: cleanTitle, xmlUrl: cleanUrl, ...(cleanCategory ? { category: cleanCategory } : {}) }]);
      setTitle('');
      setXmlUrl('');
      // The folder is kept: adding several feeds to the same group in a row is
      // the common case, and retyping it each time is pure friction.
      setFeedback(`已添加或恢复 ${count} 个订阅源。`);
    } catch (err) {
      setFeedback('', err instanceof Error ? err.message : '添加订阅源失败');
    } finally {
      setBusy(null);
    }
  }

  async function importFile(file: File) {
    setBusy('import');
    setFeedback();
    try {
      const imported = parseOpml(await file.text());
      if (imported.length === 0) throw new Error('OPML 中没有找到有效的 RSS 订阅源');
      const count = await onAdd(imported);
      setFeedback(`已处理 ${count} 个订阅源。之后点击列表标题旁的刷新按钮抓取内容。`);
    } catch (err) {
      setFeedback('', err instanceof Error ? err.message : '导入 OPML 失败');
    } finally {
      setBusy(null);
    }
  }

  function chooseOpml(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.currentTarget.value = '';
    if (file) void importFile(file);
  }

  function startEditing(feed: Feed) {
    setEditingId(feed.id);
    setDraftTitle(feed.title);
    setDraftCategory(feed.category ?? '');
    setFeedback();
  }

  function cancelEditing() {
    setEditingId(null);
    setDraftTitle('');
    setDraftCategory('');
  }

  async function saveEditing(feed: Feed) {
    const nextTitle = draftTitle.trim();
    if (!nextTitle) {
      setFeedback('', '名称不能为空');
      return;
    }
    const nextCategory = draftCategory.trim();
    // Only send what actually changed, so an untouched field cannot be clobbered.
    const patch: { title?: string; category?: string | null } = {};
    if (nextTitle !== feed.title) patch.title = nextTitle;
    if (nextCategory !== (feed.category ?? '')) patch.category = nextCategory || null;
    if (Object.keys(patch).length === 0) {
      cancelEditing();
      return;
    }
    setBusy('save');
    setFeedback();
    try {
      await onUpdate([feed.id], patch);
      cancelEditing();
      setFeedback('已保存。');
    } catch (err) {
      setFeedback('', err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(null);
    }
  }

  /** Moves the whole selection into one folder — the practical way to split a
      27-feed import that arrived as a single group. */
  async function moveSelected() {
    const ids = feeds.filter((feed) => selectedIds.has(feed.id)).map((feed) => feed.id);
    if (ids.length === 0) return;
    const answer = window.prompt(`把选中的 ${ids.length} 个订阅源移到哪个分组？留空表示移出分组。`, knownCategories[0] ?? '');
    if (answer === null) return;
    setBusy('save');
    setFeedback();
    try {
      await onUpdate(ids, { category: answer.trim() || null });
      setSelectedIds(new Set());
      setFeedback(answer.trim() ? `已移到「${answer.trim()}」。` : '已移出分组。');
    } catch (err) {
      setFeedback('', err instanceof Error ? err.message : '移动失败');
    } finally {
      setBusy(null);
    }
  }

  async function removeSelected() {
    const ids = feeds.filter((feed) => selectedIds.has(feed.id)).map((feed) => feed.id);
    if (ids.length === 0) return;
    if (!window.confirm(`确定移除选中的 ${ids.length} 个订阅源吗？已抓取的文章会保留。`)) return;
    setBusy('remove');
    setFeedback();
    try {
      await onRemove(ids);
      setSelectedIds(new Set());
      setFeedback(`已移除 ${ids.length} 个订阅源，历史文章仍然保留。`);
    } catch (err) {
      setFeedback('', err instanceof Error ? err.message : '移除订阅源失败');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="feed-manager-modal" role="dialog" aria-modal="true" aria-labelledby="feed-manager-title">
        <div className="drawer-heading">
          <div className="drawer-title"><h2 id="feed-manager-title">订阅管理</h2></div>
          <button onClick={onClose} type="button" aria-label="关闭订阅管理"><IconClose size={ICON.lg} /></button>
        </div>
        <p className="feed-manager-intro">从 OPML 初始化订阅，也可以在这里补充和整理 RSS。移除订阅不会删除已经抓取的文章。</p>

        <div className="feed-manager-import-row">
          <label className="feed-import-button">
            <IconUpload size={ICON.sm} />
            <span>{busy === 'import' ? '导入中…' : '导入 OPML'}</span>
            <input type="file" accept=".opml,.xml,text/xml,application/xml" disabled={busy !== null} onChange={chooseOpml} />
          </label>
          <span>支持大多数阅读器导出的 `.opml` 文件</span>
        </div>

        <form className="feed-add-form" onSubmit={(event) => void addSingle(event)}>
          <input aria-label="订阅名称" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="订阅名称" />
          <input aria-label="RSS 地址" value={xmlUrl} onChange={(event) => setXmlUrl(event.target.value)} placeholder="https://example.com/feed.xml" type="url" />
          <input aria-label="分组（可留空）" list="feed-categories" value={category} onChange={(event) => setCategory(event.target.value)} placeholder="分组（可留空）" />
          <button className="feed-add-button" disabled={busy !== null} type="submit"><IconPlus size={ICON.sm} /> 添加</button>
        </form>

        <datalist id="feed-categories">
          {knownCategories.map((name) => <option key={name} value={name} />)}
        </datalist>

        {(notice || error) && <p className={`feed-manager-feedback ${error ? 'error' : ''}`} role="status">{error || notice}</p>}

        <div className="feed-manager-toolbar">
          <label className="feed-select-all"><input checked={allSelected} onChange={toggleAll} type="checkbox" /><span>全选</span></label>
          <span className="feed-manager-count">{feeds.length} 个订阅源{selectedIds.size > 0 ? ` · 已选 ${selectedIds.size}` : ''}</span>
          <button className="feed-move-button" disabled={busy !== null || selectedIds.size === 0} onClick={() => void moveSelected()} type="button"><IconFolder size={ICON.sm} /> 移到分组</button>
          <button className="feed-remove-button" disabled={busy !== null || selectedIds.size === 0} onClick={() => void removeSelected()} type="button"><IconTrash size={ICON.sm} /> 移除所选</button>
        </div>

        <div className="feed-manager-list">
          {feeds.map((feed) => (
            <div className={`feed-manager-row ${selectedIds.has(feed.id) ? 'selected' : ''} ${editingId === feed.id ? 'editing' : ''}`} key={feed.id}>
              <input
                aria-label={`选择 ${feed.title}`}
                checked={selectedIds.has(feed.id)}
                onChange={() => toggleSelected(feed.id)}
                type="checkbox"
              />
              {editingId === feed.id ? (
                <form
                  className="feed-edit-form"
                  onSubmit={(event) => { event.preventDefault(); void saveEditing(feed); }}
                >
                  <input aria-label="名称" autoFocus onChange={(event) => setDraftTitle(event.target.value)} placeholder="名称" value={draftTitle} />
                  <input aria-label="分组" list="feed-categories" onChange={(event) => setDraftCategory(event.target.value)} placeholder="分组（留空为未分组）" value={draftCategory} />
                  <small>{feed.xmlUrl}</small>
                  <div className="feed-edit-actions">
                    <button className="feed-edit-save" disabled={busy !== null} type="submit">保存</button>
                    <button className="feed-edit-cancel" onClick={cancelEditing} type="button">取消</button>
                  </div>
                </form>
              ) : (
                <>
                  <span className="feed-manager-row-main">
                    <strong>{feed.title}</strong>
                    <small>{feed.xmlUrl}</small>
                  </span>
                  <span className="feed-manager-row-meta">
                    <span className={`feed-category-tag ${feed.category ? '' : 'none'}`}>{feed.category || '未分组'}</span>
                    <em>{feed.unread > 0 ? `${feed.unread} 篇未读` : '暂无未读'}</em>
                  </span>
                  <button
                    aria-label={`编辑 ${feed.title}`}
                    className="feed-edit-button"
                    disabled={busy !== null}
                    onClick={() => startEditing(feed)}
                    type="button"
                  >
                    <IconPencil size={ICON.sm} />
                  </button>
                </>
              )}
            </div>
          ))}
          {feeds.length === 0 && <div className="feed-manager-empty"><strong>还没有订阅源</strong><span>导入 OPML 或添加一个 RSS 地址开始。</span></div>}
        </div>

        {(busy === 'remove' || busy === 'save') && <div className="feed-manager-busy"><IconSpinner className="spin" size={ICON.sm} />正在保存…</div>}
      </section>
    </div>
  );
}
