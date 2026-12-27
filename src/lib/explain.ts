export type TokenType =
  | 'literal'
  | 'anchor'
  | 'dot'
  | 'meta-class'
  | 'escape-seq'
  | 'backref'
  | 'char-class'
  | 'alt'
  | 'quantifier'
  | 'group-start'
  | 'group-named'
  | 'group-non'
  | 'group-lookahead'
  | 'group-lookbehind'

export interface Token {
  type: TokenType
  text: string
  start: number
  end: number
  children?: Token[]
  quantifier?: string
}

export interface FlatToken {
  token: Token
  depth: number
  flags: string
}

const QUANTIFIABLE = new Set<TokenType>([
  'literal',
  'dot',
  'meta-class',
  'escape-seq',
  'backref',
  'char-class',
  'group-start',
  'group-named',
  'group-non',
  'group-lookahead',
  'group-lookbehind',
])

const MODIFIER_HEAD = /^\(\?([ims]*)(?:-([ims]*))?:/

export function isLazy(q: string): boolean {
  return q.length > 1 && q.endsWith('?')
}

export function groupName(t: Token): string | undefined {
  return t.type === 'group-named' ? /^\(\?<([^>]+)>/.exec(t.text)?.[1] : undefined
}

export function groupModifiers(t: Token): { on: string; off: string } | null {
  if (t.type !== 'group-non') return null
  const m = MODIFIER_HEAD.exec(t.text)
  if (!m || (m[1] === '' && !m[2])) return null
  return { on: m[1], off: m[2] ?? '' }
}

export function scopedFlags(flags: string, t: Token): string {
  const mod = groupModifiers(t)
  if (!mod) return flags
  const kept = [...flags].filter((f) => !mod.off.includes(f)).join('')
  return kept + [...mod.on].filter((f) => !kept.includes(f)).join('')
}

function shift(t: Token, by: number): Token {
  return {
    ...t,
    start: t.start + by,
    end: t.end + by,
    ...(t.children && { children: t.children.map((c) => shift(c, by)) }),
  }
}

function classEnd(src: string, i: number): number {
  let k = i + 1
  if (src[k] === '^') k++
  while (k < src.length && src[k] !== ']') {
    if (src[k] === '\\' && k + 1 < src.length) k++
    k++
  }
  return k >= src.length ? src.length - 1 : k
}

function groupClose(src: string, i: number): number {
  let depth = 1
  let j = i + 1
  while (j < src.length) {
    const c = src[j]
    if (c === '\\') {
      j += 2
      continue
    }
    if (c === '[') {
      j = classEnd(src, j) + 1
      continue
    }
    if (c === '(') depth++
    else if (c === ')') {
      depth--
      if (depth === 0) return j
    }
    j++
  }
  return -1
}

function groupHeader(src: string, i: number): { type: TokenType; len: number } {
  if (src[i + 1] === '?') {
    const c = src[i + 2]
    if (c === ':') return { type: 'group-non', len: 3 }
    if (c === '=' || c === '!') return { type: 'group-lookahead', len: 3 }
    if (c === '<') {
      if (src[i + 3] === '=' || src[i + 3] === '!') {
        return { type: 'group-lookbehind', len: 4 }
      }
      let j = i + 2
      while (j < src.length && src[j] !== '>') j++
      return { type: 'group-named', len: j - i + 1 }
    }
    const mod = MODIFIER_HEAD.exec(src.slice(i, i + 10))
    if (mod) return { type: 'group-non', len: mod[0].length }
  }
  return { type: 'group-start', len: 1 }
}

const QUANTIFIER_AHEAD = /^(?:[*+?]|\{\d+(?:,\d*)?\})/
const CODE_ESCAPE = /^\\(?:x[\dA-Fa-f]{2}|u[\dA-Fa-f]{4})/
// Unicode mode adds \u{…} up to 10FFFF and joins \uHHHH surrogate pairs.
const CODE_ESCAPE_UNICODE =
  /^\\(?:u[dD][89abAB][\dA-Fa-f]{2}\\u[dD][c-fC-F][\dA-Fa-f]{2}|u\{0*(?:10|[\dA-Fa-f])?[\dA-Fa-f]{1,4}\}|x[\dA-Fa-f]{2}|u[\dA-Fa-f]{4})/
const PROPERTY_ESCAPE = /^\\[pP]\{[^}]*\}/
const NAMED_BACKREF = /^\\k<[^>]*>/
const NUMBERED_BACKREF = /^\\[1-9]\d*/
const CONTROL_LETTER = /^\\c[A-Za-z]/
// Only outside Unicode mode: octal up to \377, and \c before a digit or _ in a class.
const OCTAL_ESCAPE = /^\\(?:[0-3][0-7]{0,2}|[4-7][0-7]?)/
const CONTROL_IN_CLASS = /^\\c\w/

export function isUnicodeMode(flags: string): boolean {
  return /[uv]/.test(flags)
}

// The \xHH, \uHHHH, \u{…}, \cX, octal or \p{…} escape at `i`, if there is
// one. Without Unicode mode, JavaScript reads \u{3} as `u` three times and \p
// as `p`. Outside a class, check for a backreference before reading \N as octal.
export function longEscape(
  src: string,
  i: number,
  unicode: boolean,
  inClass = false,
): { kind: 'code' | 'property'; text: string } | null {
  const rest = src.slice(i)
  const code =
    (unicode ? CODE_ESCAPE_UNICODE : CODE_ESCAPE).exec(rest) ??
    (inClass && !unicode ? CONTROL_IN_CLASS : CONTROL_LETTER).exec(rest) ??
    (unicode ? null : OCTAL_ESCAPE.exec(rest))
  if (code) return { kind: 'code', text: code[0] }
  const property = unicode ? PROPERTY_ESCAPE.exec(rest) : null
  return property && { kind: 'property', text: property[0] }
}

// The character at `i`. A surrogate pair is one character, except that
// without Unicode mode a quantifier after it applies to its second half only.
function charAt(src: string, i: number, unicode: boolean): string {
  const c = String.fromCodePoint(src.codePointAt(i)!)
  return c.length === 2 && !unicode && QUANTIFIER_AHEAD.test(src.slice(i + 2)) ? src[i] : c
}

// The pattern without its escapes and classes, so every ( left opens a group.
function bare(pattern: string): string {
  return pattern.replace(/\\[^]|\[(?:\\[^]|[^\]\\])*\]/g, '')
}

