import { XMLParser } from 'fast-xml-parser';

import { sha256 } from './_shared';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  cdataPropName: '__cdata',
  processEntities: true,
  trimValues: true,
});

export interface FeedSource {
  id: string;
  title: string;
  xmlUrl: string;
  htmlUrl?: string | null;
}

export interface NormalizedArticle {
  id: string;
  feedId: string;
  title: string;
  link: string;
  authors: string[];
  publishedAt: string | null;
  summary: string;
  contentText: string;
  imageUrls: string[];
  contentHash: string;
}

type Json = Record<string, unknown>;

export async function parseFeed(xml: string, feed: FeedSource): Promise<NormalizedArticle[]> {
  const document = parser.parse(xml) as Json;
  const rss = document.rss as Json | undefined;
  const rdf = document['rdf:RDF'] as Json | undefined;
  const atom = document.feed as Json | undefined;
  const rawItems = rss ? arrayOf((rss.channel as Json | undefined)?.item) : rdf ? arrayOf(rdf.item) : atom ? arrayOf(atom.entry) : [];
  const articles: NormalizedArticle[] = [];

  for (const raw of rawItems) {
    const item = raw as Json;
    const isAtom = Boolean(atom);
    const title = cleanText(isAtom ? richText(item.title) : textOf(item, 'title'));
    const link = isAtom ? atomLink(item.link) : cleanText(textOf(item, 'link'));
    if (!title && !link) continue;
    const contentRaw = isAtom
      ? richText(item.content) || richText(item.summary)
      : textOf(item, 'content:encoded') || textOf(item, 'description') || textOf(item, 'summary');
    const summary = cleanRichText(contentRaw).slice(0, 20_000);
    const idSource = isAtom ? textOf(item, 'id') || link || title : guid(item) || link || title;
    const id = await sha256(`${feed.xmlUrl}::${idSource}`);
    const publishedRaw = isAtom ? textOf(item, 'published') || textOf(item, 'updated') : textOf(item, 'pubDate') || textOf(item, 'dc:date') || textOf(item, 'date');
    articles.push({
      id,
      feedId: feed.id,
      title,
      link,
      authors: authorsOf(isAtom ? item.author : textOf(item, 'author') || textOf(item, 'dc:creator')),
      publishedAt: normalizeDate(publishedRaw),
      summary,
      // Deliberately empty: `summary` already holds the cleaned feed content, so
      // copying it here doubled the storage cost of every article for nothing.
      // This column stays as the slot for real `content:encoded` full text if
      // full-text extraction is added later; the reader falls back to `summary`.
      contentText: '',
      imageUrls: extractImages(contentRaw),
      contentHash: await sha256(`${title}\n${contentRaw}`),
    });
  }
  return articles;
}

function arrayOf(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function textOf(object: Json, key: string): string {
  const value = object[key];
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return richText(value);
}

function richText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  const object = value as Json;
  const inner = object.__cdata ?? object['#text'];
  return typeof inner === 'string' ? inner : '';
}

function atomLink(value: unknown): string {
  for (const item of arrayOf(value)) {
    if (typeof item === 'string') return item;
    if (item && typeof item === 'object') {
      const object = item as Json;
      const rel = object['@_rel'];
      if (!rel || rel === 'alternate') {
        const href = object['@_href'];
        if (typeof href === 'string') return href;
      }
    }
  }
  return '';
}

function guid(item: Json): string {
  const value = item.guid;
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return richText(value);
}

function authorsOf(value: unknown): string[] {
  if (typeof value === 'string') return value.split(/[,;]|\s+and\s+/i).map((name) => cleanText(name)).filter(Boolean).slice(0, 20);
  if (value && typeof value === 'object') {
    const name = textOf(value as Json, 'name');
    return name ? [cleanText(name)] : [];
  }
  return [];
}

/** Single-line: for titles and links, where a newline would be wrong. */
function cleanText(value: string): string {
  return decodeEntities(value.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/**
 * Tags that end a paragraph. PubMed wraps each section of a structured abstract
 * in its own `<p>` — `<p>BACKGROUND: …</p><p>METHODS: …</p>` — so turning these
 * boundaries into newlines is the whole difference between a readable abstract
 * and one run-on block. `cleanText` used to map every tag to a space and then
 * collapse all whitespace, which destroyed the structure at ingest.
 */
const BLOCK_BOUNDARY = /<\/?(?:p|div|section|article|header|footer|br|hr|h[1-6]|li|ul|ol|dl|dt|dd|tr|table|blockquote|pre|figure|figcaption)\b[^>]*>/gi;
/** Cells need a separator; without one `<td>a</td><td>b</td>` reads as "ab". */
const CELL_BOUNDARY = /<\/?(?:td|th)\b[^>]*>/gi;

/** Block content: paragraph breaks survive as single newlines. */
function cleanRichText(value: string): string {
  const withBreaks = value
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(BLOCK_BOUNDARY, '\n')
    .replace(CELL_BOUNDARY, ' ')
    // Inline tags contribute no space when a browser renders them, so dropping
    // them outright is what avoids "<b>BMC Med</b>." turning into "BMC Med .".
    .replace(/<[^>]*>/g, '');
  return decodeEntities(withBreaks)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

function extractImages(value: string): string[] {
  const images = new Set<string>();
  for (const match of value.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) {
    const url = match[1];
    if (url && /^https?:\/\//i.test(url)) images.add(url);
  }
  return [...images].slice(0, 30);
}

function normalizeDate(value: string): string | null {
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString();
}

function decodeEntities(value: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return value.replace(/&([a-z]+);/gi, (match, name: string) => named[name.toLowerCase()] ?? match);
}
