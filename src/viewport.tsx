import { useEffect, useState } from 'react';

export interface PaneLayout {
  sidebarOpen: boolean;
  listOpen: boolean;
}

const STORAGE_KEY = 'readerss-layout';
const DEFAULT_LAYOUT: PaneLayout = { sidebarOpen: true, listOpen: true };

export function readLayout(): PaneLayout {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (stored && typeof stored === 'object' && 'sidebarOpen' in stored && 'listOpen' in stored
      && typeof stored.sidebarOpen === 'boolean' && typeof stored.listOpen === 'boolean') {
      return { sidebarOpen: stored.sidebarOpen, listOpen: stored.listOpen };
    }
  } catch {
    // Invalid or unavailable storage falls back to the full three-column view.
  }
  return { ...DEFAULT_LAYOUT };
}

export function writeLayout(layout: PaneLayout): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Layout controls still work when browser storage is unavailable.
  }
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

export function LayoutControls({ sidebarOpen, listOpen, mobile, onSidebar, onList }: {
  sidebarOpen: boolean;
  listOpen: boolean;
  mobile: boolean;
  onSidebar: () => void;
  onList: () => void;
}) {
  return (
    <div className="layout-controls" role="group" aria-label="阅读布局">
      <button
        className={`pane-toggle ${sidebarOpen ? 'active' : ''}`}
        aria-controls="subscription-pane"
        aria-expanded={sidebarOpen}
        aria-label={`${sidebarOpen ? '收起' : '展开'}订阅源`}
        title={`${sidebarOpen ? '收起' : '展开'}订阅源`}
        onClick={onSidebar}
        type="button"
      >
        <PaneIcon pane="sidebar" />
      </button>
      <button
        className={`pane-toggle pane-toggle-list ${listOpen ? 'active' : ''}`}
        aria-controls="article-list-pane"
        aria-expanded={listOpen}
        aria-label={mobile ? '返回文章列表' : `${listOpen ? '收起' : '展开'}文章列表`}
        title={mobile ? '返回文章列表' : `${listOpen ? '收起' : '展开'}文章列表`}
        onClick={onList}
        type="button"
      >
        <PaneIcon pane="list" />
      </button>
    </div>
  );
}

function PaneIcon({ pane }: { pane: 'sidebar' | 'list' }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M9 4v16M15 4v16" stroke="currentColor" strokeWidth="1.2" />
      <rect x={pane === 'sidebar' ? 4.5 : 10.5} y="5.5" width="3" height="13" rx=".5" fill="currentColor" />
    </svg>
  );
}
