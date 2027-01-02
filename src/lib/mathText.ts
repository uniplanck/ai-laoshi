import {plainFormulaSpans} from './lessonText.ts';
/** All offsets are half-open UTF-16 ranges in the unrendered source. */
export interface MathSpan {
  start: number;
  end: number;
  tex: string;
  display: boolean;
}

function escaped(text: string, pos: number): boolean {
  let n = 0;
  while (pos > 0 && text[--pos] === '\\') n++;
  return n % 2 === 1;
}

// 单美元符既可以标记公式也可以标记金额。只在有明确数学信号时放宽首尾空白。
// 用原文区间做定位，只有送去排版的内容去掉空白。
function inlineTeX(raw: string): string | undefined {
  if (/[\r\n]/.test(raw)) return;
  const tex = raw.trim();
  if (!tex) return;
  // 诸如 “$5，公式 $x$” 的第一个 $ 不能把真正的开符吃掉。
  if (/^\d[\d,.]*(?:\s+(?:USD|dollars?)\b|\s*[\p{Script=Han}，。；：！？])/iu.test(tex)) return;
  if (tex === raw) return tex;
  if (/\\[a-zA-Z]+|^[A-Za-z\u0370-\u03ff]$|[A-Za-z]\s*[([]|[=<>+*/_^≥≤±×÷−-]\s*\S/.test(tex)) return tex;
}

export function mathSpans(text: string, base = 0): MathSpan[] {
  const spans: MathSpan[] = [];
  const tokens = /\$\$?|\\[([]/g;
  let match;
  while ((match = tokens.exec(text))) {
    const at = match.index;
    const open = match[0];
    if (escaped(text, at)) continue;
    const close = open === '\\(' ? '\\)' : open === '\\[' ? '\\]' : open;
    const from = tokens.lastIndex;
    let last = text.indexOf(close, from);
    while (last >= 0 && escaped(text, last)) last = text.indexOf(close, last + close.length);
    if (last <= from) continue;
    if (open === '$' && /[0-9$]/.test(text[last + 1] ?? '')) continue;
    const raw = text.slice(from, last);
    if (open === '\\(' && /[\r\n]/.test(raw)) continue;
    const tex = open === '$' ? inlineTeX(raw) : raw;
    const end = last + close.length;
    if (!tex?.trim()) continue;
    spans.push({ start: base + at, end: base + end, tex, display: open === '$$' || open === '\\[' });
    tokens.lastIndex = end;
  }
  return spans;
}

/** Protect formulas from Markdown punctuation, citation scanning and sentence splitting. */
export function protectMath(text: string) {
  const spans = mathSpans(text);
  if (!spans.length) return { masked: text, restore: (s: string) => s };
  let key = '\uE002';
  while (text.includes(key)) key += '\uE002';
  let masked = '', cursor = 0;
  for (const [index, span] of spans.entries()) {
    masked += text.slice(cursor, span.start) + key + index + '\uE003';
    cursor = span.end;
  }
  const pattern = new RegExp(key + '(\\d+)\\uE003', 'g');
  return {
    masked: masked + text.slice(cursor),
    restore: (s: string) => s.replace(pattern, (_, index) => {
      const span = spans[Number(index)];
      return text.slice(span.start, span.end);
    }),
  };
}

export function expandMathRange(spans: MathSpan[], start: number, end: number) {
  for (const span of spans) {
    if (span.end <= start || span.start >= end) continue;
    start = Math.min(start, span.start);
    end = Math.max(end, span.end);
  }
  return { start, end };
}

const symbols: Record<string, string> = {
  pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', times: '×', div: '÷',
  sum: '∑', cdot: '·', mid: '|', infty: '∞', neq: '≠', approx: '≈', sqrt: '√',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ',
  eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ',
  pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ',
  Psi: 'Ψ', Omega: 'Ω', '%': '%', '{': '{', '}': '}', '_': '_',
};

export interface MathProjection { text: string; starts: number[]; ends: number[] }

/** 只消除排版差异。保留运算符、分组、上下标、顺序与原始字符位置。 */
export function normalizeMath(raw: string): MathProjection {
  const output: MathProjection = { text: '', starts: [], ends: [] };
  function emit(value: string, start: number, end: number) {
    output.text += value;
    for (let i = 0; i < value.length; i++) {
      output.starts.push(start);
      output.ends.push(end);
    }
  }
  function group(pos: number, limit: number) {
    while (pos < limit && /\s/.test(raw[pos])) pos++;
    if (raw[pos] !== '{') return null;
    let depth = 1;
    for (let i = pos + 1; i < limit; i++) {
      if (raw[i] === '\\') { i++; continue; }
      if (raw[i] === '{') depth++;
      if (raw[i] === '}' && --depth === 0) return { start: pos + 1, end: i };
    }
    return null;
  }
  const command = /\\([a-zA-Z]+|.)/y;
  function visit(start: number, end: number, depth: number) {
    let i = start;
    while (i < end) {
      const ch = raw[i];
      if (/[\s$]/.test(ch)) { i++; continue; }
      command.lastIndex = i;
      const token = ch === '\\' ? command.exec(raw) : null;
      if (!token || command.lastIndex > end) {
        emit(/[！-～]/.test(ch) ? ch.normalize('NFKC') : ch, i, i + 1);
        i++;
        continue;
      }
      const name = token[1], next = command.lastIndex;
      if (/^(?:left|right|quad|qquad|enspace|thinspace|medspace|thickspace|[ ,;:!()[\]])$/.test(name)) {
        i = next;
        continue;
      }
      if (depth < 32 && /^(?:text|mathrm|operatorname|d?frac|tfrac)$/.test(name)) {
        const a = group(next, end);
        const b = a && name.endsWith('frac') ? group(a.end + 1, end) : null;
        if (a && b) {
          emit('(', i, a.start);
          visit(a.start, a.end, depth + 1);
          emit(')/(', a.end, b.start);
          visit(b.start, b.end, depth + 1);
          emit(')', b.end, b.end + 1);
          i = b.end + 1;
          continue;
        }
        if (a && !name.endsWith('frac')) {
          const before = output.text.length;
          visit(a.start, a.end, depth + 1);
          if (output.text.length > before) {
            output.starts[before] = i;
            output.ends[output.text.length - 1] = a.end + 1;
          }
          i = a.end + 1;
          continue;
        }
      }
      emit(Object.hasOwn(symbols, name) ? symbols[name] : token[0], i, next);
      i = next;
    }
  }
  visit(0, raw.length, 0);
  if (output.text.length) {
    output.starts[0] = 0;
    output.ends[output.text.length - 1] = raw.length;
  }
  return output;
}

export type MathTextSegment =
  | { kind: 'text'; text: string }
  | {
      kind: 'math';
      start: number;
      end: number;
      source: string;
      tex: string;
      display: boolean;
      tail: string;
    };

const INLINE_MATH_TAIL_PUNCT_RE = /^[。，、；：！？）》】”’]{1,2}/;

/**
 * 切分文本与公式区间，并将紧跟行内公式（!display）的 1–2 个中文避头尾标点作为 tail 并入同组，
 * 防止 inline-block 公式贴近行尾右边界时句末标点孤立换行，同时保持 UTF-16 字符总数与偏移 100% 守恒。
 */
export function splitMathTextSegments(text: string): MathTextSegment[] {
  if (!text) return [];
  const explicit = mathSpans(text);
  const fragments=plainFormulaSpans(text).filter(s=>!explicit.some(e=>e.start<s.end&&s.start<e.end));
  const spans=fragments.length?[...explicit,...fragments].sort((a,b)=>a.start-b.start):explicit;
  if (!spans.length) {
    return [{ kind: 'text', text }];
  }
  const segments: MathTextSegment[] = [];
  let cursor = 0;
  for (const { start, end, tex, display } of spans) {
    if (start > cursor) {
      segments.push({ kind: 'text', text: text.slice(cursor, start) });
    }
    const tailMatch = !display ? INLINE_MATH_TAIL_PUNCT_RE.exec(text.slice(end)) : null;
    const tail = tailMatch ? tailMatch[0] : '';
    segments.push({
      kind: 'math',
      start,
      end,
      source: text.slice(start, end),
      tex,
      display,
      tail,
    });
    cursor = end + tail.length;
  }
  if (cursor < text.length) {
    segments.push({ kind: 'text', text: text.slice(cursor) });
  }
  return segments;
}
