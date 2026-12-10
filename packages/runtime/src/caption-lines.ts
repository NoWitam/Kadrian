/**
 * The lines and pages of captions broken by characters (D57.3), and the pages
 * that every `maxLines` lines and every word that starts a page make,
 * whichever way the lines were broken (D83.5, D102). A module of its own so that the captions of the evaluation and the
 * frame layout of `text-frame.ts` share them without importing each other.
 */
import type { CaptionStyle, CaptionWord } from '@kadrion/schema';

/** One line of a page: the indices of its words in the node's `words`, in order. */
export interface CaptionLine {
  readonly words: readonly number[];
}

/** One page of captions: up to `maxLines` lines, shown from the start of its first word. */
export interface CaptionPage {
  readonly lines: readonly CaptionLine[];
  /** The index of the page's first word in the node's `words`. */
  readonly firstWord: number;
}

/** The length of a word in Unicode code points (D57). */
export function codePoints(text: string): number {
  return Array.from(text).length;
}

/**
 * Every `maxLines` lines make a page, and the last page may hold fewer (D57.3);
 * a line whose index is in `pageStarts`, the line of a word that starts a page,
 * starts a new page whatever the page before it holds (D102). Without page
 * starts the pages are those of D57.3 alone.
 */
export function pagesOfLines(
  lines: readonly (readonly number[])[],
  maxLines: number,
  pageStarts: ReadonlySet<number> = new Set(),
): CaptionPage[] {
  const pages: CaptionPage[] = [];
  let pageLines: (readonly number[])[] = [];
  const close = (): void => {
    pages.push({
      lines: pageLines.map((words) => ({ words })),
      firstWord: pageLines[0]?.[0] ?? 0,
    });
    pageLines = [];
  };
  lines.forEach((line, at) => {
    if (pageLines.length === maxLines || (pageLines.length > 0 && pageStarts.has(at))) close();
    pageLines.push(line);
  });
  if (pageLines.length > 0) close();
  return pages;
}

/**
 * Whether a word starts a page (D102): its `pageStart` is true and a line is
 * open before it, so that the first word, which starts the first page anyway,
 * changes nothing.
 */
export function startsPage(word: Pick<CaptionWord, 'pageStart'>, line: readonly number[]): boolean {
  return word.pageStart && line.length > 0;
}

/**
 * The pages of captions broken by characters (D57.3): the words fill a line
 * greedily, in order, while the line with one space before the next word stays
 * within `maxLineLength`; a word longer than that stands alone on its line.
 * Every `maxLines` lines make a page. A word that starts a page ends the line
 * and the page before it and starts both anew (D102). No words, no pages.
 */
export function captionPagesByCharacters(
  words: readonly CaptionWord[],
  style: Pick<CaptionStyle, 'maxLineLength' | 'maxLines'>,
): CaptionPage[] {
  const lines: number[][] = [];
  const pageStarts = new Set<number>();
  let line: number[] = [];
  let length = 0;
  words.forEach((word, index) => {
    const wordLength = codePoints(word.text);
    const pageStart = startsPage(word, line);
    if (!pageStart && line.length > 0 && length + 1 + wordLength <= style.maxLineLength) {
      line.push(index);
      length += 1 + wordLength;
      return;
    }
    if (line.length > 0) lines.push(line);
    if (pageStart) pageStarts.add(lines.length);
    line = [index];
    length = wordLength;
  });
  if (line.length > 0) lines.push(line);
  return pagesOfLines(lines, style.maxLines, pageStarts);
}
