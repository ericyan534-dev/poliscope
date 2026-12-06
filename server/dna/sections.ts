// Splits bill text XML (GPO bill DTD or USLM) into the bill's own sections.
// Sections quoted inside an amendment to existing law belong to the section that quotes them.
import { Parser } from 'htmlparser2';

export interface Section {
  key: string;
  num: string;
  heading: string;
  path: string;
  text: string;
}

const QUOTED = new Set(['quoted-block', 'quotedcontent', 'quotedtext']);
const LEVELS = new Set(['division', 'title', 'subtitle', 'part', 'subpart', 'chapter', 'subchapter']);
const NUM_TAGS = new Set(['enum', 'num']);
const HEAD_TAGS = new Set(['header', 'heading']);
const SKIP = new Set(['toc', 'metadata', 'dublincore', 'form', 'meta', 'notes', 'sidenote', 'endmarker', 'page']);

interface Level {
  tag: string;
  depth: number;
  num: string;
  heading: string;
}

interface Open {
  depth: number;
  num: string;
  heading: string;
  path: string;
  parts: string[];
}

export function normalizeNum(raw: string): string {
  const cleaned = raw
    .replace(/[“”"']/g, '')
    .replace(/^\s*(SECTION|SEC\.|SEC)\s*/i, '')
    .replace(/^\s*(TITLE|SUBTITLE|PART|SUBPART|DIVISION|CHAPTER)\s*/i, '')
    .replace(/[.—–:\s-]+$/g, '')
    .trim();
  return cleaned;
}

export function normalizeHeading(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[“”"'’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function displayCase(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim().replace(/[.]$/, '');
  if (t && t === t.toUpperCase() && /[A-Z]/.test(t)) {
    const lower = t.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }
  return t;
}

function levelName(tag: string): string {
  return tag.charAt(0).toUpperCase() + tag.slice(1);
}

export function parseSections(xml: string): Section[] {
  const out: Section[] = [];
  const levels: Level[] = [];
  let depth = 0;
  let quoted = 0;
  let skip = 0;
  let inNum = 0;
  let current: Open | null = null;
  // What the text being read belongs to: a level's or the section's own number or heading.
  let capture: { target: 'level-num' | 'level-head' | 'sec-num' | 'sec-head'; depth: number; buf: string[] } | null =
    null;

  const parser = new Parser(
    {
      onopentag(rawName) {
        const name = rawName.toLowerCase();
        depth += 1;
        if (skip > 0 || SKIP.has(name)) {
          skip += 1;
          return;
        }
        if (NUM_TAGS.has(name)) inNum += 1;
        if (QUOTED.has(name)) {
          quoted += 1;
          return;
        }
        if (quoted > 0 || capture) return;
        if (LEVELS.has(name) && !current) {
          levels.push({ tag: name, depth, num: '', heading: '' });
          return;
        }
        if (name === 'section' && !current) {
          current = { depth, num: '', heading: '', path: levelPath(levels), parts: [] };
          return;
        }
        const parentDepth = depth - 1;
        if (current && parentDepth === current.depth) {
          if (NUM_TAGS.has(name) && !current.num) capture = { target: 'sec-num', depth, buf: [] };
          else if (HEAD_TAGS.has(name) && !current.heading) capture = { target: 'sec-head', depth, buf: [] };
          return;
        }
        const lvl = levels.at(-1);
        if (!current && lvl && parentDepth === lvl.depth) {
          if (NUM_TAGS.has(name) && !lvl.num) capture = { target: 'level-num', depth, buf: [] };
          else if (HEAD_TAGS.has(name) && !lvl.heading) capture = { target: 'level-head', depth, buf: [] };
        }
      },
      ontext(text) {
        if (skip > 0) return;
        if (capture) {
          capture.buf.push(text);
          return;
        }
        // Numbers of quoted provisions read "“SEC. 56A." in USLM and "56A." in the bill DTD.
        if (current) current.parts.push(inNum > 0 ? normalizeNum(text) : text);
      },
      onclosetag(rawName) {
        const name = rawName.toLowerCase();
        if (skip > 0) {
          skip -= 1;
          depth -= 1;
          return;
        }
        if (NUM_TAGS.has(name) && inNum > 0) inNum -= 1;
        if (capture && capture.depth === depth) {
          const value = capture.buf.join('').replace(/\s+/g, ' ').trim();
          const lvl = levels.at(-1);
          if (capture.target === 'sec-num' && current) current.num = normalizeNum(value);
          else if (capture.target === 'sec-head' && current) current.heading = displayCase(value);
          else if (capture.target === 'level-num' && lvl) lvl.num = normalizeNum(value);
          else if (capture.target === 'level-head' && lvl) lvl.heading = displayCase(value);
          capture = null;
        } else if (QUOTED.has(name) && quoted > 0) {
          quoted -= 1;
        } else if (quoted === 0 && current && name === 'section' && depth === current.depth) {
          const text = current.parts.join(' ').replace(/\s+/g, ' ').trim();
          out.push({
            key: '',
            num: current.num,
            // An engrossed amendment opens with an unnumbered instruction ("That the bill ... do pass with ...").
            heading: current.heading || (!current.num && /^That the (bill|joint resolution|resolution)/.test(text) ? 'Amendment instruction' : ''),
            path: current.path,
            text: current.parts.join(' ').replace(/\s+/g, ' ').trim(),
          });
          current = null;
        } else if (quoted === 0 && !current && LEVELS.has(name) && levels.at(-1)?.depth === depth) {
          levels.pop();
        }
        depth -= 1;
      },
    },
    { xmlMode: true, decodeEntities: true },
  );
  parser.write(xml);
  parser.end();

  const used = new Map<string, number>();
  return out.map((s, i) => {
    const base = `${s.num || `n${i + 1}`}|${normalizeHeading(s.heading) || 'untitled'}`;
    const seen = used.get(base) ?? 0;
    used.set(base, seen + 1);
    return { ...s, key: seen ? `${base}#${seen + 1}` : base };
  });
}

function levelPath(levels: Level[]): string {
  return levels
    .map((l) => {
      const label = l.num ? `${levelName(l.tag)} ${l.num}` : levelName(l.tag);
      return l.heading ? `${label}: ${l.heading}` : label;
    })
    .join(' > ');
}
