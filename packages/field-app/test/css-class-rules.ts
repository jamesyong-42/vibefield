/** The reader behind css-class-rules.test.ts (BP-S6, 2026-11-30): a sheet's plain top-level class rules, and the
 * classes whose rules fight over a property. No dependency but the text it is handed, so it reads a made-up sheet as
 * it reads the product's. */

/** One plain top-level rule whose WHOLE selector is one class: `.name { … }`, outside every at-rule. A selector list
 * gives one rule per member that is a bare class. */
export interface ClassRule {
  /** the class, with its dot */
  readonly name: string;
  /** the sheet it stands in, as the caller named it */
  readonly sheet: string;
  /** property → value, whitespace folded; a property stated twice in one rule keeps its last value */
  readonly declarations: ReadonlyMap<string, string>;
}

/** A class two of whose rules give one property different values. */
export interface Fight {
  /** the sheets its rules stand in, sorted, each once */
  readonly in: readonly string[];
  /** the properties two of its rules disagree on, sorted */
  readonly on: readonly string[];
}

const BARE_CLASS = /^\.[A-Za-z_][\w-]*$/;
const fold = (text: string): string => text.replace(/\s+/g, " ").trim();

/** `text` cut at each `separator` that stands outside brackets and quotes. */
function cut(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let from = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote !== "") {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth += 1;
    else if (ch === ")" || ch === "]") depth -= 1;
    else if (ch === separator && depth === 0) {
      parts.push(text.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(text.slice(from));
  return parts;
}

function declarationsOf(body: string): Map<string, string> {
  const declarations = new Map<string, string>();
  for (const part of cut(body, ";")) {
    const colon = part.indexOf(":");
    if (colon < 1) continue;
    declarations.set(fold(part.slice(0, colon)).toLowerCase(), fold(part.slice(colon + 1)));
  }
  return declarations;
}

/** Every plain top-level class rule of one sheet. An at-rule's block (`@media`, `@keyframes`, `@supports`, …) and an
 * at-rule's statement (`@import …;`) are passed over whole: a rule inside one is not top-level. */
export function classRules(sheet: string, source: string): ClassRule[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: ClassRule[] = [];
  let depth = 0;
  let quote = "";
  let from = 0;
  let prelude = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote !== "") {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "{") {
      if (depth === 0) {
        prelude = fold(text.slice(from, i));
        from = i + 1;
      }
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        if (!prelude.startsWith("@")) {
          const declarations = declarationsOf(text.slice(from, i));
          for (const selector of cut(prelude, ",").map(fold))
            if (BARE_CLASS.test(selector)) rules.push({ name: selector, sheet, declarations });
        }
        from = i + 1;
      }
    } else if (ch === ";" && depth === 0) from = i + 1;
  }
  return rules;
}

/** The classes two of whose rules give the SAME property DIFFERENT values, in one sheet or across the sheets handed
 * in, keyed by class and sorted. A second rule that only adds properties is no fight. */
export function fights(rules: readonly ClassRule[]): Record<string, Fight> {
  const byName = new Map<string, ClassRule[]>();
  for (const rule of rules) byName.set(rule.name, [...(byName.get(rule.name) ?? []), rule]);
  const found: Record<string, Fight> = {};
  for (const name of [...byName.keys()].sort()) {
    const own = byName.get(name) ?? [];
    const on = new Set<string>();
    const sheets = new Set<string>();
    for (const [at, first] of own.entries())
      for (const second of own.slice(at + 1))
        for (const [property, value] of first.declarations) {
          const other = second.declarations.get(property);
          if (other === undefined || other === value) continue;
          on.add(property);
          sheets.add(first.sheet);
          sheets.add(second.sheet);
        }
    if (on.size > 0) found[name] = { in: [...sheets].sort(), on: [...on].sort() };
  }
  return found;
}
