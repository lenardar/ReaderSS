import { callAi } from './_shared';
import type { Env } from './_shared';

/**
 * Segment-wise translation over one AI call.
 *
 * The interleaved (原文/译文) reading view only works if translated segment `n`
 * corresponds to source segment `n`. A model asked to "translate this text"
 * merges and splits paragraphs freely, so instead each segment is numbered on
 * the way in and the numbering is required on the way out, then verified. One
 * call for the whole abstract rather than one per paragraph — same alignment,
 * a fraction of the cost.
 */

/** Enough for a long structured abstract; a guard against a pathological feed. */
const MAX_SEGMENTS = 60;
const MAX_CHARS = 24_000;

const SEGMENT_PATTERN = /\[\[(\d+)\]\]([\s\S]*?)(?=\[\[\d+\]\]|$)/g;

export interface SegmentResult {
  segments: string[];
  /** False when the model's numbering could not be trusted and we fell back. */
  aligned: boolean;
}

/**
 * Returns one translation per input segment, in order. When the model's
 * numbering does not come back intact, the caller still gets usable text: the
 * whole thing translated as a single block, with `aligned: false` so the reader
 * can present it as a block instead of pairing it up wrongly.
 */
export async function translateSegments(
  env: Env,
  segments: string[],
  targetLanguage: string,
): Promise<SegmentResult> {
  const usable = segments.slice(0, MAX_SEGMENTS);
  if (usable.length === 0) return { segments: [], aligned: true };
  if (usable.length === 1) {
    const single = await translateBlock(env, usable[0] ?? '', targetLanguage);
    return { segments: [single], aligned: true };
  }

  const numbered = usable.map((text, index) => `[[${index + 1}]] ${text}`).join('\n\n').slice(0, MAX_CHARS);
  const raw = await callAi(env, [
    {
      role: 'system',
      content: [
        `你是一个严谨的翻译引擎。把用户给出的每个编号段落翻译成${targetLanguage}。`,
        '规则：',
        `1. 严格逐段翻译，输出 ${usable.length} 个段落，编号和数量必须与输入完全一致。`,
        '2. 每段以 [[编号]] 开头，编号后紧跟译文，段落之间空一行。',
        '3. 不要合并、拆分、增补或省略任何段落；不要输出原文；不要加任何解释。',
        '4. 保留专业术语的准确含义，人名、机构名、缩写（如 RCT、OR、95% CI）按学术惯例处理。',
        '5. 像 BACKGROUND:、METHODS: 这类结构化摘要小标题，翻译成中文对应词并保留冒号。',
      ].join('\n'),
    },
    { role: 'user', content: numbered },
  ]);

  const found = new Map<number, string>();
  for (const match of raw.matchAll(SEGMENT_PATTERN)) {
    const index = Number(match[1]);
    const text = (match[2] ?? '').trim();
    if (Number.isInteger(index) && index >= 1 && index <= usable.length && text) {
      found.set(index, text);
    }
  }

  // Every segment must be present, or the pairing is a lie. Partial results are
  // worse than a block translation, because a silently shifted pairing reads as
  // a correct translation of the wrong paragraph.
  if (found.size === usable.length) {
    return {
      segments: usable.map((_, index) => found.get(index + 1) ?? ''),
      aligned: true,
    };
  }

  const block = await translateBlock(env, usable.join('\n\n'), targetLanguage);
  return { segments: [block], aligned: false };
}

export async function translateBlock(env: Env, source: string, targetLanguage: string): Promise<string> {
  return callAi(env, [
    {
      role: 'system',
      content: `你是一个严谨的私人阅读助手。把内容翻译成自然、准确的${targetLanguage}；保留专有名词和技术含义，不要添加原文没有的内容，不要加解释。`,
    },
    { role: 'user', content: source.slice(0, MAX_CHARS) },
  ]);
}

/**
 * Batch title translation: one AI call for a whole screenful of list rows.
 * Returns only the titles it could confidently match back to their id, so a
 * malformed reply degrades to "some titles untranslated" rather than to titles
 * attached to the wrong article.
 */
export async function translateTitles(
  env: Env,
  items: Array<{ id: string; title: string }>,
  targetLanguage: string,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (items.length === 0) return out;
  const { segments, aligned } = await translateSegments(env, items.map((item) => item.title), targetLanguage);
  if (!aligned) return out;
  items.forEach((item, index) => {
    const text = segments[index];
    if (text) out.set(item.id, text);
  });
  return out;
}

/** Splits stored text into segments the same way the reader does. */
export function toSegments(value: string): string[] {
  return value.split(/\n+/).map((item) => item.trim()).filter(Boolean);
}

/** Joins translated segments for storage; `toSegments` is the inverse. */
export function fromSegments(segments: string[]): string {
  return segments.join('\n');
}

/**
 * Skips text that is already mostly Chinese. Translating a Chinese title into
 * Chinese costs the same as translating an English one, and he is paying per
 * token — this is the cheapest possible saving.
 */
export function needsTranslation(value: string): boolean {
  const text = value.trim();
  if (!text) return false;
  const cjk = (text.match(/[一-鿿]/g) ?? []).length;
  const letters = (text.match(/[A-Za-z一-鿿]/g) ?? []).length;
  if (letters === 0) return false;
  return cjk / letters < 0.5;
}
