import { useEffect } from 'react';

/** Escape closes the topmost layer. Every modal and drawer should honour it. */
export function useEscape(onEscape: () => void): void {
  useEffect(() => {
    function handle(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onEscape();
      }
    }
    document.addEventListener('keydown', handle);
    return () => document.removeEventListener('keydown', handle);
  }, [onEscape]);
}