// The deepest nesting the app tokenizes. The functions here and in describe.ts
// recurse into groups, so a few thousand levels overflow the stack.
export const MAX_NESTING = 200

export function nestingDepth(pattern: string): number {
  let depth = 0
  let deepest = 0
  for (const c of bare(pattern)) {
    if (c === '(') deepest = Math.max(deepest, ++depth)
    else if (c === ')' && depth > 0) depth--
  }
  return deepest
}

interface Mode {
  unicode: boolean
  // \k<name> is a backreference only if the pattern has a named group (or in
  // Unicode mode); otherwise \k is the letter k.
  namedRefs: boolean
  // \N is a backreference only if the pattern has that many capturing groups
  // (or in Unicode mode); otherwise it is an octal escape or a digit.
  maxRef: number
}

export function tokenize(pattern: string, flags = ''): Token[] {
  const unicode = isUnicodeMode(flags)
  const src = bare(pattern)
  return tokenizeIn(pattern, {
    unicode,
    namedRefs: unicode || /\(\?<[^=!]/.test(src),
    maxRef: unicode ? Infinity : (src.match(/\((?!\?)|\(\?<[^=!]/g)?.length ?? 0),
  })
}

// Groups past MAX_NESTING get no children. The app checks nestingDepth first,
// but an invalid pattern such as `\p{[}(((` can hide its groups from that.
function tokenizeIn(src: string, mode: Mode, depth = 0): Token[] {
  const { unicode, namedRefs, maxRef } = mode
  const out: Token[] = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]

    if (ch === '\\') {
      const next = src[i + 1]
      const long = longEscape(src, i, unicode)
      const numbered = NUMBERED_BACKREF.exec(src.slice(i))
      const ref =
        numbered && Number(numbered[0].slice(1)) <= maxRef
          ? numbered
          : namedRefs
            ? NAMED_BACKREF.exec(src.slice(i))
            : null
      if (ref) {
        const end = i + ref[0].length
        out.push({ type: 'backref', text: ref[0], start: i, end })
        i = end
        continue
      } else if (next === undefined || (next === 'c' && !long)) {
        // JavaScript reads \c before a non-letter as a backslash, then a c.
        out.push({ type: 'literal', text: '\\', start: i, end: i + 1 })
        i++
        continue
      } else if (long) {
        const end = i + long.text.length
        out.push({ type: long.kind === 'code' ? 'escape-seq' : 'meta-class', text: long.text, start: i, end })
        i = end
        continue
      } else if ('dDwWsS'.includes(next)) {
        out.push({ type: 'meta-class', text: src.slice(i, i + 2), start: i, end: i + 2 })
        i += 2
        continue
      } else if ('nrtvf0'.includes(next)) {
        out.push({ type: 'escape-seq', text: src.slice(i, i + 2), start: i, end: i + 2 })
        i += 2
        continue
      } else if ('bB'.includes(next)) {
        out.push({ type: 'anchor', text: src.slice(i, i + 2), start: i, end: i + 2 })
        i += 2
        continue
      } else {
        const text = '\\' + charAt(src, i + 1, unicode)
        out.push({ type: 'literal', text, start: i, end: i + text.length })
        i += text.length
        continue
      }
    }

    if (ch === '[') {
      const j = classEnd(src, i)
      out.push({ type: 'char-class', text: src.slice(i, j + 1), start: i, end: j + 1 })
      i = j + 1
      continue
    }

    if (ch === '(') {
      const { type, len } = groupHeader(src, i)
      const j = groupClose(src, i)
      if (j < 0) {
        out.push({ type, text: src.slice(i, i + len), start: i, end: src.length })
        i = src.length
      } else {
        const inner = depth < MAX_NESTING ? tokenizeIn(src.slice(i + len, j), mode, depth + 1) : []
        const children = inner.map((c) => shift(c, i + len))
        out.push({ type, text: src.slice(i, i + len), start: i, end: j + 1, children })
        i = j + 1
      }
      continue
    }

    if (ch === '^' || ch === '$') {
      out.push({ type: 'anchor', text: ch, start: i, end: i + 1 })
      i++
      continue
    }

    if (ch === '.') {
      out.push({ type: 'dot', text: ch, start: i, end: i + 1 })
      i++
      continue
    }

    if (ch === '|') {
      out.push({ type: 'alt', text: ch, start: i, end: i + 1 })
      i++
      continue
    }

    if (ch === '*' || ch === '+' || ch === '?') {
      const prev = out[out.length - 1]
      let ok = false
      if (prev && QUANTIFIABLE.has(prev.type) && prev.end === i) {
        if (prev.quantifier === undefined) ok = true
        else if (ch === '?' && !isLazy(prev.quantifier)) ok = true
      }
      if (ok) {
        prev.text += ch
        prev.end = i + 1
        prev.quantifier = (prev.quantifier ?? '') + ch
      } else {
        out.push({ type: 'quantifier', text: ch, start: i, end: i + 1 })
      }
      i++
      continue
    }

    if (ch === '{') {
      const m = /^\{\d+(?:,\d*)?\}/.exec(src.slice(i))
      if (m) {
        const prev = out[out.length - 1]
        if (
          prev &&
          QUANTIFIABLE.has(prev.type) &&
          prev.end === i &&
          prev.quantifier === undefined
        ) {
          prev.text += m[0]
          prev.end = i + m[0].length
          prev.quantifier = m[0]
        } else {
          out.push({ type: 'quantifier', text: m[0], start: i, end: i + m[0].length })
        }
        i += m[0].length
        continue
      }
      out.push({ type: 'literal', text: '{', start: i, end: i + 1 })
      i++
      continue
    }

    const text = charAt(src, i, unicode)
    out.push({ type: 'literal', text, start: i, end: i + text.length })
    i += text.length
  }
  return out
}

export function flattenTokens(tokens: Token[], flags = ''): FlatToken[] {
  const out: FlatToken[] = []
  const walk = (ts: Token[], depth: number, fl: string): void => {
    for (const t of ts) {
      out.push({ token: t, depth, flags: fl })
      if (t.children) walk(t.children, depth + 1, scopedFlags(fl, t))
    }
  }
  walk(tokens, 0, flags)
  return out
}

export function extractGroupLabels(tokens: Token[]): string[] {
  const labels: string[] = []
  let n = 0
  const walk = (ts: Token[]): void => {
    for (const t of ts) {
      if (t.type === 'group-start' || t.type === 'group-named') {
        n++
        labels.push(groupName(t) ?? `Group ${n}`)
      }
      if (t.children) walk(t.children)
    }
  }
  walk(tokens)
  return labels
}
