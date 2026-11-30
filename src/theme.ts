export type ThemeChoice = 'auto' | 'light' | 'dark';

const STORAGE_KEY = 'readerss-theme';
const CHOICES: ThemeChoice[] = ['auto', 'light', 'dark'];

/** Canvas colour per resolved theme, mirrored into <meta name="theme-color">. */
const CANVAS = { light: '#ffffff', dark: '#191919' } as const;

export function readTheme(): ThemeChoice {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return CHOICES.includes(stored as ThemeChoice) ? stored as ThemeChoice : 'auto';
  } catch {
    return 'auto';
  }
}

export function nextTheme(current: ThemeChoice): ThemeChoice {
  return CHOICES[(CHOICES.indexOf(current) + 1) % CHOICES.length] ?? 'auto';
}

function prefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveTheme(choice: ThemeChoice): 'light' | 'dark' {
  return choice === 'auto' ? (prefersDark() ? 'dark' : 'light') : choice;
}

/**
 * Writes the choice to <html data-theme> so CSS can pick it up, and keeps
 * localStorage plus the theme-color meta tag in sync. 'auto' leaves data-theme
 * off entirely so the prefers-color-scheme media query stays in charge.
 */
export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'auto') delete root.dataset.theme;
  else root.dataset.theme = choice;

  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', CANVAS[resolveTheme(choice)]);

  try {
    localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // Private browsing or a full quota — the theme still applies for this session.
  }
}

/** Keeps the meta tag correct when the OS flips while the choice is 'auto'. */
export function watchSystemTheme(onChange: () => void): () => void {
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
