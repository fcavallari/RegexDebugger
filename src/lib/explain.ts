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

export function isUnicodeMode(flags: string): boolean {
  return /[uv]/.test(flags)
}

// The \xHH, \uHHHH, \u{…} or \p{…} escape at `i`, if there is one. Without
// Unicode mode, JavaScript reads \u{3} as `u` three times and \p as `p`.
export function longEscape(src: string, i: number, unicode: boolean): { kind: 'code' | 'property'; text: string } | null {
  const rest = src.slice(i)
  const code = (unicode ? CODE_ESCAPE_UNICODE : CODE_ESCAPE).exec(rest)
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

// \k<name> is a backreference only if the pattern has a named group (or in
// Unicode mode); otherwise \k is the letter k.
function hasNamedGroup(pattern: string): boolean {
  return /\(\?<[^=!]/.test(pattern.replace(/\\[^]|\[(?:\\[^]|[^\]\\])*\]/g, ''))
}

export function tokenize(pattern: string, flags = ''): Token[] {
  const unicode = isUnicodeMode(flags)
  return tokenizeIn(pattern, unicode, unicode || hasNamedGroup(pattern))
}

function tokenizeIn(src: string, unicode: boolean, namedRefs: boolean): Token[] {
  const out: Token[] = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]

    if (ch === '\\') {
      const next = src[i + 1]
      const long = longEscape(src, i, unicode)
      const named = namedRefs ? NAMED_BACKREF.exec(src.slice(i)) : null
      if (next === undefined) {
        out.push({ type: 'literal', text: '\\', start: i, end: i + 1 })
        i++
        continue
      } else if (long) {
        const end = i + long.text.length
        out.push({ type: long.kind === 'code' ? 'escape-seq' : 'meta-class', text: long.text, start: i, end })
        i = end
        continue
      } else if (named) {
        const end = i + named[0].length
        out.push({ type: 'backref', text: named[0], start: i, end })
        i = end
        continue
      } else if (/\d/.test(next)) {
        let j = i + 1
        while (j + 1 < src.length && /\d/.test(src[j + 1])) j++
        out.push({ type: 'backref', text: src.slice(i, j + 1), start: i, end: j + 1 })
        i = j + 1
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
        const children = tokenizeIn(src.slice(i + len, j), unicode, namedRefs).map((c) => shift(c, i + len))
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
        const name = t.text.match(/\(\?<([a-zA-Z_$][a-zA-Z0-9_$]*)>/)?.[1]
        labels.push(name ?? `Group ${n}`)
      }
      if (t.children) walk(t.children)
    }
  }
  walk(tokens)
  return labels
}
