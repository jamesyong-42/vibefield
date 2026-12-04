// PB-1 (track PB, PB-D5 (a): one public door per Mac, every shared app under a path of its own; ruled 2026-11-26) — the
// root-absolute URLs in a page or a stylesheet. A published app is served at its own origin's root on the person's
// devices and under `/s/<key>/` through the public door, so a URL that names the origin's root (`/assets/app.js`,
// Vite's default base) loads at one and breaks at the other. Publish never rewrites a byte (DR-D11 (a)), so it reads
// each `.html` and `.css` file for such URLs and answers each with its file, its line and the URL as written, and the
// agent rebuilds with a relative base.
//
// What is read: in a page, the URL attributes (`src`, `href`, `action`, `formaction`, `poster`, `data`, `xlink:href`,
// every candidate of a `srcset`), and every `url(…)` and `@import` of its style; in a stylesheet, its `url(…)` and
// `@import`. Comments are read as blank. A URL is root-absolute when it begins with one `/` (`//host/x` is another
// site's, which the app's network policy governs). It is a reading, not a parse: what a script builds at run time is
// not seen, and the tool's words say so.
//
// Pure: the files worker hands it text it read (`keep-version.ts`), and the tests hand it strings.

/** One root-absolute URL, where it was written. */
export interface AbsoluteUrl {
  /** 1-based */
  line: number;
  url: string;
}

const ATTRIBUTE =
  /(?:^|[\s"'/])(src|href|action|formaction|poster|data|xlink:href|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/gi;
const CSS_IMPORT = /@import\s+(?:"([^"]*)"|'([^']*)')/gi;

/** Whether a URL as written names its origin's root: one `/`, then anything but another `/` or a `\` (a browser
 * reads `/\host` as `//host`). */
export function isRootAbsolute(raw: string): boolean {
  const url = raw.trim();
  return url.startsWith("/") && !url.startsWith("//") && !url.startsWith("/\\");
}

/** Blank out `<!-- … -->` (a page) and `/* … *\/` (a style) without moving a line. */
function blankComments(text: string, html: boolean): string {
  const blank = (match: string) => match.replace(/[^\n]/g, " ");
  const css = text.replace(/\/\*[\s\S]*?\*\//g, blank);
  return html ? css.replace(/<!--[\s\S]*?-->/g, blank) : css;
}

function lineAt(starts: readonly number[], index: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((starts[mid] ?? 0) <= index) low = mid;
    else high = mid - 1;
  }
  return low + 1;
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

/** The root-absolute URLs a page (`html: true`) or a stylesheet holds, in the order written, at most `limit`. */
export function rootAbsoluteUrls(text: string, html: boolean, limit: number): AbsoluteUrl[] {
  const read = blankComments(text, html);
  const starts = lineStarts(read);
  const found: { index: number; url: string }[] = [];
  const take = (index: number, url: string | undefined) => {
    if (url !== undefined && isRootAbsolute(url)) found.push({ index, url: url.trim() });
  };
  if (html) {
    for (const match of read.matchAll(ATTRIBUTE)) {
      const name = (match[1] ?? "").toLowerCase();
      const value = match[2] ?? match[3] ?? match[4];
      const index = match.index ?? 0;
      if (name === "srcset" && value !== undefined) {
        for (const candidate of value.split(",")) take(index, candidate.trim().split(/\s+/)[0]);
      } else {
        take(index, value);
      }
    }
  }
  for (const match of read.matchAll(CSS_URL))
    take(match.index ?? 0, match[1] ?? match[2] ?? match[3]);
  for (const match of read.matchAll(CSS_IMPORT)) take(match.index ?? 0, match[1] ?? match[2]);
  found.sort((a, b) => a.index - b.index);
  return found.slice(0, limit).map(({ index, url }) => ({ line: lineAt(starts, index), url }));
}
