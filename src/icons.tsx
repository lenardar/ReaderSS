import type { ReactNode } from 'react';

/** Hand-drawn workspace marks. 24×24, one stroke weight, no emoji, no icon pack. */
export const ICON = { sm: 14, md: 16, lg: 18, art: 32 } as const;

type GlyphProps = {
  size?: number;
  className?: string;
  filled?: boolean;
};

function Frame({
  size = 16,
  className,
  children,
  filled,
}: GlyphProps & { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill={filled ? 'currentColor' : 'none'}
      height={size}
      stroke={filled ? 'none' : 'currentColor'}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.6"
      viewBox="0 0 24 24"
      width={size}
    >
      {children}
    </svg>
  );
}

/** Open tray with a page resting in it. */
export function IconInbox({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M4.5 10.5 7 4.8h10l2.5 5.7v7.2a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5Z" />
      <path d="M4.5 10.5h4.2l1.1 2.2h4.4l1.1-2.2h4.2" />
    </Frame>
  );
}

export function IconDot({ size, className, filled }: GlyphProps) {
  return (
    <Frame className={className} filled={filled} size={size}>
      <circle cx="12" cy="12" r={filled ? 4.2 : 5.2} />
    </Frame>
  );
}

/** Dog-eared page, not a ribbon. */
export function IconMark({ size, className, filled }: GlyphProps) {
  return (
    <Frame className={className} filled={filled} size={size}>
      <path d="M7 4.5h7.2L19 9.3V19a.8.8 0 0 1-.8.8H7.8A.8.8 0 0 1 7 19Z" />
      <path d="M14.2 4.5V9.3H19" />
    </Frame>
  );
}

/** Four-point crystal — favorite, not a five-point star. */
export function IconCrystal({ size, className, filled }: GlyphProps) {
  return (
    <Frame className={className} filled={filled} size={size}>
      <path d="M12 3.4 14.1 9.9 20.6 12 14.1 14.1 12 20.6 9.9 14.1 3.4 12 9.9 9.9Z" />
    </Frame>
  );
}

export function IconSearch({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <circle cx="11" cy="11" r="6.2" />
      <path d="m16 16 4.2 4.2" />
    </Frame>
  );
}

export function IconClose({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M7 7 17 17" />
      <path d="M17 7 7 17" />
    </Frame>
  );
}

export function IconChevronRight({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="m9 6 6 6-6 6" />
    </Frame>
  );
}

export function IconChevronLeft({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="m15 6-6 6 6 6" />
    </Frame>
  );
}

export function IconChevronDown({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="m6 9 6 6 6-6" />
    </Frame>
  );
}

/** Stack of two pages — subscriptions. */
export function IconFeeds({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <rect height="11" rx="1.2" width="11" x="4.5" y="7.5" />
      <path d="M8.5 7.5V5.8A1.3 1.3 0 0 1 9.8 4.5h9.4A1.3 1.3 0 0 1 20.5 5.8v9.4a1.3 1.3 0 0 1-1.3 1.3H17" />
    </Frame>
  );
}

/** Three uneven sliders — settings, not a gear. */
export function IconSliders({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M5 8h14" />
      <path d="M5 12h14" />
      <path d="M5 16h14" />
      <circle cx="9" cy="8" fill="currentColor" r="1.5" stroke="none" />
      <circle cx="15" cy="12" fill="currentColor" r="1.5" stroke="none" />
      <circle cx="11" cy="16" fill="currentColor" r="1.5" stroke="none" />
    </Frame>
  );
}

export function IconRefresh({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M19.2 12a7.2 7.2 0 1 1-2.1-5.1" />
      <path d="M19.2 5.2v5.2h-5.2" />
    </Frame>
  );
}

export function IconPage({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M7 4.5h7.4L18.5 9v10.7H7Z" />
      <path d="M14.4 4.5V9H18.5" />
      <path d="M9.5 13h5" />
      <path d="M9.5 16.2h3.6" />
    </Frame>
  );
}

export function IconSpinner({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M12 4.2a7.8 7.8 0 1 1-5.5 2.3" />
    </Frame>
  );
}

export function IconCheck({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="m5.5 12.2 4.2 4.3 8.8-9" />
    </Frame>
  );
}

export function IconArrowLeft({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M19 12H6" />
      <path d="m10.5 7-4.5 5 4.5 5" />
    </Frame>
  );
}

export function IconArrowRight({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M5 12h13" />
      <path d="m13.5 7 4.5 5-4.5 5" />
    </Frame>
  );
}

export function IconLeave({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M10 6.5H7.2A1.2 1.2 0 0 0 6 7.7v8.6A1.2 1.2 0 0 0 7.2 17.5H10" />
      <path d="M13 7.5 18.5 12 13 16.5" />
      <path d="M18.5 12H10" />
    </Frame>
  );
}

/** Two overlapping cards — a line and its counterpart. */
export function IconLang({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <rect height="10" rx="1.2" width="11" x="3.5" y="5" />
      <rect height="10" rx="1.2" width="11" x="9.5" y="9" />
    </Frame>
  );
}

export function IconBook({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M12 6.2c1.6-1 3.7-1.5 6.2-1.5V18c-2.5 0-4.6.5-6.2 1.5C10.4 18.5 8.3 18 5.8 18V4.7c2.5 0 4.6.5 6.2 1.5Z" />
      <path d="M12 6.2V19.5" />
    </Frame>
  );
}

/** Three offset ticks — ask the page, not a sparkle sticker. */
export function IconAsk({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M5 15.5 9.2 8.2 13.4 15.5" />
      <path d="M6.4 13h5.6" />
      <path d="M15.2 8.5v8" />
      <path d="M15.2 8.5h3.3a2 2 0 0 1 0 4H15.2" />
    </Frame>
  );
}

/** Speech pane with a rule — the article assistant. */
export function IconAssist({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M5 6.2h14v9.2H9.5L5 18.8Z" />
      <path d="M8.5 10h7" />
      <path d="M8.5 13h4.5" />
    </Frame>
  );
}

export function IconSun({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <circle cx="12" cy="12" r="3.6" />
      <path d="M12 4.2v1.8M12 18v1.8M4.2 12h1.8M18 12h1.8M6.4 6.4l1.3 1.3M16.3 16.3l1.3 1.3M17.6 6.4l-1.3 1.3M7.7 16.3l-1.3 1.3" />
    </Frame>
  );
}

export function IconMoon({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M15.6 4.8A7.4 7.4 0 1 0 19 15.2 5.8 5.8 0 0 1 15.6 4.8Z" />
    </Frame>
  );
}

export function IconDisplay({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <rect height="11" rx="1.3" width="16" x="4" y="5" />
      <path d="M9 19h6" />
      <path d="M12 16v3" />
    </Frame>
  );
}

export function IconPlus({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M12 6v12" />
      <path d="M6 12h12" />
    </Frame>
  );
}

export function IconUpload({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M6 15.5v3h12v-3" />
      <path d="M12 16.5V6" />
      <path d="M8 9.2 12 5.2 16 9.2" />
    </Frame>
  );
}

export function IconTrash({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M6 8h12" />
      <path d="M9.2 8V6.2h5.6V8" />
      <path d="M8 8l.8 11.2h6.4L16 8" />
    </Frame>
  );
}

export function IconPencil({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="m14.6 5.4 3.8 3.8-9.7 9.7H4.9v-3.8Z" />
      <path d="m13 7 3.8 3.8" />
    </Frame>
  );
}

export function IconFolder({ size, className }: GlyphProps) {
  return (
    <Frame className={className} size={size}>
      <path d="M4.5 7.2h5.2l1.6 2H19.5v9.2H4.5Z" />
    </Frame>
  );
}
